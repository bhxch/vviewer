/**
 * e2e-server 辅助实例的复用校验（**健康且配置符合预期**才复用）。
 *
 * 背景（2026-11 端口重号事故）：辅助实例的获取语义历来是「健康即复用」
 * （`if ((await fetch(`${base}/api/health`)).ok) return;`）——该语义在**端口全局
 * 唯一**时是安全的（重试同一文件时复用自己起的实例），但一旦两个 spec 占用同一
 * 端口，先跑文件的残留进程就会让后跑文件静默改用**配置不同**的实例：无
 * --compute 的实例被当 compute 实例用（capabilities 断言必红），页面源口被
 * vviewer 实例占住则 vite preview --strictPort 直接退出。
 *
 * 故复用前多一道**配置校验**：能力集与期望不符即显式抛错（点名端口与期望/实际），
 * 而不是让后续断言以「语义漂移」的形态红。
 */

/** 读取实例的 capabilities 集；实例不健康（连不上 / 非 vviewer / 无该字段）返回 null。 */
export async function probeCapabilities(base: string): Promise<string[] | null> {
  try {
    const res = await fetch(`${base}/api/health`);
    if (!res.ok) return null;
    const body = (await res.json()) as { capabilities?: unknown };
    if (!Array.isArray(body.capabilities)) return null;
    return body.capabilities.filter((c): c is string => typeof c === 'string');
  } catch {
    return null;
  }
}

/**
 * 复用前的配置校验。
 *
 * @param base 实例 base URL（如 http://127.0.0.1:4190）
 * @param expectCompute 该端口期望的形态：true = 须含 compute（--compute 实例），
 *   false = 须不含 compute（普通 file-server 实例）
 * @param what 实例用途描述（错误文案用）
 * @returns true = 端口上已有**符合预期**的实例（可复用）；false = 端口空闲（调用方自起）
 * @throws 端口上已有实例但能力集与期望不符（残留/错实例占口）
 */
export async function assertInstanceMatches(
  base: string,
  expectCompute: boolean,
  what: string
): Promise<boolean> {
  const caps = await probeCapabilities(base);
  if (caps === null) return false; // 端口空闲 → 调用方自起实例
  const hasCompute = caps.includes('compute');
  if (hasCompute !== expectCompute) {
    throw new Error(
      `${what}（${base}）上已有实例的能力集与期望不符：` +
        `期望 ${expectCompute ? '含 compute' : '不含 compute'}，实际 ${JSON.stringify(caps)}\n` +
        '  · 端口被其他 spec 的残留实例占用（辅助实例端口须全局唯一——见各 spec 头部端口表）\n' +
        '  · 处理：结束占用该端口的进程后重跑'
    );
  }
  return true;
}
