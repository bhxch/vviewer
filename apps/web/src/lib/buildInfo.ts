// buildInfo.ts — 构建期注入的版本信息读取（settings center spec §2.1 关于分节）。
// vite define 注入 __APP_VERSION__（package.json version，vite.config.ts）；根
// vitest 无 define——typeof 门返回 null，UI 以「开发构建」降级显示（可测形态）。
declare const __APP_VERSION__: string | undefined;

/** 前端版本（package.json version 构建期注入）；不可得返回 null */
export function appVersion(): string | null {
  try {
    return typeof __APP_VERSION__ === 'string' && __APP_VERSION__ !== '' ? __APP_VERSION__ : null;
  } catch {
    return null;
  }
}

// 构建期注入的 git 身份（vite define：__BUILD_COMMIT__ / __BUILD_TAG__，vite.config.ts）。
// 空串 = 探测不可得（无 git / 非仓库）→ 读取层归 null，UI 不渲染构建块。
declare const __BUILD_COMMIT__: string | undefined;
declare const __BUILD_TAG__: string | undefined;

/** commit 短 hash（构建期注入）；不可得返回 null */
export function buildCommit(): string | null {
  try {
    return typeof __BUILD_COMMIT__ === 'string' && __BUILD_COMMIT__ !== '' ? __BUILD_COMMIT__ : null;
  } catch {
    return null;
  }
}

/** HEAD 精确命中的 tag 名（构建期注入）；不可得返回 null */
export function buildTag(): string | null {
  try {
    return typeof __BUILD_TAG__ === 'string' && __BUILD_TAG__ !== '' ? __BUILD_TAG__ : null;
  } catch {
    return null;
  }
}
