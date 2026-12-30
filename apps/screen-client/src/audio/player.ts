/**
 * 大螢幕的 Web Audio 播放器：音樂淡入淡出與循環、音效、壓低音樂、音量。
 * 缺檔或解碼失敗一律靜音略過（靜態服務找不到檔案時回 index.html＋200，只能靠解碼判斷）。
 */
import type { AudioSettings, PublicView, VisualAction } from '@tavern/protocol';
import manifest from '../assets/audio/audio-manifest.json';
import {
  actionCue,
  createPicker,
  landingCue,
  musicFor,
  musicLevel,
  viewCues,
  type MusicId,
} from './cues.ts';

const URLS = import.meta.glob<string>('../assets/audio/*.ogg', {
  eager: true,
  query: '?url',
  import: 'default',
});
const FADE = 1.5;

export interface SoundOptions {
  settings: AudioSettings;
  serverNow: () => number;
  /** 解鎖狀態改變：重畫提示 */
  onLock: () => void;
  /** 測試用 */
  context?: () => AudioContext;
  load?: (url: string) => Promise<ArrayBuffer>;
}

const download = (url: string) => fetch(url).then((r) => r.arrayBuffer());

function ramp(ctx: AudioContext, gain: GainNode, to: number, seconds: number): void {
  const t = ctx.currentTime;
  gain.gain.cancelScheduledValues(t);
  gain.gain.setValueAtTime(gain.gain.value, t);
  gain.gain.linearRampToValueAtTime(to, t + seconds);
}

export function createSound(o: SoundOptions) {
  let ctx: AudioContext;
  try {
    ctx = o.context ? o.context() : new AudioContext();
  } catch {
    return silent;
  }
  const node = (to: AudioNode) => {
    const g = ctx.createGain();
    g.connect(to);
    return g;
  };
  const musicBus = node(ctx.destination);
  const duck = node(musicBus);
  const sfxBus = node(ctx.destination);

  const buffers = new Map<string, Promise<AudioBuffer | null>>();
  const buffer = (file: string) => {
    let b = buffers.get(file);
    if (!b) {
      const url = URLS[`../assets/audio/${file}`];
      b = url
        ? (o.load ?? download)(url)
            .then((data) => ctx.decodeAudioData(data))
            .catch(() => null)
        : Promise.resolve(null);
      buffers.set(file, b);
    }
    return b;
  };
  for (const s of manifest.sfx) for (const f of s.files) void buffer(f);

  const pick = createPicker();
  let view: PublicView | null = null;
  let settings = o.settings;
  let ducks = 0;

  const level = (seconds: number) => {
    if (view) ramp(ctx, duck, musicLevel(view, ducks > 0), seconds);
  };
  const volume = (s: AudioSettings) => {
    settings = s;
    const master = s.muted ? 0 : s.master / 100;
    musicBus.gain.value = (master * s.music) / 100;
    sfxBus.gain.value = (master * s.sfx) / 100;
  };
  volume(settings);

  const play = (id: string) => {
    const def = manifest.sfx.find((s) => s.id === id);
    // 還沒解鎖時排進去的聲音會在解鎖瞬間一起爆出來，直接略過
    if (!def || ctx.state !== 'running') return;
    const file = pick(id, def.files, performance.now());
    if (!file) return;
    void buffer(file).then((data) => {
      if (!data) return;
      const source = ctx.createBufferSource();
      source.buffer = data;
      source.connect(sfxBus);
      if (def.duckMusic) {
        ducks += 1;
        level(0.15);
        source.onended = () => {
          ducks -= 1;
          level(1);
        };
      }
      source.start();
    });
  };

  let wanted: MusicId | null = null;
  let playing: {
    id: MusicId;
    source: AudioBufferSourceNode;
    gain: GainNode;
    loopEnd: number;
    /** 這首從第 0 秒起算的時鐘位置 */
    origin: number;
  } | null = null;
  /** 遊戲音樂被聖物音樂打斷時的位置 */
  let resumeAt = 0;

  const music = (id: MusicId) => {
    if (id === wanted) return;
    wanted = id;
    const old = playing;
    playing = null;
    if (old) {
      if (old.id === 'music_game') resumeAt = (ctx.currentTime - old.origin) % old.loopEnd;
      ramp(ctx, old.gain, 0, FADE);
      old.source.stop(ctx.currentTime + FADE);
    }
    const def = manifest.music.find((m) => m.id === id);
    if (!def) return;
    void buffer(def.file).then((data) => {
      if (!data || wanted !== id || playing) return;
      const offset = id === 'music_game' ? resumeAt : 0;
      const gain = node(duck);
      gain.gain.value = 0;
      const source = ctx.createBufferSource();
      source.buffer = data;
      source.loop = true;
      source.loopStart = def.loopStart;
      source.loopEnd = def.loopEnd;
      source.connect(gain);
      source.start(0, offset);
      ramp(ctx, gain, 1, FADE);
      playing = { id, source, gain, loopEnd: def.loopEnd, origin: ctx.currentTime - offset };
    });
  };

  let ticks: ReturnType<typeof setTimeout>[] = [];
  let endsAt: number | null = null;
  const countdown = (next: number | null) => {
    if (next === endsAt) return;
    endsAt = next;
    ticks.forEach(clearTimeout);
    ticks = [];
    if (next === null) return;
    for (let s = 5; s >= 1; s--) {
      const delay = next - o.serverNow() - s * 1000;
      if (delay >= 0) ticks.push(setTimeout(() => play('tick'), delay));
    }
  };

  const unlock = () => {
    if (ctx.state === 'suspended') void ctx.resume();
  };
  globalThis.addEventListener?.('keydown', unlock);
  globalThis.addEventListener?.('pointerdown', unlock);
  ctx.onstatechange = o.onLock;

  return {
    get locked() {
      return ctx.state === 'suspended';
    },
    volume,
    play,
    action(a: VisualAction) {
      const cue = actionCue(a);
      if (cue) play(cue);
    },
    landed(tileId: number) {
      const cue = landingCue(tileId);
      if (cue) play(cue);
    },
    /** 畫面上的投影換了：選曲、壓低音量、公開值改變的音效 */
    view(next: PublicView) {
      if (next === view) return;
      const cues = viewCues(view, next);
      view = next;
      music(musicFor(next));
      level(0.3);
      countdown(next.endCountdown?.endsAt ?? null);
      cues.forEach(play);
    },
    /** 斷線：重新連上的第一份投影不補播 */
    reset() {
      view = null;
    },
  };
}

export type Sound = ReturnType<typeof createSound>;

const silent = {
  locked: false,
  volume: () => undefined,
  play: () => undefined,
  action: () => undefined,
  landed: () => undefined,
  view: () => undefined,
  reset: () => undefined,
};
