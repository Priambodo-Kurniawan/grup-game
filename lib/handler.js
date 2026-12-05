// Satu pintu untuk semua aksi game; dipakai oleh fungsi Vercel (api/game.js) dan server lokal.
import { getBackend } from "./store.js";
import { msg, normLang } from "./messages.js";
import { GameError, applyAction, beginGeneration, finishGeneration, makeCode, newGame, publicState, clean } from "./game.js";
import { generateQuestions } from "./ai.js";

const MAX_RETRIES = 12;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Baca game, jalankan fn, simpan dengan cek versi (optimistic locking).
 * Jika ada penulis lain yang lebih dulu, ulangi dari data terbaru.
 */
async function withGame(code, fn) {
  const store = getBackend();
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const row = await store.load(code);
    if (!row) throw new GameError("room_not_found");
    const { game, version } = row;
    const out = fn(game, Date.now()) || {};
    if (out.readOnly) return { ...out, state: publicState(game, version) };
    if (await store.save(code, version, game, publicState(game, version + 1))) {
      return { ...out, state: publicState(game, version + 1) };
    }
    await sleep(20 + Math.random() * 60 * (attempt + 1));
  }
  throw new GameError("server_busy");
}

async function createRoom(body) {
  const store = getBackend();
  for (let i = 0; i < 8; i++) {
    const code = makeCode();
    const game = newGame(code, body.names, body.n, Date.now(), normLang(body.lang));
    if (await store.create(code, game, publicState(game, 1))) {
      return { code, hostToken: game.hostToken, state: publicState(game, 1) };
    }
  }
  throw new GameError("create_failed");
}

async function generate(code, body) {
  const started = await withGame(code, (g, now) => ({ result: beginGeneration(g, body, now) }));
  const { items, round, genStartedAt } = started.result;
  const names = started.state.names;
  const { byId, usedAI, error } = await generateQuestions(items, names, started.state.lang);
  const note = { ai: usedAI, ...(error ? { error } : {}) };
  return withGame(code, (g, now) => {
    if (!finishGeneration(g, { items, byId, note, round, genStartedAt }, now)) return { readOnly: true };
    return {};
  });
}

/** @returns {Promise<{status:number, body:object}>} */
export async function handle(body) {
  try {
    if (!body || typeof body !== "object") throw new GameError("bad_request");
    const action = String(body.action || "");
    let out;
    if (action === "create") out = await createRoom(body);
    else {
      const code = clean(body.code, 10).toUpperCase();
      if (!/^[A-Z0-9]{4,8}$/.test(code)) throw new GameError("bad_code");
      if (action === "generate") out = await generate(code, body);
      else out = await withGame(code, (g, now) => applyAction(g, action, body, now));
    }
    return { status: 200, body: { ok: true, ...(out.result || {}), ...(out.code ? { code: out.code, hostToken: out.hostToken } : {}), state: out.state, now: Date.now() } };
  } catch (err) {
    const lang = body?.lang;
    if (err instanceof GameError) return { status: 400, body: { error: msg(lang, err.key, err.vars), now: Date.now() } };
    console.error(err);
    return { status: 500, body: { error: msg(lang, "server_error"), now: Date.now() } };
  }
}
