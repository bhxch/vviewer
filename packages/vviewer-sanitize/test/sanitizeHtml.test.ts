import { afterAll, afterEach, beforeAll, describe, it, expect } from 'vitest';
import DOMPurify from 'dompurify';
import {
  ALLOWED_URI_REGEXP,
  currentExternalImagePolicy,
  getExternalImagePolicyProvider,
  hostOf,
  isExternalImageAllowlisted,
  isExternalMediaSrc,
  sanitizeHtml,
  setBlockedExternalImageTitle,
  setExternalImagePolicyProvider,
  type ExternalImagePolicyConfig
} from '../src/sanitize';

// zh 镜像注入（L1 族③ closure Task 11）：本文件大量断言以 zh 目录值为锚（双端装配
// 恒注入 zh locale 渲染值——apps/web/src/lib/i18n/catalogs/zh-CN/sanitize.ts 的
// sanitize.blockedImageTitle 同源手工镜像，改目录须同步此处）。文件级注入一次，
// afterAll 解绑（缝本体四态单测见 blockedImageTitle.test.ts）。
beforeAll(() => {
  setBlockedExternalImageTitle((host) => `已拦截外部图片：${host}`);
});
afterAll(() => {
  setBlockedExternalImageTitle(null);
});

function docOf(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('sanitizeHtml——净化基础', () => {
  it('script 标签剥除', () => {
    const out = sanitizeHtml('<p>ok</p><script>alert(1)</script>');
    expect(out).toContain('<p>ok</p>');
    expect(out).not.toContain('script');
    expect(out).not.toContain('alert');
  });

  it('on* 事件属性剥除', () => {
    const out = sanitizeHtml('<img src="a.png" onerror="alert(1)">');
    expect(out).toContain('a.png');
    expect(out).not.toContain('onerror');
  });

  it('iframe/object/embed 危险标签剥除', () => {
    const out = sanitizeHtml('<iframe src="https://evil.example"></iframe><object></object><p>x</p>');
    expect(out).not.toContain('iframe');
    expect(out).not.toContain('object');
  });

  it('data-* 属性保留（mermaid/katex 管线钩子依赖）', () => {
    const out = sanitizeHtml('<div data-mermaid="graph TD">x</div>');
    expect(out).toContain('data-mermaid="graph TD"');
  });

  it('meta 标签显式禁用（防 DOMPurify 上游默认变化）', () => {
    const out = sanitizeHtml('<meta http-equiv="refresh" content="0;url=https://evil.example"><p>x</p>');
    expect(out).not.toContain('<meta');
    expect(out).not.toContain('evil.example');
  });

  it('接受 Document 输入，返回净化字符串', () => {
    const doc = docOf('<p>a</p><script>b</script>');
    const out = sanitizeHtml(doc);
    expect(typeof out).toBe('string');
    expect(out).toContain('a');
    expect(out).not.toContain('b');
  });

  it('wholeDocument：整文档净化保留 html/body 骨架，meta 仍被禁', () => {
    const raw =
      '<html><head><meta http-equiv="refresh" content="0;url=https://evil.example"></head><body><p>x</p></body></html>';
    const out = sanitizeHtml(raw, { wholeDocument: true });
    expect(out).toContain('<html');
    expect(out).toContain('<body>');
    expect(out).toContain('<p>x</p>');
    expect(out).not.toContain('<meta');
    expect(out).not.toContain('evil.example');
    // 默认（片段模式）下同一输入不保留文档骨架
    const fragment = sanitizeHtml(raw);
    expect(fragment).not.toContain('<html');
    expect(fragment).toContain('<p>x</p>');
  });
});

describe('ALLOWED_URI_REGEXP——URI 白名单正则直测', () => {
  it('放行：http/https/mailto、data:image、相对路径、片段、字母开头非 scheme 串', () => {
    for (const v of [
      'https://a.example/b',
      'http://a.example/b',
      'mailto:a@b.example',
      'data:image/png;base64,iVBOR',
      './notes/other.md',
      '#anchor',
      'photo.png',
    ]) {
      expect(ALLOWED_URI_REGEXP.test(v), v).toBe(true);
    }
  });

  it('拒绝：javascript:/vbscript:/data:text/html 匹配不到任何分支', () => {
    for (const v of [
      'javascript:alert(1)',
      'vbscript:msgbox(1)',
      'data:text/html;base64,PHNjcmlwdD4=',
    ]) {
      expect(ALLOWED_URI_REGEXP.test(v), v).toBe(false);
    }
  });
});

describe('isExternalMediaSrc / hostOf——外域判定与域提示', () => {
  it('isExternalMediaSrc：http(s) 与协议相对为外域，相对/data/blob 不算', () => {
    expect(isExternalMediaSrc('https://t.example/a.png')).toBe(true);
    expect(isExternalMediaSrc('http://t.example/a.png')).toBe(true);
    expect(isExternalMediaSrc('//t.example/a.png')).toBe(true);
    expect(isExternalMediaSrc('photo.png')).toBe(false);
    expect(isExternalMediaSrc('./a/b.png')).toBe(false);
    expect(isExternalMediaSrc('data:image/png;base64,iVBOR')).toBe(false);
    expect(isExternalMediaSrc('blob:https://vviewer.invalid/uuid')).toBe(false);
  });

  it('hostOf：取 host；解析失败回落原串', () => {
    expect(hostOf('https://tracker.example.com/track.png')).toBe('tracker.example.com');
    expect(hostOf('//evil.example/p.gif')).toBe('evil.example');
    // 特殊 scheme 空 host 的残串：URL 构造抛错 → 回落原串
    expect(hostOf('http://')).toBe('http://');
  });
});

describe('isExternalImageAllowlisted——域名白名单命中判定（spec D §3.1 纯函数）', () => {
  it('精确命中：host 逐字相等（端口不参与——src 带端口命中无端口条目）', () => {
    expect(isExternalImageAllowlisted('https://external.example.com/pic.png', ['external.example.com'])).toBe(true);
    expect(isExternalImageAllowlisted('https://external.example.com:8443/pic.png', ['external.example.com'])).toBe(true);
  });

  it('精确不碰子域：example.com 不匹配 sub.example.com', () => {
    expect(isExternalImageAllowlisted('https://sub.example.com/p.png', ['example.com'])).toBe(false);
  });

  it('.x.com 与 *.x.com 通配：命中 apex 与全部子域', () => {
    for (const entry of ['.example.com', '*.example.com']) {
      expect(isExternalImageAllowlisted('https://example.com/p.png', [entry]), entry).toBe(true);
      expect(isExternalImageAllowlisted('https://sub.example.com/p.png', [entry]), entry).toBe(true);
      expect(isExternalImageAllowlisted('https://deep.sub.example.com/p.png', [entry]), entry).toBe(true);
    }
    // 通配不外溢同后缀域：notexample.com 不命中
    expect(isExternalImageAllowlisted('https://notexample.com/p.png', ['.example.com'])).toBe(false);
  });

  it('大小写不敏感：src host 与条目两侧归一', () => {
    expect(isExternalImageAllowlisted('https://EXTERNAL.Example.COM/p.png', ['external.example.com'])).toBe(true);
    expect(isExternalImageAllowlisted('https://external.example.com/p.png', [' EXTERNAL.EXAMPLE.COM '])).toBe(true);
  });

  it('协议相对（//host/…）与 http 形态同口径命中', () => {
    expect(isExternalImageAllowlisted('//external.example.com/p.gif', ['external.example.com'])).toBe(true);
    expect(isExternalImageAllowlisted('http://external.example.com/p.gif', ['external.example.com'])).toBe(true);
  });

  it('空表 false；条目全空串 false', () => {
    expect(isExternalImageAllowlisted('https://external.example.com/p.png', [])).toBe(false);
    expect(isExternalImageAllowlisted('https://external.example.com/p.png', ['', '   '])).toBe(false);
  });

  it('非法 src false：URL 解析失败（特殊 scheme 空 host 残串）', () => {
    expect(isExternalImageAllowlisted('http://', ['example.com'])).toBe(false);
  });

  it('未命中任一条目 false', () => {
    expect(isExternalImageAllowlisted('https://tracker.example.net/p.png', ['external.example.com', '.other.org'])).toBe(false);
  });
});

describe('sanitizeHtml——URI 白名单与 data: 按属性收窄', () => {
  it('URI 白名单：http/https/mailto/相对路径/data:image 保留', () => {
    const out = sanitizeHtml(
      [
        '<a href="https://a.example/b">1</a>',
        '<a href="http://a.example/b">2</a>',
        '<a href="mailto:a@b.example">3</a>',
        '<a href="./notes/other.md">4</a>',
        '<a href="#anchor">5</a>',
        '<img src="data:image/png;base64,iVBOR">',
      ].join(''),
    );
    expect(out).toContain('href="https://a.example/b"');
    expect(out).toContain('href="http://a.example/b"');
    expect(out).toContain('href="mailto:a@b.example"');
    expect(out).toContain('href="./notes/other.md"');
    expect(out).toContain('href="#anchor"');
    expect(out).toContain('data:image/png;base64');
  });

  it('白名单外 URI 剥除：data:text/html、vbscript:', () => {
    const out = sanitizeHtml('<a href="data:text/html;base64,PHNjcmlwdD4=">x</a><a href="vbscript:msgbox(1)">y</a>');
    expect(out).toContain('x');
    expect(out).not.toContain('data:text/html');
    expect(out).not.toContain('vbscript:');
  });

  it('data: 仅放行 src/srcset：a[href] 上的 data:image 剥除（导航至 SVG data URL 可执行脚本）', () => {
    const out = sanitizeHtml('<a href="data:image/svg+xml,%3Csvg onload=alert(1)%3E">x</a><a href="#d">y</a>');
    expect(out).toContain('y');
    expect(out).not.toContain('data:image');
    expect(out).not.toContain('href="data:');
  });

  it('data: 仅放行 src/srcset：img 的 src/srcset data:image 保留（内嵌图片）', () => {
    const out = sanitizeHtml(
      '<img src="data:image/png;base64,iVBOR" srcset="data:image/png;base64,iVBOR 2x" alt="嵌入图">',
    );
    expect(out).toContain('src="data:image/png;base64,iVBOR"');
    expect(out).toContain('srcset="data:image/png;base64,iVBOR 2x"');
  });

  it('data: 仅放行 src/srcset：action/formaction 等其余 URI 属性一并剥除', () => {
    const out = sanitizeHtml(
      '<form action="data:image/svg+xml,x"><button formaction="data:image/svg+xml,y">go</button></form>',
    );
    expect(out).not.toContain('action=');
    expect(out).not.toContain('formaction=');
  });
});

describe('sanitizeHtml——外域图片拦截（BUG-17）', () => {
  it('img 的 http(s) src 移除并打 data-vv-blocked-external 标记，title 保留域名', () => {
    const out = sanitizeHtml(
      '<img src="https://tracker.example.com/track.png" alt="x"><img src="http://evil.example/p.gif">',
    );
    expect(out).not.toContain('src="https://tracker.example.com');
    expect(out).not.toContain('src="http://evil.example');
    expect(out).toContain('data-vv-blocked-external="1"');
    expect(out).toContain('已拦截外部图片：tracker.example.com');
    expect(out).toContain('已拦截外部图片：evil.example');
    expect(out).toContain('alt="x"'); // 其余属性不受影响
  });

  it('协议相对（//host/…）同样拦截', () => {
    const out = sanitizeHtml('<img src="//tracker.example.net/p.png">');
    expect(out).not.toContain('src="//');
    expect(out).toContain('data-vv-blocked-external="1"');
    expect(out).toContain('已拦截外部图片：tracker.example.net');
  });

  it('相对路径 / data:image 不拦截（markdown 相对图片解析与内嵌图不受损）', () => {
    const out = sanitizeHtml('<img src="photo.png"><img src="./a/b.jpg"><img src="data:image/png;base64,iVBOR">');
    expect(out).toContain('src="photo.png"');
    expect(out).toContain('src="./a/b.jpg"');
    expect(out).toContain('src="data:image/png;base64,iVBOR"');
    expect(out).not.toContain('data-vv-blocked-external');
  });

  it('srcset 外域候选同样拦截：有内域候选时保留其余、不置标记', () => {
    const out = sanitizeHtml('<img srcset="https://t.example/b.png 1x, /local-c.png 2x">');
    expect(out).not.toContain('t.example');
    expect(out).toContain('srcset="/local-c.png 2x"');
    expect(out).not.toContain('data-vv-blocked-external');
  });

  it('srcset 全部候选外域且无 src：移除 srcset 并置拦截标记', () => {
    const out = sanitizeHtml('<img srcset="https://t.example/b.png 1x, //t.example/c.png 2x">');
    expect(out).not.toContain('srcset=');
    expect(out).toContain('data-vv-blocked-external="1"');
    expect(out).toContain('已拦截外部图片：t.example');
  });

  it('链接 <a href> 外链不拦（用户主动导航，与图片的被动加载区分）', () => {
    const out = sanitizeHtml('<a href="https://external.example/x">外链</a>');
    expect(out).toContain('href="https://external.example/x"');
    expect(out).not.toContain('data-vv-blocked-external');
  });
});

describe('sanitizeHtml——spec D 三档（外链图片 blocked/manual/auto + 域名白名单）', () => {
  const EXT = 'https://external.example.com/pic.png';

  /** 断言辅具：净化串解析回 DOM 逐属性断言（BUG-17 describe 的串包含断言在
   * data-vv-external-src 原值面上可读性差，jsdom 直析更精确） */
  function elOf(html: string, selector = 'img'): Element {
    const div = document.createElement('div');
    div.innerHTML = html;
    return div.querySelector(selector)!;
  }

  afterEach(() => {
    setExternalImagePolicyProvider(null); // 模块缝状态隔离：不泄漏到其他 describe
  });

  it('①manual：外域 src 迁 data-vv-external-src 原值（DOM 无 src=不发请求，BUG-17 防线真实维持）+拦截标记+title 域名', () => {
    const out = sanitizeHtml(`<img src="${EXT}" alt="x">`, { externalImage: { policy: 'manual', allowlist: [] } });
    const img = elOf(out);
    expect(img.hasAttribute('src')).toBe(false); // not.toHaveAttribute('src') 断言基准（Review Focus 1）
    expect(img.getAttribute('data-vv-external-src')).toBe(EXT); // 原值（未 trim）
    expect(img.getAttribute('data-vv-blocked-external')).toBe('1');
    expect(img.getAttribute('title')).toBe('已拦截外部图片：external.example.com');
    expect(img.getAttribute('alt')).toBe('x');
  });

  it('②manual srcset 外域候选：整串迁移 data-vv-external-srcset + srcset 移除', () => {
    const srcset = `${EXT} 1x, /local-c.png 2x`;
    const out = sanitizeHtml(`<img srcset="${srcset}">`, { externalImage: { policy: 'manual', allowlist: [] } });
    const img = elOf(out);
    expect(img.hasAttribute('srcset')).toBe(false);
    expect(img.getAttribute('data-vv-external-srcset')).toBe(srcset); // 整串（含相对候选一并延迟，Errata ⑧）
    expect(img.getAttribute('data-vv-blocked-external')).toBe('1'); // 无可用加载源（src 缺失）补标记
  });

  it('②manual srcset 候选全部放行（相对/白名单）：srcset 原样保留零迁移', () => {
    const out = sanitizeHtml(
      `<img srcset="local.png 1x, https://allowlisted.example.com/a.png 2x">`,
      { externalImage: { policy: 'manual', allowlist: ['allowlisted.example.com'] } },
    );
    const img = elOf(out);
    expect(img.getAttribute('srcset')).toBe('local.png 1x, https://allowlisted.example.com/a.png 2x');
    expect(img.hasAttribute('data-vv-external-srcset')).toBe(false);
    expect(img.hasAttribute('data-vv-blocked-external')).toBe(false);
  });

  it('③auto：src/srcset 原样零标记零 data 属性', () => {
    const out = sanitizeHtml(
      `<img src="${EXT}" srcset="${EXT} 1x, local.png 2x" alt="x">`,
      { externalImage: { policy: 'auto', allowlist: [] } },
    );
    const img = elOf(out);
    expect(img.getAttribute('src')).toBe(EXT);
    expect(img.getAttribute('srcset')).toBe(`${EXT} 1x, local.png 2x`);
    expect(img.hasAttribute('data-vv-external-src')).toBe(false);
    expect(img.hasAttribute('data-vv-blocked-external')).toBe(false);
    expect(img.hasAttribute('title')).toBe(false);
  });

  it('④blocked 显式传入 = 现行：剥除+标记+无 data-vv-external-src', () => {
    const out = sanitizeHtml(`<img src="${EXT}" alt="x">`, { externalImage: { policy: 'blocked', allowlist: [] } });
    expect(out).not.toContain(EXT);
    expect(out).toContain('data-vv-blocked-external="1"');
    expect(out).toContain('已拦截外部图片：external.example.com');
    expect(out).not.toContain('data-vv-external-src');
    const img = elOf(out);
    expect(img.hasAttribute('src')).toBe(false);
  });

  it('⑤白名单优先于档位：blocked 档命中 src 保留（精确与子域通配各一例）', () => {
    const exact = sanitizeHtml(`<img src="${EXT}">`, {
      externalImage: { policy: 'blocked', allowlist: ['external.example.com'] },
    });
    expect(elOf(exact).getAttribute('src')).toBe(EXT);
    expect(exact).not.toContain('data-vv-blocked-external');
    const sub = sanitizeHtml('<img src="https://cdn.external.example.com/p.png">', {
      externalImage: { policy: 'blocked', allowlist: ['.external.example.com'] },
    });
    expect(elOf(sub).getAttribute('src')).toBe('https://cdn.external.example.com/p.png');
    expect(sub).not.toContain('data-vv-blocked-external');
  });

  it('⑤白名单对 srcset 候选同样生效：blocked 档命中候选保留、未命中候选照剥', () => {
    const out = sanitizeHtml(`<img srcset="${EXT} 1x, https://other.example.net/b.png 2x, local.png">`, {
      externalImage: { policy: 'blocked', allowlist: ['external.example.com'] },
    });
    const img = elOf(out);
    expect(img.getAttribute('srcset')).toBe(`${EXT} 1x, local.png`); // 命中候选+相对候选保留、未命中剥除
    // 过滤后仍有可用加载源（kept 非空）→ 不置标记（现行 BUG-17 语义：全部候选
    // 被剥且无 src 才补标记，既有锚「有内域候选时保留其余、不置标记」同口径）
    expect(out).not.toContain('data-vv-blocked-external');
    // 对照：全部候选未放行外域 → 移除 srcset + 补标记（现行语义不因白名单存在而变）
    const allBlocked = sanitizeHtml('<img srcset="https://x.example.net/a.png 1x, https://y.example.net/b.png 2x">', {
      externalImage: { policy: 'blocked', allowlist: ['external.example.com'] },
    });
    expect(elOf(allBlocked).hasAttribute('srcset')).toBe(false);
    expect(allBlocked).toContain('data-vv-blocked-external="1"');
  });

  it('⑥白名单未命中 manual 照迁', () => {
    const out = sanitizeHtml(`<img src="${EXT}">`, {
      externalImage: { policy: 'manual', allowlist: ['other.example.net'] },
    });
    const img = elOf(out);
    expect(img.hasAttribute('src')).toBe(false);
    expect(img.getAttribute('data-vv-external-src')).toBe(EXT);
  });

  it('⑥组合面：src 白名单命中保留 + srcset 含未放行候选——manual src 可用时 srcset 走过滤（评审 M4：无死数据）且不打拦截标记', () => {
    // manual：src 命中保留（img 可加载）→ srcset 与 blocked 同口径逐候选过滤——
    // 不整串迁移（迁移会留 data-vv-external-srcset 死数据且候选无承接面）
    const manual = sanitizeHtml(
      `<img src="${EXT}" srcset="https://evil.example.net/b.png 1x, https://external.example.com/c.png 2x">`,
      { externalImage: { policy: 'manual', allowlist: ['external.example.com'] } },
    );
    const manualImg = elOf(manual);
    expect(manualImg.getAttribute('src')).toBe(EXT);
    expect(manualImg.getAttribute('srcset')).toBe('https://external.example.com/c.png 2x'); // 命中候选保留
    expect(manualImg.hasAttribute('data-vv-external-srcset')).toBe(false); // 无死数据
    expect(manualImg.hasAttribute('data-vv-blocked-external')).toBe(false);
    expect(manualImg.hasAttribute('title')).toBe(false);
    // blocked：src 命中保留、srcset 全部未放行剥除——同口径不打标记
    const blocked = sanitizeHtml(
      `<img src="${EXT}" srcset="https://evil.example.net/b.png 1x, https://evil2.example.net/c.png 2x">`,
      { externalImage: { policy: 'blocked', allowlist: ['external.example.com'] } },
    );
    const blockedImg = elOf(blocked);
    expect(blockedImg.getAttribute('src')).toBe(EXT);
    expect(blockedImg.hasAttribute('srcset')).toBe(false);
    expect(blockedImg.hasAttribute('data-vv-blocked-external')).toBe(false);
    // 对照：src 待确认（占位场景）时 srcset 整串迁移语义维持（Errata ⑧ 口径）
    const migrated = sanitizeHtml(
      `<img srcset="${EXT} 1x, /local.png 2x">`,
      { externalImage: { policy: 'manual', allowlist: [] } },
    );
    expect(elOf(migrated).hasAttribute('data-vv-external-srcset')).toBe(true);
    // 对照：src 未命中已迁/已剥（无可用加载源）时补标记语义维持
    const stillMarked = sanitizeHtml(
      '<img srcset="https://evil.example.net/b.png 1x">',
      { externalImage: { policy: 'manual', allowlist: ['external.example.com'] } },
    );
    expect(elOf(stillMarked).getAttribute('data-vv-blocked-external')).toBe('1');
  });

  it('⑦缺省（无 opts 无 provider）= blocked 现行逐字节（既有输出串全等断言）', () => {
    const dirty = '<img src="https://tracker.example.com/track.png" alt="x"><img src="photo.png">';
    expect(sanitizeHtml(dirty)).toBe(
      sanitizeHtml(dirty, { externalImage: { policy: 'blocked', allowlist: [] } }),
    );
    // 与现行基线逐字节：剥除+标记+title，无 manual 迁移面
    expect(sanitizeHtml(dirty)).toBe(
      '<img alt="x" data-vv-blocked-external="1" title="已拦截外部图片：tracker.example.com"><img src="photo.png">',
    );
  });

  it('⑧五类等价向量在 manual/auto/白名单下仍剥除（白名单作用面=img 与 srcset，spec §6 落定 5）', () => {
    for (const cfg of [
      { policy: 'manual', allowlist: [] },
      { policy: 'auto', allowlist: [] },
      { policy: 'auto', allowlist: ['evil.example.com'] },
    ] as const) {
      const html = sanitizeHtml(
        '<video controls poster="https://evil.example.com/p.jpg" src="local.mp4"></video>' +
          '<svg><image href="https://evil.example.com/s.png"></image></svg>' +
          '<div style="background:url(https://evil.example.com/bg.png)">x</div>' +
          '<table background="https://evil.example.com/tbg.png"><tr><td>a</td></tr></table>' +
          '<input type="image" src="https://evil.example.com/i.png">',
        { externalImage: cfg },
      );
      expect(html, `policy=${cfg.policy} allowlist=${cfg.allowlist.join()}`).not.toContain('poster=');
      expect(html, `policy=${cfg.policy}`).not.toContain('evil.example.com/s.png');
      expect(html, `policy=${cfg.policy}`).not.toContain('evil.example.com/bg.png');
      expect(html, `policy=${cfg.policy}`).not.toContain('evil.example.com/tbg.png');
      expect(html, `policy=${cfg.policy}`).not.toContain('evil.example.com/i.png');
      expect(html, `policy=${cfg.policy}`).toContain('data-vv-blocked-external="1"');
    }
  });

  it('⑨AV preload=none 在 auto 档维持（MD-13 防线任何档位不变，spec §6 落定 5）', () => {
    const html = sanitizeHtml(
      '<video controls autoplay src="https://evil.example.com/clip.mp4"></video>',
      { externalImage: { policy: 'auto', allowlist: ['evil.example.com'] } },
    );
    const video = elOf(html, 'video');
    expect(video.getAttribute('src')).toBe('https://evil.example.com/clip.mp4'); // 点播放才请求语义保留
    expect(video.getAttribute('preload')).toBe('none');
    expect(video.hasAttribute('autoplay')).toBe(false);
  });

  it('provider 缝：注入后缺省 opts 调用吃档位；null 解绑回 blocked；显式 opts 优先于 provider', () => {
    setExternalImagePolicyProvider(() => ({ policy: 'auto', allowlist: [] }));
    const autoOut = sanitizeHtml(`<img src="${EXT}">`); // 无 opts——provider 现读
    expect(elOf(autoOut).getAttribute('src')).toBe(EXT);
    expect(autoOut).not.toContain('data-vv-blocked-external');
    const explicit = sanitizeHtml(`<img src="${EXT}">`, { externalImage: { policy: 'blocked', allowlist: [] } });
    expect(elOf(explicit).hasAttribute('src')).toBe(false); // 显式 opts 覆盖 provider（逐调用优先）
    setExternalImagePolicyProvider(null);
    const backToBlocked = sanitizeHtml(`<img src="${EXT}">`);
    expect(elOf(backToBlocked).hasAttribute('src')).toBe(false); // 解绑回缺省 blocked
    expect(backToBlocked).not.toContain('data-vv-external-src');
  });

  it('provider 缝 getter 与 currentExternalImagePolicy 缺省形态', () => {
    expect(getExternalImagePolicyProvider()).toBeNull();
    expect(currentExternalImagePolicy()).toEqual({ policy: 'blocked', allowlist: [] });
    const cfg: ExternalImagePolicyConfig = { policy: 'manual', allowlist: ['a.example'] };
    setExternalImagePolicyProvider(() => cfg);
    expect(getExternalImagePolicyProvider()).not.toBeNull();
    expect(currentExternalImagePolicy()).toEqual(cfg);
    setExternalImagePolicyProvider(null);
    expect(currentExternalImagePolicy()).toEqual({ policy: 'blocked', allowlist: [] });
  });
});

describe('sanitizeHtml——外域媒体自动加载防线（BUG-17/MD-13 延伸）', () => {
  it('裸 HTML video/audio：外域 src 保留但强制 preload=none 并去 autoplay', () => {
    const html = sanitizeHtml(
      '<video controls autoplay src="https://evil.example.com/clip.mp4"></video>' +
        '<audio controls src="https://evil.example.com/a.mp3"></audio>',
    );
    const div = document.createElement('div');
    div.innerHTML = html;
    const video = div.querySelector('video')!;
    expect(video.getAttribute('src')).toBe('https://evil.example.com/clip.mp4');
    expect(video.getAttribute('preload')).toBe('none');
    expect(video.hasAttribute('autoplay')).toBe(false);
    expect(div.querySelector('audio')!.getAttribute('preload')).toBe('none');
  });

  it('内部相对 src 的 video 不受影响（preload 不被强改）', () => {
    const html = sanitizeHtml('<video controls src="sample.mp4"></video>');
    const div = document.createElement('div');
    div.innerHTML = html;
    const video = div.querySelector('video')!;
    expect(video.getAttribute('src')).toBe('sample.mp4');
    expect(video.hasAttribute('preload')).toBe(false);
  });

  it('source 外域候选剥除 src；内部候选保留', () => {
    const html = sanitizeHtml(
      '<video controls><source src="https://evil.example.com/a.mp4"><source src="local.mp4"></video>',
    );
    const div = document.createElement('div');
    div.innerHTML = html;
    const sources = Array.from(div.querySelectorAll('source'));
    expect(sources).toHaveLength(2);
    expect(sources[0]!.getAttribute('src')).toBeNull();
    expect(sources[1]!.getAttribute('src')).toBe('local.mp4');
  });

  it('picture 内 source 的外域 srcset 候选剥除；内部候选保留（评审 minor：三档均放行 → manual 档防线在 picture 形态下失效）', () => {
    const html = sanitizeHtml(
      '<picture><source srcset="https://evil.example.com/x.png 2x"><source srcset="local.png 2x"></picture>',
    );
    const div = document.createElement('div');
    div.innerHTML = html;
    const sources = Array.from(div.querySelectorAll('source'));
    expect(sources).toHaveLength(2);
    expect(sources[0]!.getAttribute('srcset')).toBeNull();
    expect(sources[1]!.getAttribute('srcset')).toBe('local.png 2x');
  });

  it('track 的外域 src 剥除并打标记（字幕轨随媒体元素自动请求——评审 minor：此前无分支，三档均放行）', () => {
    const html = sanitizeHtml(
      '<video controls><track src="https://evil.example.com/t.vtt" kind="captions"></video>',
    );
    const div = document.createElement('div');
    div.innerHTML = html;
    const track = div.querySelector('track')!;
    expect(track.getAttribute('src')).toBeNull();
    expect(track.getAttribute('data-vv-blocked-external')).toBe('1');
  });

  it('track 的内域 src 保留（不误伤本地字幕轨）', () => {
    const html = sanitizeHtml('<video controls><track src="local.vtt" kind="captions"></video>');
    const div = document.createElement('div');
    div.innerHTML = html;
    expect(div.querySelector('track')!.getAttribute('src')).toBe('local.vtt');
  });
});

describe('sanitizeHtml——五类等价加载向量外域拦截（BUG-40）', () => {
  it('① video/audio 的外域 poster 移除并打标记（poster 随渲染即拉取，preload 拦不住）', () => {
    const html = sanitizeHtml(
      '<video controls poster="https://evil.example.com/p.jpg" src="local.mp4"></video>' +
        '<audio controls poster="//evil.example.net/a.jpg"></audio>',
    );
    expect(html).not.toContain('poster='); // 两形态全剥（http 绝对 + 协议相对）
    expect(html).not.toContain('evil.example.com/p.jpg');
    expect(html).not.toContain('evil.example.net/a.jpg');
    expect(html).toContain('data-vv-blocked-external="1"');
    expect(html).toContain('已拦截外部图片：evil.example.com');
    expect(html).toContain('src="local.mp4"'); // src 语义不受影响（点播放才请求）
  });

  it('① 内域/相对 poster 保留（data: poster 由 data: 收窄分支剥除）', () => {
    const html = sanitizeHtml(
      '<video controls poster="local.jpg" src="local.mp4"></video>' +
        '<video controls poster="data:image/png;base64,iVBOR"></video>',
    );
    expect(html).toContain('poster="local.jpg"');
    expect(html).not.toContain('poster="data:');
    expect(html).not.toContain('data-vv-blocked-external');
  });

  it('② SVG image 的 href/xlink:href 外域移除并打标记，内域保留', () => {
    const html = sanitizeHtml(
      '<svg><image href="https://evil.example.com/s.png"></image>' +
        '<image xlink:href="https://evil.example.net/t.png"></image>' +
        '<image href="local.png"></image></svg>',
    );
    expect(html).not.toContain('evil.example.com/s.png');
    expect(html).not.toContain('evil.example.net/t.png');
    expect(html).toContain('href="local.png"');
    expect(html).toContain('data-vv-blocked-external="1"');
    expect(html).toContain('已拦截外部图片：evil.example.com');
  });

  it('③ 行内 style 外域 url() 剥声明：其余声明保留，全部外域时整属性移除', () => {
    const html = sanitizeHtml(
      '<div style="color:red;background:url(https://evil.example.com/bg.png)">x</div>' +
        '<div style="background:url(//evil.example.net/bg.png)">y</div>' +
        '<div style="background:url(https://evil.example.com/only.png)">z</div>',
    );
    expect(html).toContain('style="color:red"'); // 外域声明剥除、其余保留
    expect(html).not.toContain('evil.example.com/bg.png');
    expect(html).not.toContain('evil.example.net/bg.png');
    expect(html).not.toContain('style="background:'); // 仅外域声明 → 整属性移除
    expect(html).toContain('data-vv-blocked-external="1"');
    expect(html).toContain('已拦截外部图片：evil.example.com');
  });

  it('③ 行内 style 相对/data url 与无 url 声明不受损（image-set 字符串 URL 同拦）', () => {
    const html = sanitizeHtml(
      '<div style="color: crimson;background:url(./a.png);list-style-image:url(data:image/png;base64,iVBOR)">x</div>' +
        '<div style="background:image-set(&quot;https://evil.example.com/i.png&quot; 1x)">y</div>',
    );
    expect(html).toContain('color: crimson');
    expect(html).toContain('url(./a.png)');
    expect(html).toContain('data:image/png;base64');
    expect(html).not.toContain('image-set'); // 外域 image-set 声明整体剥除
    expect(html).not.toContain('evil.example.com/i.png');
    expect(html).toContain('data-vv-blocked-external="1"');
  });

  it('④ table background 属性外域移除并打标记，内域保留', () => {
    const html = sanitizeHtml(
      '<table background="https://evil.example.com/tbg.png"><tr><td>a</td></tr></table>' +
        '<table background="tbg-local.png"><tr><td>b</td></tr></table>',
    );
    expect(html).not.toContain('evil.example.com/tbg.png');
    expect(html).toContain('background="tbg-local.png"');
    expect(html).toContain('data-vv-blocked-external="1"');
    expect(html).toContain('已拦截外部图片：evil.example.com');
  });

  it('⑤ input type=image 的外域 src 移除并打标记，checkbox 等其余 input 不受影响', () => {
    const html = sanitizeHtml(
      '<input type="image" src="https://evil.example.com/i.png" alt="x">' +
        '<input type="checkbox" checked><input type="text">',
    );
    expect(html).not.toContain('evil.example.com/i.png');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('data-vv-blocked-external="1"');
    expect(html).toContain('已拦截外部图片：evil.example.com');
  });
});

describe('sanitizeHtml——服务端图表 style 上下文豁免（默认契约）', () => {
  const SRV = '<div data-vv-diagram="server" data-diagram-lang="dot" data-diagram-src="digraph{a}">';

  it('服务端图表容器内的 style 存活（引擎线条样式不丢）', () => {
    const out = sanitizeHtml(`${SRV}<svg><style>.e{fill:none;stroke:red}</style><path d="M0 0"/></svg></div>`);
    expect(out).toContain('<style>');
    expect(out).toContain('.e{fill:none;stroke:red}');
  });

  it('豁免 style 命中危险 token 整节点丢弃（url(/@import/expression(——凡命中即敌意，降级不保留）', () => {
    const out = sanitizeHtml(
      `${SRV}<style>.a{background:url(https://evil.example/b.png)}@import "x.css";p{width:expression(alert(1))}</style></div>`,
    );
    expect(out).not.toContain('<style');
    expect(out).not.toContain('evil.example');
    expect(out).not.toContain('expression(');
  });

  it('对抗性：CSS hex/字面转义伪装的 url( 归一化后整节点丢弃', () => {
    // 浏览器 CSS tokenizer 先解码转义再语义化：\75 rl( 与 u\72 l( 均按 url( 生效，
    // 字面串匹配会漏——归一化副本（hex 转义含尾随空白消费 + 字面转义）上匹配
    const hexed = sanitizeHtml(`${SRV}<style>\\75 rl(https://evil.example/x.png)</style></div>`);
    expect(hexed).not.toContain('<style');
    expect(hexed).not.toContain('evil.example');
    const literal = sanitizeHtml(`${SRV}<style>u\\72 l(https://evil.example/x.png)</style></div>`);
    expect(literal).not.toContain('<style');
  });

  it('合法引擎 CSS 不误杀（layout-rs 真实 token：font-family/stroke/fill 原样保留）', () => {
    const out = sanitizeHtml(
      `${SRV}<svg><style>.a14 { font-size: 14px; font-family: Times, serif; }</style><ellipse/></svg></div>`,
    );
    expect(out).toContain('<style>');
    expect(out).toContain('.a14 { font-size: 14px; font-family: Times, serif; }');
  });

  /** svgbob 0.7.6 直出 style 片段（`svgbob::to_svg("+---+\n|a|")` 逐字提取）：描边 + 箭头 marker 规则 */
  const SVGBOB_STYLE_076 = `.svgbob line, .svgbob path, .svgbob circle, .svgbob rect, .svgbob polygon {
  stroke: black;
  stroke-width: 2;
  stroke-opacity: 1;
  fill-opacity: 1;
  stroke-linecap: round;
  stroke-linejoin: miter;
}

.svgbob text {
  white-space: pre;
  fill: black;
  font-family: Iosevka Fixed, monospace;
  font-size: 14px;
}

.svgbob .end_marked_arrow {
  marker-end: url(#arrow);
}

.svgbob .start_marked_arrow {
  marker-start: url(#arrow);
}`;

  it('真实引擎 fixture：svgbob 0.7.6 style（含 url(#arrow) 片段引用）存活——整杀即线条消失', () => {
    const out = sanitizeHtml(`${SRV}<svg><style>${SVGBOB_STYLE_076}</style><line class="solid"/></svg></div>`);
    expect(out).toContain('<style>');
    expect(out).toContain('stroke: black');
    expect(out).toContain('marker-end: url(#arrow)');
    expect(out).toContain('marker-start: url(#arrow)');
  });

  it('普通位置（容器外）的 style 仍被剥除（BUG-40 防线不松动）', () => {
    const out = sanitizeHtml('<style>.titlebar{display:none}</style><p>x</p>');
    expect(out).not.toContain('<style');
    expect(out).not.toContain('titlebar');
  });

  it('容器外的 svg style 同样剥除（豁免仅限容器上下文）', () => {
    const out = sanitizeHtml('<svg><style>.g{display:none}</style><path/></svg>');
    expect(out).not.toContain('<style');
    expect(out).not.toContain('.g');
  });
});

describe('sanitizeHtml——serverDiagram 契约选项（拆包提取：默认字面量与原硬编码一致）', () => {
  // 非契约容器：默认调用下 style 不豁免；自定义契约后获豁免
  const NO_CONTRACT = '<div data-diagram="kroki"><svg><style>.e{fill:none}</style></svg></div>';

  it('默认调用：非契约容器内的 style 不豁免（字面量收口为默认值，行为与迁移前一致）', () => {
    const out = sanitizeHtml(NO_CONTRACT);
    expect(out).not.toContain('<style');
    expect(out).not.toContain('fill:none');
    expect(out).toContain('<svg'); // 图元不受影响
  });

  it('自定义契约：attr/value 均可配，容器内 style 获豁免', () => {
    const out = sanitizeHtml(NO_CONTRACT, { serverDiagram: { attr: 'data-diagram', value: 'kroki' } });
    expect(out).toContain('<style>');
    expect(out).toContain('fill:none');
  });

  it('仅覆盖 value：attr 回落默认 data-vv-diagram', () => {
    const out = sanitizeHtml('<div data-vv-diagram="trusted"><svg><style>.e{fill:none}</style></svg></div>', {
      serverDiagram: { value: 'trusted' },
    });
    expect(out).toContain('<style>');
  });

  it('契约按调用替换：自定义后默认 data-vv-diagram="server" 容器不再豁免', () => {
    const out = sanitizeHtml(
      '<div data-vv-diagram="server"><svg><style>.e{fill:none}</style></svg></div>',
      { serverDiagram: { attr: 'data-diagram', value: 'kroki' } },
    );
    expect(out).not.toContain('<style');
    expect(out).toContain('<svg');
  });

  it('契约不落共享 config：连续两次不同选项调用互不串扰（逐调用 config 语义）', () => {
    const srv = '<div data-vv-diagram="server"><svg><style>.e{fill:none}</style></svg></div>';
    const custom = sanitizeHtml(srv, { serverDiagram: { attr: 'data-diagram', value: 'kroki' } });
    expect(custom).not.toContain('<style'); // 自定义契约下默认容器不豁免
    const back = sanitizeHtml(srv); // 随后的默认调用必须恢复默认契约
    expect(back).toContain('<style>');
    expect(back).toContain('fill:none');
  });
});

describe('sanitizeHtml——钩子作用域隔离（第三方 DOMPurify 调用方不受误伤）', () => {
  // 根因（2026-11-10 markpad 语料取证实锤）：mermaid 12 strict 渲染出口会在 DOMPurify
  // 模块单例上清洗自己的 SVG 产物（pnpm 解析使 mermaid 与本包共享同一 dompurify
  // 实例）。本包钩子是 sanitizeHtml 的策略语义——style 上下文二分误剥 mermaid 样式
  // 块（flowchart/gantt 黑块、sequence 线消失）；属性级 data:/外域收窄同理不应对
  // 他方产物生效。修复=钩子按 config 哨兵作用域化：仅本包 sanitize 发起的调用执行，
  // 外来调用方（无哨兵）钩子直接返回。mermaid 保持 strict 安全级不降级。
  it('先走一次本包 sanitizeHtml 触发钩子注册：普通位置 style 仍被剥（防线自证）', () => {
    const out = sanitizeHtml('<p>x</p><style>.a{color:red}</style>');
    expect(out).not.toContain('<style');
  });

  it('第三方调用方（无哨兵）的 svg <style> 不被本包钩子剥除（mermaid 出口 sanitize 形态）', () => {
    const dirty = '<svg id="md-mermaid-1"><style>#md-mermaid-1{fill:#333}</style><rect/></svg>';
    const doc = docOf(dirty);
    const out = DOMPurify.sanitize(doc.querySelector('svg')!.outerHTML);
    expect(out).toContain('<style');
    expect(out).toContain('fill:#333');
  });

  it('第三方调用方的 img 外域 src 不被本包钩子打拦截标记（属性钩子同样作用域化）', () => {
    const doc = docOf('<svg><image href="https://external.example/a.png"/></svg>');
    const out = DOMPurify.sanitize(doc.body.innerHTML);
    expect(out).not.toContain('data-vv-blocked-external');
    expect(out).toContain('external.example');
  });

  it('本包 sanitizeHtml 的行为在作用域化后零变化（哨兵恒在：容器内 style 豁免仍生效）', () => {
    const srv = '<div data-vv-diagram="server"><svg><style>.e{fill:none}</style></svg></div>';
    expect(sanitizeHtml(srv)).toContain('<style>');
    expect(sanitizeHtml('<p>x</p><style>.a{color:red}</style>')).not.toContain('<style');
  });
});
