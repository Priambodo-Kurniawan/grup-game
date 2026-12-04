// Penyimpanan state game. Produksi: Supabase (Postgres). Lokal: memori (hanya untuk `npm run dev`).
import { EventEmitter } from "node:events";
import { createClient } from "@supabase/supabase-js";

function supabaseBackend(url, key) {
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return {
    async load(code) {
      const { data, error } = await sb.from("room_secrets").select("data, version").eq("code", code).maybeSingle();
      if (error) throw error;
      return data ? { game: data.data, version: data.version } : null;
    },
    async create(code, game, state) {
      const { data, error } = await sb.rpc("create_room", { p_code: code, p_data: game, p_state: state });
      if (error) throw error;
      return data === true;
    },
    async save(code, version, game, state) {
      const { data, error } = await sb.rpc("save_room", { p_code: code, p_version: version, p_data: game, p_state: state });
      if (error) throw error;
      return data === true;
    },
  };
}

function memoryBackend() {
  const rooms = new Map();
  const events = new EventEmitter();
  events.setMaxListeners(0);
  return {
    events,
    async load(code) {
      const r = rooms.get(code);
      return r ? { game: structuredClone(r.game), version: r.version } : null;
    },
    async create(code, game, state) {
      if (rooms.has(code)) return false;
      rooms.set(code, { game: structuredClone(game), version: 1, state });
      events.emit(code, state);
      return true;
    },
    async save(code, version, game, state) {
      const r = rooms.get(code);
      if (!r || r.version !== version) return false;
      rooms.set(code, { game: structuredClone(game), version: version + 1, state });
      events.emit(code, state);
      return true;
    },
    async getState(code) {
      return rooms.get(code)?.state ?? null;
    },
  };
}

let backend = null;
export function getBackend() {
  if (backend) return backend;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (url && key) backend = supabaseBackend(url, key);
  else if (process.env.VERCEL) throw new Error("SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY belum diisi di Vercel.");
  else backend = memoryBackend();
  return backend;
}
