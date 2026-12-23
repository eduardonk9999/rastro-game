import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, startRound, step, MAX_TICKS } from '../game/sim.js';
import { createApp } from './app.js';
import { memoryStore, postgresStore } from './store.js';

// Com TEST_DATABASE_URL, os mesmos testes rodam também no PostgreSQL.
const stores = { memória: memoryStore };
if (process.env.TEST_DATABASE_URL) stores.postgres = () => postgresStore(process.env.TEST_DATABASE_URL);

// Partida simples: vira uma vez em cada rodada, em um passo diferente.
function play(seed, turnAt) {
  const s = createMatch(seed);
  const inputs = [];
  while (s.phase !== 'over' && s.tick < MAX_TICKS) {
    if (s.phase !== 'run') startRound(s);
    const commands = s.roundTick === turnAt ? [1] : [];
    for (const c of commands) inputs.push(s.tick + 1, c);
    step(s, commands);
  }
  return { inputs, score: s.score };
}

for (const [kind, make] of Object.entries(stores)) {
  test(`API com ${kind}`, async (t) => {
    const store = make();
    const server = createApp(store).listen(0);
    t.after(async () => { server.close(); await store.close(); });
    const call = async (method, path, body) => {
      const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method, body: body && JSON.stringify(body) });
      return [r.status, await r.json()];
    };
    const tag = Math.random().toString(36).slice(2, 8);

    assert.equal((await call('GET', '/readyz'))[0], 200);

    const [created, match] = await call('POST', '/api/matches');
    assert.equal(created, 201);
    const game = play(match.seed, 10);
    const url = `/api/matches/${match.id}/finish`;

    assert.equal((await call('POST', url, { name: '  ', inputs: game.inputs }))[0], 400);
    assert.equal((await call('POST', url, { name: 'x'.repeat(17), inputs: game.inputs }))[0], 400);
    assert.equal((await call('POST', url, { name: tag, inputs: [1, 99] }))[0], 422);

    // Uma pontuação enviada pelo navegador é ignorada.
    const [ok, result] = await call('POST', url, { name: ` ${tag} `, inputs: game.inputs, score: 999999 });
    assert.equal(ok, 200);
    assert.equal(result.score, game.score);
    assert.equal(result.name, tag);
    assert.ok(result.position >= 1);
    assert.equal((await call('POST', url, { name: tag, inputs: game.inputs }))[0], 404); // só uma vez

    // O mesmo nome aparece uma vez só, com a melhor partida.
    const [, again] = await call('POST', '/api/matches');
    const second = play(again.seed, 20);
    await call('POST', `/api/matches/${again.id}/finish`, { name: tag.toUpperCase(), inputs: second.inputs });
    const [, ranking] = await call('GET', '/api/ranking');
    const mine = ranking.filter((r) => r.name.toLowerCase() === tag);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].score, Math.max(game.score, second.score));

    assert.equal((await call('GET', '/api/nada'))[0], 404);
    assert.equal((await call('POST', '/api/matches/xyz/finish', {}))[0], 404);
  });
}
