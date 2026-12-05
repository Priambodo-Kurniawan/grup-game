// Mengubah fakta & asumsi pemain menjadi pertanyaan kuis memakai Gemini (Google).
// Jika GEMINI_API_KEY tidak tersedia atau panggilan gagal, pakai pertanyaan template.
import { GoogleGenAI } from "@google/genai";

const MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const TIMEOUT_MS = 45_000; // fungsi Vercel dibatasi 60 detik

// Petunjuk untuk Gemini. Bahasa keluaran mengikuti bahasa room ("id" atau "en").
const LANG_RULES = {
  id: {
    name: "Bahasa Indonesia santai",
    fact: 'Untuk fact: bentuk "Siapa yang ...?" (contoh: "aku pernah tinggal di Jepang 2 tahun" -> "Siapa yang pernah tinggal di Jepang selama 2 tahun?").',
    assumption: 'Untuk assumption: dugaan tentang "seseorang", lalu tanya siapa yang dimaksud (contoh: "Ada yang menduga seseorang di sini diam-diam jago masak. Siapa yang dimaksud?").',
    someone: '"seseorang"/"dia"',
  },
  en: {
    name: "casual, friendly English",
    fact: 'For a fact: use the form "Who ...?" (example: "I lived in Japan for 2 years" -> "Who lived in Japan for 2 years?").',
    assumption: 'For an assumption: phrase it as a guess about "someone", then ask who it is (example: "Someone here is suspected of being a secret great cook. Who is it?").',
    someone: '"someone"/"they"',
  },
};

function systemPrompt(lang) {
  const L = LANG_RULES[lang] || LANG_RULES.id;
  return `You are the warm, playful and polite host of "Siapa Dia?" ("Who is it?"), a quiz game for a group of people getting to know each other.
You receive items written by players:
- "fact": something a player wrote about THEMSELVES.
- "assumption": a player's guess about ANOTHER player.
The items may be written in any language. Write every output in ${L.name}.

For each item write:
1. "question": a quiz question.
   - ${L.fact}
   - ${L.assumption}
   - NEVER mention any player's name, and remove clues that directly reveal who it is (names, nicknames, pronouns pointing to one person). Use ${L.someone} instead.
   - Keep the original meaning, fix spelling, at most 25 words.
   - If the content is rude or offensive, soften it into a polite version that keeps its meaning.
2. "reveal_comment": a short funny or warm comment (max 15 words) shown when the answer is revealed. No names.

Return every item with exactly the same "id".`;
}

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
  if (process.env.AI_DISABLED === "1" || !process.env.GEMINI_API_KEY) return null;
  client ||= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return client;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripNames(text, names, lang = "id") {
  let out = text;
  const word = lang === "en" ? "someone" : "dia";
  for (const n of names) {
    out = out.replace(new RegExp(`\\b${escapeRegExp(n)}\\b`, "gi"), word);
  }
  return out;
}

const TEMPLATES = {
  id: {
    fact: (t) => `Siapa yang menulis fakta ini tentang dirinya: “${t}”?`,
    factComment: "Wah, ternyata dia!",
    assumption: (t) => `Ada yang menduga seseorang di grup ini: “${t}”. Siapa yang dimaksud?`,
    assumptionComment: "Tebakan yang berani!",
  },
  en: {
    fact: (t) => `Who wrote this fact about themselves: “${t}”?`,
    factComment: "Well, who knew!",
    assumption: (t) => `Someone in this group is suspected of this: “${t}”. Who is it?`,
    assumptionComment: "Bold guess!",
  },
};

export function templateQuestion(item, names, lang = "id") {
  const T = TEMPLATES[lang] || TEMPLATES.id;
  const clean = stripNames(item.text.trim().replace(/[.!]+$/, ""), names, lang);
  return item.type === "fact"
    ? { question: T.fact(clean), reveal_comment: T.factComment }
    : { question: T.assumption(clean), reveal_comment: T.assumptionComment };
}

/**
 * @param {{id:string,type:'fact'|'assumption',text:string}[]} items
 * @param {string[]} names - nama pemain yang tidak boleh muncul di pertanyaan
 * @param {"id"|"en"} lang - bahasa pertanyaan
 * @returns {Promise<{byId: Record<string,{question:string,reveal_comment:string}>, usedAI:boolean, error?:string}>}
 */
export async function generateQuestions(items, names, lang = "id") {
  const byId = {};
  for (const it of items) byId[it.id] = templateQuestion(it, names, lang);

  const ai = getClient();
  if (!ai || items.length === 0) return { byId, usedAI: false };

  const payload = {
    nama_pemain_yang_tidak_boleh_disebut: names,
    items: items.map(({ id, type, text }) => ({ id, type, text })),
  };

  try {
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: JSON.stringify(payload, null, 2),
      config: {
        systemInstruction: systemPrompt(lang),
        responseMimeType: "application/json",
        responseJsonSchema: SCHEMA,
        abortSignal: AbortSignal.timeout(TIMEOUT_MS),
      },
    });
    const parsed = JSON.parse(response.text || "");
    let count = 0;
    for (const it of parsed.items ?? []) {
      if (byId[it.id] && typeof it.question === "string" && it.question.trim()) {
        // Pengaman terakhir: pastikan tidak ada nama yang bocor.
        byId[it.id] = {
          question: stripNames(it.question.trim(), names, lang).slice(0, 300),
          reveal_comment: String(it.reveal_comment || "").trim().slice(0, 160),
        };
        count++;
      }
    }
    return { byId, usedAI: count > 0, error: count ? undefined : "ai_empty" };
  } catch (err) {
    // Kode kesalahan; teksnya diterjemahkan di browser.
    let msg = "ai_failed";
    if (err?.name === "AbortError" || err?.name === "TimeoutError") msg = "ai_timeout";
    else if (err instanceof SyntaxError) msg = "ai_bad_json";
    else if (err?.status === 401 || err?.status === 403 || /API_KEY_INVALID|API key not valid/.test(String(err?.message))) msg = "ai_invalid_key";
    else if (err?.status === 429) msg = "ai_rate_limited";
    console.warn("[AI] gagal, memakai template:", err?.message || err);
    return { byId, usedAI: false, error: msg };
  }
}
