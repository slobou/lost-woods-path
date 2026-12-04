let ctx: AudioContext | null = null;

function ac() {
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

function beep(freq: number, dur: number, type: OscillatorType = "square", gain = 0.035) {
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
  step: () => beep(160, 0.03, "square", 0.02),
  swing: () => beep(320, 0.06, "sawtooth", 0.03),
  gem: () => {
    beep(660, 0.06);
    setTimeout(() => beep(880, 0.08), 40);
  },
  key: () => {
    beep(520, 0.08);
    setTimeout(() => beep(780, 0.1), 60);
  },
  hit: () => beep(110, 0.14, "sawtooth", 0.05),
  enemyHit: () => beep(240, 0.05, "triangle", 0.04),
  win: () => [392, 494, 587, 784, 880].forEach((f, i) => setTimeout(() => beep(f, 0.1), i * 80)),
  lose: () => [220, 196, 165, 130].forEach((f, i) => setTimeout(() => beep(f, 0.14, "triangle", 0.04), i * 90)),
  start: () => [262, 330, 392, 523].forEach((f, i) => setTimeout(() => beep(f, 0.07), i * 60)),
};
