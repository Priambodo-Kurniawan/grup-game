// Server lokal untuk mencoba tanpa Supabase: `npm run dev`, lalu buka http://localhost:3000
// State disimpan di memori dan realtime memakai Server-Sent Events.
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import gameApi from "./api/game.js";
import configApi from "./api/config.js";
import { getBackend } from "./lib/store.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(here, "public")));
app.post("/api/game", gameApi);
app.get("/api/config", configApi);

app.get("/api/stream", async (req, res) => {
  const store = getBackend();
  if (!store.events) return res.status(404).end();
  const code = String(req.query.code || "").toUpperCase();
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
  const send = (state) => res.write(`data: ${JSON.stringify(state)}\n\n`);
  const current = await store.getState(code);
  if (current) send(current);
  store.events.on(code, send);
  const ping = setInterval(() => res.write(": ping\n\n"), 20000);
  req.on("close", () => {
    clearInterval(ping);
    store.events.off(code, send);
  });
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`Mode lokal: http://localhost:${port}`));
