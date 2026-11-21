/**
 * e2e-server 媒体夹具的 ffmpeg 供给面（可执行文件解析 + 视频编码器探测）。
 *
 * 为什么需要这一层（2026-11 CI 首跑取证）：
 * - **runner 不预装 ffmpeg**：GitHub 的 ubuntu-latest 镜像说明（Ubuntu2404-Readme.md）
 *   的 Tools 清单与 apt 清单里 ffmpeg 零命中（只有 MediaInfo）→ 媒体域两个 spec 的
 *   beforeAll 直接抛错、整文件用例全红。
 * - **发行版 ffmpeg 的编码器集不同**：Ubuntu noble 的 ffmpeg 构建依赖含
 *   libx264-dev、**不含** openh264（noble 的 debian/control 里 openh264 零命中），
 *   故此前硬编码的 `-c:v libopenh264` 即便装了 ffmpeg 也报 Unknown encoder；
 *   而本机（Fedora）的 ffmpeg 恰好相反：有 libopenh264、**无 libx264**——
 *   「本地绿 / CI 红」双向分叉。
 *
 * 故编码器按偏好序探测可用者（libx264 → libopenh264；两者皆 H.264/AVC，
 * hls.js / mpegts.js / flv.js 均可解），**夹具语义不变**（仍是 H.264 视频：
 * HLS 切片组 / mpegts / flv 三种封装各一）。
 *
 * CI 侧供给与预检见 .github/workflows/ci.yml 的 e2e-server job（apt 装 ffmpeg +
 * `ffmpeg -encoders` 预检步）——预检与本文件的偏好序清单必须一致。
 */
import { execFileSync } from 'node:child_process';

/**
 * 视频编码器偏好序（皆 H.264/AVC）。
 * CI 预检步的 grep 清单与此处保持一致（改本列表须同步 ci.yml 的预检步）。
 */
export const VIDEO_ENCODER_PREFERENCE = ['libx264', 'libopenh264'] as const;

/** ffmpeg 可执行文件：env 覆写优先（VV_E2E_FFMPEG），缺省走 PATH。 */
export const FFMPEG_BIN = process.env.VV_E2E_FFMPEG ?? 'ffmpeg';

/**
 * 解析 `ffmpeg -encoders` 输出，取视频编码器名列表。
 * 输出形态：` V....D libx264   libx264 H.264 ...`（能力列 6 字符 + 名称 + 描述）。
 */
export function listVideoEncoders(): string[] {
  const out = execFileSync(FFMPEG_BIN, ['-hide_banner', '-encoders'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const names: string[] = [];
  for (const line of out.split('\n')) {
    const m = /^\s*V[.A-Z0-9]{5}\s+(\S+)/.exec(line);
    if (m?.[1]) names.push(m[1]);
  }
  return names;
}

/**
 * 选一个可用的 H.264 视频编码器（偏好序首个命中）。
 *
 * 缺失时**显式抛错**（不静默 skip）：媒体域夹具是 MEDIA-04/BUG-01 的载体，
 * 缺 ffmpeg 属环境供给问题，必须红在夹具生成前并给出可执行指引，
 * 而不是让用例以「无视频/无分片」的形态空跑。
 */
export function pickVideoEncoder(): string {
  let available: string[];
  try {
    available = listVideoEncoders();
  } catch (err) {
    throw new Error(
      `ffmpeg 不可用（${FFMPEG_BIN}）：媒体域夹具（HLS/mpegts/flv）需 ffmpeg 生成\n` +
        '  · CI：e2e-server job 内显式 apt 装 ffmpeg 并做编码器预检（见 ci.yml）\n' +
        '  · 本机：安装 ffmpeg（如 `sudo apt-get install ffmpeg` / `sudo dnf install ffmpeg`）\n' +
        `  · 可用 VV_E2E_FFMPEG 指向自定义可执行文件\n原始错误：${String(err)}`,
      { cause: err }
    );
  }
  const hit = VIDEO_ENCODER_PREFERENCE.find((codec) => available.includes(codec));
  if (hit) return hit;
  const h264ish = available.filter((n) => n.includes('264')).join(', ') || '（无任何 *264 编码器）';
  throw new Error(
    `ffmpeg 缺受支持的 H.264 视频编码器（偏好序：${VIDEO_ENCODER_PREFERENCE.join(' → ')}）\n` +
      `  · 当前 ffmpeg 的 *264 编码器：${h264ish}\n` +
      '  · CI：Ubuntu 的 ffmpeg 包含 libx264（不含 openh264）；本机 Fedora 相反（含 openh264）\n' +
      '  · 处理：装带 H.264 编码器的 ffmpeg，或改 apps/web/e2e-server/ffmpeg.ts 的偏好序' +
      '（并同步 ci.yml e2e-server job 的预检步清单）'
  );
}
