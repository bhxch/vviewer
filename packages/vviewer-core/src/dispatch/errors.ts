/**
 * dispatch 错误身份单源（spec 2026-10-16 错误身份与字节映射 §4.1）：isAbortError /
 * DispatchReadError / abortReadError / classifyDispatchError 四件的唯一实现处。
 * 此前 isAbortError 在 render-text code.ts 与 dispatcher.ts 各有一份逐字镜像（靠
 * 注释 + 双侧测试人工同步），WorkspaceCreateModal 另有第三份内联单支变体；tree 层
 * 统一抛出形态在三处 store 各写一遍。本模块收口后，render-text 以 re-export 保持
 * 导入面零变动（依赖方向 render-text → core 合法，core 不反向依赖）。
 */

import type { DispatchErrorCode } from '../errors';

/**
 * 取消错误身份判定（deferred 清偿 Task 3 语义原样迁入）：err 是否为取消（AbortError
 * 形态）。双形态兼容：标准环境 DOMException instanceof Error 成立（WHATWG 继承链），
 * 但 jsdom 等环境的 DOMException 未必是 Error 子类，故两支并判。判定=纯错误身份，
 * 不看 catch 时刻 signal.aborted 状态（「真实读失败 + abort 竞态」不误吞）。
 */
export function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

/**
 * 读失败标记类（自 dispatcher.ts 迁入，形态不变）：dispatch 延迟全量读/流式按需读
 * 失败的标记。包装后由 dispatch catch 识别并向上 reject（调用方既有读取失败面承接，
 * 无重试通道），与策略读的失败语义对齐。构造体补挂 code（design 2026-11-28 L6：
 * 既有 Error 子类补挂 code 对齐新形态，instanceof 消费零改动）——
 * `dispatch.read-failed` 仅作结构身份不上键：message 在构造时刻已承载底层错误的
 * 缝求值串（读失败卡须显示底层码的具体译文），若上键则消费点缝求值会以泛化串
 * 擦除 detail（键缺回落 message，行为零回归）。
 */
export class DispatchReadError extends Error {
  /** 结构身份码（不上键：message 承载底层求值串，上键会擦除 detail）。 */
  readonly code: DispatchErrorCode = 'dispatch.read-failed';
  constructor(err: unknown) {
    super(errorMessageOf(err));
    this.name = 'DispatchReadError';
  }
}

/**
 * 错误卡空文案兜底的注入缝（i18n Task 7 域 D）：本包保持零 i18n 依赖（依赖方向
 * apps/web → core 不反转），apps/web 装配时（viewer.ts）注入目录 getter——错误卡
 * 构造时刻现取当下 locale。缺省英文 'Render failed' 供包内独立消费（无人注入面；
 * apps/web 恒注入故渲染输出恒走目录）。形态对齐 setHexFallbackRenderer 注入先例。
 */
let renderFailedText: () => string = () => 'Render failed';

/** 注入空文案兜底 getter（apps/web 装配点消费；传 null 恢复缺省）。 */
export function setRenderFailedText(getter: (() => string) | null): void {
  renderFailedText = getter ?? (() => 'Render failed');
}

/**
 * 有码错误译文的注入缝（design 2026-11-28 L6 M22/§5.1）：带 code/params 的错误
 * 由本缝按当下 locale 求值译文（目录键 `errors.<domain>.<code>` 的取值属装配方）。
 * 本包保持零 i18n 依赖（依赖方向 apps/web → core 不反转），apps/web 装配时经
 * setCodedErrorText 注入 tLoose 包装——形态对齐上方 setRenderFailedText 缝（模块级
 * let + setter）；缺省 null = 未装配，errorMessageOf 对有码错误回落 message。
 * 返回 undefined 表示键缺（装配方目录无此键），消费方同样回落 message。
 */
export type CodedErrorTextFn = (
  code: string,
  params?: Record<string, string | number>
) => string | undefined;

let codedErrorText: CodedErrorTextFn | null = null;

/** 注入有码错误译文求值函数（apps/web 装配点消费；传 null 恢复未装配缺省）。 */
export function setCodedErrorText(fn: CodedErrorTextFn | null): void {
  codedErrorText = fn;
}

/**
 * 错误卡文案提取：带非空 string code 的错误先走有码求值缝（setCodedErrorText，
 * M22）——缝命中即返回译文；缝未装配或键缺（返回 undefined）则继续下述原有提取
 * 链（回落 message：Error 与桥接诊断对象同取，行为与改造前零回归）；无 code 原逻辑
 * 不变——Error 取 message；带 string message 的普通对象同取 message（桥接的
 * 上游渲染器会抛非 Error 的诊断对象，如 file-viewer pptx 的 PptxDiagnosticError
 * `{name, code, message}`——String() 只得到「[object Object]」）；无 message 的对象
 * JSON 序列化（循环引用等不可序列化回落 String()）；空文案回落注入的兜底文案
 * （setRenderFailedText，apps/web 目录值「渲染失败」）。
 */
export function errorMessageOf(err: unknown): string {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  if (typeof code === 'string' && code !== '') {
    const text = codedErrorText?.(code, (err as { params?: Record<string, string | number> }).params);
    if (text !== undefined) return text;
  }
  let msg: string;
  if (err instanceof Error) msg = err.message;
  else if (typeof err === 'object' && err !== null && typeof (err as { message?: unknown }).message === 'string') {
    msg = (err as { message: string }).message;
  } else if (typeof err === 'object' && err !== null) {
    try {
      msg = JSON.stringify(err);
    } catch {
      msg = String(err);
    }
  } else msg = String(err);
  return msg === '' ? renderFailedText() : msg;
}

/** 统一抛出形态（Task 1 既有约定的单源化）：tree 层 localFiles/singleFile/localFs
 * 预 abort 抛出的既定形态（isAbortError 身份判定恒静默不误吞读失败）。message 为
 * 内部身份携带面（判定只看 name='AbortError'；abort 分类恒静默不上屏——i18n 抽取
 * 面外，与仓库日志串英文化同口径记档）。 */
export function abortReadError(): Error {
  return new DOMException('Read cancelled', 'AbortError');
}

export type DispatchErrorKind = 'abort' | 'read' | 'generic';

/**
 * 错误分类（纯身份，spec §4.1 勘误）：abort=取消（不上屏）；read=读失败（向上
 * reject，无重试通道）；generic=其余渲染失败（错误卡片 + retry/open-as）。
 * 不设 ctx.signal 状态兜底：StreamCtx 无 signal 承载字段（signal 仅按读调用传递），
 * 且状态兜底与六处收紧「身份优先」裁决相抵；dispatcher 读包装处的 signal.aborted
 * 检查留在标注点原位，不进分类层。
 * 不变量：DispatchReadError 恒改写 name='DispatchReadError'（与 AbortError 身份不相交），
 * 故 abort 先判不吞 read；若未来让包装类保留底层 abort name，须先改本顺序。
 */
export function classifyDispatchError(err: unknown): DispatchErrorKind {
  if (isAbortError(err)) return 'abort';
  if (err instanceof DispatchReadError) return 'read';
  return 'generic';
}
