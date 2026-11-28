/**
 * mountsManager.ts — 目录管理页纯逻辑（目录挂载 spec §5 阶段四，plan Task 2）。
 * MountsManager.svelte 的可测面收编本文件：表单校验（必填镜像 server build_mount
 * per-kind 必填 + endpoint userinfo 拒绝——评审 L1）、草稿↔记录构造（direct id
 * 闭环 = core 直连 storeId；proxy id = 指纹派生幂等）、三组数据装配（服务端根与
 * 挂载 / 前端配置挂载 / 本机授权来源）、测试连接探测（S3 ListObjectsV2 / WebDAV
 * PROPFIND，条目数+延迟回显；CORS 特征化与 http 部署 WebCrypto 缺失错误原样
 * 回显——Task 1 疑虑①）。组件骨架/接线为源码契约断言（mountsManagerUi.test.ts），
 * 行为由 e2e b-mounts-manager 兜底。
 */
import {
  createS3DirectStore,
  createDavDirectStore,
  probeGithubDirect,
  probeGitlabDirect,
  s3DirectStoreId,
  davDirectStoreId,
  githubDirectStoreId,
  gitlabDirectStoreId,
  type DavDirectConfig,
  type GitlabDirectConfig,
  type GithubDirectConfig,
  type S3DirectConfig
} from '@bhxch/vviewer-core';
import { translate as t } from './i18n/core';
import { codedMessageOf } from './codedErrors';
import {
  directConfigOf,
  displayEndpoint,
  gitCredentialTokenByKey,
  mountFingerprintOf,
  resolveGitCredential,
  type DirectMountRecord,
  type GitCredentialRecord,
  type MountManifestEntry,
  type MountRecord,
  type MountsManifest,
  type ProxyMountRecord
} from './mountsSync';
import type { WorkspaceSource } from './workspaceStore';

/**
 * 凭据警示（spec §6 固定文案）：直连凭据 IndexedDB 明文可被同源脚本与本机用户
 * 提取——组件在新增表单与列表详情双处固定渲染本函数（单一出处，双处出现在
 * mountsManagerUi.test.ts 源码契约锁定）。i18n Task 8：文案迁目录 mounts.warn.*
 * ——原模块常量改函数（Task 7 saveDeniedNotice 先例：常量在模块装载时刻取值会
 * 钉死启动 locale，函数在渲染时刻现取当下 locale）。
 */
export function credentialWarning(): string {
  return t('mounts.warn.credential');
}

/** WebDAV 直连 CORS 预检提示（spec §4：大概率被拦，知情使用；表单 kind 切至 webdav 即示）。 */
export function webdavCorsHint(): string {
  return t('mounts.warn.webdavCors');
}

/**
 * 新增/编辑表单草稿（kind→字段集切换；mode 切直连/代理）。username/secret 为
 * 双 kind 通用字段名（S3 = access_key_id/secret_access_key，WebDAV = username/
 * password——POST body 的展开在 mountsSync.postBodyOf / core 工厂配置映射）。
 * backend 四联合（spec I）：git 两类表单的字段复用——gitlab host 复用 endpoint
 * 字段、git token 复用 secret 字段（PAT 可空=凭据库匹配）；owner/repo/ref 为
 * git 专属新字段（github：owner/repo；gitlab：repo=项目路径或数字 id 文本）。
 */
export interface MountFormDraft {
  mode: 'direct' | 'proxy';
  backend: 's3' | 'webdav' | 'github' | 'gitlab';
  label: string;
  endpoint: string;
  bucket: string;
  prefix: string;
  /** S3 = access_key_id；WebDAV = username。 */
  username: string;
  /** S3 = secret_access_key；WebDAV = password；git = 显式 PAT（可空——凭据库匹配）。 */
  secret: string;
  /** S3 path-style（缺省 true）；WebDAV/git 忽略。 */
  pathStyle: boolean;
  /** proxy 模式的注册目标服务器（UI 以 loadLastServer().baseUrl 注入）。 */
  serverBase: string;
  /** github = 仓库所有者。 */
  owner: string;
  /** github = 仓库名；gitlab = 项目（group/repo 或数字 ID 文本）。 */
  repo: string;
  /** git = 任意 ref 文本（branch/tag/commit）。 */
  ref: string;
}

/** 新增表单初始草稿（path-style 缺省 true——spec path-style 语义）。 */
export function emptyDraft(serverBase = ''): MountFormDraft {
  return {
    mode: 'direct',
    backend: 's3',
    label: '',
    endpoint: '',
    bucket: '',
    prefix: '',
    username: '',
    secret: '',
    pathStyle: true,
    serverBase,
    owner: '',
    repo: '',
    ref: ''
  };
}

/**
 * endpoint userinfo 校验（评审 L1）：authority 段含 '@' 即拒绝——凭据不入
 * endpoint（服务端展示面剥 userinfo 的镜像口径，displayEndpoint 同位判断；
 * path 段 '@' 不误伤）。空 userinfo（`https://@host`）同拒（防御形态）。
 * 返回固定提示文案；合法返回 null。
 */
export function endpointIssue(endpoint: string): string | null {
  const idx = endpoint.indexOf('://');
  const rest = idx >= 0 ? endpoint.slice(idx + 3) : endpoint;
  const authority = rest.split('/')[0] ?? rest;
  if (authority.includes('@')) {
    return t('mounts.form.endpointUserinfo');
  }
  return null;
}

/**
 * 表单必填校验（per-backend 分派；spec I Task 3 git 分派扩展）：
 * - S3（镜像 server build_mount）：endpoint/bucket/access_key_id/secret_access_key；
 * - WebDAV：endpoint/username/password；
 * - github：label/owner/repo/ref 四必填（endpoint 为展示面派生不入表单、PAT 可空
 *   ——留空按凭据库匹配）；
 * - gitlab：label/endpoint(host)/repo(项目)/ref 四必填 + endpoint userinfo 拒绝
 *   照走（host 不携带凭据）；
 * - 共用：label 必填（显示名入 storeId/指纹）；proxy 模式 + git backend → mode
 *   issue（git 无代理面——仅支持浏览器直连）。
 * s3/webdav 分支逐字节不变（既有用例零改动=兼容锚）。错误消息含字段定位、不含
 * 凭据值（spec §6 纪律）。
 */
export function mountFormIssues(d: MountFormDraft): Partial<Record<keyof MountFormDraft, string>> {
  const issues: Partial<Record<keyof MountFormDraft, string>> = {};
  if (d.label.trim() === '') issues.label = t('mounts.form.required');
  if (d.backend === 'github' || d.backend === 'gitlab') {
    if (d.backend === 'github') {
      if (d.owner.trim() === '') issues.owner = t('mounts.form.required');
    } else {
      if (d.endpoint.trim() === '') issues.endpoint = t('mounts.form.required');
      else {
        const ui = endpointIssue(d.endpoint.trim());
        if (ui !== null) issues.endpoint = ui;
      }
    }
    if (d.repo.trim() === '') issues.repo = t('mounts.form.required');
    if (d.ref.trim() === '') issues.ref = t('mounts.form.required');
    if (d.mode === 'proxy') issues.mode = t('mounts.form.gitProxyBlock');
    return issues;
  }
  if (d.endpoint.trim() === '') issues.endpoint = t('mounts.form.required');
  else {
    const ui = endpointIssue(d.endpoint.trim());
    if (ui !== null) issues.endpoint = ui;
  }
  if (d.mode === 'proxy' && d.serverBase.trim() === '') {
    issues.serverBase = t('mounts.form.serverBaseRequired');
  }
  if (d.backend === 's3' && d.bucket.trim() === '') issues.bucket = t('mounts.form.required');
  if (d.username.trim() === '') issues.username = t('mounts.form.required');
  if (d.secret === '') issues.secret = t('mounts.form.required');
  return issues;
}

// ---------- 草稿 ↔ 记录 ----------

/**
 * 草稿 → 直连记录（spec I Task 3 git 两分支扩展）：id = core 直连 storeId（同配置
 * 天然去重，凭据轮换/改名不换 id）；trim 落盘（secret 原样——空格可能是凭据本体）；
 * pathStyle 仅在 false 时写入（缺省 true）。createdAt 沿用既有记录（编辑不改入库序）。
 * git 分支的凭据解析（spec §7-2）：token 填写 → 存 secret 不建库条目；token 留空 →
 * resolveGitCredential(host, owner) 命中存 credentialKey、未命中 = 匿名（两字段都
 * 缺省）。credentialKey 为 normalizeGitHost **归一形态**（L5 匹配面归一——匹配在
 * resolveGitCredential 内双侧归一，本面原文 host 直传即可；无迁移无兼容读，L5 前
 * 原文键老条目失配即作废）。
 * - github：id = githubDirectStoreId(owner/repo/ref/prefix)（hash 不含凭据）；endpoint
 *   为展示面派生 `https://github.com/{owner}/{repo}`（Errata ⑦——不参与 hash）；
 *   host 恒 'github.com'（平台域名固定——凭据库匹配键）。
 * - gitlab：host 原文参与 storeId 且记录不预归一（Errata ⑨——尾斜杠/无 scheme 原文
 *   进 endpoint/host 两字段，id 闭环由 core gitlabDirectStoreId hash 输入内归一单源
 *   保证；s3/dav 的 :136 尾斜杠剥除先例在此不适用——剥尾斜杠属 core 归一职责）；
 *   endpoint = host 原值（Errata ⑦）；credentialKey 匹配用 namespace = 项目路径剥
 *   末段（数字 id 项目 → '' 仅通配可命中；命中存键的 host 段为归一形态——L5）。
 *
 * **探测留痕随编辑保留（同 id 时）**：常驻错误面 spec §7.3.4 的复位语义是「后续
 * 一次**成功**探测」——编辑挂载（改名/换凭据，同 id）**不是**复位路径，若此处
 * 丢掉 `lastProbe`，失败留痕会在用户改个名后凭空消失（常驻面自相矛盾）。
 * id 变了 = 换了目标（旧记录在提交侧被删），留痕**不随迁**（新目标从未探测过）。
 */
export function draftToDirectRecord(d: MountFormDraft, existing?: DirectMountRecord): DirectMountRecord {
  const label = d.label.trim();
  /** 探测留痕随编辑保留（同 id 时）——见函数注：编辑不是复位路径。 */
  const probeOf = (id: string): Pick<DirectMountRecord, 'lastProbe'> =>
    existing !== undefined && existing.id === id && existing.lastProbe !== undefined
      ? { lastProbe: existing.lastProbe }
      : {};
  if (d.backend === 'github') {
    const owner = d.owner.trim();
    const repo = d.repo.trim();
    const ref = d.ref.trim();
    const prefix = d.prefix.trim();
    const id = githubDirectStoreId({ owner, repo, ref, prefix });
    const token = d.secret !== '' ? d.secret : undefined;
    const credKey = token === undefined ? resolveGitCredential('github.com', owner) : undefined;
    return {
      id,
      kind: 'direct',
      backend: 'github',
      label,
      endpoint: `https://github.com/${owner}/${repo}`,
      prefix,
      owner,
      repo,
      ref,
      ...(token !== undefined ? { secret: token } : {}),
      ...(credKey !== undefined ? { credentialKey: credKey } : {}),
      ...probeOf(id),
      createdAt: existing?.createdAt ?? Date.now()
    };
  }
  if (d.backend === 'gitlab') {
    const host = d.endpoint.trim();
    const project = d.repo.trim();
    const ref = d.ref.trim();
    const prefix = d.prefix.trim();
    const namespace = project.includes('/') ? project.slice(0, project.lastIndexOf('/')) : '';
    const id = gitlabDirectStoreId({ host, project, ref, prefix });
    const token = d.secret !== '' ? d.secret : undefined;
    const credKey = token === undefined ? resolveGitCredential(host, namespace) : undefined;
    return {
      id,
      kind: 'direct',
      backend: 'gitlab',
      label,
      endpoint: host,
      prefix,
      host,
      owner: namespace,
      repo: project,
      ref,
      ...(token !== undefined ? { secret: token } : {}),
      ...(credKey !== undefined ? { credentialKey: credKey } : {}),
      ...probeOf(id),
      createdAt: existing?.createdAt ?? Date.now()
    };
  }
  // s3/webdav 既有路径（逐字节不变）
  // endpoint 尾斜杠归一（core 工厂 bucketBase 同款；storeId hash 入参是 trim 后
  // 原串——归一后存储使「同配置 → 同 id」在带尾斜杠输入下仍成立）
  const endpoint = d.endpoint.trim().replace(/\/+$/, '');
  const prefix = d.prefix.trim();
  const bucket = d.bucket.trim();
  const username = d.username.trim();
  const id =
    d.backend === 's3'
      ? s3DirectStoreId({ endpoint, bucket, prefix, pathStyle: d.pathStyle })
      : davDirectStoreId({ endpoint, prefix });
  return {
    id,
    kind: 'direct',
    backend: d.backend,
    label,
    endpoint,
    ...(d.backend === 's3' ? { bucket } : {}),
    prefix,
    ...(username !== '' ? { username } : {}),
    ...(d.secret !== '' ? { secret: d.secret } : {}),
    ...(d.backend === 's3' && d.pathStyle === false ? { pathStyle: false } : {}),
    ...probeOf(id),
    createdAt: existing?.createdAt ?? Date.now()
  };
}

/**
 * 草稿 → 代理记录：id 与 fingerprint 均由配置指纹派生（`mount:<fingerprint>`——
 * 不含凭据，同目标重存幂等覆盖、凭据轮换不产生第二条）。serverBase 为注册目标
 * 服务器（对账作用域，见 mountsSync 注）。git backend 拒绝（spec I：git 挂载仅
 * 支持浏览器直连、无代理面——mountFormIssues 的 mode issue 分派 Task 3 落，本
 * throw 为类型收窄与损坏防御双保险；防御错误为内部身份面不上屏，英文化同日志串
 * 口径——directConfigOf Unknown backend 同款）。
 */
export function draftToProxyRecord(d: MountFormDraft, existing?: ProxyMountRecord): ProxyMountRecord {
  if (d.backend === 'github' || d.backend === 'gitlab') {
    throw new Error(`proxy mode does not support git backend: ${d.backend}`);
  }
  const endpoint = d.endpoint.trim();
  const label = d.label.trim();
  const prefix = d.prefix.trim();
  const bucket = d.backend === 's3' ? d.bucket.trim() : undefined;
  const fingerprint = mountFingerprintOf({ backend: d.backend, endpoint, bucket, prefix, label });
  return {
    id: `mount:${fingerprint}`,
    kind: 'proxy',
    backend: d.backend,
    label,
    endpoint,
    ...(bucket !== undefined ? { bucket } : {}),
    prefix,
    username: d.username.trim(),
    secret: d.secret,
    fingerprint,
    serverBase: d.serverBase.trim(),
    createdAt: existing?.createdAt ?? Date.now()
  };
}

/** 记录 → 表单草稿（编辑预填；凭据回填明文——管理页即凭据管理面）。 */
export function draftFromRecord(rec: MountRecord): MountFormDraft {
  // gitcred 不是挂载表单对象（组④凭据区块专管）：MountRecord 联合扩列（Task 2）
  // 的类型连带防御早退——凭据条目不进挂载表单（编辑面=重提同键覆盖）
  if (rec.kind === 'gitcred') return emptyDraft();
  const common = {
    label: rec.label,
    endpoint: rec.endpoint,
    prefix: rec.prefix,
    username: rec.username ?? '',
    secret: rec.secret ?? ''
  };
  if (rec.kind === 'direct') {
    // git 回环预填（spec I Task 3）：git 字段回填；credentialKey 引用形态 secret
    // 不回填（token 留空=库匹配语义维持——重开编辑即再次匹配当下库条目，轮换
    // 生效语义）；endpoint（github 展示面派生 / gitlab host 原文）原样回填
    if (rec.backend === 'github' || rec.backend === 'gitlab') {
      return {
        mode: 'direct',
        backend: rec.backend,
        ...common,
        bucket: '',
        pathStyle: true,
        owner: rec.owner ?? '',
        repo: rec.repo ?? '',
        ref: rec.ref ?? '',
        serverBase: ''
      };
    }
    return {
      mode: 'direct',
      backend: rec.backend,
      ...common,
      bucket: rec.bucket ?? '',
      pathStyle: rec.pathStyle !== false,
      owner: '',
      repo: '',
      ref: '',
      serverBase: ''
    };
  }
  return {
    mode: 'proxy',
    backend: rec.backend,
    ...common,
    bucket: rec.bucket ?? '',
    pathStyle: true,
    owner: '',
    repo: '',
    ref: '',
    serverBase: rec.serverBase
  };
}

// ---------- 组①②③装配 ----------

/** 服务端根与挂载行（组①视图模型）。 */
export interface ServerMountRow {
  rootIndex: number;
  /** 显示名：fs 根取 rootPaths 宣告（回落「根 N」），挂载取 label（回落 kind 挂载）。 */
  title: string;
  segment: 'fs' | 'static' | 'runtime';
  /** 段徽标文案。 */
  segmentLabel: string;
  /** 挂载条目 kind（'s3'|'webdav'）；fs 根缺省。 */
  kind?: string;
  /** 展示面 endpoint（服务端构造期已剥 userinfo）；fs 根缺省。 */
  endpoint?: string;
  bucket?: string;
  prefix: string;
  watch: boolean;
  search: boolean;
}

/**
 * 组①装配（GET /api/mounts 清单 + health rootPaths）：fs 根段（fsRoots 个）+
 * 静态挂载段 + 运行时段。manifest 缺失（未连接/旧服务端）返回空数组——UI 显示
 * 未连接降级。能力位按服务端宣告（挂载根恒 watch/search=false，fs 根按 true）。
 */
export function assembleServerMountRows(
  manifest: MountsManifest | null,
  rootPaths: readonly string[]
): ServerMountRow[] {
  if (manifest === null || typeof manifest.fsRoots !== 'number') return [];
  const rows: ServerMountRow[] = [];
  for (let i = 0; i < manifest.fsRoots; i++) {
    rows.push({
      rootIndex: i,
      title: rootPaths[i] ?? t('mounts.title.fsRoot', { n: i }),
      segment: 'fs',
      segmentLabel: t('mounts.segment.fs'),
      prefix: '',
      watch: true,
      search: true
    });
  }
  const push = (e: MountManifestEntry, segment: 'static' | 'runtime'): void => {
    rows.push({
      rootIndex: e.rootIndex,
      title: e.label ?? t('mounts.title.mount', { kind: e.kind }),
      segment,
      segmentLabel: segment === 'static' ? t('mounts.segment.static') : t('mounts.segment.runtime'),
      kind: e.kind,
      endpoint: e.endpoint,
      bucket: e.bucket,
      prefix: e.prefix,
      watch: e.capabilities.watch,
      search: e.capabilities.search
    });
  };
  for (const e of manifest.staticMounts ?? []) push(e, 'static');
  for (const e of manifest.runtimeMounts ?? []) push(e, 'runtime');
  return rows;
}

/** 组②行状态（proxy 对账状态徽标；direct 无服务端注册面）。offsite = 注册于
 * 他机（serverBase 与当前连接不一致——评审 M1 跨连接作用域防线）。
 * `error` = 直连记录**最近一次探测失败**（常驻错误面 spec §7.3.4：探测结果
 * 落盘 lastProbe，面板关闭再开仍在——此前只有组件内存态 rowProbes）。 */
export type MountRowState =
  | { code: 'direct' }
  | { code: 'registered'; rootIndex: number }
  | { code: 'offsite'; rootIndex: number }
  | { code: 'pending'; error?: string }
  | { code: 'unregistered' }
  | { code: 'error'; message?: string };

/** 组②行（前端配置挂载视图模型）。modeLabel 为纯显示徽标（i18n 目录值）——
 * 判别面一律走 record.kind / state.code 稳定标识符（i18n Task 8 D8：原模板
 * `modeLabel === '直连'` 的显示串比较已改 record.kind，locale 切换不再影响判别）。 */
export interface MountRow {
  /** 挂载记录（gitcred 已在装配入口过滤——恒 proxy/direct 两 kind，spec I Review Focus 2）。 */
  record: ProxyMountRecord | DirectMountRecord;
  modeLabel: string;
  backendLabel: 'S3' | 'WebDAV' | 'GitHub' | 'GitLab';
  /** 凭据已存指示（spec §5 组②）。 */
  hasCredential: boolean;
  /** 展示面 endpoint（本端保存的记录可能含 userinfo 形态，剥除后展示）。 */
  displayEndpointText: string;
  state: MountRowState;
}

/**
 * proxy 记录是否「注册于他机」（相对当前连接；评审 M1 修复）：记录操作（打开/
 * 徽标/删除/重注册）前的作用域比对依据——不一致时打开禁用（rootIndex 是他机
 * 命名空间，以当前连接 B + A 的 rootIndex 会开出 B 上完全不同的根）、徽标改
 * 「注册于他机」、删除走强制本地删除逃生口（服务端注销留待连接该服务器）、
 * 编辑注册被阻断（当前 token 打他机服务器只会 401）。currentBase null（未
 * 连接）恒视为 offsite——无连接即无安全服务端操作面。
 */
export function proxyOffsiteOf(rec: MountRecord, currentBase: string | null): boolean {
  return rec.kind === 'proxy' && rec.serverBase !== currentBase;
}

/**
 * 记录面「凭据已存」判定（D-8）：secret 非空 = 记录自带凭据（S3/WebDAV 密钥、
 * git 显式 PAT）→ 恒显示徽标；secret 缺省的 git direct 记录以 credentialKey 作
 * **候选**——实时查凭据库命中才显示「凭据已存」。凭据条目删除后徽标**即时消失**
 * （不再需要「重新保存挂载」才落空），且判定通道与运行时取 token 的通道同源
 * （gitTokenOf → gitCredentialTokenByKey）——徽标与实际鉴权头不会分叉。
 */
export function recordHasCredential(record: ProxyMountRecord | DirectMountRecord): boolean {
  if (record.secret !== undefined && record.secret !== '') return true;
  if (record.kind !== 'direct' || record.credentialKey === undefined) return false;
  const token = gitCredentialTokenByKey(record.credentialKey);
  return token !== undefined && token !== '';
}

/**
 * 组②装配：direct + proxy 记录混列（listMounts 已按 createdAt 升序），proxy
 * 状态机按对账字段派生——pendingRetry=true 优先（待注册/重试失败态带原因），
 * 其次 registeredRootIndex（已注册；与 currentBase 不一致时为 offsite「注册于
 * 他机」），否则未注册。currentBase = 当前连接 serverBase（last?.baseUrl ?? null）。
 * **直连行**另有一态：最近一次「测试」探测失败（记录面 lastProbe.ok===false）
 * → error 态（常驻错误面 spec §7.3.4）；探测成功或从未探测 → direct 态。
 * **gitcred 过滤**（spec I Review Focus 2——MountRecord 联合扩列 Task 2 的类型
 * 连带闭合面，Task 3 该点零改动）：凭据条目不是挂载行（backendLabel 判空/endpoint
 * 缺失会当挂载渲染）——`gitcred:` id 与组④凭据区块（Task 3）衔接。
 */
export function assembleMountRows(
  records: readonly MountRecord[],
  currentBase: string | null
): MountRow[] {
  return records
    .filter((record): record is Exclude<MountRecord, { kind: 'gitcred' }> => record.kind !== 'gitcred')
    .map((record) => {
      const backendLabel =
        record.backend === 's3'
          ? ('S3' as const)
          : record.backend === 'github'
            ? ('GitHub' as const)
            : record.backend === 'gitlab'
              ? ('GitLab' as const)
              : ('WebDAV' as const);
      const base = {
        record,
        backendLabel,
        // hasCredential：secret 非空恒在；git direct 的 credentialKey 只作候选——
        // 实时查凭据库命中才在（D-8：凭据条目删除后徽标即时消失）
        hasCredential: recordHasCredential(record),
        displayEndpointText: displayEndpoint(record.endpoint)
      };
    if (record.kind === 'direct') {
      // 直连行状态：最近一次探测失败 → error 态（常驻错误面 spec §7.3.4）；
      // 从未探测（lastProbe 缺省）或最近一次探测成功 → direct 态（复位语义：
      // 一次成功探测即抹掉旧失败留痕，状态列自动回落）
      const probe = record.lastProbe;
      const directState: MountRowState =
        probe !== undefined && probe.ok === false
          ? { code: 'error', ...(probe.message !== '' ? { message: probe.message } : {}) }
          : { code: 'direct' };
      return { ...base, modeLabel: t('mounts.mode.direct'), state: directState };
    }
    const state: MountRowState =
      record.pendingRetry === true
        ? { code: 'pending', ...(record.lastError !== undefined ? { error: record.lastError } : {}) }
        : typeof record.registeredRootIndex === 'number'
          ? proxyOffsiteOf(record, currentBase)
            ? { code: 'offsite', rootIndex: record.registeredRootIndex }
            : { code: 'registered', rootIndex: record.registeredRootIndex }
          : { code: 'unregistered' };
    return { ...base, modeLabel: t('mounts.mode.proxy'), state };
  });
}

// ---------- 组④装配：Git 凭据区块（spec I Task 3） ----------

/** Git 凭据行（组④视图模型）。 */
export interface GitCredentialRow {
  /** 记录 id（`gitcred:<host>:<owner>`）——each key 稳定标识符 + 删除/重提同键锚。 */
  key: string;
  host: string;
  owner: string;
  /** owner '*' = 通配条目（命中该 host 全部 owner）。 */
  wildcard: boolean;
  note?: string;
}

/**
 * 组④装配：gitcred 记录 → 凭据行（createdAt 升序 = 入库序，listMounts 漏斗排序
 * 的显式锚定）；token 不入行形态（明文不显示——凭据管理经重提同键覆盖更新）。
 * 编辑面=重提同键覆盖（评审 ③）：组④新增表单以同 host+owner 再保存一次即更新
 *（saveMount `put(rec, rec.id)` 键覆盖语义），无独立编辑钮。
 */
export function assembleGitCredentialRows(records: readonly MountRecord[]): GitCredentialRow[] {
  return records
    .filter((r): r is GitCredentialRecord => r.kind === 'gitcred')
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((r) => ({
      key: r.id,
      host: r.host,
      owner: r.owner,
      wildcard: r.owner === '*',
      ...(r.note !== undefined && r.note !== '' ? { note: r.note } : {})
    }));
}

/** 组③行（本机授权来源视图模型）。 */
export interface LocalSourceRow {
  key: string;
  kind: 'localfs' | 'localfiles';
  title: string;
  /** localfs 句柄授权态（queryPermission 结果）；localfiles 无句柄概念为 null。 */
  permission: 'granted' | 'prompt' | 'denied' | null;
  detail: string;
}

/**
 * 组③装配：localfs 句柄（kv 'dirHandle' 单槽，名称+授权态）+ 当前会话的
 * localfiles 来源（会话级，文件内容不持久）。句柄缺省仅列会话来源。
 */
export function assembleLocalRows(
  handle: { name: string } | null,
  permission: 'granted' | 'prompt' | 'denied' | null,
  sources: readonly WorkspaceSource[]
): LocalSourceRow[] {
  const rows: LocalSourceRow[] = [];
  if (handle !== null) {
    rows.push({
      key: `localfs:${handle.name}`,
      kind: 'localfs',
      title: handle.name,
      permission: permission ?? 'prompt',
      detail:
        permission === 'granted'
          ? t('mounts.local.granted')
          : t('mounts.local.needsReauth')
    });
  }
  for (const s of sources) {
    if (s.kind !== 'localfiles') continue;
    rows.push({
      key: s.storeId,
      kind: 'localfiles',
      title: s.storeLabel,
      permission: null,
      detail: t('mounts.local.sessionDetail')
    });
  }
  return rows;
}

// ---------- 测试连接 ----------

/**
 * 测试连接结果（表单/列表回显态；git 扩支 spec I Task 2 评审 ① 前移收编）：
 * git 支路经 core probe 函数回显 ref 解析 sha（8 位展示）与 truncated 注记
 *（GitHub 大仓首响应采样——Errata ⑩；GitLab 无上游截断标记恒缺省）。
 */
export type ProbeResult =
  | { ok: true; entries: number; ms: number; sha?: string; truncated?: boolean }
  | { ok: false; error: string };

/**
 * 测试连接（spec §5：实际发一次 list_dir 探测并回显根条目数与延迟）。S3 走
 * ListObjectsV2、WebDAV 走 PROPFIND——均经 core 直连工厂（与直连挂载打开后
 * 同一条链路；配置映射复用 directConfigOf 单一映射面）。代理挂载的测试连接同为
 * 浏览器侧探测：验证目标可达与凭据有效（服务器出口连通性在保存注册后由对账
 * 健康探测覆盖）。错误原样回显——含 CORS 特征化文案与 http 部署 WebCrypto
 * 缺失文案（core subtle() 入口，Task 1 疑虑①的覆盖面）。
 * git 分派（spec I Task 2 评审 ①：directConfigOf 注解扩四联合的本文件类型连带——
 * probeWith 同 commit 收宽）：`'owner' in cfg` 收窄出 GithubDirectConfig 转 core
 * probeGithubDirect（独立函数不建 store 实例——免缓存副作用）；`'project' in cfg`
 * 收窄出 GitlabDirectConfig 转 probeGitlabDirect；两平台均只取首页采样（spec §3.3
 * 拍板：GitHub recursive=1 单响应、GitLab per_page=100 不翻页）。四联合 `in` 收窄
 * 下字面传参类型成立（无 as 断言）。S3/DAV 分支零改动（既有探测文案逐字节兼容锚）。
 */
async function probeWith(
  cfg: S3DirectConfig | DavDirectConfig | GithubDirectConfig | GitlabDirectConfig
): Promise<ProbeResult> {
  const started = Date.now();
  try {
    if ('owner' in cfg) {
      const r = await probeGithubDirect(cfg);
      return {
        ok: true,
        entries: r.files,
        sha: r.sha,
        ...(r.truncated ? { truncated: true } : {}),
        ms: Date.now() - started
      };
    }
    if ('project' in cfg) {
      const r = await probeGitlabDirect(cfg);
      return { ok: true, entries: r.files, sha: r.sha, ms: Date.now() - started };
    }
    const store = 'bucket' in cfg ? createS3DirectStore(cfg) : createDavDirectStore(cfg);
    const entries = await store.listChildren('');
    return { ok: true, entries: entries.length, ms: Date.now() - started };
  } catch (err) {
    // 有码错误（T2 树直连码上行）经 codedMessageOf 求 `errors.<code>` 目录值——
    // 测试连接回显（formatProbeResult）与记录面 lastProbe 留痕存的是求值后译文，
    // 非有码错误回落原 message 提取链（零回归）
    return { ok: false, error: codedMessageOf(err) };
  }
}

/** 表单草稿探测（未落库——「测试连接」先于「保存」）。 */
export async function probeDraft(d: MountFormDraft): Promise<ProbeResult> {
  return probeWith(directConfigOf(draftToDirectRecord(d)));
}

/** 已存直连记录探测（列表行「测试」动作）。 */
export async function probeRecord(rec: DirectMountRecord): Promise<ProbeResult> {
  return probeWith(directConfigOf(rec));
}

/**
 * 测试连接结果回显文案（spec §5：条目数 + 延迟）。git 分支（spec I Task 2）：
 * `sha` 在场 = git 支路产物——`mounts.probe.okGit`（sha 8 位展示）+ truncated
 * 置位时拼接 `mounts.probe.truncated`（GitHub 大仓首响应采样注记——Errata ⑩）；
 * 非 git 分支（sha 缺省）既有 ok 文案**逐字节不变**（s3/dav 兼容锚）。
 */
export function formatProbeResult(r: ProbeResult): string {
  if (!r.ok) return t('mounts.probe.fail', { error: r.error });
  if (r.sha !== undefined) {
    const base = t('mounts.probe.okGit', { entries: r.entries, sha: r.sha.slice(0, 8), ms: r.ms });
    return r.truncated === true ? `${base}${t('mounts.probe.truncated')}` : base;
  }
  return t('mounts.probe.ok', { entries: r.entries, ms: r.ms });
}

// ---------- 删除联动 ----------

/**
 * 删除引用面（plan：删除引用回落联动）：统计引用该 storeId 的工作区数——删除
 * 后运行中 tab 不中断（store 随最后持有者释放，既有语义），会话快照恢复将因
 * 记录缺失落占位（带入①的降级链）；确认弹窗文案据此提示。
 */
export function mountUsageOf(
  storeId: string,
  workspaces: readonly { sources: readonly WorkspaceSource[] }[]
): { sources: number } {
  return {
    sources: workspaces.filter((w) => w.sources.some((s) => s.storeId === storeId)).length
  };
}
