/** Tiny WebAudio chiptune — no ripped samples. */

let ctx: AudioContext | null = null;

function ac(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  return ctx;
}

export function unlockAudio() {
  const c = ac();
  if (c?.state === "suspended") void c.resume();
}

function beep(freq: number, dur: number, type: OscillatorType = "square", gain = 0.04) {
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export const sfx = {
  step: () => beep(180, 0.04, "square", 0.025),
  gem: () => {
    beep(520, 0.07, "square", 0.05);
    setTimeout(() => beep(780, 0.09, "square", 0.04), 50);
  },
  hit: () => beep(90, 0.18, "sawtooth", 0.06),
  win: () => {
    [392, 494, 587, 784].forEach((f, i) => setTimeout(() => beep(f, 0.12, "square", 0.05), i * 90));
  },
  lose: () => {
    [220, 180, 140].forEach((f, i) => setTimeout(() => beep(f, 0.16, "triangle", 0.05), i * 100));
  },
  start: () => {
    [262, 330, 392].forEach((f, i) => setTimeout(() => beep(f, 0.08, "square", 0.04), i * 70));
  },
};
