// Regras do jogo, sem nada de tela, som ou rede. O navegador usa este arquivo
// para jogar, e a API usa o mesmo arquivo para repetir a partida e calcular a
// pontuação. Por isso tudo aqui é determinístico: mesma semente e mesmos
// comandos sempre dão o mesmo resultado (nada de Math.random ou relógio).

export const W = 88;
export const H = 56;
export const LIVES = 3;
export const MAX_ENERGY = 100;
export const MAX_TICKS = 40000; // cerca de meia hora de jogo

// Direções: 0 cima, 1 direita, 2 baixo, 3 esquerda.
export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];

// Comandos do jogador: 0 a 3 viram a moto; estes ligam e desligam o turbo.
export const BOOST_ON = 4;
export const BOOST_OFF = 5;

const STARTS = [
  { x: 44, y: 50, dir: 0 }, // jogador, embaixo
  { x: 44, y: 5, dir: 2 },
  { x: 24, y: 5, dir: 2 },
  { x: 64, y: 5, dir: 2 },
];

/** Duração de um passo, em milissegundos: cada fase é um pouco mais rápida. */
export const tickMs = (level) => Math.max(34, 62 - 3 * level);

export function createMatch(seed) {
  const s = {
    rng: seed | 0,
    tick: 0, // passos desde o começo da partida
    roundTick: 0,
    level: 1,
    lives: LIVES,
    score: 0,
    kills: 0,
    energy: MAX_ENERGY,
    boosting: false,
    phase: 'run', // run, won, lost ou over
    grid: new Uint8Array(W * H), // 0 vazio; n = parede da moto n-1
    riders: [],
  };
  startRound(s);
  return s;
}

/** Monta a arena. Chamada depois de cada fase vencida ou vida perdida. */
export function startRound(s) {
  s.grid.fill(0);
  s.roundTick = 0;
  s.energy = MAX_ENERGY;
  s.boosting = false;
  s.phase = 'run';
  const enemies = Math.min(3, s.level);
  s.riders = STARTS.slice(0, enemies + 1).map((p) => ({
    x: p.x, y: p.y, dir: p.dir,
    px: p.x, py: p.y, // posição no passo anterior, para animar
    alive: true,
    path: [p.x, p.y], // pontos onde a parede dobra
  }));
  s.riders.forEach((r, i) => { s.grid[r.y * W + r.x] = i + 1; });
}

/**
 * Avança um passo. `commands` são os comandos do jogador neste passo.
 * Devolve o que aconteceu, para a tela e o som reagirem.
 */
export function step(s, commands = []) {
  if (s.phase !== 'run') return [];
  const events = [];
  s.tick++;
  s.roundTick++;

  for (const c of commands) {
    if (c === BOOST_ON) s.boosting = true;
    else if (c === BOOST_OFF) s.boosting = false;
    else if (turn(s.riders[0], c)) events.push({ type: 'turn', rider: 0 });
  }
  for (let i = 1; i < s.riders.length; i++) {
    if (s.riders[i].alive) turn(s.riders[i], decide(s, i));
  }

  const fast = s.boosting && s.energy > 0;
  s.energy = fast ? Math.max(0, s.energy - 2) : Math.min(MAX_ENERGY, s.energy + 0.25);
  if (s.energy === 0) s.boosting = false;

  for (const r of s.riders) { r.px = r.x; r.py = r.y; }
  advance(s, () => true, events);
  if (fast && s.riders[0].alive) advance(s, (i) => i === 0, events);

  if (!s.riders[0].alive) {
    s.lives--;
    s.phase = s.lives > 0 ? 'lost' : 'over';
  } else if (s.riders.every((r, i) => i === 0 || !r.alive)) {
    const bonus = 250 * s.level + Math.max(0, 600 - s.roundTick);
    s.score += bonus;
    s.phase = 'won';
    s.level++;
    events.push({ type: 'won', bonus });
  }
  if (s.tick >= MAX_TICKS) s.phase = 'over';
  return events;
}

// Vira a moto. Seguir reto ou dar meia-volta não faz nada.
function turn(r, dir) {
  if (((dir ^ r.dir) & 1) === 0) return false;
  r.dir = dir;
  r.path.push(r.x, r.y);
  return true;
}

const free = (s, x, y) => x >= 0 && y >= 0 && x < W && y < H && s.grid[y * W + x] === 0;

// Move um quadrado, ao mesmo tempo, todas as motos escolhidas por `moves`.
function advance(s, moves, events) {
  const next = s.riders.map((r, i) =>
    r.alive && moves(i) ? { i, x: r.x + DX[r.dir], y: r.y + DY[r.dir] } : null).filter(Boolean);
  const crashed = next.filter((a) =>
    !free(s, a.x, a.y) || next.some((b) => b !== a && b.x === a.x && b.y === a.y));

  for (const m of next) {
    if (crashed.includes(m)) continue;
    const r = s.riders[m.i];
    r.x = m.x;
    r.y = m.y;
    s.grid[m.y * W + m.x] = m.i + 1;
  }
  for (const { i } of crashed) {
    s.riders[i].alive = false;
    // A parede de quem bateu some e abre espaço.
    for (let k = 0; k < s.grid.length; k++) if (s.grid[k] === i + 1) s.grid[k] = 0;
    let points = 0;
    if (i > 0) {
      points = 100 * s.level;
      s.score += points;
      s.kills++;
    }
    events.push({ type: 'crash', rider: i, points });
  }
}

// ---------------------------------------------------------------- inimigos

function random(s) { // mulberry32
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Escolhe a direção de uma moto controlada pelo computador. Também pilota a
 * moto 0 na demonstração da página inicial.
 */
export function decide(s, i) {
  const me = s.riders[i];
  const skill = i === 0 ? 8 : Math.min(8, s.level);
  const target = i === 0 ? s.riders.find((r, k) => k > 0 && r.alive) ?? me : s.riders[0];

  let ahead = 0;
  while (ahead < 10 && free(s, me.x + DX[me.dir] * (ahead + 1), me.y + DY[me.dir] * (ahead + 1))) ahead++;
  const near = Math.abs(target.x - me.x) + Math.abs(target.y - me.y) < 14;
  const roll = random(s);
  const mustThink = ahead <= 1 + (skill >> 1);
  if (!mustThink && roll > (near ? 0.1 + skill * 0.03 : 0.06)) return me.dir;

  // Mira à frente do alvo, para cortar o caminho em vez de só perseguir.
  const lead = 4 + skill;
  const tx = target.x + DX[target.dir] * lead;
  const ty = target.y + DY[target.dir] * lead;

  let best = me.dir;
  let bestValue = -Infinity;
  for (const dir of [me.dir, (me.dir + 1) & 3, (me.dir + 3) & 3]) {
    const x = me.x + DX[dir];
    const y = me.y + DY[dir];
    if (!free(s, x, y)) continue;
    // Quanto mais hábil, mais longe enxerga becos sem saída.
    const space = openSpace(s, x, y, 40 + skill * 45);
    const distance = Math.abs(tx - x - DX[dir] * 3) + Math.abs(ty - y - DY[dir] * 3);
    let wall = 0;
    while (wall < 6 && free(s, x + DX[dir] * (wall + 1), y + DY[dir] * (wall + 1))) wall++;
    const value = space * 4 + wall * 6 - distance * (0.6 + skill * 0.15) + (dir === me.dir ? 5 : 0) + random(s) * 8;
    if (value > bestValue) { bestValue = value; best = dir; }
  }
  return best;
}

const seen = new Uint32Array(W * H);
const queue = new Int32Array(W * H);
let mark = 0;

// Conta quadrados livres alcançáveis a partir de (x, y), até `limit`.
function openSpace(s, x, y, limit) {
  mark++;
  let head = 0;
  let tail = 0;
  queue[tail++] = y * W + x;
  seen[y * W + x] = mark;
  while (head < tail && tail < limit) {
    const c = queue[head++];
    const cx = c % W;
    const cy = (c - cx) / W;
    for (let d = 0; d < 4; d++) {
      const nx = cx + DX[d];
      const ny = cy + DY[d];
      const n = ny * W + nx;
      if (free(s, nx, ny) && seen[n] !== mark) { seen[n] = mark; queue[tail++] = n; }
    }
  }
  return Math.min(tail, limit);
}

// ------------------------------------------------------------ verificação

/**
 * Repete uma partida inteira. `inputs` é uma lista plana [passo, comando, ...]
 * em ordem. Devolve o estado final, ou null se os comandos forem inválidos ou
 * se a partida não tiver terminado.
 */
export function replay(seed, inputs) {
  if (!Array.isArray(inputs) || inputs.length % 2) return null;
  for (let i = 0; i < inputs.length; i += 2) {
    const [tick, cmd] = [inputs[i], inputs[i + 1]];
    if (!Number.isInteger(tick) || tick < 1 || (i && tick < inputs[i - 2])) return null;
    if (!Number.isInteger(cmd) || cmd < 0 || cmd > BOOST_OFF) return null;
  }
  const s = createMatch(seed);
  let k = 0;
  while (s.phase !== 'over') {
    if (s.phase !== 'run') startRound(s);
    const commands = [];
    while (k < inputs.length && inputs[k] === s.tick + 1) { commands.push(inputs[k + 1]); k += 2; }
    step(s, commands);
  }
  return k === inputs.length ? s : null;
}
