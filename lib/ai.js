// Mengubah fakta & asumsi pemain menjadi pertanyaan kuis memakai Claude.
// Jika ANTHROPIC_API_KEY tidak tersedia atau panggilan gagal, pakai pertanyaan template.
import Anthropic from "@anthropic-ai/sdk";

const MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";

const SYSTEM = `Kamu adalah pembawa acara kuis "Kenalan Yuk" yang seru, hangat, dan sopan, untuk grup yang ingin saling mengenal.
Kamu menerima daftar item yang ditulis pemain:
- "fact": fakta yang ditulis seorang pemain tentang DIRINYA sendiri.
- "assumption": asumsi/dugaan seorang pemain tentang pemain LAIN.

Untuk setiap item, tulis:
1. "question": pertanyaan kuis dalam Bahasa Indonesia santai.
   - Untuk fact: bentuk "Siapa yang ...?" (contoh: fakta "aku pernah tinggal di Jepang 2 tahun" -> "Siapa yang pernah tinggal di Jepang selama 2 tahun?").
   - Untuk assumption: tulis sebagai dugaan tentang "seseorang", lalu tanyakan siapa yang dimaksud (contoh: "Ada yang menduga seseorang di sini diam-diam jago masak. Siapa yang dimaksud?").
   - JANGAN PERNAH menyebut nama pemain mana pun, dan hapus petunjuk yang langsung membocorkan identitas (nama, nama panggilan, kata ganti yang menunjuk orang tertentu). Ganti dengan "seseorang"/"dia".
   - Pertahankan makna aslinya, rapikan ejaan, maksimal 25 kata.
   - Jika isinya kasar/menyinggung, perhalus menjadi versi yang sopan tapi tetap bermakna.
2. "reveal_comment": komentar singkat yang lucu/hangat (maks 15 kata) untuk ditampilkan saat jawaban dibuka. Boleh tanpa nama.

Kembalikan setiap item dengan "id" yang sama persis.`;

const SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          question: { type: "string" },
          reveal_comment: { type: "string" },
        },
        required: ["id", "question", "reveal_comment"],
        additionalProperties: false,
      },
    },
  },
  required: ["items"],
  additionalProperties: false,
};

let client = null;
function getClient() {
  if (process.env.AI_DISABLED === "1" || !process.env.ANTHROPIC_API_KEY) return null;
  if (!client) {
    try {
      // Batas waktu agar fungsi Vercel (maks. 60 dtk) tidak terputus; gagal -> pakai template.
      client = new Anthropic({ timeout: 45_000, maxRetries: 0 });
    } catch {
      client = null;
    }
  }
  return client;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripNames(text, names) {
  let out = text;
  for (const n of names) {
    out = out.replace(new RegExp(`\\b${escapeRegExp(n)}\\b`, "gi"), "dia");
  }
  return out;
}

export function templateQuestion(item, names) {
  const clean = stripNames(item.text.trim().replace(/[.!]+$/, ""), names);
  if (item.type === "fact") {
    return {
      question: `Siapa yang menulis fakta ini tentang dirinya: “${clean}”?`,
      reveal_comment: "Wah, ternyata dia!",
    };
  }
  return {
    question: `Ada yang menduga seseorang di grup ini: “${clean}”. Siapa yang dimaksud?`,
    reveal_comment: "Tebakan yang berani!",
  };
}

/**
 * @param {{id:string,type:'fact'|'assumption',text:string}[]} items
 * @param {string[]} names - nama pemain yang tidak boleh muncul di pertanyaan
 * @returns {Promise<{byId: Record<string,{question:string,reveal_comment:string}>, usedAI:boolean, error?:string}>}
 */
export async function generateQuestions(items, names) {
  const byId = {};
  for (const it of items) byId[it.id] = templateQuestion(it, names);

  const c = getClient();
  if (!c || items.length === 0) return { byId, usedAI: false };

  const payload = {
    nama_pemain_yang_tidak_boleh_disebut: names,
    items: items.map(({ id, type, text }) => ({ id, type, text })),
  };

  try {
    const response = await c.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: SCHEMA },
      },
      system: SYSTEM,
      messages: [{ role: "user", content: JSON.stringify(payload, null, 2) }],
    });

    if (response.stop_reason === "refusal") {
      return { byId, usedAI: false, error: "AI menolak permintaan; memakai pertanyaan template." };
    }
    const text = response.content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("");
    const parsed = JSON.parse(text);
    let count = 0;
    for (const it of parsed.items ?? []) {
      if (byId[it.id] && typeof it.question === "string" && it.question.trim()) {
        // Pengaman terakhir: pastikan tidak ada nama yang bocor.
        byId[it.id] = {
          question: stripNames(it.question.trim(), names),
          reveal_comment: (it.reveal_comment || "").trim(),
        };
        count++;
      }
    }
    return { byId, usedAI: count > 0 };
  } catch (err) {
    let msg = err?.message || String(err);
    if (err instanceof Anthropic.AuthenticationError) msg = "Kredensial Claude tidak valid.";
    else if (err instanceof Anthropic.RateLimitError) msg = "Batas pemakaian Claude tercapai.";
    else if (err instanceof Anthropic.APIConnectionError) msg = "Tidak bisa terhubung ke Claude.";
    else if (err instanceof SyntaxError) msg = "Jawaban AI tidak valid.";
    console.warn("[AI] gagal, memakai template:", msg);
    return { byId, usedAI: false, error: msg };
  }
}
