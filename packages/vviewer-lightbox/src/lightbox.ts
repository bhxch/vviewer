// lightbox.ts — markdown 灯箱（body 级单例 overlay）：画廊导航 + 键盘集 + 缩放平移。
// 全自研零依赖灯箱组件，自 render-text pipeline 迁入本包（原位置 render-text 侧
// 已于迁出前收口为三导出转发，下游阶段由消费方改引本包）；三导出
// （LIGHTBOX_OVERLAY_ID / LIGHTBOX_OWNER_ATTR / removeLightboxOverlay）语义原样。
// 对宿主管线上下文只依赖最小局部接口 LightboxCtx（类型擦除，无运行时环）。
// - 状态机纯函数（clampZoom/zoomAt/navigate）单测直测：zoomAt 光标中心锚定——
//   屏幕点 p = 内容点 c × zoom + t（stage transform-origin 0 0 同构），令光标处
//   缩放前后 p 不变解出 t' = (cx,cy) − applied × ((cx,cy) − t)。双指捏合同以 zoomAt
//   锚两指中点，再叠加中点位移。
// - 关闭语义（T1 裁决）：点背景（overlay 本体/stage 空白）或关闭钮关；点内容与
//   控制件不关——比原「点 overlay 任意处关」多一层 target 判定，原有语义测试
//   （overlay.click()）不受影响。
// - 拖拽 pan 与关闭的冲突（T2 裁决）：拖拽位移超阈值置 dragMoved，吞掉 pointerup
//   后收尾的 click（该 click 经冒泡会落在 overlay 上，否则拖完即误关）。
// - 递延清偿（5-2/5-3/5-5）：输入控件内按键直通不劫持；overlay 具对话框语义
//   （role/aria-modal/开启焦点入/关闭焦点还原/计数 aria-live）；画廊按元素身份定位
//   （同 src 多图各归各位，条目纯数据 + itemEls 副表）。

/**
 * 灯箱消费的宿主上下文最小局部接口（依赖倒置：类型擦除无运行时环，宿主管线
 * 上下文——如 render-text 的 PipelineCtx——结构性兼容即可直接传参）。实测消费面
 * 仅 themeClassPrefix/lightboxOwner 两项。
 */
export interface LightboxCtx {
  /** 主题类前缀：灯箱生成元素的类名前缀，供主题作用域样式（公开约定见 README）。 */
  themeClassPrefix?: string;
  /**
   * 灯箱归属实例代币：body 级 overlay 是跨渲染实例的单例，宿主每次 render 生成
   * 唯一值传入；openLightbox 把「最后打开者」记在 overlay 上，removeLightboxOverlay
   * 只许 owner 随自身 destroy 摘除——多渲染实例（多 tab）共存时互不删对方正开着的灯箱。
   */
  lightboxOwner?: string;
}

/** body 级灯箱 overlay 的元素 id（openLightbox 创建；宿主渲染器 destroy 时清理防泄漏。
 * 宿主若生成其它元素 id 应避让该值——render-text assignHeadingIds 即消费此常量预填避让集）。 */
export const LIGHTBOX_OVERLAY_ID = 'md-lightbox-overlay';

/** overlay 上的打开者代币属性（openLightbox 写入、removeLightboxOverlay 校验，遗留 U3） */
export const LIGHTBOX_OWNER_ATTR = 'data-md-lightbox-owner';

/** 画廊条目：img 取 src/alt；svg（图表视图）取 outerHTML（alt 空）。保持纯数据形态，
 * 元素身份走 itemEls 副表（WeakMap）——同 src 多图按元素引用定位，src 匹配不复用。 */
export interface GalleryItem {
  type: 'img' | 'svg';
  src: string;
  alt: string;
}

/** 视图状态：zoom 缩放、tx/ty 平移（overlay 坐标系，stage origin 0 0）、index 画廊位置。 */
export interface LightboxState {
  zoom: number;
  tx: number;
  ty: number;
  index: number;
}

/** 缩放限幅：下限 0.2 防缩没、上限 8 防性能塌方。 */
export function clampZoom(zoom: number): number {
  return Math.min(8, Math.max(0.2, zoom));
}

/** 光标中心锚定缩放：缩放后光标下内容点保持原屏幕位置（推导见文件头）。 */
export function zoomAt(state: LightboxState, factor: number, cx: number, cy: number): LightboxState {
  const zoom = clampZoom(state.zoom * factor);
  const applied = zoom / state.zoom;
  return { zoom, tx: cx - applied * (cx - state.tx), ty: cy - applied * (cy - state.ty), index: state.index };
}

/** 画廊导航（index 环绕）：count 非正不挪。 */
export function navigate(state: { index: number; count: number }, delta: number): { index: number } {
  if (state.count <= 0) return { index: state.index };
  return { index: ((state.index + delta) % state.count + state.count) % state.count };
}

// ---------- 控制钮 aria-label 注入缝（L1 族③，closure Task 11：包内保持零 i18n 依赖） ----------
//
// 形态照 hexUiTexts / doc uiTexts 单缝先例（closure Task 9/10）：包内**英文缺省** +
// `setLightboxUiTexts(partial getter 对象 | null)` 单缝（6 键聚一份 LightboxUiTexts
// 记录）+ 稳定访问函数 lightboxUiText；apps/web 与 apps/vscode 两端各注入各自目录值
// （catalogs `lightbox.*` 键域，双端对称；包内英文只是独立消费方的缺省，对齐
// frontend-conventions §5 边界⑥）。getter 为**读取时刻求值**纪律——注入函数体内取
// 当下 locale 译文，locale 切换后新开的 overlay 即时生效。zh 目录值与被替换的中文
// 字面量**逐字节等价**（§3.2）→ zh locale 渲染输出零变化，既有 e2e 中文锚不翻。

/** 灯箱控制钮 aria-label 键（6 键：导航 2 + 缩放 2 + 重置/关闭 2）。 */
export type LightboxUiKey =
  | 'prevAria'
  | 'nextAria'
  | 'zoomOutAria'
  | 'zoomInAria'
  | 'resetAria'
  | 'closeAria';

/** 文案 getter：本缝 6 键均无占位符（`() => string` 无参 getter 形态）。 */
export type LightboxUiTextGetter = () => string;

/** 缺省英文 aria 表（包独立消费缺省，非显示面契约）。 */
const LIGHTBOX_UI_TEXTS_DEFAULT: Record<LightboxUiKey, LightboxUiTextGetter> = {
  prevAria: () => 'Previous image',
  nextAria: () => 'Next image',
  zoomOutAria: () => 'Zoom out',
  zoomInAria: () => 'Zoom in',
  resetAria: () => 'Reset view',
  closeAria: () => 'Close'
};

let lightboxUiTextsOverride: Partial<Record<LightboxUiKey, LightboxUiTextGetter>> | null = null;

/**
 * 注入灯箱控制钮 aria getter 表（宿主装配时调用；传 null 解绑回缺省英文）。
 * Partial 语义：只覆盖所列键，未列键回落缺省——供 locale 子集与测试选择性注入。
 */
export function setLightboxUiTexts(texts: Partial<Record<LightboxUiKey, LightboxUiTextGetter>> | null): void {
  lightboxUiTextsOverride = texts;
}

/** 当前生效 aria 文案（缺省表与注入表按键取用）。供包内赋值点与单测直读。 */
export function lightboxUiText(key: LightboxUiKey): string {
  const getter = lightboxUiTextsOverride?.[key] ?? LIGHTBOX_UI_TEXTS_DEFAULT[key];
  return getter();
}

/** 画廊条目 → 收集时源元素：同 src 多图按元素身份定位用。收集即注册（点击时现场
 * 收集，引用恒新鲜）；条目为一次性对象，WeakMap 弱引用随条目回收，无泄漏面。 */
const itemEls = new WeakMap<GalleryItem, Element>();

/**
 * 收集渲染根下的画廊条目（文档序：img 在前、图表 svg 在后）：img 跳过两类——
 * 宽高属性均在且均 <32px 的微缩图（图标/表情）、KaTeX 排版产物内的 img；图表
 * 视图（.md-diagram-view）内的 svg 整体入列（src 记 outerHTML 供灯箱回放）。
 */
export function collectGallery(root: ParentNode): GalleryItem[] {
  const items: GalleryItem[] = [];
  for (const img of Array.from(root.querySelectorAll('img'))) {
    if (img.closest('.katex')) continue;
    // 宽高属性均在且均 <32 才跳过；属性缺失（Number(null)=0）不得误判——常规文档图无宽高属性
    const wAttr = img.getAttribute('width');
    const hAttr = img.getAttribute('height');
    if (wAttr !== null && hAttr !== null && Number(wAttr) < 32 && Number(hAttr) < 32) continue;
    const item: GalleryItem = { type: 'img', src: img.getAttribute('src') ?? '', alt: img.getAttribute('alt') ?? '' };
    itemEls.set(item, img);
    items.push(item);
  }
  for (const svg of Array.from(root.querySelectorAll('.md-diagram-view svg'))) {
    const item: GalleryItem = { type: 'svg', src: svg.outerHTML, alt: '' };
    itemEls.set(item, svg);
    items.push(item);
  }
  return items;
}

// ---------- DOM 装配 ----------

/** 灯箱元素类名（公开约定：可被 ctx.themeClassPrefix 前缀供主题作用域，见 README）。 */
const CLS = {
  lightbox: 'md-lightbox',
  lightboxOverlay: 'md-lightbox-overlay',
  stage: 'md-lightbox-stage',
  svgHost: 'md-lightbox-svg',
  bar: 'md-lightbox-bar',
  btn: 'md-lightbox-btn',
  btnPrev: 'md-lightbox-btn-prev',
  btnNext: 'md-lightbox-btn-next',
  btnZoomIn: 'md-lightbox-btn-zoom-in',
  btnZoomOut: 'md-lightbox-btn-zoom-out',
  btnReset: 'md-lightbox-btn-reset',
  btnClose: 'md-lightbox-btn-close',
  count: 'md-lightbox-count',
  dragging: 'md-lightbox-dragging',
} as const;

function cls(ctx: LightboxCtx, base: keyof typeof CLS): string {
  const name = CLS[base];
  return ctx.themeClassPrefix ? ctx.themeClassPrefix + name : name;
}

/** overlay → 其 document 级键盘监听（removeLightboxOverlay / 关闭时随之摘除，防监听器累积） */
const escHandlers = new WeakMap<HTMLElement, (ev: KeyboardEvent) => void>();

/** overlay → 其打开函数（复用单例时取回闭包状态；随元素由 WeakMap 回收） */
const openers = new WeakMap<HTMLElement, (items: GalleryItem[], index: number) => void>();

/** overlay → 其触发元素（关闭时焦点还原，a11y 基线；随元素由 WeakMap 回收） */
const origins = new WeakMap<HTMLElement, Element>();

/** 缩放步进（键盘/滚轮/按钮同规） */
const ZOOM_STEP = 1.25;

/** 拖拽位移超过该值（Manhattan 距离，px）才算真拖拽：吞掉收尾 click 防拖完误关 */
const DRAG_THRESHOLD = 3;

/**
 * 从文档移除灯箱 overlay（宿主渲染器 destroy 调用；overlay 挂在 body，不随渲染节点销毁）。
 * ownerId 传时校验打开者代币：非当前 owner 的 destroy 直接跳过（多渲染实例
 * 共存时互删对方正开着的灯箱，遗留 U3）；不传（Esc / overlay 点击等自有关场景）
 * 行为不变，无条件移除。
 */
export function removeLightboxOverlay(doc: Document, ownerId?: string): void {
  const overlay = doc.getElementById(LIGHTBOX_OVERLAY_ID);
  if (!overlay) return;
  if (ownerId !== undefined && overlay.getAttribute(LIGHTBOX_OWNER_ATTR) !== ownerId) return;
  const onKey = escHandlers.get(overlay);
  if (onKey) doc.removeEventListener('keydown', onKey);
  escHandlers.delete(overlay);
  const origin = origins.get(overlay);
  origins.delete(overlay);
  overlay.remove();
  // 焦点还原到触发元素（a11y 基线）：focus 定义于 HTMLElement/SVGElement 而 Element
  // 接口未声明，此表运行时只存 img/svg 触发元素，最小收窄安全；触发元素不可聚焦
  // （img/svg 默认无 tabindex）或已脱离文档时 focus 为无害 no-op
  (origin as HTMLElement | undefined)?.focus();
}

/** 未入画廊元素的退化条目（微缩图/KaTeX 内 img 等被收集规则跳过时的单开）：svg 取
 * outerHTML 回放，img 取 src/alt。 */
function fallbackItem(el: Element): GalleryItem {
  return el.tagName.toLowerCase() === 'svg'
    ? { type: 'svg', src: el.outerHTML, alt: '' }
    : { type: 'img', src: el.getAttribute('src') ?? '', alt: el.getAttribute('alt') ?? '' };
}

/**
 * 点击画廊元素（img 或图表 svg）打开灯箱：按收集时的元素身份定位画廊位置（同 src
 * 多图各归各位；未命中退化为单条画廊）。gallery 由调用方（宿主管线的 lightbox 步）
 * 点击时对渲染根收集：同一文档内的 img 与图表 svg 可在灯箱内 ←/→ 连续导航。
 */
export function openLightbox(el: Element, ctx: LightboxCtx, gallery: GalleryItem[]): void {
  const doc = el.ownerDocument;
  // body 级单例：首次点击创建，之后所有图共用
  let overlay = doc.getElementById(LIGHTBOX_OVERLAY_ID);
  if (!overlay) {
    const built = buildOverlay(doc, ctx);
    overlay = built.overlay;
    openers.set(overlay, built.open);
  }
  const idx = gallery.findIndex((it) => itemEls.get(it) === el);
  const items = idx === -1 ? [fallbackItem(el)] : gallery;
  const open = openers.get(overlay);
  if (!open) {
    // 防御（不裸非空断言）：同 id 陌生元素（外部 DOM 注入/序列化恢复等理论路径）
    // 无打开表项——不复用不重建，按脏状态移除，下次点击走全新构建
    removeLightboxOverlay(doc);
    return;
  }
  origins.set(overlay, el); // 关闭时焦点还原目标（每次打开跟随最新触发元素）
  open(items, idx === -1 ? 0 : idx);
  // 最后打开者即 owner（覆盖旧记号）：其后仅 owner 的 destroy 可随生命周期摘除（U3）。
  // 注意须在此处写（而非 buildOverlay 闭包）：复用单例时归属跟随本次打开者的 ctx。
  overlay.setAttribute(LIGHTBOX_OWNER_ATTR, ctx.lightboxOwner ?? '');
}

/**
 * 构造 overlay DOM 并接线全部交互，挂入 doc.body，返回 { overlay, open }：
 * open(items, index) 装载画廊条目并复位视图。闭包持有可变状态（items/state），
 * 单 overlay 一份——多 document（多渲染实例）互不串扰。
 */
function buildOverlay(doc: Document, ctx: LightboxCtx): { overlay: HTMLElement; open: (items: GalleryItem[], index: number) => void } {
  let items: GalleryItem[] = [];
  let state: LightboxState = { zoom: 1, tx: 0, ty: 0, index: 0 };
  let dragMoved = false;

  const overlay = doc.createElement('div');
  overlay.id = LIGHTBOX_OVERLAY_ID;
  overlay.className = cls(ctx, 'lightboxOverlay');
  // a11y 基线（5-3）：对话框语义 + 程序化聚焦宿主（Tab 序不掺入 overlay 本体）
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.tabIndex = -1;

  // 内容容器（stage）：缩放平移的变换面，absolute 铺满 overlay 使其坐标系与
  // zoomAt 的光标坐标同系（CSS transform-origin: 0 0）
  const stage = doc.createElement('div');
  stage.className = cls(ctx, 'stage');
  const clone = doc.createElement('img');
  clone.className = cls(ctx, 'lightbox');
  const svgHost = doc.createElement('div');
  svgHost.className = cls(ctx, 'svgHost');
  svgHost.setAttribute('hidden', '');
  stage.append(clone, svgHost);

  // 控制件条：prev/next/计数 + 缩放钮组 + 关闭
  const bar = doc.createElement('div');
  bar.className = cls(ctx, 'bar');
  const count = doc.createElement('span');
  count.className = cls(ctx, 'count');
  count.setAttribute('aria-live', 'polite'); // 计数切换对读屏播报（a11y 基线）

  const applyState = (): void => {
    stage.style.transform = `translate(${state.tx}px, ${state.ty}px) scale(${state.zoom})`;
    count.textContent = `${state.index + 1}/${items.length}`;
  };

  /** 按当前 index 渲染条目内容（img 换 src/alt；svg 注入 outerHTML），切换两宿主显隐。 */
  const showItem = (): void => {
    const item = items[state.index]!;
    if (item.type === 'img') {
      clone.setAttribute('src', item.src);
      clone.setAttribute('alt', item.alt);
      clone.removeAttribute('hidden');
      svgHost.setAttribute('hidden', '');
    } else {
      svgHost.innerHTML = item.src;
      svgHost.removeAttribute('hidden');
      clone.setAttribute('hidden', '');
    }
  };

  const resetView = (): void => {
    state = { zoom: 1, tx: 0, ty: 0, index: state.index };
    applyState();
  };

  const centerZoom = (factor: number): void => {
    state = zoomAt(state, factor, overlay.clientWidth / 2, overlay.clientHeight / 2);
    applyState();
  };

  /** 环绕导航：内容切换且视图复位（新图从 1:1 看起）。 */
  const go = (delta: number): void => {
    state = { zoom: 1, tx: 0, ty: 0, index: navigate({ index: state.index, count: items.length }, delta).index };
    showItem();
    applyState();
  };

  const mkBtn = (base: keyof typeof CLS, glyph: string, label: string, onClick: () => void): HTMLButtonElement => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = `${cls(ctx, 'btn')} ${cls(ctx, base)}`;
    b.textContent = glyph;
    b.setAttribute('aria-label', label);
    b.addEventListener('click', onClick);
    return b;
  };
  const prev = mkBtn('btnPrev', '‹', lightboxUiText('prevAria'), () => go(-1));
  const next = mkBtn('btnNext', '›', lightboxUiText('nextAria'), () => go(1));
  const zoomOut = mkBtn('btnZoomOut', '−', lightboxUiText('zoomOutAria'), () => centerZoom(1 / ZOOM_STEP));
  const zoomIn = mkBtn('btnZoomIn', '+', lightboxUiText('zoomInAria'), () => centerZoom(ZOOM_STEP));
  const reset = mkBtn('btnReset', '⟲', lightboxUiText('resetAria'), resetView);
  const closeBtn = mkBtn('btnClose', '×', lightboxUiText('closeAria'), () => removeLightboxOverlay(doc));
  bar.append(prev, next, count, zoomOut, zoomIn, reset, closeBtn);
  overlay.append(stage, bar);

  // 键盘集（document 级，escHandlers 既有模式：关闭随之摘除防监听器累积）。
  // 输入守卫（5-2）：输入控件内的按键直通（打字与原生快捷键不劫持灯箱键集）；
  // 测试经 document 直派 keydown 时 target 是 Document（非 Element），不误拦。
  const onKey = (ev: KeyboardEvent): void => {
    const target = ev.target;
    if (target instanceof Element && target.closest('input,textarea,select,[contenteditable]')) return;
    if (ev.key === 'Escape') removeLightboxOverlay(doc);
    else if (ev.key === 'ArrowRight') { ev.preventDefault(); go(1); }
    else if (ev.key === 'ArrowLeft') { ev.preventDefault(); go(-1); }
    else if (ev.key === '+' || ev.key === '=') centerZoom(ZOOM_STEP);
    else if (ev.key === '-') centerZoom(1 / ZOOM_STEP);
    else if (ev.key === 'r' || ev.key === 'f') resetView();
  };
  escHandlers.set(overlay, onKey);
  doc.addEventListener('keydown', onKey);

  // 点击关闭：仅背景（overlay 本体/stage 空白）；内容与控制件不关（T1 裁决）
  overlay.addEventListener('click', (ev) => {
    if (dragMoved) { dragMoved = false; return; } // 拖拽收尾 click 吞掉，不误关（T2 裁决）
    if (ev.target === overlay || ev.target === stage) removeLightboxOverlay(doc);
  });

  // 滚轮缩放（光标中心锚定）：preventDefault 防 overlay 之下页面滚动
  overlay.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const rect = overlay.getBoundingClientRect();
    state = zoomAt(state, ev.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP, ev.clientX - rect.left, ev.clientY - rect.top);
    applyState();
  }, { passive: false });

  // 指针手势（Pointer Events 统一鼠标/触屏/笔；活动指针记于 pointers，Map 插入序即
  // 按下序）：
  // - 单指针拖拽平移：增量相对按下点（panFrom 基准 + 位移），位移超阈值置 dragMoved
  //   （恒允许 pan，zoom=1 时拖动即平移、无边界回弹——实现取简）；
  // - 双指针捏合：zoomAt 以上一帧两指中点为锚按指距比缩放，再随中点位移平移；
  // - 指针数回落到 1（捏合抬一指）即以剩余指针现位置重置基准，接续平移不跳变。
  // move/up/cancel 挂 document（首指按下才挂、全抬起即收）；按下元素 setPointerCapture：
  // 指针出窗口仍持续送达，且 click 目标保持为按下元素——若改捕获到 stage，点内容的
  // click 目标会被改写成 stage 而误关（T1 裁决）。
  const pointers = new Map<number, { x: number; y: number }>();
  let panFrom = { x: 0, y: 0, tx: 0, ty: 0 };

  const rebase = (): void => {
    const p = pointers.values().next().value;
    if (p) panFrom = { x: p.x, y: p.y, tx: state.tx, ty: state.ty };
  };

  const onPointerMove = (ev: PointerEvent): void => {
    if (!pointers.has(ev.pointerId)) return;
    const cur = { x: ev.clientX, y: ev.clientY };
    if (pointers.size === 1) {
      pointers.set(ev.pointerId, cur);
      const dx = cur.x - panFrom.x;
      const dy = cur.y - panFrom.y;
      if (Math.abs(dx) + Math.abs(dy) > DRAG_THRESHOLD) dragMoved = true;
      state = { ...state, tx: panFrom.tx + dx, ty: panFrom.ty + dy };
      applyState();
      return;
    }
    // 捏合：仅按下序前两个指针参与（第三指起只记位置）
    const [a0, b0] = [...pointers.values()];
    pointers.set(ev.pointerId, cur);
    const [a1, b1] = [...pointers.values()];
    if (!a0 || !b0 || !a1 || !b1 || (a0 === a1 && b0 === b1)) return;
    dragMoved = true;
    const rect = overlay.getBoundingClientRect();
    const m0x = (a0.x + b0.x) / 2 - rect.left;
    const m0y = (a0.y + b0.y) / 2 - rect.top;
    const m1x = (a1.x + b1.x) / 2 - rect.left;
    const m1y = (a1.y + b1.y) / 2 - rect.top;
    const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y);
    const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
    const zoomed = zoomAt(state, d0 > 0 ? d1 / d0 : 1, m0x, m0y);
    state = { ...zoomed, tx: zoomed.tx + m1x - m0x, ty: zoomed.ty + m1y - m0y };
    applyState();
  };

  const onPointerUp = (ev: PointerEvent): void => {
    if (!pointers.delete(ev.pointerId)) return;
    if (pointers.size === 1) rebase(); // 捏合抬一指：剩余指针接续平移
    if (pointers.size > 0) return;
    stage.classList.remove(cls(ctx, 'dragging'));
    doc.removeEventListener('pointermove', onPointerMove);
    doc.removeEventListener('pointerup', onPointerUp);
    doc.removeEventListener('pointercancel', onPointerUp);
  };

  stage.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'mouse') {
      if (ev.button !== 0) return; // 主键过滤只对鼠标（触屏/笔的接触即主键）
      // 防原生 img 拖拽与选中（同原 mousedown 语义）；触屏不取消——原生手势交 CSS
      // touch-action，免得波及 tap 合成的兼容鼠标事件与 click（点背景关闭）
      ev.preventDefault();
    }
    const target = ev.target;
    if (target instanceof Element) {
      try {
        target.setPointerCapture(ev.pointerId);
      } catch {
        // jsdom 未实现 / 合成事件无活动指针时抛错：不捕获，document 级监听照常收 move/up
      }
    }
    if (pointers.size === 0) {
      dragMoved = false;
      stage.classList.add(cls(ctx, 'dragging'));
      doc.addEventListener('pointermove', onPointerMove);
      doc.addEventListener('pointerup', onPointerUp);
      doc.addEventListener('pointercancel', onPointerUp);
    }
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pointers.size === 1) rebase();
  });

  // HTML5 原生拖拽与指针平移冲突，禁掉
  stage.addEventListener('dragstart', (ev) => ev.preventDefault());

  (doc.body ?? doc.documentElement).appendChild(overlay);

  return {
    overlay,
    open(nextItems, index) {
      items = nextItems;
      state = { zoom: 1, tx: 0, ty: 0, index };
      dragMoved = false; // 跨打开不复用旧拖拽态：重开后的首个 click 按正常语义判定
      const multi = items.length > 1;
      prev.toggleAttribute('hidden', !multi);
      next.toggleAttribute('hidden', !multi);
      count.toggleAttribute('hidden', !multi);
      showItem();
      applyState();
      overlay.focus(); // 焦点入灯箱（a11y 基线；复用重开亦然）
    },
  };
}
