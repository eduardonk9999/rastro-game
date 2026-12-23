// Rotas da API. Recebe onde guardar os dados, para os testes usarem a memória.
import http from 'node:http';
import { randomInt, randomUUID } from 'node:crypto';
import { replay } from '../game/sim.js';
import { log } from './store.js';

const MAX_BODY = 512 * 1024;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function createApp(store) {
  const routes = {
    // healthz: o processo está vivo? readyz: consegue atender agora?
    'GET /healthz': async () => [200, { status: 'ok' }],
    'GET /readyz': async () => {
      try {
        await store.ping();
      } catch {
        throw new HttpError(503, 'Sem conexão com o banco.');
      }
      return [200, { status: 'ok' }];
    },

    'GET /api/ranking': async () => [200, await store.ranking(10)],

    // O servidor sorteia a semente, que define como os inimigos se comportam.
    'POST /api/matches': async () => {
      const match = { id: randomUUID(), seed: randomInt(2 ** 31) };
      await store.create(match.id, match.seed);
      return [201, match];
    },

    // O navegador manda os comandos, nunca a pontuação. A API repete a partida
    // e calcula ela mesma, então não adianta inventar um número.
    'POST /api/matches/:id/finish': async (req, id) => {
      const { name, inputs } = await readJson(req);
      const player = cleanName(name);
      if (!player) throw new HttpError(400, 'Escolha um nome de 1 a 16 caracteres.');
      const match = await store.pending(id);
      if (!match) throw new HttpError(404, 'Partida não encontrada ou já encerrada.');

      const start = performance.now();
      const end = replay(match.seed, inputs);
      const replayMs = Math.round(performance.now() - start);
      if (!end) {
        log('warn', 'partida recusada', { id, replay_ms: replayMs });
        throw new HttpError(422, 'Os comandos não correspondem a uma partida válida.');
      }
      const result = { name: player, score: end.score, level: end.level, kills: end.kills };
      if (!(await store.finish(id, result))) throw new HttpError(409, 'Partida já encerrada.');
      log('info', 'partida encerrada', { id, ...result, replay_ms: replayMs });
      return [200, { ...result, position: await store.position(result.score) }];
    },
  };

  return http.createServer(async (req, res) => {
    const start = performance.now();
    const path = req.url.split('?')[0];
    const [, id] = path.match(/^\/api\/matches\/([^/]+)\/finish$/) ?? [];
    const route = id ? '/api/matches/:id/finish' : path;
    let status, body;
    try {
      const handler = Object.hasOwn(routes, `${req.method} ${route}`) && routes[`${req.method} ${route}`];
      if (!handler || (id && !UUID.test(id))) throw new HttpError(404, 'Rota não encontrada.');
      [status, body] = await handler(req, id);
    } catch (err) {
      status = err.status ?? 500;
      body = { error: err.status ? err.message : 'Erro interno.' };
      if (!err.status) log('error', 'erro na requisição', { route, err: err.message });
    }
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
    if (path.startsWith('/api/')) {
      log('info', 'requisição', { method: req.method, route, status, ms: Math.round(performance.now() - start) });
    }
  });
}

function cleanName(name) {
  if (typeof name !== 'string') return '';
  const clean = name.normalize('NFC').replace(/[\p{C}\s]+/gu, ' ').trim();
  return [...clean].length <= 16 ? clean : '';
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'Partida grande demais.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString());
    if (value && typeof value === 'object') return value;
  } catch { /* cai no erro abaixo */ }
  throw new HttpError(400, 'Envie um JSON com "name" e "inputs".');
}
