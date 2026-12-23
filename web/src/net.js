// Conversa com a API. Se ela estiver fora do ar, o jogo continua funcionando e
// o ranking passa a ser só deste navegador.

const LOCAL = 'rastro.ranking';

async function call(path, options) {
  const res = await fetch(`/api${path}`, { signal: AbortSignal.timeout(8000), ...options });
  const isJson = res.headers.get('content-type')?.includes('json');
  const body = isJson ? await res.json() : null;
  if (!res.ok || !body) throw Object.assign(new Error(body?.error ?? 'A API não respondeu.'), { status: body ? res.status : 0 });
  return body;
}

export function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
export function keep(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sem armazenamento, segue o jogo */ }
}

export async function newMatch() {
  try {
    return await call('/matches', { method: 'POST' });
  } catch {
    return { id: null, seed: Math.floor(Math.random() * 2 ** 31) };
  }
}

export async function ranking() {
  try {
    return { online: true, rows: await call('/ranking') };
  } catch {
    return { online: false, rows: load(LOCAL, []) };
  }
}

/** Salva a partida e devolve { position, online }. */
export async function save(match, name, inputs, result) {
  if (match.id) {
    const body = JSON.stringify({ name, inputs });
    return { online: true, ...(await call(`/matches/${match.id}/finish`, { method: 'POST', body })) };
  }
  const rows = load(LOCAL, []).filter((r) => r.name.toLowerCase() !== name.toLowerCase() || r.score > result.score);
  if (!rows.some((r) => r.name.toLowerCase() === name.toLowerCase())) rows.push({ name, ...result });
  rows.sort((a, b) => b.score - a.score);
  keep(LOCAL, rows.slice(0, 10));
  return { online: false, position: rows.filter((r) => r.score > result.score).length + 1 };
}
