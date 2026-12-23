// Sons sintetizados na hora, sem arquivos de áudio.
let ctx, master, noise, engine;
let on = true;

export function unlock() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = on ? 0.5 : 0;
    master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  ctx.resume();
}

export function setSound(value) {
  on = value;
  if (master) master.gain.setTargetAtTime(on ? 0.5 : 0, ctx.currentTime, 0.02);
}

export function startEngine() {
  if (!ctx || engine) return;
  const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 320, Q: 4 });
  const gain = new GainNode(ctx, { gain: 0.09 });
  const oscs = [0, 7].map((detune) => new OscillatorNode(ctx, { type: 'sawtooth', frequency: 55, detune }));
  oscs.forEach((o) => { o.connect(filter); o.start(); });
  filter.connect(gain).connect(master);
  engine = { filter, gain, oscs, next: ctx.currentTime, beat: 0 };
}

export function stopEngine() {
  if (!engine) return;
  const e = engine;
  engine = null;
  e.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
  e.oscs.forEach((o) => o.stop(ctx.currentTime + 0.4));
}

/** Chamada a cada quadro: ajusta o motor e agenda a linha de baixo. */
export function drive(level, boosting) {
  if (!engine) return;
  const t = ctx.currentTime;
  const f = 52 + level * 3;
  engine.oscs.forEach((o) => o.frequency.setTargetAtTime(boosting ? f * 1.6 : f, t, 0.06));
  engine.filter.frequency.setTargetAtTime(boosting ? 1100 : 320, t, 0.06);

  const notes = [0, 0, 12, 0, 3, 0, 10, 7, 0, 0, 12, 0, 5, 3, 10, 12];
  const length = 60 / (104 + level * 4) / 4;
  if (engine.next < t) engine.next = t;
  while (engine.next < t + 0.1) {
    const bar = Math.floor(engine.beat / 32) % 4;
    const root = 55 * 2 ** ([0, 0, -4, -2][bar] / 12);
    tone('square', root * 2 ** (notes[engine.beat % 16] / 12), 0, 0.055, length * 0.9, engine.next);
    if (engine.beat % 4 === 0) hiss(0.05, 6000, 0.04, engine.next);
    engine.beat++;
    engine.next += length;
  }
}

function tone(type, from, to, volume, duration, t = ctx.currentTime) {
  const o = new OscillatorNode(ctx, { type, frequency: from });
  const g = new GainNode(ctx, { gain: volume });
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + duration);
  g.gain.setValueAtTime(volume, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + duration);
}

function hiss(volume, frequency, duration, t = ctx.currentTime) {
  const n = new AudioBufferSourceNode(ctx, { buffer: noise });
  const f = new BiquadFilterNode(ctx, { type: 'lowpass', frequency });
  const g = new GainNode(ctx, { gain: volume });
  g.gain.setValueAtTime(volume, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  f.frequency.exponentialRampToValueAtTime(80, t + duration);
  n.connect(f).connect(g).connect(master);
  n.start(t, Math.random() * 0.3, duration);
}

export const sfx = {
  turn: () => ctx && tone('triangle', 520, 780, 0.12, 0.06),
  crash: () => ctx && (hiss(0.7, 3200, 0.7), tone('sawtooth', 220, 40, 0.25, 0.5)),
  won: () => ctx && [440, 554, 659, 880].forEach((f, i) => tone('square', f, 0, 0.09, 0.22, ctx.currentTime + i * 0.09)),
  count: (last) => ctx && tone('square', last ? 880 : 440, 0, 0.08, last ? 0.3 : 0.12),
};
