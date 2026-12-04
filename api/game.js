import { handle } from "../lib/handler.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Gunakan POST." });
  }
  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      body = null;
    }
  }
  const out = await handle(body);
  res.setHeader("Cache-Control", "no-store");
  res.status(out.status).json(out.body);
}
