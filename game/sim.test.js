import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, startRound, step, decide, replay, W, H, LIVES, BOOST_ON } from './sim.js';

/** Joga uma partida com um piloto e grava os comandos, como faz o navegador. */
export function play(seed, pilot) {
  const s = createMatch(seed);
  const inputs = [];
  while (s.phase !== 'over') {
    if (s.phase !== 'run') startRound(s);
    const commands = pilot(s);
    for (const c of commands) inputs.push(s.tick + 1, c);
    step(s, commands);
  }
  return { s, inputs };
}

// Piloto simples que não usa o sorteio do jogo: desvia quando há algo à frente.
export function dodger(s) {
  const r = s.riders[0];
  const open = (d) => {
    let n = 0, x = r.x, y = r.y;
    for (;;) {
      x += [0, 1, 0, -1][d]; y += [-1, 0, 1, 0][d];
      if (x < 0 || y < 0 || x >= W || y >= H || s.grid[y * W + x]) return n;
      n++;
    }
  };
  const out = s.roundTick === 5 ? [BOOST_ON] : [];
  if (open(r.dir) > 2) return out;
  const l = (r.dir + 3) & 3, q = (r.dir + 1) & 3;
  return [...out, open(l) > open(q) ? l : q];
}

test('repetir a partida dá exatamente o mesmo resultado', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { s, inputs } = play(seed, dodger);
    const r = replay(seed, inputs);
    assert.ok(r, `semente ${seed}`);
    assert.deepEqual([r.score, r.level, r.kills, r.tick], [s.score, s.level, s.kills, s.tick]);
  }
});

test('seguir reto até a parede custa todas as vidas', () => {
  const { s } = play(1, () => []);
  assert.equal(s.lives, 0);
  assert.ok(s.tick >= LIVES * 10);
});

test('comandos inválidos são recusados', () => {
  assert.equal(replay(1, 'x'), null);
  assert.equal(replay(1, [1]), null);
  assert.equal(replay(1, [1, 9]), null);
  assert.equal(replay(1, [5, 1, 4, 0]), null); // fora de ordem
  assert.equal(replay(1, [1.5, 1]), null);
  assert.equal(replay(1, [39999, 1]), null); // depois do fim da partida
});

test('meia-volta é ignorada e a parede de quem bate some', () => {
  const s = createMatch(3);
  step(s, [2]);
  assert.equal(s.riders[0].dir, 0);
  while (s.riders.every((r) => r.alive)) step(s, [decide(s, 0)]);
  const dead = s.riders.findIndex((r) => !r.alive);
  assert.ok(!s.grid.includes(dead + 1));
});

test('turbo anda dois quadrados e gasta energia', () => {
  const s = createMatch(1);
  const y = s.riders[0].y;
  step(s, [BOOST_ON]);
  assert.equal(y - s.riders[0].y, 2);
  assert.ok(s.energy < 100);
});
