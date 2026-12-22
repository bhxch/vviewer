// av.test.ts — avRenderer 单测：jsdom 无法真渲染 ArtPlayer（真实播放 E2E 留 T7），
// 这里直测类型分派/流协议映射/配置构造/MIME 映射/HLS 直连解析/fatal 决策纯函数
// + 音频原生 <audio> 路径（blob 生命周期不变 + getMeta 代工）+ 本地 m3u8 明确报错。
// vi.mock 双态：默认构造抛错（T7 构造失败路径 revoke 后 rethrow）；可切正常构造，
// 验证 BUG-54 视频运行期错误的 video:error 同步点缓存（卡片文案命中映射表）。
import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { createRegistry, createRemoteStore, SESSION_LAST_SERVER_KEY } from '@bhxch/vviewer-core';
import type { RenderedInstance } from '@bhxch/vviewer-core';
import {
  absolutizeHlsUri,
  avRenderer,
  buildArtConfig,
  buildHlsConfig,
  hlsFatalDecision,
  hlsFatalText,
  manifestPathOf,
  mediaMimeOf,
  mediaPlaybackFailedText,
  mpegtsFatalText,
  playerKindOf,
  resolveHlsDirect,
  rewriteHlsManifest,
  setHlsFatalText,
  setMediaPlaybackFailedText,
  setMpegtsFatalText,
  setStreamLoaderFailedNoticeText,
  streamLoaderFailedNoticeText,
  streamProtocolOf,
  videoErrorMessage
} from '../src/av';
import { isMediaError } from '../src/errors';
import type { FileSource } from '@bhxch/vviewer-core';

// artplayer mock 可控双态：failConstruct=true（默认，T7 构造失败路径用）| false（BUG-54
// 视频运行期错误路径用，instances 收集构造成功的实例供用例 emit 事件）。vi.hoisted 供
// vi.mock 工厂引用外部态；默认态不变，既有用例零翻转。
const artMock = vi.hoisted(() => ({
  state: {
    failConstruct: true,
    instances: [] as Array<{
      on(event: string, cb: (ev?: unknown) => void): void;
      emit(event: string, ev?: unknown): void;
      destroy(remove?: boolean): void;
      video: HTMLVideoElement;
    }>
  }
}));

vi.mock('artplayer', () => ({
  default: class {
    private handlers = new Map<string, Array<(ev?: unknown) => void>>();
    /** ArtPlayer 真实例经 .video 暴露播放器内 video 元素（D10 getMeta 维度/时长
     * 监听挂载点）；mock 以真实 video 元素代工，供 loadedmetadata 手派 */
    video: HTMLVideoElement;
    constructor() {
      if (artMock.state.failConstruct) throw new Error('artplayer 构造失败（测试注入）');
      this.video = document.createElement('video');
      artMock.state.instances.push(this);
    }
    on(event: string, cb: (ev?: unknown) => void): void {
      const list = this.handlers.get(event) ?? [];
      list.push(cb);
      this.handlers.set(event, list);
    }
    emit(event: string, ev?: unknown): void {
      for (const cb of this.handlers.get(event) ?? []) cb(ev);
    }
    destroy(_remove?: boolean): void {}
  }
}));

describe('playerKindOf：扩展名 → 播放器形态', () => {
  it('视频类（含流媒体 m3u8/flv、签名改派的 ts 与 mpeg 视频容器）→ video，音频类（含 weba）→ audio', () => {
    for (const ext of ['mp4', 'm4v', 'mov', 'webm', 'ogg', 'm3u8', 'flv', 'ts', 'mpeg']) {
      expect(playerKindOf(ext)).toBe('video');
    }
    for (const ext of ['mp3', 'wav', 'flac', 'm4a', 'aac', 'oga', 'opus', 'weba']) {
      expect(playerKindOf(ext)).toBe('audio');
    }
  });
});

describe('streamProtocolOf：流协议 → 动态 import 的 loader 选择', () => {
  it('m3u8 → hls（hls.js），flv/ts → mpegts（mpegts.js），其余 null（原生播放）', () => {
    expect(streamProtocolOf('m3u8')).toBe('hls');
    expect(streamProtocolOf('flv')).toBe('mpegts');
    expect(streamProtocolOf('ts')).toBe('mpegts');
    for (const ext of ['mp4', 'webm', 'mp3', 'wav']) {
      expect(streamProtocolOf(ext)).toBeNull();
    }
  });
});

describe('buildArtConfig：ArtPlayer 配置构造（契约项逐项断言）', () => {
  it('container/url/type 直传；autoplay 关、setting/playbackRate/aspectRatio/fullscreen/miniProgressBar 开', () => {
    const container = document.createElement('div');
    const cfg = buildArtConfig(container, 'blob:fake-url', 'mp4', '#0969da');
    expect(cfg.container).toBe(container);
    expect(cfg.url).toBe('blob:fake-url');
    expect(cfg.type).toBe('mp4');
    expect(cfg.autoplay).toBe(false);
    expect(cfg.setting).toBe(true);
    expect(cfg.playbackRate).toBe(true);
    expect(cfg.aspectRatio).toBe(true);
    expect(cfg.fullscreen).toBe(true);
    expect(cfg.miniProgressBar).toBe(true);
    expect(cfg.theme).toBe('#0969da');
  });
});

describe('resolveHlsDirect / buildHlsConfig：HLS 直连（BUG-01）', () => {
  afterEach(() => {
    sessionStorage.removeItem(SESSION_LAST_SERVER_KEY);
  });

  // 跨包契约锚（审查意见）：token 读取走 core 单点常量——字面量即持久化格式，
  // 擅改会导致老会话 sessionStorage 里的记录全部失配、xhrSetup 静默丢 Bearer
  it('SESSION_LAST_SERVER_KEY 锚定：值为 vviewer-last-server（与 apps/web openFlow 写入侧同源）', () => {
    expect(SESSION_LAST_SERVER_KEY).toBe('vviewer-last-server');
  });

  it('remote store → /api/file 直连 URL（分片按真实 URL 解析，非 blob:）', () => {
    const store = createRemoteStore('http://127.0.0.1:8321', 'tkn', 'data');
    try {
      const source: FileSource = {
        storeId: store.id, storeLabel: 'data', path: 'media/video.m3u8', name: 'video.m3u8', store
      };
      const direct = resolveHlsDirect(source);
      expect(direct).not.toBeNull();
      expect(direct!.base).toBe('http://127.0.0.1:8321');
      expect(direct!.url).toBe('http://127.0.0.1:8321/api/file?path=media%2Fvideo.m3u8');
      expect(direct!.url.startsWith('blob:')).toBe(false);
    } finally {
      store.close(); // 清理模块级 remoteBaseById 登记
    }
  });

  it('token 从会话存储读取；缺失/无记录 → null（xhrSetup 不附加）', () => {
    // 值形状 = core LastServerRecord（apps/web openFlow connectServer 的 satisfies 写入形）
    sessionStorage.setItem(SESSION_LAST_SERVER_KEY, JSON.stringify({ baseUrl: 'http://x:1', token: 'sess-tkn' }));
    const localSource: FileSource = {
      storeId: 'remote:whatever', storeLabel: 'l', path: 'a.m3u8', name: 'a.m3u8',
      store: { id: 'remote:whatever', displayName: () => 'l', listChildren: async () => [], read: async () => new Uint8Array() }
    };
    expect(resolveHlsDirect(localSource)).toBeNull(); // 无 base 登记 → 本地档

    const store = createRemoteStore('http://127.0.0.1:8322', null, 'data');
    try {
      const direct = resolveHlsDirect({
        storeId: store.id, storeLabel: 'data', path: 'a.m3u8', name: 'a.m3u8', store
      });
      expect(direct!.token).toBe('sess-tkn');
    } finally {
      store.close();
    }

    sessionStorage.removeItem(SESSION_LAST_SERVER_KEY);
    const store2 = createRemoteStore('http://127.0.0.1:8323', null, 'data');
    try {
      const direct = resolveHlsDirect({
        storeId: store2.id, storeLabel: 'data', path: 'a.m3u8', name: 'a.m3u8', store: store2
      });
      expect(direct!.token).toBeNull();
    } finally {
      store2.close();
    }
  });

  it('非 remote store（localfiles/zip 内嵌）→ null（本地档明确报错的判定源）', () => {
    for (const storeId of ['localfiles:samples', 'zip:inner.zip', 'single:f.mp4', 'localfs:x']) {
      expect(resolveHlsDirect({
        storeId, storeLabel: 'l', path: 'a.m3u8', name: 'a.m3u8',
        store: { id: storeId, displayName: () => 'l', listChildren: async () => [], read: async () => new Uint8Array() }
      })).toBeNull();
    }
  });

  it('buildHlsConfig：xhrSetup 附加 Bearer；token 为空不附加', () => {
    const calls: Array<[string, string]> = [];
    const xhr = { setRequestHeader: (k: string, v: string) => calls.push([k, v]) } as unknown as XMLHttpRequest;
    buildHlsConfig('t0k3n').xhrSetup(xhr, 'http://x/api/file');
    expect(calls).toEqual([['Authorization', 'Bearer t0k3n']]);
    calls.length = 0;
    buildHlsConfig(null).xhrSetup(xhr, 'http://x/api/file');
    expect(calls).toEqual([]);
  });

  it('buildHlsConfig：清单/层级/分片网络重试上限收紧（BUG-01 残留——404 分片快速升级 fatal）', () => {
    const cfg = buildHlsConfig(null);
    for (const kind of ['manifest', 'level', 'frag'] as const) {
      expect(cfg[`${kind}LoadingMaxRetry`]).toBe(2);
      expect(cfg[`${kind}LoadingRetryDelay`]).toBe(500);
      expect(cfg[`${kind}LoadingMaxRetryTimeout`]).toBe(2000);
    }
  });
});

describe('rewriteHlsManifest / manifestPathOf：清单相对分片改写（BUG-01 审查修复）', () => {
  const base = 'http://h:8321';

  it('分片行与 URI 属性改写为 /api/file 绝对地址（相对清单目录解析）；标签行/绝对 URL 原样', () => {
    const manifest = [
      '#EXTM3U',
      '#EXT-X-VERSION:3',
      '#EXT-X-TARGETDURATION:6',
      '#EXTINF:2.000,',
      'seg0.ts',
      'sub/seg1.ts',
      '/root.ts',
      'https://cdn.example.com/abs.ts',
      '#EXT-X-KEY:METHOD=AES-128,URI="enc.key",IV=0x1',
      '#EXT-X-ENDLIST'
    ].join('\n');
    const out = rewriteHlsManifest(manifest, base, 'media/video.m3u8').split('\n');
    expect(out[0]).toBe('#EXTM3U');
    expect(out[3]).toBe('#EXTINF:2.000,'); // 非 URI 标签不动
    expect(out[4]).toBe('http://h:8321/api/file?path=media%2Fseg0.ts');
    expect(out[5]).toBe('http://h:8321/api/file?path=media%2Fsub%2Fseg1.ts');
    expect(out[6]).toBe('http://h:8321/api/file?path=root.ts'); // 根相对按 store 根解析
    expect(out[7]).toBe('https://cdn.example.com/abs.ts'); // 绝对 scheme 不动
    expect(out[8]).toBe('#EXT-X-KEY:METHOD=AES-128,URI="http://h:8321/api/file?path=media%2Fenc.key",IV=0x1');
    expect(out[9]).toBe('#EXT-X-ENDLIST');
  });

  it('根目录清单（无目录）与 URI="" 空属性；反代前缀 base 正确拼接', () => {
    expect(rewriteHlsManifest('seg0.ts', base, 'video.m3u8')).toBe(`${base}/api/file?path=seg0.ts`);
    expect(rewriteHlsManifest('#EXT-X-MAP:URI=""', base, 'media/v.m3u8')).toBe('#EXT-X-MAP:URI=""');
    expect(absolutizeHlsUri('http://h:8321/proxy', 'media', 'seg0.ts')).toBe(
      'http://h:8321/proxy/api/file?path=media%2Fseg0.ts'
    );
  });

  it('manifestPathOf：从直连/改写后 URL 提取清单 path；blob: 与非 /api/file 返回 null', () => {
    expect(manifestPathOf('http://h:8321/api/file?path=media%2Fv.m3u8')).toBe('media/v.m3u8');
    expect(manifestPathOf('blob:http://h/xyz')).toBeNull();
    expect(manifestPathOf('http://h:8321/api/tree?path=x')).toBeNull();
    expect(manifestPathOf('not a url')).toBeNull();
  });
});

describe('hlsFatalDecision：fatal 错误决策（重试上限，杜绝无限重试）', () => {
  it('网络 fatal 首次重试、媒体 fatal 首次 recover、第二次 fatal 或其他类型转错误卡片', () => {
    expect(hlsFatalDecision(1, 'networkError')).toBe('retry');
    expect(hlsFatalDecision(1, 'mediaError')).toBe('recover');
    expect(hlsFatalDecision(2, 'networkError')).toBe('card');
    expect(hlsFatalDecision(2, 'mediaError')).toBe('card');
    expect(hlsFatalDecision(1, 'otherError')).toBe('card');
  });
});

// L6 Task 6（design 2026-11-28 M21 族⑤）：五档映射改码——码形态照 MediaError DOM
// 常量语义（media.err-*，码单源 src/errors.ts）；用户文案 = catalogs errors.media.*
// （经 setMediaPlaybackFailedText 缝 {message} 槽求值），包内不再持显示文案。
describe('videoErrorMessage：HTMLMediaElement error code → media 域码', () => {
  it('截断 mp4 的 code=4 → err-src-unsupported；code=3 → err-decode；未知 code 有 err-unknown 兜底', () => {
    expect(videoErrorMessage(4)).toBe('media.err-src-unsupported');
    expect(videoErrorMessage(3)).toBe('media.err-decode');
    expect(videoErrorMessage(undefined)).toBe('media.err-unknown');
  });
});

describe('avRenderer', () => {
  // 审计 R1 M-4：artMock 态还原收口——此前 BUG-54 用例手动翻转 failConstruct/instances
  // 且仅尾部还原，中途失败即泄漏默认态到后续用例。beforeEach 复位默认态（构造失败 +
  // 空实例表），afterEach 兜底同复位（防中途失败泄漏）。
  let urlCreate: ReturnType<typeof vi.fn>;
  let urlRevoke: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    artMock.state.failConstruct = true;
    artMock.state.instances = [];
    // URL blob 桩收口（Wave 0 ledger：用例间不还原→describe 级统一安装/清理）
    urlCreate = vi.fn(() => 'blob:mock');
    urlRevoke = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: urlCreate, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: urlRevoke, configurable: true });
  });
  afterEach(() => {
    artMock.state.failConstruct = true;
    artMock.state.instances = [];
    delete (URL as unknown as { createObjectURL?: unknown }).createObjectURL;
    delete (URL as unknown as { revokeObjectURL?: unknown }).revokeObjectURL;
  });

  /** 最小 FileSource 桩（av 渲染只读 det.ext 与 m3u8 直连解析，其余仅透传） */
  function fakeSource(name: string, storeId = 'localfiles:samples'): FileSource {
    return {
      storeId,
      storeLabel: 'samples',
      path: name,
      name,
      store: { id: 'x', displayName: () => 'x', listChildren: async () => [], read: async () => new Uint8Array() }
    };
  }

  it('extensions：新增 m3u8/flv 与 mov/aac/mpeg/weba，仍含既有音视频；不注册 ts（签名改派由 dispatcher 完成）', () => {
    for (const ext of ['mp4', 'm4v', 'mov', 'webm', 'ogg', 'mp3', 'wav', 'flac', 'm4a', 'aac', 'oga', 'opus']) {
      expect(avRenderer.extensions).toContain(ext);
    }
    expect(avRenderer.extensions).toContain('m3u8');
    expect(avRenderer.extensions).toContain('flv');
    expect(avRenderer.extensions).toContain('mpeg');
    expect(avRenderer.extensions).toContain('weba');
    expect(avRenderer.extensions).not.toContain('ts');
  });

  it('音频保持原生 <audio controls>，destroy 撤销 blob URL（ArtPlayer 仅视频）；实例带 getMeta（BUG-04 代工）', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const instance = await avRenderer.render(new Uint8Array(8), target, fakeSource('click.mp3'), { ext: 'mp3' } as never);
    const el = target.querySelector('audio');
    expect(el).not.toBeNull();
    expect(el?.getAttribute('controls')).toBe('');
    expect(el?.src).toBe('blob:mock');
    expect(target.querySelector('.art-video-player')).toBeNull(); // 不走 ArtPlayer
    expect((instance as RenderedInstance & { getMeta(): { size: number; encoding?: string } }).getMeta()).toEqual({
      size: 8,
      encoding: undefined // fakeSource 未给 det.encoding（SHELL-12 服务端路径会带 x-vv-encoding）
    });
    instance.destroy();
    expect(urlRevoke).toHaveBeenCalledTimes(1);
    target.remove();
  });

  it('BUG-52：损坏音频 error → 错误卡片（文案含映射表条目 + 重试按钮）；首错收口不双弹；destroy 幂等', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const instance = await avRenderer.render(new Uint8Array(8), target, fakeSource('broken.mp3'), { ext: 'mp3' } as never);
    const el = target.querySelector('audio');
    expect(el).not.toBeNull();
    // 注入 MediaError（code=4 与实机 DEMUXER_ERROR 同值）后派发 error
    Object.defineProperty(el!, 'error', { value: { code: 4 }, configurable: true });
    el!.dispatchEvent(new Event('error'));
    const card = target.querySelector('.vv-error-card');
    expect(card, '解码失败应出错误卡片').not.toBeNull();
    expect(card!.querySelector('.vv-error-detail')!.textContent).toContain('Unable to play this media');
    // L6 Task 6 五档改码：detail 句式包 {message} 槽（未注入缝时为 raw code——
    // code=4 → media.err-src-unsupported，译文由 catalogs errors.media.* 承接）
    expect(card!.querySelector('.vv-error-detail')!.textContent).toContain('media.err-src-unsupported');
    expect([...card!.querySelectorAll('.vv-error-action')].map((b) => b.textContent)).toContain('Retry');
    // 首错收口：二次 error 不重弹（cardShown guard）——卡片仍恰一张
    el!.dispatchEvent(new Event('error'));
    expect(target.querySelectorAll('.vv-error-card').length).toBe(1);
    // 播放器已 release（revoke 恰一次）；实例 destroy 幂等不再 revoke
    instance.destroy();
    expect(urlRevoke).toHaveBeenCalledTimes(1);
    target.remove();
  });

  // 审计 R1 I-2：音频 error 监听永不摘除（原生 <audio> 无 art 代理面）——destroy
  // （release：revoke+el.remove）后在途加载的迟到 error 不得把错误卡画进新渲染
  // target（镜像 image.ts 监听生命周期收口）
  it('destroy 后迟到 error 不出错误卡（监听收口 released 收口）', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const instance = await avRenderer.render(new Uint8Array(8), target, fakeSource('slow.mp3'), { ext: 'mp3' } as never);
    // 捕获 audio 引用（destroy 后 el 已摘出文档，querySelector 取不到——先捕获再销毁）
    const el = target.querySelector('audio')!;
    expect(el).not.toBeNull();
    instance.destroy();
    expect(target.querySelector('audio'), 'destroy 已摘除播放器').toBeNull();
    // 迟到 error（release revoke 中止在途加载的真实后果）：released 收口，不出卡
    Object.defineProperty(el, 'error', { value: { code: 4 }, configurable: true });
    el.dispatchEvent(new Event('error'));
    expect(target.querySelectorAll('.vv-error-card').length, 'destroy 后迟到 error 不出卡').toBe(0);
    target.remove();
  });

  it('本地 store 的 m3u8 明确报错（不再静默挂起；改挂 media.local-hls-unsupported 有码错误——译文经 dispatcher errorMessageOf 呈现）', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    // closure Task 11 T6 carry：throw 携码（message 兜底 = code），不持中文字面量
    await expect(
      avRenderer.render(new Uint8Array(16), target, fakeSource('local.m3u8'), { ext: 'm3u8' } as never)
    ).rejects.toThrow('media.local-hls-unsupported');
    expect(target.querySelector('.vv-av')).toBeNull(); // 未挂载播放器
    target.remove();
  });

  it('blob MIME 按扩展名标注（视频/音频/流媒体清单；mpeg 视频容器与 mp3 的 audio/mpeg 区分）', () => {
    expect(mediaMimeOf('mp4')).toBe('video/mp4');
    expect(mediaMimeOf('mov')).toBe('video/quicktime');
    expect(mediaMimeOf('webm')).toBe('video/webm');
    expect(mediaMimeOf('aac')).toBe('audio/aac');
    expect(mediaMimeOf('mp3')).toBe('audio/mpeg');
    expect(mediaMimeOf('m3u8')).toBe('application/vnd.apple.mpegurl');
    expect(mediaMimeOf('flv')).toBe('video/x-flv');
    expect(mediaMimeOf('ts')).toBe('video/mp2t');
    // 终审分派表同步：extensions 已认领的 mpeg/weba 必须有 MIME 标注（缺项 blob 无类型）
    expect(mediaMimeOf('mpeg')).toBe('video/mpeg');
    expect(mediaMimeOf('weba')).toBe('audio/webm');
    expect(mediaMimeOf('nope')).toBe('');
  });

  it('T7 回归：ArtPlayer 构造失败时 blob URL 不泄漏（revoke 后 rethrow，destroy 永不执行的路径）', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    // 文件头 vi.mock 注入构造抛错 → render 必然 reject
    await expect(
      avRenderer.render(new Uint8Array(8), target, fakeSource('clip.mp4'), { ext: 'mp4' } as never)
    ).rejects.toThrow('artplayer 构造失败');
    // 失败前已 create 的 URL 必须被 revoke（次数成对，destroy 之外的失败路径不漏；
    // 共享桩由 describe beforeEach 安装）
    expect(urlCreate).toHaveBeenCalledTimes(1);
    expect(urlRevoke).toHaveBeenCalledTimes(1);
    target.remove();
  });

  it('BUG-54：video:error 同步点缓存 code——卡片命中映射码 err-src-unsupported 而非 err-unknown 兜底（时序不动）', async () => {
    // 翻默认态（failConstruct 复位由本 describe beforeEach/afterEach 收口，M-4）
    artMock.state.failConstruct = false;
    const target = document.createElement('div');
    document.body.append(target);
    await avRenderer.render(new Uint8Array(16), target, fakeSource('broken.mp4'), { ext: 'mp4' } as never);
    // `!` 仅供 noUncheckedIndexedAccess 收窄；空数组时下方前置断言给出可读失败信息
    const art = artMock.state.instances[0]!;
    expect(art, '前置：ArtPlayer 已构造').toBeDefined();
    // 复刻 ArtPlayer 真实时序：video:error（error 仍在）→ 1s 后重设源（error 清空）→ 'error'
    art.emit('video:error', { target: { error: { code: 4 } } });
    art.emit('error', { target: { error: null } });
    const detail = target.querySelector('.vv-error-card .vv-error-detail')!.textContent!;
    // 五档改码：缓存命中 code=4 → err-src-unsupported；缓存失效时兜底 err-unknown
    expect(detail).toContain('media.err-src-unsupported');
    expect(detail).not.toContain('media.err-unknown');
    expect(urlRevoke).toHaveBeenCalledTimes(1); // release 摘播放器并回收 blob
    target.remove();
  });
});

// ---------- D10 B-12：getMeta 扩展可选维度/时长（loadedmetadata 后更新） ----------
//
// 音频分支仅 duration；视频分支（ArtPlayer，art.video 为监听挂载点，HLS 同元素）
// width/height/duration 三字段。仅有限正数时暴露；released（错误卡 release/destroy）
// 后迟到 loadedmetadata 不再更新（迟到事件不得写入旧实例——镜像 image.ts R1 收口）。
describe('avRenderer getMeta 维度/时长（D10 B-12）', () => {
  let urlCreate: ReturnType<typeof vi.fn>;
  let urlRevoke: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    urlCreate = vi.fn(() => 'blob:mock');
    urlRevoke = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: urlCreate, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: urlRevoke, configurable: true });
  });
  afterEach(() => {
    artMock.state.failConstruct = true;
    artMock.state.instances = [];
    delete (URL as unknown as { createObjectURL?: unknown }).createObjectURL;
    delete (URL as unknown as { revokeObjectURL?: unknown }).revokeObjectURL;
  });
  function fakeSource(name: string): FileSource {
    return {
      storeId: 'localfiles:samples', storeLabel: 'samples', path: name, name,
      store: { id: 'x', displayName: () => 'x', listChildren: async () => [], read: async () => new Uint8Array() }
    };
  }
  type Meta = { size: number; encoding?: string; width?: number; height?: number; duration?: number };

  it('音频分支：初始 getMeta 无 duration；loadedmetadata（duration>0）后带 duration；非有限正数不上报', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const instance = await avRenderer.render(new Uint8Array(8), target, fakeSource('tone.wav'), { ext: 'wav' } as never);
    expect((instance as RenderedInstance & { getMeta(): Meta }).getMeta()).toEqual({
      size: 8,
      encoding: undefined
    });
    const el = target.querySelector('audio')!;
    Object.defineProperty(el, 'duration', { value: 2.5, configurable: true });
    el.dispatchEvent(new Event('loadedmetadata'));
    expect((instance as RenderedInstance & { getMeta(): Meta }).getMeta()).toEqual({
      size: 8,
      encoding: undefined,
      duration: 2.5
    });
    // jsdom 默认 NaN / 0：非有限正数不上报，保持旧值
    Object.defineProperty(el, 'duration', { value: Number.NaN, configurable: true });
    el.dispatchEvent(new Event('loadedmetadata'));
    Object.defineProperty(el, 'duration', { value: 0, configurable: true });
    el.dispatchEvent(new Event('loadedmetadata'));
    expect((instance as RenderedInstance & { getMeta(): Meta }).getMeta()).toEqual({
      size: 8,
      encoding: undefined,
      duration: 2.5
    });
    instance.destroy();
    target.remove();
  });

  it('音频分支：destroy（release）后迟到 loadedmetadata 不再更新 duration', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const instance = await avRenderer.render(new Uint8Array(8), target, fakeSource('tone.wav'), { ext: 'wav' } as never);
    const el = target.querySelector('audio')!;
    Object.defineProperty(el, 'duration', { value: 2.5, configurable: true });
    el.dispatchEvent(new Event('loadedmetadata'));
    instance.destroy();
    Object.defineProperty(el, 'duration', { value: 9, configurable: true });
    el.dispatchEvent(new Event('loadedmetadata'));
    expect((instance as RenderedInstance & { getMeta(): Meta }).getMeta()).toEqual({
      size: 8,
      encoding: undefined,
      duration: 2.5
    });
    target.remove();
  });

  it('视频分支（ArtPlayer）：初始无维度；loadedmetadata 后带 width/height/duration；非正数不成对不上报', async () => {
    artMock.state.failConstruct = false;
    const target = document.createElement('div');
    document.body.append(target);
    const instance = await avRenderer.render(new Uint8Array(16), target, fakeSource('clip.mp4'), { ext: 'mp4' } as never);
    const art = artMock.state.instances[0]!;
    expect(art, '前置：ArtPlayer 已构造').toBeDefined();
    expect((instance as RenderedInstance & { getMeta(): Meta }).getMeta()).toEqual({
      size: 16,
      encoding: undefined
    });
    const v = art.video;
    // 单边 0（height 缺席）：维度成对门不通过，不上报
    Object.defineProperty(v, 'videoWidth', { value: 64, configurable: true });
    Object.defineProperty(v, 'videoHeight', { value: 0, configurable: true });
    Object.defineProperty(v, 'duration', { value: 0.16, configurable: true });
    v.dispatchEvent(new Event('loadedmetadata'));
    expect((instance as RenderedInstance & { getMeta(): Meta }).getMeta()).toEqual({
      size: 16,
      encoding: undefined,
      duration: 0.16
    });
    // 成对正数：width/height/duration 三字段齐
    Object.defineProperty(v, 'videoHeight', { value: 64, configurable: true });
    v.dispatchEvent(new Event('loadedmetadata'));
    expect((instance as RenderedInstance & { getMeta(): Meta }).getMeta()).toEqual({
      size: 16,
      encoding: undefined,
      width: 64,
      height: 64,
      duration: 0.16
    });
    instance.destroy();
    target.remove();
  });

  it('视频分支：destroy 后迟到 loadedmetadata 不再更新（宽度/时长钉在销毁前值）', async () => {
    artMock.state.failConstruct = false;
    const target = document.createElement('div');
    document.body.append(target);
    const instance = await avRenderer.render(new Uint8Array(16), target, fakeSource('clip.mp4'), { ext: 'mp4' } as never);
    const v = artMock.state.instances[0]!.video;
    Object.defineProperty(v, 'videoWidth', { value: 64, configurable: true });
    Object.defineProperty(v, 'videoHeight', { value: 64, configurable: true });
    Object.defineProperty(v, 'duration', { value: 0.16, configurable: true });
    v.dispatchEvent(new Event('loadedmetadata'));
    instance.destroy();
    Object.defineProperty(v, 'videoWidth', { value: 1920, configurable: true });
    Object.defineProperty(v, 'videoHeight', { value: 1080, configurable: true });
    Object.defineProperty(v, 'duration', { value: 3600, configurable: true });
    v.dispatchEvent(new Event('loadedmetadata'));
    expect((instance as RenderedInstance & { getMeta(): Meta }).getMeta()).toEqual({
      size: 16,
      encoding: undefined,
      width: 64,
      height: 64,
      duration: 0.16
    });
    target.remove();
  });
});

// registry 绑定（批次一缺口，spec 2026-11-04 §4.1）：fresh registry 安装后 byExtension
// 命中且大小写归一（registry 查询侧小写化）
describe('avRenderer extensions：.mpeg/.weba 绑定', () => {
  it("fresh registry 安装后 byExtension('mpeg'/'MPEG'/'weba'/'WEBA') 均命中", () => {
    const registry = createRegistry();
    registry.install(avRenderer);
    expect(registry.byExtension('mpeg')?.id).toBe('av');
    expect(registry.byExtension('MPEG')?.id).toBe('av');
    expect(registry.byExtension('weba')?.id).toBe('av');
    expect(registry.byExtension('WEBA')?.id).toBe('av');
  });
});

// ---------- 媒体播放失败文案族注入缝（i18n：包内英文缺省 + 复位语义） ----------
//
// 双面契约（frontend-conventions §5 边界⑥）：包单测锚**包内英文缺省**，app 侧注入链
// 渲染由 apps/web（装配点 viewer.ts）与 apps/vscode（assemble.ts）承接——两端各注入
// 各自目录值，zh 目录值与被替换的中文字面量逐字节等价（§3.2）→ zh locale 渲染输出
// 零变化（既有 e2e 中文锚不翻）。
// 本块另钉「传 null 恢复缺省」——注入缝的复位语义（否则一次注入后包内测试全被污染）。
describe('媒体播放失败文案族注入缝（包内英文缺省 + 复位语义）', () => {
  let urlCreate: ReturnType<typeof vi.fn>;
  let urlRevoke: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    urlCreate = vi.fn(() => 'blob:mock');
    urlRevoke = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: urlCreate, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: urlRevoke, configurable: true });
  });
  afterEach(() => {
    setMediaPlaybackFailedText(null);
    delete (URL as unknown as { createObjectURL?: unknown }).createObjectURL;
    delete (URL as unknown as { revokeObjectURL?: unknown }).revokeObjectURL;
  });
  function fakeSource(name: string): FileSource {
    return {
      storeId: 'localfiles:samples', storeLabel: 'samples', path: name, name,
      store: { id: 'x', displayName: () => 'x', listChildren: async () => [], read: async () => new Uint8Array() }
    };
  }
  /** 音频分支触发一次 error → 内构错误卡（首错收口） */
  async function renderErrorCard(target: HTMLElement): Promise<HTMLElement> {
    await avRenderer.render(new Uint8Array(8), target, fakeSource('broken.mp3'), { ext: 'mp3' } as never);
    const el = target.querySelector('audio')!;
    Object.defineProperty(el, 'error', { value: { code: 4 }, configurable: true });
    el.dispatchEvent(new Event('error'));
    return target.querySelector('.vv-error-card')!;
  }

  it('缺省为包内英文（独立消费方拿英文；apps/web 与 apps/vscode 恒注入目录值）', () => {
    expect(mediaPlaybackFailedText('boom')).toBe('Unable to play this media: boom');
  });

  it('注入 getter 后取注入值（app 注入链渲染的核）；传 null 恢复英文缺省', () => {
    setMediaPlaybackFailedText((message) => `无法播放此媒体：${message}`);
    expect(mediaPlaybackFailedText('boom')).toBe('无法播放此媒体：boom');

    setMediaPlaybackFailedText(null);
    expect(mediaPlaybackFailedText('boom')).toBe('Unable to play this media: boom');
  });

  it('错误卡 detail 取注入值（缺省英文 → 注入后中文）；运行期 message 本体不 i18n 化', async () => {
    const target = document.createElement('div');
    document.body.append(target);

    // 缺省：包内英文（未注入时）；{message} 槽已改载 media 域码（L6 Task 6——
    // videoErrorMessage 五档改码，code=4 → media.err-src-unsupported）
    const card = await renderErrorCard(target);
    expect(card.querySelector('.vv-error-detail')!.textContent).toContain('Unable to play this media: ');
    expect(card.querySelector('.vv-error-detail')!.textContent).toContain('media.err-src-unsupported');

    // 注入：句式上屏（zh 目录值与被替换的中文字面量逐字节等价——双端装配 getter
    // 以 isMediaErrorCode 分流缝内求值码译文，本桩直验句式承接）
    setMediaPlaybackFailedText((message) => `无法播放此媒体：${message}`);
    const injected = await renderErrorCard(target);
    expect(injected.querySelector('.vv-error-detail')!.textContent).toContain('无法播放此媒体：');
    expect(injected.querySelector('.vv-error-detail')!.textContent).toContain('media.err-src-unsupported');
    target.remove();
  });
});

// ---------- ArtPlayer notice / fatal 文案族注入缝（L1 族③ closure Task 11 + T6 carry） ----------
//
// 四缝（同族并列、形态一致：包内英文缺省 + setter/getter，null 解绑回缺省）：
// ① streamLoaderFailedNoticeText——loader 装配失败 → ArtPlayer notice 的句式
//    （「流播放器加载失败：{message}」）；{message} 槽承载 raw message 或 media 域码
//    （mse-unsupported 守卫 throw）——码形态的译文求值在双端装配 getter 分流
//    （isMediaErrorCode → errors.<code> 目录值），包内缺省不解析码（raw code 见句，
//    有码回落契约不静默）；
// ② hlsFatalText——HLS 运行期 fatal 升级错误卡的 {message} 槽句式（details 为
//    hls.js data.details，nullish 时包内传 null → 目录「未知错误」档）；
// ③ mpegtsFatalText——mpegts 运行期 ERROR 升级错误卡的 {message} 槽句式；
// ④ setLocalHlsUnsupportedText 废除（T6 评审裁定 M23：唯一消费是 render throw，M23
//    判据应废）——本地 m3u8 throw 改挂 media.local-hls-unsupported 有码错误，译文
//    经 core errorMessageOf（dispatcher 错误卡）→ catalogs errors.media.local-hls-
//    unsupported（zh 与被废除缝的注入值逐字节等价）。
describe('ArtPlayer notice / fatal 文案族注入缝（包内英文缺省 + null 解绑）', () => {
  afterEach(() => {
    setStreamLoaderFailedNoticeText(null);
    setHlsFatalText(null);
    setMpegtsFatalText(null);
  });

  it('notice 句式：缺省英文；注入 zh 后逐字节等价；null 解绑', () => {
    expect(streamLoaderFailedNoticeText('boom')).toBe('Stream player failed to load: boom');
    // 码形态包内缺省不解析码（raw code 直进句式——有码回落契约）
    expect(streamLoaderFailedNoticeText('media.mse-unsupported')).toBe(
      'Stream player failed to load: media.mse-unsupported'
    );
    setStreamLoaderFailedNoticeText((message) => `流播放器加载失败：${message}`);
    expect(streamLoaderFailedNoticeText('boom')).toBe('流播放器加载失败：boom');
    setStreamLoaderFailedNoticeText(null);
    expect(streamLoaderFailedNoticeText('boom')).toBe('Stream player failed to load: boom');
  });

  it('HLS fatal 句式：details 有值/null 两档缺省英文；注入 zh 后逐字节等价；null 解绑', () => {
    expect(hlsFatalText('bufferStalledError')).toBe('HLS stream error: bufferStalledError');
    expect(hlsFatalText(null)).toBe('HLS stream error: unknown error');
    setHlsFatalText((details) => (details === null ? 'HLS 流错误：未知错误' : `HLS 流错误：${details}`));
    expect(hlsFatalText('bufferStalledError')).toBe('HLS 流错误：bufferStalledError');
    expect(hlsFatalText(null)).toBe('HLS 流错误：未知错误');
    setHlsFatalText(null);
    expect(hlsFatalText('otherError')).toBe('HLS stream error: otherError');
  });

  it('mpegts fatal 句式：缺省英文；注入 zh 后逐字节等价；null 解绑', () => {
    expect(mpegtsFatalText('NetworkError')).toBe('Stream playback error (NetworkError); playback stopped');
    setMpegtsFatalText((errorType) => `流播放错误（${errorType}），播放已终止`);
    expect(mpegtsFatalText('NetworkError')).toBe('流播放错误（NetworkError），播放已终止');
    setMpegtsFatalText(null);
    expect(mpegtsFatalText('OtherError')).toBe('Stream playback error (OtherError); playback stopped');
  });

  it('本地 m3u8 → render throw 改挂 media.local-hls-unsupported 有码错误（废除缝后的译文通道 = errorMessageOf）', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const source: FileSource = {
      storeId: 'localfiles:samples', storeLabel: 'samples', path: 'a.m3u8', name: 'a.m3u8',
      store: { id: 'x', displayName: () => 'x', listChildren: async () => [], read: async () => new Uint8Array() }
    };
    const err = await avRenderer
      .render(new Uint8Array(8), target, source, { ext: 'm3u8' } as never)
      .then(
        () => null,
        (e: unknown) => e
      );
    expect(err).toBeInstanceOf(Error);
    // 码身份：message 兜底 = code（core errorMessageOf 消费——目录键 errors.media.
    // local-hls-unsupported，zh 值与被废除缝的注入值逐字节等价）
    expect((err as Error).message).toBe('media.local-hls-unsupported');
    expect(isMediaError(err)).toBe(true);
    target.remove();
  });
});
