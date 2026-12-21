/**
 * 网络字体库（字体系统 spec 2026-10-19 §5，Task 4）：IndexedDB v3 `fonts` store 上的
 * CRUD + FontFace 生命周期（document.fonts 装卸）。要点：
 * - 仅 https（mixed content 防线）；名称门禁（含逗号/与库内同名拒收——槽位与
 *   下拉均以 name 为键，台账 Low）；单文件 >30MB 拒收（MAX_FONT_BYTES，IndexedDB
 *   配额保护）；fetch 失败/非字体内容抛错误态（信息面向 UI 列表错误态 + 重试钮）；
 * - 添加管线「先装载验证后入库」：FontFace.load reject（非字体内容）不落库，列表
 *   不留死记录；错误态记录由消费方（Task 5）暂存待重试；
 * - FontFace family 参数原文直传（不加字面引号——Chromium 按原文匹配，带引号会让
 *   face 与 CSS/`document.fonts.load` 均无法命中，真实字体永不生效）；CSS 侧槽位
 *   引用按 name 经 theme.ts fontFamilyValue 逐段引号包裹后与之匹配；
 * - 解析失败负缓存不固化（faceCache 不写入，重试可重建——mermaid 失败缓存先例）；
 * - deleteFont 返回被删记录作为引用回落信号：uiFamily/codeFamily 槽位是否回落默认
 *   由消费方（Task 5）比对处理，本模块不写 settings；
 * - css 切片型通道（spec C §3.3，Task 4；落定：css 型不做离线）：kind 扩 'css'——
 *   无 data 字段（切片不入库二进制不进 SW 缓存，断网回退缺省是自然语义），落库
 *   size=0 + cssUrl/sourceLabel，<link rel="stylesheet"> 插拔 document.head 承接
 *   启停/删除/启动恢复（不进 faceCache/FontFace）；重名/逗号/https 门禁沿用。
 * - css 型载入状态可见面（D-4，2026-11-21 缺陷收官）：记录落 loadState
 *   （pending/ready/error；缺省=未探测，**不得默认当 ready**），link 挂 load/error
 *   监听回写终态（**单事务读改写**——不覆盖用户并发启停），订阅面通知消费方重渲；
 *   添加仍成功（补可见面，**不阻塞添加**）——源 403/404 不再静默。
 * 测试形态：fake-indexeddb + mock FontFace/document.fonts 桩（jsdom 均缺失，
 * fontsStore.test.ts 同文件说明；css 通道 link 面走真 jsdom DOM）。
 */
import { db, FONTS } from './session';
import { translate as t } from '../i18n/core';
import { FETCH_TIMEOUT_MS } from '../fetchTimeout';
import { tryRequestPersistentSilent } from '../storageHealth';

/**
 * css 型载入状态（D-4 可见面）：pending=探测中 / ready=样式表已被浏览器应用 /
 * error=加载失败（403/404/网络失败）；**undefined=未探测**（旧记录或从未探测过）。
 * 只有 css 型需要该字段——url/file 通道「先装载验证后入库」，失败根本不落库，
 * 状态恒为已就绪语义。
 */
export type FontLoadState = 'pending' | 'ready' | 'error';

/** 字体记录（spec §5.1 schema，键 id 无 keyPath 自管）：family = FontFace 族名
 * （创建时 = name；原文直传 FontFace 构造器，不入库引号）。 */
export interface FontRecord {
  id: string;
  name: string;
  family: string;
  /** 'css' = 切片 css 型（spec C §3.3 落定：不做离线——无 data，启停=link 插拔） */
  kind: 'url' | 'file' | 'css';
  /** 二进制（IndexedDB 入库面）；css 型无 data（切片不入库） */
  data?: ArrayBuffer;
  url?: string;
  /** css 型恒 0（无入库二进制，体积面由列表「在线字体」标注替代） */
  size: number;
  enabled: boolean;
  addedAt: number;
  /** css 型：切片 css 入口 URL（<link href>） */
  cssUrl?: string;
  /** css 型：来源标签（预设源 label——jsdelivr/unpkg/npmmirror） */
  sourceLabel?: string;
  /** css 型：样式表载入状态（缺省=未探测——**不得默认当 ready**） */
  loadState?: FontLoadState;
}

/** 单文件体积上限（spec §5.2：>30MB 拒收） */
export const MAX_FONT_BYTES = 30 * 1024 * 1024;

/** id（`font:<随机8>`，vsixImport 的 imported:<随机8> 同形态） */
function newFontId(): string {
  return `font:${Math.random().toString(36).slice(2, 10).padEnd(8, '0')}`;
}

/**
 * 配额错误文案引导（settings center spec §2.2「配额错误引导」，评审 M-1）：
 * IndexedDB 写入路径（putFontRecord / updateFontRecord reject——添加/启停两条管线的
 * 唯一写盘漏斗）捕获 QuotaExceededError 时错误信息附「设置→存储与数据 清理空间」引导
 * （FontsSection 错误态展示链路渲染 message，无需另行接线）。name 以 /quota/i 匹配
 * ——覆盖标准 QuotaExceededError 与 Firefox 旧变体 _quota；其余错误原样透传（同一对象）。
 */
export function withQuotaGuidance(err: unknown): unknown {
  const name = typeof err === 'object' && err !== null ? (err as { name?: unknown }).name : undefined;
  if (typeof name !== 'string' || !/quota/i.test(name)) return err;
  const message = err instanceof Error ? err.message : String(err);
  const wrapped = new Error(t('errors.fonts.quota', { message }));
  wrapped.name = name;
  return wrapped;
}

// ---------- store 基元 ----------

/**
 * 记录归一（读出面）：loadState 只接受三态枚举；**缺失或非法值一律归「未探测」**
 * （undefined）——不得默认当 ready（那会把「从没探测过」误报成「已就绪」）。
 * 非 css 型不携带 loadState（url/file 通道失败不落库，状态恒为已就绪语义）。
 */
export function normalizeFontRecord(rec: FontRecord): FontRecord {
  const state = rec.loadState;
  const valid = state === 'pending' || state === 'ready' || state === 'error';
  if (rec.kind === 'css' && valid) return rec;
  if (rec.loadState === undefined) return rec;
  const next: FontRecord = { ...rec };
  delete next.loadState;
  return next;
}

/** 下一记录的入库序时间戳：与已有记录同毫秒并列时抬到 max+1，保证 addedAt 严格递
 * 增（IndexedDB 主键为随机 id，getAll 按键序；并列时 sort 保留键序 → 列表序不定）。 */
function nextAddedAt(records: readonly FontRecord[]): number {
  let max = 0;
  for (const r of records) if (r.addedAt > max) max = r.addedAt;
  return Math.max(Date.now(), max + 1);
}

/** 全量列表（addedAt 升序 = 入库序，管理列表展示序）。 */
export async function listFontRecords(): Promise<FontRecord[]> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = d.transaction(FONTS, 'readonly').objectStore(FONTS).getAll();
    req.onsuccess = () =>
      resolve(
        ((req.result as FontRecord[] | undefined) ?? [])
          .map(normalizeFontRecord)
          .sort((a, b) => a.addedAt - b.addedAt)
      );
    req.onerror = () => reject(req.error);
  });
}

async function getFontRecord(id: string): Promise<FontRecord | null> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = d.transaction(FONTS, 'readonly').objectStore(FONTS).get(id);
    req.onsuccess = () => {
      const rec = (req.result as FontRecord | undefined) ?? null;
      resolve(rec === null ? null : normalizeFontRecord(rec));
    };
    req.onerror = () => reject(req.error);
  });
}

async function putFontRecord(rec: FontRecord): Promise<void> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(FONTS, 'readwrite');
    tx.objectStore(FONTS).put(rec, rec.id);
    tx.oncomplete = () => resolve();
    // reject 统一经配额引导包装（spec §2.2 配额错误引导，评审 M-1）
    tx.onerror = () => reject(withQuotaGuidance(tx.error));
    tx.onabort = () => reject(withQuotaGuidance(tx.error ?? new Error('transaction aborted')));
  });
}

/**
 * 事务内「读→改→写」原语（D-4 并发闸门）：**单个 readwrite 事务内** get 当前记录
 * → updater 派生新记录 → put。IndexedDB 对同一 object store 的 readwrite 事务
 * **串行化** → 两个写者（启停 setEnabledFont / 载入状态回写 writeLoadState）
 * 不可能在 get 与 put 之间交错。
 *
 * 分立事务的「读→合并→写」三段式会丢更新：读到的快照在 put 时可能已过期——另一
 * 写者已提交（用户刚停用的字体被回滚回 enabled=true；已停用字体被写入探测结论）。
 * 事务化后两个写者整体串行，且校验以**事务内读到的记录**为准。
 *
 * updater 返回 null = 不写（记录不存在 / 条件不满足——如已停用不落 loadState）。
 * 返回值 = 实际写入的记录（未写则为 null），供通知面消费。
 */
async function updateFontRecord(
  id: string,
  updater: (cur: FontRecord) => FontRecord | null
): Promise<FontRecord | null> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(FONTS, 'readwrite');
    const os = tx.objectStore(FONTS);
    let next: FontRecord | null = null;
    let failure: unknown = null;
    const req = os.get(id);
    req.onsuccess = () => {
      const raw = (req.result as FontRecord | undefined) ?? null;
      if (raw === null) return; // 记录已被删除：状态无处可落（不复活死记录）
      try {
        const updated = updater(normalizeFontRecord(raw));
        if (updated === null) return;
        next = normalizeFontRecord(updated);
        os.put(next, id);
      } catch (err) {
        failure = err;
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve(next);
    // reject 统一经配额引导包装（spec §2.2 配额错误引导，评审 M-1）
    tx.onerror = () => reject(withQuotaGuidance(tx.error));
    tx.onabort = () => reject(withQuotaGuidance(failure ?? tx.error ?? new Error('transaction aborted')));
  });
}

// ---------- 记录变更订阅（载入状态回写的通知面） ----------

/** 记录变更通知（纯层无 runes → 回调订阅；消费方自持响应式状态并重渲）。 */
export type FontRecordListener = (rec: FontRecord) => void;

const recordListeners = new Set<FontRecordListener>();

/** 订阅记录变更（css 型 link 的 load/error 回写后调用）；返回退订函数。 */
export function subscribeFontRecords(listener: FontRecordListener): () => void {
  recordListeners.add(listener);
  return () => {
    recordListeners.delete(listener);
  };
}

/** 通知订阅方（单个订阅方抛错不阻断其余——通知面不得反噬主链路）。 */
function notifyFontRecord(rec: FontRecord): void {
  for (const listener of [...recordListeners]) {
    try {
      listener(rec);
    } catch (err) {
      console.warn('[vviewer] fonts: font record listener failed', err);
    }
  }
}

// ---------- FontFace 生命周期 ----------

/** 已装载 FontFace 缓存（键 id）：启停/恢复免重新解析；解析失败不写入（负缓存不固化）。 */
const faceCache = new Map<string, FontFace>();

/**
 * 从记录 buffer 取 FontFace：命中缓存直接返回；否则新建并 load——load reject
 * （非字体内容/损坏文件）抛错误态且不写缓存（允许重试）。
 * family 参数原文直传：Chromium 对 JS FontFace 按原文匹配（不剥 CSS 引号），
 * 传 `"Name"` 字面量会导致 CSS `font-family: "Name"` 与 `document.fonts.load`
 * 均无法命中；CSS 侧引用本就经 fontFamilyValue 引号包裹，与原文族名匹配。
 */
async function ensureFontFace(rec: FontRecord): Promise<FontFace> {
  if (rec.kind === 'css' || rec.data === undefined) {
    // css 型不走 FontFace（link 插拔通道承接）；防御路径抛错不静默
    throw new Error(`css font "${rec.name}" has no binary data; use the <link> channel`);
  }
  const hit = faceCache.get(rec.id);
  if (hit) return hit;
  const face = new FontFace(rec.name, rec.data);
  try {
    await face.load();
  } catch (err) {
    throw new Error(t('errors.fonts.parseFailed', { message: err instanceof Error ? err.message : String(err) }), { cause: err });
  }
  faceCache.set(rec.id, face);
  return face;
}

/** 名字推导（export：Task 5 面板错误态显示名同源推导，不复制实现）：URL 末段 /
 * 文件名去扩展名（URI 解码；无扩展名原样）。 */
export function stemOf(pathOrName: string): string {
  const last = pathOrName.split('/').filter(Boolean).pop() ?? 'font';
  const dot = last.lastIndexOf('.');
  const stem = dot > 0 ? last.slice(0, dot) : last;
  try {
    return decodeURIComponent(stem);
  } catch {
    return stem;
  }
}

/**
 * 添加共用尾段（台账 Low 顺序：名称门禁在前，不合法不发起装载）：名称门禁（逗号
 * 拒收——name 经槽位进 fontFamilyValue 会被拆成多级回退栈，语义漂移；同名拒收——
 * 下拉/管理列表/槽位回落全部按 name 比对，重名即引用错位）→ 30MB 门禁 → 先装载
 * 验证 → 入库 → 注册 document.fonts。
 */
async function addFromBuffer(
  buf: ArrayBuffer,
  meta: { kind: 'url' | 'file'; url?: string; name: string }
): Promise<FontRecord> {
  const name = meta.name || 'font';
  if (name.includes(',')) {
    throw new Error(t('errors.fonts.nameComma', { name }));
  }
  const existing = await listFontRecords();
  if (existing.some((r) => r.name === name)) {
    throw new Error(t('errors.fonts.nameExists', { name }));
  }
  if (buf.byteLength > MAX_FONT_BYTES) {
    throw new Error(t('errors.fonts.tooLarge', { size: (buf.byteLength / 1024 / 1024).toFixed(1) }));
  }
  const rec: FontRecord = {
    id: newFontId(),
    name,
    family: name,
    kind: meta.kind,
    data: buf,
    size: buf.byteLength,
    enabled: true,
    addedAt: nextAddedAt(existing)
  };
  if (meta.url !== undefined) rec.url = meta.url;
  const face = await ensureFontFace(rec); // 先验证后入库：非字体内容不落库（错误态可重试）
  await putFontRecord(rec);
  document.fonts.add(face);
  // 数据投入时刻申请持久化存储（settings center spec §2.1 预授权钩子）：保护字体
  // 不被磁盘压力驱逐；静默失败不打扰，仅持久化状态行反映
  tryRequestPersistentSilent();
  return rec;
}

/**
 * URL 添加（spec §5.2）：https 白名单 → fetch → 30MB 门禁 → 装载验证 → 入库启用。
 * 任何失败抛错误态（信息含 CORS 提示），不产生半截记录。
 */
export async function addFontFromUrl(url: string, name?: string): Promise<FontRecord> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(t('errors.fonts.badUrl', { url }));
  }
  if (parsed.protocol !== 'https:') throw new Error(t('errors.fonts.httpsOnly'));
  let buf: ArrayBuffer;
  try {
    // 硬超时单源见 fetchTimeout.ts（AbortError 归入下方 CORS 失败面文案）
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    buf = await res.arrayBuffer();
  } catch (err) {
    throw new Error(t('errors.fonts.downloadFailed', { message: err instanceof Error ? err.message : String(err) }), { cause: err });
  }
  return addFromBuffer(buf, { kind: 'url', url, name: name?.trim() || stemOf(parsed.pathname) });
}

/** 本地上传添加（spec §5.2）：同 ArrayBuffer 路径；扩展名白名单由 UI input accept 把关。 */
export async function addFontFromFile(file: File): Promise<FontRecord> {
  return addFromBuffer(await file.arrayBuffer(), { kind: 'file', name: stemOf(file.name) });
}

// ---------- css 切片型通道（spec C §3.3，Task 4） ----------

/** css 型 <link> 节点 id（document.head 插拔锚；getElementById 精确匹配，冒号 id 合法） */
function cssLinkId(id: string): string {
  return `vv-font-css-${id}`;
}

/**
 * 载入状态回写（D-4）：link 的 load/error 事件是异步的 → 期间用户可能已启停该
 * 字体（setEnabledFont 写整条记录）。回写走 **updateFontRecord 单事务读改写**：
 * 事务内读到的记录是权威（读-改-写不跨事务 → 无丢更新，用户的启停不被回滚）。
 * 事务内判定：记录已删除 → 跳过（不复活死记录）；非 css 型 → 不承载 loadState；
 * **已停用 → 不回写**（样式表已随 link 移除，上一轮探测结论不再成立，状态归
 * 「未探测」——把 error 落到已停用记录上是错的）。
 */
async function writeLoadState(id: string, loadState: FontLoadState): Promise<void> {
  try {
    const next = await updateFontRecord(id, (cur) => {
      if (cur.kind !== 'css') return null;
      if (!cur.enabled) return null; // 已停用：探测结论无处可落
      if (cur.loadState === loadState) return null; // 同态：无变化不写
      return { ...cur, loadState };
    });
    if (next !== null) notifyFontRecord(next);
  } catch (err) {
    console.warn(`[vviewer] fonts: failed to persist load state "${id}"`, err);
  }
}

/**
 * link 插入（幂等：先移除旧节点防重复——启动恢复/重复启用两路径共用）。
 * 载入状态可见面（D-4）：link 挂 load/error 监听 → 样式表真被应用/真失败时回写
 * loadState（单事务读改写，不覆盖并发启停）。
 */
function insertCssLink(rec: FontRecord): void {
  if (rec.cssUrl === undefined) return;
  removeCssLink(rec.id);
  const link = document.createElement('link');
  link.id = cssLinkId(rec.id);
  link.rel = 'stylesheet';
  link.href = rec.cssUrl;
  link.addEventListener('load', () => {
    void writeLoadState(rec.id, 'ready');
  });
  link.addEventListener('error', () => {
    void writeLoadState(rec.id, 'error');
  });
  document.head.append(link);
}

function removeCssLink(id: string): void {
  document.getElementById(cssLinkId(id))?.remove();
}

/**
 * css 切片型添加（spec C §3.3 落定：css 型不做离线）：重名/逗号门禁沿用（name 经
 * 槽位进 fontFamilyValue 同语义）→ https 门禁（cssUrl，mixed content 防线同 single）
 * → 落库（无 data、size=0、cssUrl/sourceLabel 随记录）→ <link> 插入 document.head。
 * 不做装载验证（无 FontFace——css 拉不到即无字形，断网回退缺省是自然语义）；
 * 切片不入库不进 SW 缓存（vite.config SW 规则锚定 host 面，css 型自定义无预置族）。
 *
 * D-4 可见面：**添加仍成功**（不阻塞添加——用户裁决），但记录落 loadState='pending'
 * 并由 link 的 load/error 事件回写终态（ready/error），管理列表行有状态徽标。
 */
export async function addCssFont(cssUrl: string, name: string, sourceLabel?: string): Promise<FontRecord> {
  const trimmed = name.trim();
  if (trimmed.includes(',')) {
    throw new Error(t('errors.fonts.nameComma', { name: trimmed }));
  }
  const existing = await listFontRecords();
  if (existing.some((r) => r.name === trimmed)) {
    throw new Error(t('errors.fonts.nameExists', { name: trimmed }));
  }
  let parsed: URL;
  try {
    parsed = new URL(cssUrl);
  } catch {
    throw new Error(t('errors.fonts.badUrl', { url: cssUrl }));
  }
  if (parsed.protocol !== 'https:') throw new Error(t('errors.fonts.httpsOnly'));
  const rec: FontRecord = {
    id: newFontId(),
    name: trimmed,
    family: trimmed,
    kind: 'css',
    size: 0,
    enabled: true,
    addedAt: nextAddedAt(existing),
    cssUrl,
    loadState: 'pending',
    ...(sourceLabel !== undefined ? { sourceLabel } : {})
  };
  await putFontRecord(rec);
  insertCssLink(rec);
  // 记录本身也占 IndexedDB（几十字节）——持久化申请与其他添加路径一致（静默）
  tryRequestPersistentSilent();
  return rec;
}

/**
 * 启停（spec §5.2）：enabled 即时落库。停用注销 document.fonts（缓存保留——重启用
 * 免重解析）；启用从缓存或 store buffer 重建并注册，重建失败抛错（记录已置 enabled，
 * 负缓存不固化故可重试）。
 *
 * css 型（D-4）：启停=link 插拔；重新启用=**重新探测**（状态先落 pending，
 * link 的 load/error 回写终态）；停用=样式表已随 link 移除 → 上一轮探测结论不再
 * 成立，状态归「未探测」。
 *
 * 落库走 **updateFontRecord 单事务读改写**：读-改-写不跨事务 → 与并发的载入状态
 * 回写（writeLoadState）互不丢更新——用户的启停不会被迟到的探测结论回滚，反之
 * 探测结论也不会把刚停用的字体改回启用。
 */
export async function setEnabledFont(id: string, enabled: boolean): Promise<void> {
  const updated = await updateFontRecord(id, (cur) => {
    if (cur.kind === 'css') {
      if (!enabled) {
        const off: FontRecord = { ...cur, enabled: false };
        delete off.loadState; // 样式表已随 link 移除 → 状态归「未探测」
        return off;
      }
      return { ...cur, enabled: true, loadState: 'pending' }; // 重新启用=重新探测
    }
    return { ...cur, enabled };
  });
  if (updated === null) throw new Error(t('errors.fonts.recordMissing', { id }));
  if (updated.kind === 'css') {
    // css 型启停=link 插拔（不走 faceCache/FontFace）；DOM 面在落库之后动——
    // 落库失败即不动 DOM（记录与界面同侧一致，不留「已停用却仍挂着样式表」）。
    if (!enabled) removeCssLink(updated.id);
    else insertCssLink(updated);
    notifyFontRecord(updated);
    return;
  }
  if (!enabled) {
    const face = faceCache.get(id);
    if (face) document.fonts.delete(face);
    // 停用即逐出缓存（spec C Task 5 e2e 启停翻转锚实证：从 document.fonts delete 的
    // FontFace 不可再次 add——「缓存保留免重解析」的假设在 Chromium 不成立，同页
    // 重启用必须重建；负缓存不固化语义不变，重建失败可重试）
    faceCache.delete(id);
    return;
  }
  document.fonts.add(await ensureFontFace(updated));
}

/**
 * 删除：记录移除 + document.fonts 注销 + 缓存逐出。返回被删记录供消费方做槽位
 * 引用回落（比对 uiFamily/codeFamily 是否等于其 name），未命中返回 null。
 */
export async function deleteFont(id: string): Promise<FontRecord | null> {
  const rec = await getFontRecord(id);
  if (!rec) return null;
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction(FONTS, 'readwrite');
    tx.objectStore(FONTS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
  });
  if (rec.kind === 'css') {
    removeCssLink(id); // css 型删除=移除节点+删记录（无 face/缓存面）
    return rec;
  }
  const face = faceCache.get(id);
  if (face) {
    document.fonts.delete(face);
    faceCache.delete(id);
  }
  return rec;
}

/**
 * 启动恢复（Task 5 消费）：从 store 重建全部 enabled 项并注册 document.fonts。
 * 单项失败 console.warn 不阻断其余（损坏字体不拖垮启动）。
 *
 * css 型（D-4）：恢复=**重新探测**（状态先落 pending，link 的 load/error 回写终态）
 * ——上次会话的 ready/error 结论不跨会话固化（网络变了就应重判）。
 */
export async function loadEnabledFontFaces(): Promise<void> {
  for (const rec of await listFontRecords()) {
    if (!rec.enabled) continue;
    if (rec.kind === 'css') {
      try {
        // 单事务读改写：事务内复读并判 enabled——恢复期间用户停用则不落 pending、
        // 不插 link（列表快照的 enabled 已被事务内读到的记录取代）。
        const next = await updateFontRecord(rec.id, (cur) =>
          cur.enabled ? { ...cur, loadState: 'pending' } : null
        );
        if (next === null) continue;
        insertCssLink(next); // 幂等（先移除旧节点）——link 重建无装载失败面
        notifyFontRecord(next);
      } catch (err) {
        console.warn(`[vviewer] fonts: failed to restore css link "${rec.name}"`, err);
      }
      continue;
    }
    try {
      document.fonts.add(await ensureFontFace(rec));
    } catch (err) {
      console.warn(`[vviewer] fonts: failed to restore "${rec.name}"`, err);
    }
  }
}
