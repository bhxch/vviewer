// html.ts — html/htm 渲染器（Task 4）：沙箱双层防御预览。
// 第一层：DOMPurify WHOLE_DOCUMENT 净化（复用 markdown 的共享净化策略）；
// 第二层：净化后 DOM 的属性二次清洗（on* 全剥、src/href 白名单复核、href 的
// data:* 一律剥除——data: 仅限 src/srcset，与共享策略钩子同规则）——两层
// 独立生效，任一层单独失效仍安全。随后注入 CSP meta（净化之后注入，必然存活）
// 并经 <iframe sandbox srcdoc> 呈现。
// sandbox 裁决：只给 allow-same-origin、不给 allow-scripts——文档内脚本一律不
// 执行（opaque 可执行性），同源保持父页面可读 contentDocument（E2E 断言脚本
// 未执行用）；CSP default-src 'none' 为第三道纵深。
// 源码/渲染视图切换：默认渲染视图；源码视图复用 code.ts 的 renderCode（同一
// 高亮降级链）。样式统一由 apps/web/src/app.css 提供（单一来源，同 code.ts）。
// 超大输入（>20MB）：净化/DOM 遍历无分块能力，跳过沙箱管线降级为源码视图
// + 提示卡（renderDegradedCode；降级而非拒绝）。
import type { Renderer, RenderedInstance, RenderOptions, Detection, FileSource, SearchMatch, StreamCtx } from '@bhxch/vviewer-core';
import { ALLOWED_URI_REGEXP, currentExternalImagePolicy, sanitizeHtml, type ExternalImagePolicyConfig } from '@bhxch/vviewer-sanitize';
import { decodeText } from './decodeText';
import {
  MARKUP_MAX_BYTES,
  renderCode,
  renderDegradedCode,
  type RenderCodeHandle
} from './code';

// ---------- 切钮 / iframe title 注入缝（L1 族③，closure Task 11：稳定标识范式） ----------
//
// 形态照 render-text 降级卡 detail 的 mode 稳定标识先例（code/index.ts
// DegradedViewMode）：缝产出 **`'render' | 'source'` 稳定标识**、显示词由消费侧
// （app 注入的 getter）按 locale 派生——包内零 i18n 依赖，且显示串不进包内 API
// （非显示串禁入目录纪律：标识符稳定、显示串本地化）。包内英文缺省映射表供独立
// 消费方回落。iframe title（「{name} 渲染预览」）同面处理：模板 getter 单缝，
// {name} 骨架由包内插值。getter 为读取时刻求值纪律（hexUiTexts 同款）。

/** 视图切换钮稳定标识：'render' = 渲染视图 / 'source' = 源码视图（非显示文案）。 */
export type HtmlViewId = 'render' | 'source';

/** 包内英文缺省的切钮显示词（app 未注入本地化标签时的回落词）。 */
const HTML_VIEW_TOGGLE_LABEL_EN: Record<HtmlViewId, string> = {
  render: 'Render',
  source: 'Source'
};

let htmlViewToggleLabelImpl: (id: HtmlViewId) => string = (id) => HTML_VIEW_TOGGLE_LABEL_EN[id];

/** 当前生效的切钮显示词（标识 → 显示词映射由注入 getter 负责）。 */
export function htmlViewToggleLabel(id: HtmlViewId): string {
  return htmlViewToggleLabelImpl(id);
}

/** 注入切钮显示词 getter（传 null 恢复缺省英文映射）。 */
export function setHtmlViewToggleLabel(getter: ((id: HtmlViewId) => string) | null): void {
  htmlViewToggleLabelImpl = getter ?? ((id) => HTML_VIEW_TOGGLE_LABEL_EN[id]);
}

let htmlFrameTitleImpl: (name: string) => string = (name) => `${name} render preview`;

/** 当前生效的 iframe title（{name} = 文件名；骨架插值由注入 getter/缺省闭包完成）。 */
export function htmlFrameTitle(name: string): string {
  return htmlFrameTitleImpl(name);
}

/** 注入 iframe title getter（传 null 恢复缺省英文）。 */
export function setHtmlFrameTitle(getter: ((name: string) => string) | null): void {
  htmlFrameTitleImpl = getter ?? ((name) => `${name} render preview`);
}

/**
 * srcdoc 文档的 CSP 构造（spec D §6 落定 3 + 规划期实查 4：CSP 不联动则 auto/白名单
 * 在 html 沙箱被网络栈之前拦死，「体验一致」空转）：脚本面已被 sandbox 封死，CSP 管
 * 资源加载纵深（作者文档可含行内样式）。BUG-17 基线：img-src/media-src 不含
 * http: https:——外域图片/媒体在沙箱内被浏览器拦截且不发请求（外域 img 另经共享
 * 净化策略分流，双保险）。三档联动：auto 档 img-src 加 https: http:；白名单条目
 * 任意档逐条加 `https://<host>` 与 `http://<host>` 双协议（评审 M5：白名单命中与
 * 协议无关——sanitize 层 http:// 域名放行 src，CSP 只发 https 会在网络栈之前拦死
 * http 形态，与 auto 档 img-src 含 http: 口径不对称；通配条目另发 `https://<base>`
 * 与 `https://*.<base>` 双条——CSP `*.` 不覆盖 apex）；media-src 不动=AV/poster
 * 任何档位不放行（spec §6 落定 5）。
 */
function buildCspContent(policy: ExternalImagePolicyConfig): string {
  const imgSrc = ['data:', 'blob:'];
  if (policy.policy === 'auto') imgSrc.push('https:', 'http:');
  for (const e of policy.allowlist) {
    const entry = e.trim().toLowerCase();
    if (entry === '') continue;
    if (entry.startsWith('*.') || entry.startsWith('.')) {
      const base = entry.replace(/^[*.]+/, '');
      // CSP *.{base} 不含 apex——apex 与子域各一条；**双协议**（与精确条目分支同口径）：
      // 白名单命中与协议无关（sanitize 侧 isExternalImageAllowlisted 只取 hostname），
      // 通配条目只发 https 会让 http:// 的通配白名单域图片在网络栈之前被 CSP 拦死
      // （评审 important ⑤：两条分支口径不对称）
      if (base !== '') {
        imgSrc.push(`https://${base}`, `https://*.${base}`, `http://${base}`, `http://*.${base}`);
      }
    } else {
      imgSrc.push(`https://${entry}`, `http://${entry}`); // 双协议：白名单命中与协议无关
    }
  }
  return `default-src 'none'; img-src ${imgSrc.join(' ')}; media-src data: blob:; style-src 'unsafe-inline'; font-src data:`;
}

/** URI 属性白名单复核（与共享净化策略同一正则；不匹配即剥属性） */
function uriAllowed(value: string): boolean {
  return ALLOWED_URI_REGEXP.test(value);
}

/**
 * 不可信 HTML → 沙箱化 srcdoc 字符串：WHOLE_DOCUMENT 净化 → 属性二次清洗
 * （on* 全剥；src/href 白名单，href 的 data:* 一律剥）→ CSP meta 注入。
 * 纯字符串进出，便于单测。
 */
export function buildSandboxedSrcdoc(raw: string): string {
  // 档位一次取值同时喂 sanitizeHtml 显式传参与 CSP 联动（同渲染帧一致性，spec D
  // §6 落定 3：html/docx 直调点同步注入——直调不经 markdown 管线，档位不经
  // provider 兜底路径的组装点，显式传参保证与 CSP 同源取值）
  const policy = currentExternalImagePolicy();
  const clean = sanitizeHtml(raw, { wholeDocument: true, externalImage: policy });
  const doc = new DOMParser().parseFromString(clean, 'text/html');
  // 第二层防御：独立于 DOMPurify 复核（净化结果之上再走一遍规则）
  for (const el of Array.from(doc.querySelectorAll('*'))) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
      } else if (name === 'href' && /^\s*data:/i.test(attr.value)) {
        // data: 仅放行 src/srcset（共享策略钩子同规则）：href 上的 data:image
        // 过白名单正则，但导航至 SVG data URL 可执行其脚本，一律剥除
        el.removeAttribute(attr.name);
      } else if ((name === 'src' || name === 'href') && !uriAllowed(attr.value)) {
        el.removeAttribute(attr.name);
      }
    }
  }
  // BUG-17：被共享净化策略拦截的外域 img（无 src、带 data-vv-blocked-external +
  // title）以占位样式呈现——srcdoc 是独立文档，父页 app.css 不作用；CSP
  // style-src 'unsafe-inline' 允许行内样式。无 src 的 img 在上方二次清洗中
  // 天然跳过（无 src 属性可复核）。
  for (const img of Array.from(doc.querySelectorAll('img[data-vv-blocked-external]'))) {
    img.setAttribute(
      'style',
      'display:inline-block;min-width:96px;min-height:40px;border:1px dashed #b58900;border-radius:4px;background:rgba(181,137,0,.08)'
    );
  }
  const meta = doc.createElement('meta');
  meta.setAttribute('http-equiv', 'Content-Security-Policy');
  meta.setAttribute('content', buildCspContent(policy));
  (doc.head ?? doc.documentElement).prepend(meta);
  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
}

type HtmlView = 'rendered' | 'source';

export const htmlRenderer: Renderer = {
  id: 'html',
  // label 包内中文缺省（L1 族①登记）：app 侧经 rendererLabels.ts 目录键化派生显示
  // （zh 值逐字节等价，viewer.renderer.html），包独立消费保留本缺省；L2 门禁行级豁免
  // Task 15 落。
  // eslint-disable-next-line no-restricted-syntax -- L2 门禁豁免（族① label 缺省，登记见上）
  label: 'HTML 预览',
  extensions: ['html', 'htm'],
  async render(buffer: Uint8Array, target: HTMLElement, source: FileSource, det: Detection, _ctx?: StreamCtx, opts?: RenderOptions) {
    // 代码视图自动换行（settings.codeWordWrap）：源码视图/降级源码面与 code 渲染器同一
    // 设置——初值取第 6 参，运行期经实例 setWordWrap 切换（渲染视图下切换在下次挂源码时生效）
    let wrap = opts?.wordWrap === true;
    // 超大输入守卫：沙箱管线（净化/DOM 遍历/序列化）无分块能力，>20MB 会长时间
    // 阻塞主线程。降级为源码视图 + 提示卡（不建 toolbar，渲染视图本档不提供）。
    if (buffer.byteLength > MARKUP_MAX_BYTES) {
      target.classList.add('vv-html'); // 撑满宿主高度（同正常路径），降级内容纵向排布
      const code = renderDegradedCode(buffer, target, {
        name: source.name,
        mode: 'source', // 降级视图标签的稳定标识（显示文案由 app 侧目录派生）
        encoding: det.encoding,
        ext: det.ext,
        highlight: true,
        wordWrap: wrap
      });
      const instance: RenderedInstance & { toggleView(): void; setWordWrap(on: boolean): void } = {
        destroy() {
          code.destroy();
          target.replaceChildren();
          target.classList.remove('vv-html', 'vv-degraded');
        },
        toggleView() {
          // 降级视图无渲染视图可切：保持接口形状，操作为空
        },
        search: (query: string, opts?: { caseSensitive?: boolean }) => code.search(query, opts),
        gotoMatch: (index) => code.gotoMatch(index),
        setWordWrap: (on) => code.setWordWrap?.(on)
      };
      return instance;
    }

    let destroyed = false;
    let view: HtmlView = 'rendered';
    let codeInst: RenderCodeHandle | null = null;
    /** BUG-44：视图切换订阅（搜索面板重扫）；destroy 清空防迟滞回调 */
    const viewListeners = new Set<() => void>();

    const raw = decodeText(buffer, det.encoding);
    const srcdoc = buildSandboxedSrcdoc(raw);

    const toolbar = document.createElement('div');
    toolbar.className = 'vv-html-toolbar';
    const renderedBtn = document.createElement('button');
    renderedBtn.type = 'button';
    renderedBtn.className = 'vv-html-btn-rendered active';
    renderedBtn.textContent = htmlViewToggleLabel('render');
    const sourceBtn = document.createElement('button');
    sourceBtn.type = 'button';
    sourceBtn.className = 'vv-html-btn-source';
    sourceBtn.textContent = htmlViewToggleLabel('source');
    toolbar.append(renderedBtn, sourceBtn);
    const content = document.createElement('div');
    content.className = 'vv-html-content';
    target.classList.add('vv-html');
    target.replaceChildren(toolbar, content);

    function unmount(): void {
      codeInst?.destroy();
      codeInst = null;
      content.replaceChildren();
    }

    function mountRendered(): void {
      const frame = document.createElement('iframe');
      frame.className = 'vv-html-frame';
      // 裁决：allow-same-origin（父页面可读 contentDocument 做沙箱断言），无 allow-scripts
      // → 文档内脚本不执行；srcdoc 文档为不可信来源，另加 no-referrer
      frame.setAttribute('sandbox', 'allow-same-origin');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.setAttribute('srcdoc', srcdoc);
      frame.setAttribute('title', htmlFrameTitle(source.name));
      content.replaceChildren(frame);
    }

    function mountSource(): void {
      // 源码视图复用 code 渲染器：同一虚拟滚动与高亮降级链
      codeInst = renderCode(buffer, content, { encoding: det.encoding, highlight: true, ext: det.ext, wordWrap: wrap });
    }

    /** 渲染/源码切换（按钮与实例方法同通道） */
    function setView(next: HtmlView): void {
      if (destroyed || next === view) return;
      view = next;
      renderedBtn.classList.toggle('active', next === 'rendered');
      sourceBtn.classList.toggle('active', next === 'source');
      unmount();
      if (next === 'rendered') mountRendered();
      else mountSource();
      // BUG-44：搜索可达性随视图变化（渲染视图 search 恒空、源码视图重建 codeInst），
      // 重挂载不通知则搜索面板计数陈旧（源码 1/5 切渲染仍 1/5，Enter 空推进）——
      // 切换后通知订阅方（搜索面板）按当前视图重扫。
      for (const cb of viewListeners) cb();
    }

    renderedBtn.addEventListener('click', () => setView('rendered'));
    sourceBtn.addEventListener('click', () => setView('source'));
    mountRendered();

    const instance: Omit<RenderedInstance, 'search'> & {
      toggleView(): void;
      getEngine(): 'local';
      search(query: string, opts?: { caseSensitive?: boolean }): Promise<SearchMatch[]>;
      /** BUG-44：视图切换订阅（SearchPanel 重扫）；返回退订函数 */
      onViewChanged(cb: () => void): () => void;
      setWordWrap(on: boolean): void;
    } = {
      destroy() {
        destroyed = true;
        viewListeners.clear();
        unmount();
        target.replaceChildren();
        target.classList.remove('vv-html');
      },
      onViewChanged(cb: () => void): () => void {
        viewListeners.add(cb);
        return () => viewListeners.delete(cb);
      },
      toggleView() {
        setView(view === 'rendered' ? 'source' : 'rendered');
      },
      // 文件内搜索（Task 6）：源码视图复用 code 实现；渲染视图是沙箱 iframe
      // （allow-same-origin 但内容不可信），不做跨文档搜索，返回空结果。
      search(query, opts?) {
        return view === 'source' && codeInst ? codeInst.search(query, opts) : Promise.resolve([]);
      },
      gotoMatch(index) {
        if (view === 'source') codeInst?.gotoMatch(index);
      },
      // BUG-22：html 渲染恒本地（沙箱 srcdoc 不参与 compute 路由），渲染/源码两
      // 视图状态栏均显示「渲染: 本地」（ViewerPane 复用 markdown 引擎文案分支）
      getEngine: () => 'local',
      setWordWrap(on) {
        wrap = on;
        codeInst?.setWordWrap?.(on);
      }
    };
    return instance;
  }
};
