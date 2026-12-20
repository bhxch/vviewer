<script lang="ts">
  // MountsManager.svelte — 目录管理页（全屏 overlay，目录挂载 spec §5 阶段四）。
  // 消费方为 AppShell（TopBar 📁 与 Ctrl+Alt+M 双入口，OVERLAY_SELECTOR 入册
  // .vv-mounts-manager——zen Esc 优先级判定，设置中心 .vv-settings-center 先例）。
  // 三组展示：
  //   ①服务端根与挂载——GET /api/mounts 清单（Bearer 取会话 last-server）+
  //     health rootPaths 宣告；fs 根/静态/运行时徽标 + 能力位 + 「在树中打开」
  //     （openRemoteSource 指定 rootIndex，tab 名统一 remoteSourceLabel 形态）。
  //   ②前端配置挂载——mounts store（IndexedDB v4）direct+proxy 记录混列：
  //     直连/代理徽标、kind、展示面 endpoint、凭据已存指示、proxy 对账状态
  //     （已注册 rootIndex=N / 待注册+原因 / 未注册）；操作新增（kind→字段集
  //     切换→测试连接→保存）/编辑/删除/测试/打开（直连 openDirectMount；代理
  //     已注册走 openRemoteSource）。proxy 增删即时调 POST/DELETE /api/mounts，
  //     失败不落 IndexedDB（spec §5 一致态）；直连保存纯本地。
  //   ③本机授权来源——localfs 句柄（kv 'dirHandle' 单槽：名称+授权态，打开/
  //     清除——清除后快照 localfs 恢复失效需确认提示）与 localfiles 会话来源。
  // 警示（spec §6）：直连凭据 IndexedDB 明文可被同源脚本与本机用户提取——
  // 新增表单与列表详情双处固定渲染 credentialWarning()（单一出处函数）。
  // 纯逻辑（校验/装配/探测/记录构造）在 mountsManager.ts，本组件只做交互编排。
  import { onMount } from 'svelte';
  import { t } from './i18n/index.svelte';
  import { normalizeGitHost } from '@bhxch/vviewer-core';
  import {
    deleteMount,
    listMounts,
    registerProxyMount,
    saveDirectMount,
    saveDirectMountProbe,
    saveMount,
    unregisterProxyMount,
    type GitCredentialRecord,
    type MountRecord,
    type MountsManifest
  } from './mountsSync';
  import {
    assembleGitCredentialRows,
    assembleLocalRows,
    assembleMountRows,
    assembleServerMountRows,
    credentialWarning,
    draftFromRecord,
    draftToDirectRecord,
    draftToProxyRecord,
    emptyDraft,
    formatProbeResult,
    mountFormIssues,
    mountUsageOf,
    probeDraft,
    probeRecord,
    proxyOffsiteOf,
    webdavCorsHint,
    type MountFormDraft,
    type MountRow,
    type ProbeResult
  } from './mountsManager';
  import {
    loadLastServer,
    openDirectMount,
    openDirectoryViaPicker,
    openRemoteSource,
    openSavedDirectory,
    releaseDirectMountStore,
    showStatusNotice,
    workspacesView
  } from './openFlow.svelte';
  import { loadDirHandle, saveDirHandle } from './stores/session';
  import { copyText } from './clipboard';

  let { onclose }: { onclose(): void } = $props();

  /** 会话内上次成功连接的服务器（组件生命周期内不变——RemoteSourceModal 同款）。 */
  const last = loadLastServer();

  // ---------- 骨架（焦点/Esc 双通道——SettingsCenter 同模式） ----------

  let rootEl = $state<HTMLElement | null>(null);

  $effect(() => {
    // 全屏页挂载即聚焦（Esc 关闭键盘可达）
    rootEl?.focus();
  });

  $effect(() => {
    // Esc 全局化兜底：焦点落到面板外时 Esc 也走 requestClose（合成 Esc 的派发
    // 目标即根元素，容器通道为主路径）
    const onWinKey = (e: KeyboardEvent): void => {
      if (
        e.key === 'Escape' &&
        rootEl !== null &&
        (e.target instanceof Node ? !rootEl.contains(e.target) : true)
      ) {
        e.preventDefault();
        requestClose();
      }
    };
    window.addEventListener('keydown', onWinKey);
    return () => window.removeEventListener('keydown', onWinKey);
  });

  function onRootKeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      // 逐层退出：凭据/挂载表单在场时 Esc 先关表单（设置中心导入弹层同语义）
      if (credFormOpen) {
        closeCredForm();
        return;
      }
      if (formOpen) {
        closeForm();
        return;
      }
      requestClose();
    }
  }

  /** 关闭请求（✕/Esc 统一入口）：表单在场先关表单，否则关整页。AppShell 经
   * bind:this 调用（设置中心 requestClose 先例）。 */
  export function requestClose(): void {
    if (credFormOpen) {
      closeCredForm();
      return;
    }
    if (formOpen) {
      closeForm();
      return;
    }
    close();
  }

  function close(): void {
    // 关闭前记录焦点：面板卸载后还原（与 SettingsCenter 同模式）
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    onclose();
    setTimeout(() => {
      if (prev !== null && prev.isConnected) {
        prev.focus();
        return;
      }
      document.querySelector<HTMLElement>('.vv-viewer-host')?.focus();
    }, 0);
  }

  // ---------- 组①：服务端根与挂载 ----------

  let serverManifest = $state<MountsManifest | null>(null);
  let rootPaths = $state<string[]>([]);
  let serverError = $state('');
  let serverLoading = $state(false);
  const serverRows = $derived(assembleServerMountRows(serverManifest, rootPaths));

  async function initServer(): Promise<void> {
    if (last === null) return; // 未连接：组①显示引导降级
    serverLoading = true;
    serverError = '';
    const headers: Record<string, string> = {};
    if (last.token !== null) headers.authorization = `Bearer ${last.token}`;
    try {
      // health rootPaths（免鉴权多根部署才宣告；token 部署回落「根 N」序号——
      // RemoteSourceModal 同款形状不信任判定）
      const health = await fetch(`${last.baseUrl}/api/health`, {
        headers,
        signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(30_000) : undefined
      });
      if (health.ok) {
        try {
          const body = (await health.json()) as { rootPaths?: unknown };
          if (Array.isArray(body.rootPaths) && body.rootPaths.every((p) => typeof p === 'string' && p !== '')) {
            rootPaths = body.rootPaths as string[];
          }
        } catch {
          // health 非 JSON：rootPaths 缺省（「根 N」回落），不阻断清单
        }
      }
      const res = await fetch(`${last.baseUrl}/api/mounts`, {
        headers,
        signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(30_000) : undefined
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as Partial<MountsManifest>;
      if (!Array.isArray(body.mounts) || typeof body.fsRoots !== 'number') {
        throw new Error(t('mounts.server.unrecognized'));
      }
      serverManifest = body as MountsManifest;
    } catch (err) {
      serverError = err instanceof Error ? err.message : String(err);
    } finally {
      serverLoading = false;
    }
  }

  /** 组①「在树中打开」：openRemoteSource 指定 rootIndex（fs 根/挂载根同一通道）。
   * 不覆写 label（终审 I-2）：label 参与 storeId hash，openRemoteSource 内恒取
   * remoteSourceLabel 派生——与 RemoteSourceModal 打开同一 rootIndex 得到同一
   * storeId（覆写会为同根造出第二个 storeId，双 SSE 流/双树行）。 */
  function openServerRoot(row: { rootIndex: number; title: string }): void {
    if (last === null) return;
    openRemoteSource(last.baseUrl, last.token, row.rootIndex, '');
  }

  // ---------- 组②：前端配置挂载 ----------

  let records = $state<MountRecord[]>([]);
  // 装配传当前连接 base（评审 M1）：proxy 注册状态徽标按 serverBase 比对——
  // 不一致显示「注册于他机」而非误导性的「已注册 rootIndex=N」
  const mountRows = $derived(assembleMountRows(records, last?.baseUrl ?? null));

  async function reloadRecords(): Promise<void> {
    try {
      records = await listMounts();
    } catch (err) {
      console.warn('[vviewer] mounts: failed to load mount records', err);
      records = [];
    }
  }

  // ----- 新增/编辑表单（kind→字段集切换→测试连接→保存） -----

  let formOpen = $state(false);
  // 编辑目标（gitcred 恒不进表单——openEdit 守卫早退，spec I Task 2 类型连带收窄：
  // 模板 editing.label 等访问面闭合；组④凭据区块 Task 3 以独立通道管理 gitcred）
  let editing = $state<Exclude<MountRecord, { kind: 'gitcred' }> | null>(null);
  let draft = $state<MountFormDraft>(emptyDraft());
  // git backend（spec I）：mode select disabled + 强制 direct（git 无代理面）+
  // 表单条件字段组切换
  let isGitBackend = $derived(draft.backend === 'github' || draft.backend === 'gitlab');
  let formIssues = $state<Partial<Record<keyof MountFormDraft, string>> | null>(null);
  let formError = $state('');
  let saving = $state(false);
  /** 测试连接状态机：null=idle；'probing'=探测中；ProbeResult=落定（成功回显
   * 条目数+延迟，失败回显错误——CORS 特征化/WebCrypto 缺失文案原样）。 */
  let probe = $state<ProbeResult | null>(null);
  let probing = $state(false);

  function openCreate(): void {
    editing = null;
    draft = emptyDraft(last?.baseUrl ?? '');
    resetFormFeedback();
    formOpen = true;
  }

  function openEdit(rec: MountRecord): void {
    // gitcred 不是挂载表单对象（组④凭据区块专管——编辑面=重提同键覆盖）：
    // 凭据条目不进挂载表单（Task 2 类型连带守卫维持）
    if (rec.kind === 'gitcred') return;
    editing = rec;
    draft = draftFromRecord(rec);
    resetFormFeedback();
    formOpen = true;
  }

  function resetFormFeedback(): void {
    formIssues = null;
    formError = '';
    probe = null;
    probing = false;
  }

  function closeForm(): void {
    formOpen = false;
    resetFormFeedback();
  }

  /** 测试连接：实际发一次 list_dir 探测（spec §5），结果回显在表单。先过表单
   * 校验（评审 L3）——必填缺失/L1 userinfo 时标错返回，探测不被旁路（不发无效
   * 请求、不产误导性「成功」回显）。 */
  async function runProbe(): Promise<void> {
    const issues = mountFormIssues(draft);
    formIssues = Object.keys(issues).length > 0 ? issues : null;
    if (formIssues !== null) return;
    probing = true;
    probe = null;
    probe = await probeDraft(draft);
    probing = false;
  }

  async function submitForm(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const issues = mountFormIssues(draft);
    formIssues = Object.keys(issues).length > 0 ? issues : null;
    if (formIssues !== null) return;
    saving = true;
    formError = '';
    try {
      if (draft.mode === 'proxy') {
        // proxy：先注册后落库（spec §5——失败不落 IndexedDB）。编辑且旧注册在
        // 场时先注销旧 rootIndex（凭据轮换/指纹变更皆走 DELETE+POST，S-3 同款）。
        // 评审 M1：编辑他机注册的记录被阻断——注销/重注册以当前连接令牌打
        // rec.serverBase 只会 401（死锁面），须先连接该服务器。
        const old = editing !== null && editing.kind === 'proxy' ? editing : null;
        if (old !== null && proxyOffsiteOf(old, last?.baseUrl ?? null)) {
          formError = t('mounts.edit.offsiteBlock', { host: hostOf(old.serverBase) });
          return;
        }
        const rec = draftToProxyRecord(draft, old ?? undefined);
        const token = last?.token ?? null;
        if (old !== null && typeof old.registeredRootIndex === 'number') {
          await unregisterProxyMount(old, token, old.registeredRootIndex);
        }
        rec.registeredRootIndex = await registerProxyMount(rec, token);
        if (old !== null && old.id !== rec.id) await deleteMount(old.id); // 指纹变更 → id 变：旧记录清理
        await saveMount(rec);
      } else {
        // direct：纯本地保存（不经服务器）。endpoint 变更 → storeId 变：旧记录清理
        const old = editing !== null && editing.kind === 'direct' ? editing : null;
        const rec = draftToDirectRecord(draft, old ?? undefined);
        if (old !== null && old.id !== rec.id) await deleteMount(old.id);
        await saveDirectMount(rec);
        // 凭据轮换生效（终审 I-3）：direct storeId 不含凭据，同 id 存活实例仍持
        // 旧凭据（行内「测试」新凭据成功与已开 tab 持续 403 矛盾）——保存成功即
        // 释放该实例（关闭持有 tab），下次「打开」新建即新凭据；无存活实例为 no-op。
        releaseDirectMountStore(rec.id);
        // id 变更（endpoint/bucket/prefix/pathStyle 改动 → storeId 变）：旧身份已
        // 不存在（旧记录已删），旧存活实例须按**旧 id** 释放——传新 id 是空操作，
        // 致旧实例与持有 tab 继续按旧配置读、左栏残留旧来源行，与面板「只剩新记录」
        // 不自洽（释放参数传错 id 的缺口）。
        if (old !== null && old.id !== rec.id) releaseDirectMountStore(old.id);
      }
      closeForm();
      await reloadRecords();
    } catch (err) {
      formError = err instanceof Error ? err.message : String(err);
    } finally {
      saving = false;
    }
  }

  // ----- 行动作（打开/测试/编辑/删除） -----

  /** 直连行「打开」：openDirectMount 存活实例复用 + 目录 tab 通道。模板不收窄
   * 联合（svelte-check 无 {#if} 传递收窄）——kind 守卫在函数内。 */
  function openDirectRow(rec: MountRecord): void {
    if (rec.kind !== 'direct') return;
    openDirectMount(rec);
  }

  /** serverBase → host 显示（解析失败退回原串，serverLabel 同款口径）。 */
  function hostOf(base: string): string {
    try {
      return new URL(base).host;
    } catch {
      return base;
    }
  }

  /** 代理行「打开」：仅已注册且注册在当前连接服务器上时可开（评审 M1：offsite
   * 的 rootIndex 是他机命名空间——以当前连接 B + A 的 rootIndex 会开出 B 上完全
   * 不同的根；offsite 行模板本就不渲染打开钮，此处为防御性二次守卫）。不覆写
   * label（终审 I-2，openServerRoot 同理——同 rootIndex 单 storeId）。 */
  function openProxyRow(rec: MountRecord): void {
    if (rec.kind !== 'proxy' || last === null || typeof rec.registeredRootIndex !== 'number') return;
    if (proxyOffsiteOf(rec, last.baseUrl)) return;
    openRemoteSource(last.baseUrl, last.token, rec.registeredRootIndex, '');
  }

  /** 行内「测试」状态（直通行：probeRecord 同一探测面；key = 记录 id）。
   *  **会话内**回显面——面板一关即失；「常驻」由记录面 lastProbe 承担（见下）。 */
  let rowProbes = $state<Record<string, ProbeResult | 'probing'>>({});

  /**
   * 探测结果落盘（常驻错误面 spec §7.3.4）：探测结果此前只在组件内存
   * （rowProbes）→ 面板一关就没了，用户事后无从判断挂载通没通。落盘后挂载行
   * 状态列常驻 error 态（面板关闭再开仍在——持久化 vs 组件内存的分野）。
   * 落盘走 mountsSync 的 saveDirectMountProbe（先读后写合并，不覆盖并发编辑）。
   */
  async function persistRowProbe(rec: MountRecord, r: ProbeResult): Promise<void> {
    try {
      await saveDirectMountProbe(rec.id, {
        ok: r.ok,
        message: r.ok ? '' : r.error,
        at: Date.now()
      });
      // 重列记录 → 状态列按新 lastProbe 重渲（error 态 / 成功复位）
      await reloadRecords();
    } catch (err) {
      console.warn('[vviewer] mounts: failed to persist probe result', err);
    }
  }

  async function testRow(rec: MountRecord): Promise<void> {
    if (rec.kind !== 'direct') return;
    rowProbes = { ...rowProbes, [rec.id]: 'probing' };
    const r = await probeRecord(rec);
    rowProbes = { ...rowProbes, [rec.id]: r };
    await persistRowProbe(rec, r);
  }

  // ----- 探测失败留痕的行内详情（错误卡 inline 变体，semantic-components.md §4）-----

  /** 详情块展开态：记录 id → 展开时对应的**留痕时刻**（at）。记时刻而非布尔：
   *  新的失败（at 变化）→ 时刻对不上 → 详情不自动重开（布尔态会留下陈旧
   *  true，失败再次发生时详情凭空自开）。局部 state 不持久化。 */
  let probeDetailOpen = $state<Record<string, number>>({});
  /** 复制反馈态（记录 id → 'copied' | 'failed'）：按钮原地改文案 1.5s 后复原
   *  （照 markdown 包 feedback() 形态，文案走 t()） */
  let probeCopyFeedback = $state<Record<string, 'copied' | 'failed'>>({});
  /** 复制反馈复原计时器（记录 id → timer）：非响应式（不进模板），卸载时清 */
  const probeCopyTimers: Record<string, ReturnType<typeof setTimeout>> = {};

  /** 该行详情块此刻是否展开（留痕换了新的一次失败 → 不展开） */
  function isProbeDetailOpen(row: MountRow): boolean {
    const at = row.record.kind === 'direct' ? row.record.lastProbe?.at : undefined;
    return row.state.code === 'error' && at !== undefined && probeDetailOpen[row.record.id] === at;
  }

  /** 详情块 id（状态徽标 aria-controls 指向它）：记录 id 参与拼装——稳定标识符，
   *  非显示串（frontend-conventions §3.3 非显示串禁入目录） */
  function probeDetailId(id: string): string {
    return `vv-mm-probe-detail-${id}`;
  }

  /** 详情块展开/收起（状态徽标切换，同宿主既有折叠语义）：展开态记留痕时刻 */
  function toggleProbeDetail(row: MountRow): void {
    const next = { ...probeDetailOpen };
    if (next[row.record.id] !== undefined) delete next[row.record.id];
    else next[row.record.id] = row.record.kind === 'direct' ? (row.record.lastProbe?.at ?? Date.now()) : Date.now();
    probeDetailOpen = next;
  }

  /** 详情文案：目录值（事件时刻 locale 快照的 message 原样上屏——不回写） */
  function probeDetailText(row: MountRow): string {
    const message = row.state.code === 'error' ? (row.state.message ?? '') : '';
    return t('mounts.probe.failedDetail', { label: row.record.label, message });
  }

  /** 复制钮文案（反馈态优先）：走 t()，locale 切换即重渲 */
  function probeCopyLabel(id: string): string {
    const fb = probeCopyFeedback[id];
    if (fb === 'copied') return t('mounts.probe.detailCopied');
    if (fb === 'failed') return t('mounts.probe.detailCopyFailed');
    return t('mounts.probe.detailCopy');
  }

  /** 复制详情（web 侧 copyText helper：可选链 writeText，失败返回 false）；
   *  反馈：按钮原地改文案 1.5s 后复原（连点重置计时，避免旧计时提前还原） */
  async function copyProbeDetail(row: MountRow): Promise<void> {
    const ok = await copyText(probeDetailText(row));
    const id = row.record.id;
    probeCopyFeedback = { ...probeCopyFeedback, [id]: ok ? 'copied' : 'failed' };
    const prev = probeCopyTimers[id];
    if (prev !== undefined) clearTimeout(prev);
    probeCopyTimers[id] = setTimeout(() => {
      delete probeCopyTimers[id];
      const next = { ...probeCopyFeedback };
      delete next[id];
      probeCopyFeedback = next;
    }, 1500);
  }

  // 卸载时清计时器（避免卸载后写状态）
  $effect(() => {
    return () => {
      for (const timer of Object.values(probeCopyTimers)) clearTimeout(timer);
    };
  });

  async function removeRecord(rec: MountRecord): Promise<void> {
    // gitcred 不进挂载删除链（spec I：凭据条目编辑面=重提同键覆盖，删除钮归组④
    // 凭据区块——Task 3 落；本守卫使联合收窄至 proxy/direct，Record 字段访问闭合）
    if (rec.kind === 'gitcred') return;
    // 删除引用回落提示（mountUsageOf）：运行中 tab 不中断（store 随最后持有者
    // 释放），会话快照恢复将因记录缺失落占位——确认弹窗声明该后果。
    // 评审 M1：offsite proxy 走「强制本地删除」逃生口——注销请求以当前连接令牌
    // 打他机服务器只会 401；服务端注册保留（可连接该服务器后再删，或待其重启
    // 自然失效），确认文案显式声明该后果。
    const usage = mountUsageOf(rec.id, workspacesView.list);
    const offsite = rec.kind === 'proxy' && proxyOffsiteOf(rec, last?.baseUrl ?? null);
    const detail =
      usage.sources > 0 ? t('mounts.delete.usage', { n: usage.sources }) : '';
    const scopeNote =
      rec.kind === 'proxy' && offsite
        ? t('mounts.delete.offsiteNote', { host: hostOf(rec.serverBase) })
        : '';
    const forceLocal = rec.kind === 'proxy' && offsite;
    if (
      !window.confirm(
        t('mounts.delete.confirm', {
          label: rec.label,
          detail,
          scope: scopeNote
        }) + (forceLocal ? t('mounts.delete.forceLocalSuffix') : '')
      )
    ) {
      return;
    }
    if (rec.kind === 'proxy' && !offsite && typeof rec.registeredRootIndex === 'number') {
      try {
        await unregisterProxyMount(rec, last?.token ?? null, rec.registeredRootIndex);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        showStatusNotice(t('mounts.delete.unregisterFailed', { message: msg }));
        return;
      }
    }
    await deleteMount(rec.id);
    await reloadRecords();
  }

  // ---------- 组③：本机授权来源 ----------

  let dirHandle = $state<FileSystemDirectoryHandle | null>(null);
  let dirPermission = $state<'granted' | 'prompt' | 'denied' | null>(null);
  const localRows = $derived(
    assembleLocalRows(
      dirHandle,
      dirPermission,
      workspacesView.list.flatMap((w) => w.sources)
    )
  );

  async function reloadLocal(): Promise<void> {
    try {
      const h = await loadDirHandle();
      dirHandle = h;
      // queryPermission 是 FS Access API 运行时面、TS lib 未收录——结构化收窄
      const query = (h as FileSystemDirectoryHandle & {
        queryPermission?: (d: { mode: 'read' }) => Promise<'granted' | 'prompt' | 'denied'>;
      }).queryPermission;
      if (h !== null && typeof query === 'function') {
        dirPermission = await query.call(h, { mode: 'read' });
      } else {
        dirPermission = null;
      }
    } catch (err) {
      console.warn('[vviewer] mounts: failed to load local authorization state', err);
      dirHandle = null;
      dirPermission = null;
    }
  }

  async function clearHandle(): Promise<void> {
    if (!window.confirm(t('mounts.local.clearConfirm'))) {
      return;
    }
    await saveDirHandle(null);
    await reloadLocal();
    showStatusNotice(t('mounts.local.cleared'));
  }

  // ---------- 组④：Git 凭据区块（spec I Task 3——分 host+owner 条目化，评审 ③
  // 编辑面=重提同键覆盖：组④新增表单以同 host+owner 再保存一次即更新 token/note
  //（saveMount put(rec, rec.id) 键覆盖语义），无独立编辑钮；删除落 deleteMount，
  // **经 window.confirm 轻确认**（评审 minor ④：token 明文不可找回 + 被引用的挂载
  // 静默降级匿名——删除后果须声明；表 2 已登记该成员，键 mounts.cred.deleteConfirm；
  // 凭据条目被引用时降级匿名可重提恢复，故确认为轻量档而非阻断卡） ----------

  let credRows = $derived(assembleGitCredentialRows(records));
  let credFormOpen = $state(false);
  let credDraft = $state({ host: '', owner: '', token: '', note: '' });
  let credIssues = $state<Partial<Record<'host' | 'owner' | 'token', string>> | null>(null);
  let credFormError = $state('');
  /** 同键覆盖判定（评审 minor）：host+owner 命中既有条目 → 本次保存为**更新**而非新增
   * （saveMount put(rec, rec.id) 键覆盖语义）——标题据此外显，用户从文案上可区分。
   * host 段与落库键同一 normalizeGitHost 归一口径（L5：'gitlab.test' 与
   * 'https://gitlab.test/' 同键命中既有条目）。 */
  let credOverwrite = $derived(
    credDraft.host.trim() !== '' &&
      credDraft.owner.trim() !== '' &&
      records.some(
        (r): r is GitCredentialRecord =>
          r.kind === 'gitcred' &&
          r.id === `gitcred:${normalizeGitHost(credDraft.host)}:${credDraft.owner.trim()}`
      )
  );

  function openCredForm(): void {
    credDraft = { host: '', owner: '', token: '', note: '' };
    credIssues = null;
    credFormError = '';
    credFormOpen = true;
  }

  function closeCredForm(): void {
    credFormOpen = false;
    credIssues = null;
    credFormError = '';
  }

  /** 组④新增/重提（host/owner/token 必填——提示复用既有 mounts.form.required，不
   * 另立键；note 可空）。保存走 saveMount 漏斗——recordCache 镜像即时生效（轮换
   * 凭据=改库条目即生效，spec §7-2）。落库键（id 与 credentialKey 的 host 段）经
   * normalizeGitHost 归一（L5 匹配面归一——同一主机的不同写法收敛为同一条目）；
   * rec.host 保留表单原文（仅展示面）。 */
  async function submitCredForm(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const issues: Partial<Record<'host' | 'owner' | 'token', string>> = {};
    if (credDraft.host.trim() === '') issues.host = t('mounts.form.required');
    if (credDraft.owner.trim() === '') issues.owner = t('mounts.form.required');
    if (credDraft.token === '') issues.token = t('mounts.form.required');
    credIssues = Object.keys(issues).length > 0 ? issues : null;
    if (credIssues !== null) return;
    try {
      const host = credDraft.host.trim();
      const owner = credDraft.owner.trim();
      const hostKey = normalizeGitHost(host); // 落库键归一形态（id/credentialKey host 段——L5）
      const existing = records.find(
        (r): r is GitCredentialRecord => r.kind === 'gitcred' && r.id === `gitcred:${hostKey}:${owner}`
      );
      const credKey = `${hostKey}:${owner}`;
      await saveMount({
        id: `gitcred:${hostKey}:${owner}`,
        kind: 'gitcred',
        host,
        owner,
        token: credDraft.token,
        ...(credDraft.note.trim() !== '' ? { note: credDraft.note.trim() } : {}),
        createdAt: existing?.createdAt ?? Date.now()
      });
      // 凭据轮换即生效（与直连挂载保存同款口径——终审 I-3 先例：保存后释放持旧凭据
      // 的存活实例，关闭去向由状态栏既有 notice 告知）：引用该凭据条目的直连记录，其
      // 存活实例仍持**旧** token（token 在建实例时解析一次，openDirectMount 复用存活
      // 实例）→ 释放实例（关闭持有 tab），下次「打开」新建即持新凭据。此前该面缺失：
      // 轮换后旧 token 持续到重存该挂载/刷新页面，且 UI 无任何提示（评审 minor）。
      // 凭据键形态 `<归一host>:<owner>`（组④条目键；通配条目为 `<归一host>:*`——两
      // 形态各自命中引用它的直连记录）。
      for (const rec of records) {
        if (rec.kind === 'direct' && rec.credentialKey === credKey) {
          releaseDirectMountStore(rec.id);
        }
      }
      closeCredForm();
      await reloadRecords();
    } catch (err) {
      credFormError = err instanceof Error ? err.message : String(err);
    }
  }

  /** 组④删除（评审 minor ④：window.confirm 轻量确认——token 明文一经删除不可
   * 找回且被 credentialKey 引用的挂载静默降级匿名，与同面板挂载记录删除的确认
   * 口径对称；表 2 新增成员已在 semantic-components.md 登记）。确认后落
   * deleteMount 漏斗（镜像跟随）→ **释放引用该凭据的存活实例**（D-8：token 在
   * 建实例时解析一次、openDirectMount 复用存活实例——不释放则同会话再打开仍带
   * 旧 token，刷新才真降级；释放后持有 tab 按既有语义关闭，状态栏既有 notice
   * 告知去向，下次「打开」新建实例即查库未命中 = 匿名）。凭据键形态
   * `<归一host>:<owner>`（组④条目键，host 段 normalizeGitHost 归一——L5；通配条目
   * 为 `<归一host>:*`——两形态各自命中引用它的直连记录）。 */
  async function removeCredential(row: { key: string; host: string; owner: string }): Promise<void> {
    if (!window.confirm(t('mounts.cred.deleteConfirm', { host: row.host, owner: row.owner }))) {
      return;
    }
    await deleteMount(row.key);
    // 释放匹配键用归一 host（L5：direct 记录的 credentialKey host 段为归一形态；
    // row.host 是展示面原文，须经同一 normalizeGitHost 才与 credentialKey 相交）
    const credKey = `${normalizeGitHost(row.host)}:${row.owner}`;
    for (const rec of records) {
      if (rec.kind === 'direct' && rec.credentialKey === credKey) {
        releaseDirectMountStore(rec.id);
      }
    }
    await reloadRecords();
  }

  onMount(() => {
    void initServer();
    void reloadRecords();
    void reloadLocal();
  });
</script>

<div
  class="vv-mounts-manager"
  role="dialog"
  aria-label={t('mounts.title')}
  tabindex="-1"
  bind:this={rootEl}
  onkeydown={onRootKeydown}
>
  <header class="vv-mm-head">
    <span class="vv-mm-title">{t('mounts.title')}</span>
    <span class="vv-mm-sub">{t('mounts.subtitle')}</span>
    <button type="button" class="vv-mm-close" aria-label={t('mounts.close')} title={t('mounts.closeTitle')} onclick={requestClose}>✕</button>
  </header>
  <div class="vv-mm-body">
    <!-- 组①：服务端根与挂载 -->
    <section class="vv-mm-group" aria-label={t('mounts.group.server')}>
      <h2>{t('mounts.group.server')}</h2>
      {#if last === null}
        <p class="vv-mm-empty">{t('mounts.server.notConnected')}</p>
      {:else if serverError !== ''}
        <p class="vv-mm-error" role="alert">{t('mounts.sync.listFailed', { reason: serverError })}</p>
      {:else if serverLoading}
        <p class="vv-mm-empty">{t('mounts.server.listLoading')}</p>
      {:else if serverRows.length === 0}
        <p class="vv-mm-empty">{t('mounts.server.listEmpty')}</p>
      {:else}
        <ul class="vv-mm-list">
          {#each serverRows as row (row.rootIndex)}
            <li class="vv-mm-item">
              <span class="vv-mm-badge" data-seg={row.segment}>{row.segmentLabel}</span>
              <span class="vv-mm-name" title={row.endpoint ?? row.title}>{row.title}</span>
              <span class="vv-mm-meta">
                {#if row.endpoint !== undefined}
                  {row.kind === 's3' ? 'S3' : 'WebDAV'} · {row.endpoint}{row.bucket !== undefined ? ` · ${row.bucket}` : ''}{row.prefix !== '' ? ` · ${row.prefix}` : ''}
                {:else}
                  rootIndex={row.rootIndex}
                {/if}
              </span>
              <span class="vv-mm-caps">{row.watch ? '' : t('mounts.caps.noWatch')}{row.search ? '' : t('mounts.caps.noSearch')}</span>
              <span class="vv-mm-actions">
                <button type="button" onclick={() => openServerRoot(row)}>{t('mounts.server.openInTree')}</button>
              </span>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <!-- 组②：前端配置挂载 -->
    <section class="vv-mm-group" aria-label={t('mounts.group.configured')}>
      <h2>
        {t('mounts.group.configured')}
        <button type="button" class="vv-mm-add" onclick={openCreate}>{t('mounts.add')}</button>
      </h2>
      <!-- 列表详情警示（spec §6 双处之一；新增表单内为另一处） -->
      <p class="vv-mm-warning" role="note">⚠ {credentialWarning()}</p>
      {#if mountRows.length === 0}
        <p class="vv-mm-empty">{t('mounts.config.empty')}</p>
      {:else}
        <ul class="vv-mm-list">
          {#each mountRows as row (row.record.id)}
            <li class="vv-mm-item">
              <span class="vv-mm-badge" data-mode={row.record.kind}>{row.modeLabel}</span>
              <span class="vv-mm-badge" data-kind>{row.backendLabel}</span>
              <span class="vv-mm-name" title={row.record.label}>{row.record.label}</span>
              <span class="vv-mm-meta">
                {row.displayEndpointText}{row.record.kind === 'direct' && row.record.bucket !== undefined ? ` · ${row.record.bucket}` : ''}{row.record.prefix !== '' ? ` · ${row.record.prefix}` : ''}
                {row.hasCredential ? t('mounts.credStored') : ''}
              </span>
              <span class="vv-mm-state" data-state={row.state.code}>
                {#if row.state.code === 'registered'}
                  {t('mounts.state.registered', { n: row.state.rootIndex })}
                {:else if row.state.code === 'offsite'}
                  {t('mounts.state.offsite')}
                {:else if row.state.code === 'pending'}
                  {row.state.error !== undefined ? t('mounts.state.pendingError', { error: row.state.error }) : t('mounts.state.pending')}
                {:else if row.state.code === 'unregistered'}
                  {t('mounts.state.unregistered')}
                {:else if row.state.code === 'error'}
                  <!-- 探测失败常驻态（常驻错误面 spec §7.3.4）：状态列本身是展开
                       触发钮（可见文本「测试失败」+ aria-label 含同名 → 可读名称
                       与可见文本一致，a11y 基线 A6）；点开行内详情块 -->
                  <button
                    type="button"
                    class="vv-mm-state-badge"
                    aria-expanded={isProbeDetailOpen(row)}
                    aria-controls={probeDetailId(row.record.id)}
                    aria-label={t('mounts.state.probeFailedAria', { label: row.record.label })}
                    onclick={() => toggleProbeDetail(row)}
                  >{t('mounts.state.probeFailed')}</button>
                {/if}
              </span>
              <span class="vv-mm-actions">
                {#if row.record.kind === 'direct'}
                  <button type="button" onclick={() => openDirectRow(row.record)}>{t('mounts.open')}</button>
                  <button
                    type="button"
                    disabled={rowProbes[row.record.id] === 'probing'}
                    onclick={() => testRow(row.record)}
                  >{t('mounts.test')}</button>
                {:else if row.state.code === 'registered'}
                  <button type="button" onclick={() => openProxyRow(row.record)}>{t('mounts.open')}</button>
                {/if}
                <button type="button" onclick={() => openEdit(row.record)}>{t('mounts.edit')}</button>
                <button type="button" onclick={() => removeRecord(row.record)}>{t('mounts.delete')}</button>
              </span>
              {#if row.record.kind === 'direct' && rowProbes[row.record.id] !== undefined}
                {const rp = $derived(rowProbes[row.record.id] as ProbeResult | 'probing')}
                <p class={['vv-mm-probe', { 'vv-mm-probe-err': rp !== 'probing' && !rp.ok }]} role="status">
                  {rp === 'probing' ? t('mounts.probing') : formatProbeResult(rp)}
                </p>
              {/if}
              {#if isProbeDetailOpen(row)}
                <!-- 探测失败留痕详情（错误卡 inline 变体，semantic-components.md §4
                     登记条目）：行内展开的**常驻**留痕——落在 .vv-mm-item 内
                     （该行已是 flex-wrap: wrap，详情块独占一行）；无 role（纯文本
                     + 按钮，不引入 aria-required-children 风险）；aria-live 读屏
                     可达（与树源行侧同形态） -->
                <div class="vv-error-card--inline" id={probeDetailId(row.record.id)} aria-live="polite">
                  <p class="vv-error-detail">{probeDetailText(row)}</p>
                  <div class="vv-error-actions">
                    <button
                      type="button"
                      class="vv-error-action"
                      onclick={() => void copyProbeDetail(row)}
                    >{probeCopyLabel(row.record.id)}</button>
                  </div>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}

      {#if formOpen}
        <!-- 新增/编辑表单：kind→字段集切换→测试连接→保存 -->
        <form class="vv-mm-form" onsubmit={submitForm}>
          <h3>{editing === null ? t('mounts.form.titleCreate') : t('mounts.form.titleEdit', { label: editing.label })}</h3>
          <div class="vv-mm-field">
            <label for="vv-mm-mode">{t('mounts.form.mode')}</label>
            <select id="vv-mm-mode" bind:value={draft.mode} disabled={last === null || isGitBackend}>
              <option value="direct">{t('mounts.form.modeDirect')}</option>
              <option value="proxy">{t('mounts.form.modeProxy')}</option>
            </select>
            {#if draft.mode === 'proxy' && last === null}
              <span class="vv-mm-issue">{t('mounts.form.serverBaseRequired')}</span>
            {/if}
            {#if isGitBackend}
              <span class="vv-mm-hint">{t('mounts.form.gitProxyBlock')}</span>
            {/if}
          </div>
          <div class="vv-mm-field">
            <label for="vv-mm-backend">{t('mounts.form.backend')}</label>
            <select
              id="vv-mm-backend"
              bind:value={draft.backend}
              onchange={() => {
                // git 无代理面（spec I）——切至 git backend 强制直连模式（mode
                // select 同步 disabled）
                if (draft.backend === 'github' || draft.backend === 'gitlab') draft.mode = 'direct';
              }}
            >
              <option value="s3">S3</option>
              <option value="webdav">WebDAV</option>
              <option value="github">GitHub</option>
              <option value="gitlab">GitLab</option>
            </select>
          </div>
          <div class="vv-mm-field">
            <label for="vv-mm-label">{t('mounts.form.label')}</label>
            <input id="vv-mm-label" bind:value={draft.label} spellcheck="false" />
            {#if formIssues?.label}<span class="vv-mm-issue">{formIssues.label}</span>{/if}
          </div>
          {#if draft.backend !== 'github'}
            <div class="vv-mm-field">
              <label for="vv-mm-endpoint">endpoint</label>
              <input
                id="vv-mm-endpoint"
                bind:value={draft.endpoint}
                placeholder={draft.backend === 'gitlab' ? 'https://gitlab.example.com' : 'https://s3.example.com'}
                spellcheck="false"
              />
              {#if formIssues?.endpoint}<span class="vv-mm-issue" role="alert">{formIssues.endpoint}</span>{/if}
            </div>
          {/if}
          {#if draft.backend === 's3'}
            <div class="vv-mm-field">
              <label for="vv-mm-bucket">{t('mounts.form.bucket')}</label>
              <input id="vv-mm-bucket" bind:value={draft.bucket} spellcheck="false" />
              {#if formIssues?.bucket}<span class="vv-mm-issue">{formIssues.bucket}</span>{/if}
            </div>
            <div class="vv-mm-field">
              <label for="vv-mm-pathstyle">{t('mounts.form.pathStyle')}</label>
              <input id="vv-mm-pathstyle" type="checkbox" bind:checked={draft.pathStyle} />
              <span class="vv-mm-hint">{t('mounts.form.pathStyleHint')}</span>
            </div>
          {/if}
          {#if draft.backend === 'github' || draft.backend === 'gitlab'}
            <!-- git 条件字段组（spec I Task 3）：github = owner/repo；gitlab 复用
              endpoint 字段为实例 host + repo=项目；公共 ref；PAT 复用 secret 字段
              （可空——凭据库匹配，§7-3 hint 两语义） -->
            {#if draft.backend === 'github'}
              <div class="vv-mm-field">
                <label for="vv-mm-owner">{t('mounts.form.owner')}</label>
                <input id="vv-mm-owner" bind:value={draft.owner} spellcheck="false" />
                {#if formIssues?.owner}<span class="vv-mm-issue">{formIssues.owner}</span>{/if}
              </div>
            {/if}
            <div class="vv-mm-field">
              <label for="vv-mm-repo">{draft.backend === 'gitlab' ? t('mounts.form.repoProject') : t('mounts.form.repo')}</label>
              <input id="vv-mm-repo" bind:value={draft.repo} spellcheck="false" />
              {#if formIssues?.repo}<span class="vv-mm-issue">{formIssues.repo}</span>{/if}
            </div>
            <div class="vv-mm-field">
              <label for="vv-mm-ref">{t('mounts.form.ref')}</label>
              <input id="vv-mm-ref" bind:value={draft.ref} spellcheck="false" />
              {#if formIssues?.ref}<span class="vv-mm-issue">{formIssues.ref}</span>{/if}
              <span class="vv-mm-hint">{t('mounts.form.refHint')}</span>
            </div>
            <div class="vv-mm-field">
              <label for="vv-mm-secret">{t('mounts.form.gitToken')}</label>
              <input id="vv-mm-secret" type="password" bind:value={draft.secret} autocomplete="off" />
              <span class="vv-mm-hint">{t('mounts.form.gitTokenHint')}</span>
            </div>
          {/if}
          <div class="vv-mm-field">
            <label for="vv-mm-prefix">{t('mounts.form.prefix')}</label>
            <input id="vv-mm-prefix" bind:value={draft.prefix} spellcheck="false" />
          </div>
          {#if draft.backend === 's3' || draft.backend === 'webdav'}
            <div class="vv-mm-field">
              <label for="vv-mm-username">{draft.backend === 's3' ? 'Access Key ID' : t('mounts.form.username')}</label>
              <input id="vv-mm-username" bind:value={draft.username} autocomplete="off" spellcheck="false" />
              {#if formIssues?.username}<span class="vv-mm-issue">{formIssues.username}</span>{/if}
            </div>
            <div class="vv-mm-field">
              <label for="vv-mm-secret">{draft.backend === 's3' ? 'Secret Access Key' : t('mounts.form.secret')}</label>
              <input id="vv-mm-secret" type="password" bind:value={draft.secret} autocomplete="off" />
              {#if formIssues?.secret}<span class="vv-mm-issue">{formIssues.secret}</span>{/if}
            </div>
          {/if}
          {#if draft.backend === 'webdav'}
            <p class="vv-mm-hint" role="note">⚠ {webdavCorsHint()}</p>
          {/if}
          {#if draft.mode === 'proxy'}
            <!-- 终审 I-4 勘误：proxy 的「测试连接」同为浏览器侧探测（直打目标
              endpoint），语义错签风险——目标无需 CORS 也会因浏览器拦截被误报不可
              用；代理链路的真实可用性以服务器出口为准（保存注册后由对账健康探测
              覆盖，spec §3）。 -->
            <p class="vv-mm-hint" role="note">
              {t('mounts.form.proxyProbeHint')}
            </p>
          {/if}
          <!-- 新增表单警示（spec §6 双处之二） -->
          <p class="vv-mm-warning" role="note">⚠ {credentialWarning()}</p>
          <div class="vv-mm-form-actions">
            <button type="button" disabled={probing || saving} onclick={runProbe}>
              {probing ? t('mounts.probing') : t('mounts.form.test')}
            </button>
            {#if probe !== null}
              <span
                class={['vv-mm-probe', { 'vv-mm-probe-err': !probe.ok }]}
                role="status">{formatProbeResult(probe)}</span
              >
            {/if}
          </div>
          {#if formError !== ''}
            <p class="vv-mm-error" role="alert">{formError}</p>
          {/if}
          <div class="vv-mm-form-actions">
            <button type="submit" disabled={saving}>{saving ? t('mounts.form.saving') : t('mounts.form.save')}</button>
            <button type="button" onclick={closeForm}>{t('mounts.cancel')}</button>
          </div>
        </form>
      {/if}
    </section>

    <!-- 组③：本机授权来源 -->
    <section class="vv-mm-group" aria-label={t('mounts.group.local')}>
      <h2>
        {t('mounts.group.local')}
        <button type="button" class="vv-mm-add" onclick={() => void openDirectoryViaPicker()}>{t('mounts.local.authorize')}</button>
      </h2>
      {#if localRows.length === 0}
        <p class="vv-mm-empty">{t('mounts.local.empty')}</p>
      {:else}
        <ul class="vv-mm-list">
          {#each localRows as row (row.key)}
            <li class="vv-mm-item">
              <span class="vv-mm-badge" data-seg={row.kind === 'localfs' ? 'fs' : 'session'}>{row.kind === 'localfs' ? 'localfs' : t('mounts.badge.session')}</span>
              <span class="vv-mm-name">{row.title}</span>
              <span class="vv-mm-meta">{row.detail}</span>
              <span class="vv-mm-actions">
                {#if row.kind === 'localfs'}
                  <button type="button" onclick={() => void openSavedDirectory()}>{t('mounts.open')}</button>
                  <button type="button" onclick={() => void clearHandle()}>{t('mounts.local.clearAuth')}</button>
                {/if}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <!-- 组④：Git 凭据（spec I Task 3——分 host+owner 条目化；编辑面=重提同键覆盖，
      评审 ③：同 host+owner 再保存一次即更新 token/note，无独立编辑钮） -->
    <section class="vv-mm-group" aria-label={t('mounts.cred.group')}>
      <h2>
        {t('mounts.cred.group')}
        <button type="button" class="vv-mm-add" onclick={openCredForm}>{t('mounts.cred.add')}</button>
      </h2>
      <p class="vv-mm-warning" role="note">⚠ {credentialWarning()}</p>
      {#if credRows.length === 0}
        <p class="vv-mm-empty">{t('mounts.cred.empty')}</p>
      {:else}
        <ul class="vv-mm-list">
          {#each credRows as row (row.key)}
            <li class="vv-mm-item">
              {#if row.wildcard}
                <span class="vv-mm-badge" data-kind="wildcard">{t('mounts.cred.wildcard')}</span>
              {/if}
              <span class="vv-mm-name" title={`${row.host}:${row.owner}`}>{row.host}:{row.owner}</span>
              <span class="vv-mm-meta">{row.note ?? ''}</span>
              <span class="vv-mm-actions">
                <button type="button" onclick={() => void removeCredential(row)}>{t('mounts.delete')}</button>
              </span>
            </li>
          {/each}
        </ul>
      {/if}
      {#if credFormOpen}
        <form class="vv-mm-form" onsubmit={submitCredForm}>
          <h3>{credOverwrite ? t('mounts.cred.update') : t('mounts.cred.add')}</h3>
          <div class="vv-mm-field">
            <label for="vv-mm-cred-host">{t('mounts.cred.host')}</label>
            <input id="vv-mm-cred-host" bind:value={credDraft.host} placeholder="github.com" spellcheck="false" />
            {#if credIssues?.host}<span class="vv-mm-issue">{credIssues.host}</span>{/if}
          </div>
          <div class="vv-mm-field">
            <label for="vv-mm-cred-owner">{t('mounts.cred.owner')}</label>
            <input id="vv-mm-cred-owner" bind:value={credDraft.owner} placeholder="alice" spellcheck="false" />
            {#if credIssues?.owner}<span class="vv-mm-issue">{credIssues.owner}</span>{/if}
          </div>
          <div class="vv-mm-field">
            <label for="vv-mm-cred-token">{t('mounts.cred.token')}</label>
            <input id="vv-mm-cred-token" type="password" bind:value={credDraft.token} autocomplete="off" />
            {#if credIssues?.token}<span class="vv-mm-issue">{credIssues.token}</span>{/if}
          </div>
          <div class="vv-mm-field">
            <label for="vv-mm-cred-note">{t('mounts.cred.note')}</label>
            <input id="vv-mm-cred-note" bind:value={credDraft.note} spellcheck="false" />
          </div>
          {#if credFormError !== ''}
            <p class="vv-mm-error" role="alert">{credFormError}</p>
          {/if}
          <div class="vv-mm-form-actions">
            <button type="submit">{t('mounts.cred.save')}</button>
            <button type="button" onclick={closeCredForm}>{t('mounts.cancel')}</button>
          </div>
        </form>
      {/if}
    </section>
  </div>
</div>

<style>
  .vv-mounts-manager {
    position: fixed;
    inset: 0;
    z-index: 30; /* 面板层（设置中心同层） */
    display: flex;
    flex-direction: column;
    /* §10-G5：--ui-text 系误写（全库无此令牌，恒走回退），改正 --ui-fg；
       --ui-bg/--ui-fg 亮暗三块恒被定义，死回退一并清除（§2.3 同理） */
    background: var(--ui-bg);
    color: var(--ui-fg);
    outline: none;
    overflow: auto;
  }
  .vv-mm-head {
    display: flex;
    align-items: baseline;
    gap: var(--vv-sp-12); /* 0.75em@16px=12px，零漂移入档 */
    padding: 0.9em 1.2em;
    border-bottom: 1px solid var(--ui-border);
    position: sticky;
    top: 0;
    background: inherit;
  }
  /* §10-G5：1.15em(18.4px) 页题收敛 fs-md，600 字重保持 */
  .vv-mm-title {
    font-size: var(--vv-fs-md);
    font-weight: 600;
  }
  /* §2.3：opacity 弱化禁用于文本——一律 fg-muted 令牌色 */
  .vv-mm-sub {
    flex: 1;
    font-size: var(--vv-fs-sm);
    color: var(--ui-fg-muted);
  }
  .vv-mm-body {
    display: flex;
    flex-direction: column;
    gap: 1.4em;
    padding: 1.2em;
    max-width: 960px;
    width: 100%;
    margin: 0 auto;
    box-sizing: border-box;
  }
  /* §10-G5：组名 1em→fs-sm+600（对齐表单标签档）；margin/gap 入 --vv-sp 档 */
  .vv-mm-group h2 {
    font-size: var(--vv-fs-sm);
    font-weight: 600;
    margin: 0 0 var(--vv-sp-8);
    display: flex;
    align-items: center;
    gap: var(--vv-sp-12);
  }
  .vv-mm-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--vv-sp-6);
  }
  .vv-mm-item {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--vv-sp-8);
    padding: 0.45em 0.6em;
    border: 1px solid var(--ui-border);
    border-radius: var(--vv-radius-md);
  }
  /* §10-G5：徽标字号入 fs-2xs 档；999px 改引 --vv-radius-full（值=现值） */
  .vv-mm-badge {
    font-size: var(--vv-fs-2xs);
    padding: 0.1em 0.5em;
    border-radius: var(--vv-radius-full);
    border: 1px solid var(--ui-border);
    white-space: nowrap;
  }
  .vv-mm-badge[data-seg='runtime'],
  .vv-mm-badge[data-mode='proxy'] {
    background: color-mix(in srgb, var(--ui-border) 40%, transparent);
  }
  .vv-mm-name {
    font-weight: 600;
    max-width: 16em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .vv-mm-meta {
    flex: 1;
    min-width: 8em;
    font-size: var(--vv-fs-xs);
    color: var(--ui-fg-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .vv-mm-state {
    font-size: var(--vv-fs-xs);
    white-space: nowrap;
  }
  /* §2.3 违规硬编码表：#b45309/#6b7280/#b91c1c 暗色对比不达 AA，换语义令牌 */
  .vv-mm-state[data-state='pending'] {
    color: var(--ui-warning);
  }
  .vv-mm-state[data-state='offsite'] {
    color: var(--ui-fg-muted); /* 注册于他机（评审 M1）：中性灰——事实提示非错误面 */
  }
  .vv-mm-state[data-state='unregistered'] {
    color: var(--ui-fg-muted); /* 原 opacity .6 弱化改令牌色（§2.3） */
  }
  /* 探测失败常驻态（常驻错误面 spec §7.3.4）：danger 语义令牌 + 文字「测试失败」
     （状态不靠颜色单独区分，a11y 基线 A7）；徽标钮形态照树源行侧 .vv-tree-src-badge
     （pill 圆角取 --vv-radius-full；此处带文字，字号取 --vv-fs-xs 非徽标档 2xs） */
  .vv-mm-state[data-state='error'] {
    color: var(--ui-danger);
  }
  .vv-mm-state-badge {
    /* 触控目标 ≥24px（WCAG 2.2 AA 2.5.8 底线，设计系统 §6.4）：原 padding 形态
       实测高 ~22.4px < 24px → min-height 24px + inline-flex 垂直居中（宽度 62px
       不变，横向本已达标） */
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 24px;
    font-family: inherit;
    font-size: var(--vv-fs-xs);
    padding: 0.1em 0.5em;
    border: 1px solid var(--ui-danger);
    border-radius: var(--vv-radius-full);
    background: none;
    color: inherit;
    white-space: nowrap;
    cursor: pointer;
  }
  .vv-mm-state-badge:hover {
    background: var(--ui-hover-bg);
  }
  /* 错误卡 inline 变体（semantic-components.md §4 登记条目）：挂载直连行的行内
     展开详情块——视觉段复用 app.css 的 .vv-error-detail / .vv-error-actions /
     .vv-error-action（错误卡同视觉语言、同文案来源）；承载位置在行内，非浮层
     （不入 OVERLAY_SELECTOR）、in-flow 无 z-index */
  .vv-error-card--inline {
    flex: 0 0 100%;
    /* app 全局无 box-sizing 重置（content-box 缺省）：100% 基再叠自身 padding+
       border 会右溢行框 ~7.4px（截图对照实测，L7 收官），显式 border-box 收回 */
    box-sizing: border-box;
    align-self: flex-start;
    display: flex;
    flex-direction: column;
    gap: var(--vv-sp-4);
    margin: var(--vv-sp-2) 0 var(--vv-sp-4);
    padding: var(--vv-sp-6) var(--vv-sp-8);
    border: 1px solid var(--ui-danger);
    border-radius: var(--vv-radius-md);
    background: var(--ui-bg);
  }
  .vv-mm-caps {
    font-size: var(--vv-fs-2xs);
    color: var(--ui-fg-muted);
    white-space: nowrap;
  }
  .vv-mm-actions {
    display: flex;
    gap: var(--vv-sp-6);
    margin-left: auto;
  }
  /* §10-G5：0.8em 入 fs-xs 档；5px 圆角并入 --vv-radius-md（§5.1） */
  .vv-mm-actions button,
  .vv-mm-add,
  .vv-mm-form-actions button {
    font: inherit;
    font-size: var(--vv-fs-xs);
    padding: 0.2em 0.7em;
    border: 1px solid var(--ui-border);
    border-radius: var(--vv-radius-md);
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
  /* hover color-mix(border 35%) 派生法保留（§2.4 范本）；disabled 抑制 hover（§7） */
  .vv-mm-actions button:hover:not(:disabled),
  .vv-mm-add:hover,
  .vv-mm-form-actions button:hover:not(:disabled) {
    background: color-mix(in srgb, var(--ui-border) 35%, transparent);
  }
  .vv-mm-warning {
    margin: 0 0 var(--vv-sp-6);
    font-size: var(--vv-fs-xs);
    color: var(--ui-warning);
  }
  .vv-mm-hint {
    margin: 0;
    font-size: var(--vv-fs-xs);
    color: var(--ui-fg-muted);
  }
  .vv-mm-empty {
    font-size: var(--vv-fs-sm);
    color: var(--ui-fg-muted);
    margin: 0;
  }
  .vv-mm-error {
    font-size: var(--vv-fs-sm);
    color: var(--ui-danger);
    margin: 0;
  }
  .vv-mm-probe {
    flex-basis: 100%;
    margin: 0;
    font-size: var(--vv-fs-xs);
  }
  .vv-mm-probe-err {
    color: var(--ui-danger);
  }
  .vv-mm-form {
    display: flex;
    flex-direction: column;
    gap: var(--vv-sp-10);
    border: 1px solid var(--ui-border);
    border-radius: var(--vv-radius-lg);
    padding: 0.9em;
    margin-top: var(--vv-sp-10);
  }
  /* §10-G5 例外：0.95em(15.2px) 几何就近应为 fs-md，按语义档优先对齐
     .vv-settings-label 的 fs-sm+600（表单框内节标题） */
  .vv-mm-form h3 {
    font-size: var(--vv-fs-sm);
    font-weight: 600;
    margin: 0;
  }
  .vv-mm-field {
    display: flex;
    align-items: center;
    gap: var(--vv-sp-10);
  }
  .vv-mm-field label {
    width: 11em;
    flex-shrink: 0;
    font-size: var(--vv-fs-sm);
  }
  .vv-mm-field input:not([type='checkbox']),
  .vv-mm-field select {
    flex: 1;
    min-width: 0;
    font: inherit;
    font-size: var(--vv-fs-sm);
    padding: 0.25em 0.5em;
    border: 1px solid var(--ui-border);
    border-radius: var(--vv-radius-md);
    background: transparent;
    color: inherit;
  }
  /* §7 禁用态统一口径（opacity .5 + cursor default，抑制 hover）：表单控件与
     可禁用按钮补齐（现全组件无任何 disabled 样式） */
  .vv-mm-actions button:disabled,
  .vv-mm-form-actions button:disabled,
  .vv-mm-field input:disabled,
  .vv-mm-field select:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .vv-mm-issue {
    font-size: var(--vv-fs-xs);
    color: var(--ui-danger);
    flex-basis: 100%;
    margin-left: 11em;
  }
  .vv-mm-form-actions {
    display: flex;
    align-items: center;
    gap: var(--vv-sp-10);
  }
  @media (max-width: 600px) {
    .vv-mm-field {
      flex-direction: column;
      align-items: stretch;
    }
    .vv-mm-field label {
      width: auto;
    }
    .vv-mm-issue {
      margin-left: 0;
    }
  }
</style>
