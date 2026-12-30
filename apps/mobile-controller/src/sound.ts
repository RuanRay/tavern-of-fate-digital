/**
 * 手機提示音與按鈕聲。只有放在 [data-sound] 底下的按鈕會出聲（公開操作）。
 * 用 fetch＋decodeAudioData，缺檔或解碼失敗一律靜音略過。
 */
import manifest from './assets/audio/audio-manifest.json';
import { loadPromptSound } from './prompt-sound.ts';

const URLS = import.meta.glob<string>('./assets/audio/*.m4a', {
  eager: true,
  query: '?url',
  import: 'default',
});

let ctx: AudioContext | null = null;
const buffers = new Map<string, Promise<AudioBuffer | null>>();

function load(c: AudioContext, file: string): Promise<AudioBuffer | null> {
  let b = buffers.get(file);
  if (!b) {
    const url = URLS[`./assets/audio/${file}`];
    b = url
      ? fetch(url)
          .then((r) => r.arrayBuffer())
          .then((data) => c.decodeAudioData(data))
          .catch(() => null)
      : Promise.resolve(null);
    buffers.set(file, b);
  }
  return b;
}

/** 瀏覽器要使用者點過畫面才肯出聲 */
function unlock(): void {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      for (const s of manifest.sfx) for (const f of s.files) void load(ctx, f);
    }
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    ctx = null;
  }
}

export function play(id: string): void {
  const { on, volume } = loadPromptSound();
  const file = manifest.sfx.find((s) => s.id === id)?.files[0];
  const c = ctx;
  if (!on || !file || c?.state !== 'running') return;
  void load(c, file).then((buffer) => {
    if (!buffer) return;
    const gain = c.createGain();
    gain.gain.value = volume / 100;
    gain.connect(c.destination);
    const source = c.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);
    source.start();
  });
}

/** 元素在公開操作區裡才出聲 */
export function playIn(el: Element | null, id: string): void {
  if (el?.closest('[data-sound]')) play(id);
}

export function installSound(): void {
  const button = (e: Event) => (e.target as Element | null)?.closest('button') ?? null;
  document.addEventListener(
    'pointerdown',
    (e) => {
      unlock();
      const b = button(e);
      if (b?.disabled) playIn(b, 'p_deny');
    },
    true,
  );
  document.addEventListener(
    'click',
    (e) => {
      const b = button(e);
      // 長按按鈕完成時另有 p_hold
      if (b && !b.classList.contains('hold')) playIn(b, 'p_tap');
    },
    true,
  );
}
