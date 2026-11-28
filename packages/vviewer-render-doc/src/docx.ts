// docx.ts — Word 渲染器（M4 Task 5）。mammoth 动态 import（重依赖不进主包）：
// convertToHtml 输入按运行时形态选择——Node（vitest/SSR 侧测试）用 Buffer，
// 浏览器构建（package.json browser 字段换用 browser/unzip.js）用 arrayBuffer。
// 输出 HTML 必经 sanitizeHtml（@bhxch/vviewer-sanitize 唯一净化出口，依赖方向
// render-doc → sanitize，SDD 裁决）。mammoth 图片默认内联为
// data:image/* base64，净化白名单已放行 img src 的 data:image。
// OOXML 预检语义见 ooxml.ts：render 侧 ZIP 签名早失败，sniff 永不改派。
// .docx 的内置默认是 file-viewer 桥接的版式还原渲染器（foreign-word，docx-preview
// 系，保留分页/字体/表格版式）；本渲染器转语义 HTML（丢版式、纯本地离线），以
// altExtensions 作为候选——设置「打开方式」或单标签「打开方式」可改用。
import type { Detection, FileSource, RenderedInstance, Renderer } from '@bhxch/vviewer-core';
import { currentExternalImagePolicy, sanitizeHtml } from '@bhxch/vviewer-sanitize';
import { assertZipSignature, sniffOoxml } from './ooxml';

type MammothModule = typeof import('mammoth');
type MammothInput = Parameters<MammothModule['convertToHtml']>[0];

/** Node Buffer 最小结构类型（避免引入 @types/node；浏览器构建无 Buffer 走 arrayBuffer 分支） */
interface NodeBufferLike {
  from(input: Uint8Array): unknown;
}

function toMammothInput(u8: Uint8Array): MammothInput {
  const nodeBuffer = (globalThis as { Buffer?: NodeBufferLike }).Buffer;
  if (nodeBuffer) return { buffer: nodeBuffer.from(u8) } as MammothInput;
  return {
    arrayBuffer: u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer
  };
}

export const docxRenderer: Renderer = {
  id: 'docx',
  // label 包内中文缺省（L1 族①登记）：app 侧经 rendererLabels.ts 目录键化派生显示
  // （zh 值逐字节等价，viewer.renderer.docx），包独立消费保留本缺省；L2 门禁行级豁免
  // Task 15 落。
  // eslint-disable-next-line no-restricted-syntax -- L2 门禁豁免（族① label 缺省，登记见上）
  label: 'Word 文档（简化视图）',
  extensions: [],
  altExtensions: ['docx'],
  sniff: sniffOoxml,
  async render(buffer: Uint8Array, target: HTMLElement, _source: FileSource, _det: Detection) {
    assertZipSignature(buffer, 'doc.docx-not-ooxml');
    const mod = await import('mammoth');
    const mammoth = ((mod as { default?: MammothModule }).default ?? mod) as MammothModule;
    const result = await mammoth.convertToHtml(toMammothInput(buffer));

    const root = document.createElement('div');
    root.className = 'vv-docx';
    const content = document.createElement('div');
    content.className = 'vv-docx-content';
    // spec D §6 落定 3：docx 直调 sanitizeHtml 同样消费外链图片档位（不经 markdown
    // 管线，currentExternalImagePolicy() 现读——provider 未装配缺省 blocked=现行）。
    // manual 档 img src 迁 data 属性后呈无 src img（Errata ③：占位按钮仅 markdown 面，
    // docx 面知情差异）。
    content.innerHTML = sanitizeHtml(result.value, { externalImage: currentExternalImagePolicy() });
    root.append(content);
    target.replaceChildren(root);

    const instance: RenderedInstance = {
      destroy() {
        root.remove();
      }
    };
    return instance;
  }
};
