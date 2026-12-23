// Onde as partidas ficam guardadas. Com DATABASE_URL, no PostgreSQL. Sem ela,
// na memória: serve para desenvolver, mas tudo some quando a API reinicia.
import pg from 'pg';

const DAY = 24 * 60 * 60 * 1000;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS matches (
  id          uuid PRIMARY KEY,
  seed        integer NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  name        text,
  score       integer,
  level       integer,
  kills       integer
);
CREATE INDEX IF NOT EXISTS matches_ranking ON matches (score DESC) WHERE finished_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS matches_pending ON matches (created_at) WHERE finished_at IS NULL;`;

// A melhor partida de cada nome, sem diferenciar maiúsculas.
const BEST = `
SELECT DISTINCT ON (lower(name)) name, score, level, kills, finished_at
FROM matches WHERE finished_at IS NOT NULL
ORDER BY lower(name), score DESC, finished_at`;

export function postgresStore(url) {
  const pool = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 3000 });
  // Sem este ouvinte, uma queda do banco derrubaria a API inteira.
  pool.on('error', (err) => log('error', 'conexão com o banco perdida', { err: err.message }));

  // Cria as tabelas no primeiro uso; se o banco ainda não subiu, tenta de novo
  // na próxima chamada.
  let ready;
  const query = async (sql, args) => {
    ready ??= migrate(pool).catch((err) => { ready = undefined; throw err; });
    await ready;
    return pool.query(sql, args);
  };

  return {
    kind: 'postgres',
    ping: () => query('SELECT 1'),
    close: () => pool.end(),
    async create(id, seed) {
      await query(`DELETE FROM matches WHERE finished_at IS NULL AND created_at < now() - interval '1 day'`);
      await query('INSERT INTO matches (id, seed) VALUES ($1, $2)', [id, seed]);
    },
    async pending(id) {
      const { rows } = await query('SELECT seed FROM matches WHERE id = $1 AND finished_at IS NULL', [id]);
      return rows[0];
    },
    // Devolve false se outra requisição já encerrou esta partida.
    async finish(id, { name, score, level, kills }) {
      const r = await query(
        `UPDATE matches SET finished_at = now(), name = $2, score = $3, level = $4, kills = $5
         WHERE id = $1 AND finished_at IS NULL`, [id, name, score, level, kills]);
      return r.rowCount === 1;
    },
    async ranking(limit) {
      const { rows } = await query(
        `SELECT name, score, level, kills FROM (${BEST}) b ORDER BY score DESC, finished_at LIMIT $1`, [limit]);
      return rows;
    },
    async position(score) {
      const { rows } = await query(`SELECT count(*)::int + 1 AS n FROM (${BEST}) b WHERE score > $1`, [score]);
      return rows[0].n;
    },
  };
}

async function migrate(pool) {
  const client = await pool.connect();
  try {
    // A trava evita que duas cópias da API criem as tabelas ao mesmo tempo.
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(727274)');
    await client.query(SCHEMA);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export function memoryStore() {
  const matches = new Map();
  const best = () => {
    const byName = new Map();
    for (const m of matches.values()) {
      const key = m.name?.toLowerCase();
      if (m.finishedAt && !(byName.get(key)?.score >= m.score)) byName.set(key, m);
    }
    return [...byName.values()].sort((a, b) => b.score - a.score || a.finishedAt - b.finishedAt);
  };
  return {
    kind: 'memory',
    async ping() {},
    async close() {},
    async create(id, seed) {
      for (const [k, m] of matches) if (!m.finishedAt && m.createdAt < Date.now() - DAY) matches.delete(k);
      matches.set(id, { seed, createdAt: Date.now() });
    },
    async pending(id) {
      const m = matches.get(id);
      return m && !m.finishedAt ? { seed: m.seed } : undefined;
    },
    async finish(id, result) {
      const m = matches.get(id);
      if (!m || m.finishedAt) return false;
      Object.assign(m, result, { finishedAt: Date.now() });
      return true;
    },
    async ranking(limit) {
      return best().slice(0, limit).map(({ name, score, level, kills }) => ({ name, score, level, kills }));
    },
    async position(score) {
      return best().filter((m) => m.score > score).length + 1;
    },
  };
}

/** Um evento por linha, em JSON, na saída padrão: fácil de coletar depois. */
export function log(level, msg, extra = {}) {
  console.log(JSON.stringify({ time: new Date().toISOString(), level, service: 'api', msg, ...extra }));
}
