// Logika permainan murni: semua aturan berjalan di server, state disimpan di database.
import crypto from "node:crypto";

export const QUESTION_SECONDS = Number(process.env.QUESTION_SECONDS) || 20;
const MAX_POINTS = 1000; // benar: 500 + bonus kecepatan s/d 500
const AUTHOR_BONUS = 300; // penulis asumsi, jika dikonfirmasi benar
const GENERATE_RETRY_MS = 75_000;

export class GameError extends Error {}
const fail = (msg) => {
  throw new GameError(msg);
};

export const token = () => crypto.randomBytes(16).toString("hex");
export const clean = (s, max = 200) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 5 }, () => chars[crypto.randomInt(chars.length)]).join("");
}

export function normalizeNames(list) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const n = clean(raw, 30);
    if (n && !seen.has(n.toLowerCase())) {
      seen.add(n.toLowerCase());
      out.push(n);
    }
  }
  return out.slice(0, 40);
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Acak soal; hindari jawaban yang sama berturut-turut dan selang-seling fakta/asumsi.
function orderQuestions(qs) {
  const pool = shuffle([...qs]);
  const out = [];
  while (pool.length) {
    const last = out[out.length - 1];
    let idx = pool.findIndex((q) => !last || (q.answer !== last.answer && q.type !== last.type));
    if (idx < 0) idx = pool.findIndex((q) => !last || q.answer !== last.answer);
    if (idx < 0) idx = 0;
    out.push(pool.splice(idx, 1)[0]);
  }
  return out;
}

export function newGame(code, names, n, now) {
  const list = normalizeNames(names);
  if (list.length < 2) fail("Masukkan minimal 2 nama pemain.");
  return {
    code,
    hostToken: token(),
    names: list,
    n: Math.min(Math.max(Number(n) || 3, 1), 5),
    round: 1,
    phase: "lobby", // lobby | input | generating | question | reveal | final
    claims: {}, // name -> playerToken
    submissions: {}, // name -> { facts, assumptions }
    participants: [],
    questions: [],
    qIndex: -1,
    scores: {},
    deadline: null,
    startedAt: 0,
    genStartedAt: 0,
    aiNote: "",
    createdAt: now,
  };
}

const playerName = (g, tok) => (tok ? Object.keys(g.claims).find((n) => g.claims[n] === tok) || null : null);
const isHost = (g, a) => !!a.hostToken && a.hostToken === g.hostToken;
const requireHost = (g, a) => {
  if (!isHost(g, a)) fail("Hanya host yang bisa melakukan ini.");
};
const requirePlayer = (g, a) => playerName(g, a.playerToken) || fail("Pilih nama dulu.");
const currentQ = (g) => g.questions[g.qIndex] || null;
const eligible = (g, q) => g.participants.filter((p) => p !== q.author && p !== q.answer);

function roleOf(g, q, name) {
  if (!name || !g.participants.includes(name)) return "spectator";
  if (q.type === "assumption" && name === q.answer) return "target";
  if (name === q.author) return q.type === "fact" ? "owner" : "author";
  return "guesser";
}

function nextQuestion(g, now) {
  g.qIndex++;
  if (g.qIndex >= g.questions.length) {
    g.phase = "final";
    g.deadline = null;
    return;
  }
  g.phase = "question";
  g.startedAt = now;
  g.deadline = now + QUESTION_SECONDS * 1000;
}

function reveal(g) {
  if (g.phase !== "question") return;
  const q = currentQ(g);
  for (const [name, a] of Object.entries(q.answers)) {
    a.correct = a.guess === q.answer;
    const frac = Math.max(0, 1 - a.ms / (QUESTION_SECONDS * 1000));
    a.points = a.correct ? Math.round(MAX_POINTS / 2 + (MAX_POINTS / 2) * frac) : 0;
    g.scores[name] = (g.scores[name] || 0) + a.points;
  }
  if (q.type === "assumption" && q.confirmation === true) {
    q.authorPoints = AUTHOR_BONUS;
    g.scores[q.author] = (g.scores[q.author] || 0) + AUTHOR_BONUS;
  }
  g.phase = "reveal";
  g.deadline = null;
}

function maybeEarlyReveal(g) {
  const q = currentQ(g);
  if (!q || g.phase !== "question") return;
  const allAnswered = eligible(g, q).every((p) => q.answers[p]);
  const confirmed = q.type === "fact" || q.confirmation !== null;
  if (allAnswered && confirmed) reveal(g);
}

/** Bahan untuk AI: dipanggil saat host menekan "Buat pertanyaan". */
export function beginGeneration(g, a, now) {
  requireHost(g, a);
  const retry = g.phase === "generating" && now - g.genStartedAt > GENERATE_RETRY_MS;
  if (g.phase !== "input" && !retry) fail("Tidak bisa membuat pertanyaan sekarang.");
  if (g.phase === "input") {
    if (Object.keys(g.submissions).length < 2) fail("Minimal 2 pemain harus sudah mengirim jawaban.");
    g.participants = g.names.filter((n) => g.submissions[n]);
  }
  g.phase = "generating";
  g.genStartedAt = now;
  const items = [];
  let i = 0;
  for (const name of g.participants) {
    const sub = g.submissions[name];
    for (const text of sub.facts) items.push({ id: `r${g.round}q${i++}`, type: "fact", text, author: name, answer: name });
    for (const x of sub.assumptions) {
      if (g.participants.includes(x.target) && x.target !== name) {
        items.push({ id: `r${g.round}q${i++}`, type: "assumption", text: x.text, author: name, answer: x.target });
      }
    }
  }
  return { items, round: g.round, genStartedAt: g.genStartedAt };
}

/** Pasang pertanyaan hasil AI (atau template) lalu mulai soal pertama. */
export function finishGeneration(g, { items, byId, note, round, genStartedAt }, now) {
  if (g.phase !== "generating" || g.round !== round || g.genStartedAt !== genStartedAt) return false;
  g.aiNote = note;
  g.questions = orderQuestions(
    items.map((it) => ({
      ...it,
      question: byId[it.id].question,
      comment: byId[it.id].reveal_comment,
      answers: {},
      confirmation: null,
    }))
  );
  g.scores = {};
  for (const p of g.participants) g.scores[p] = 0;
  g.qIndex = -1;
  nextQuestion(g, now);
  return true;
}

/**
 * Jalankan satu aksi. Mengubah `g` di tempat.
 * @returns {{ result?: object, readOnly?: boolean }}
 */
export function applyAction(g, action, a, now) {
  switch (action) {
    case "state":
      return { readOnly: true, result: { isHost: isHost(g, a), me: playerName(g, a.playerToken) } };

    case "myview": {
      const me = playerName(g, a.playerToken);
      const q = currentQ(g);
      const view = { me, isHost: isHost(g, a), submitted: !!(me && g.submissions[me]) };
      if (q && (g.phase === "question" || g.phase === "reveal")) {
        view.qid = q.id;
        view.role = roleOf(g, q, me);
        view.myAnswer = me ? q.answers[me]?.guess ?? null : null;
        view.myConfirmation = view.role === "target" ? q.confirmation : null;
      }
      return { readOnly: true, result: view };
    }

    case "claim": {
      const name = g.names.find((x) => x === a.name) || fail("Nama tidak ada di daftar.");
      const current = playerName(g, a.playerToken);
      if (current && current !== name) fail("Kamu sudah memilih nama.");
      if (g.claims[name] && g.claims[name] !== a.playerToken) fail("Nama ini sudah dipilih orang lain.");
      const tok = g.claims[name] || token();
      g.claims[name] = tok;
      return { result: { name, playerToken: tok } };
    }

    case "leave": {
      const me = requirePlayer(g, a);
      if (g.phase !== "lobby") fail("Game sudah dimulai.");
      delete g.claims[me];
      return {};
    }

    case "setNames": {
      requireHost(g, a);
      if (g.phase !== "lobby" && g.phase !== "input") fail("Game sudah berjalan.");
      const list = normalizeNames(a.names);
      for (const n of [...Object.keys(g.claims), ...Object.keys(g.submissions)]) if (!list.includes(n)) list.push(n);
      g.names = list;
      return {};
    }

    case "release":
      requireHost(g, a);
      delete g.claims[a.name];
      return {};

    case "setN":
      requireHost(g, a);
      if (g.phase !== "lobby") fail("Tidak bisa diubah sekarang.");
      g.n = Math.min(Math.max(Number(a.n) || 3, 1), 5);
      return {};

    case "startInput":
      requireHost(g, a);
      if (g.phase !== "lobby") fail("Tidak bisa dimulai.");
      if (Object.keys(g.claims).length < 2) fail("Minimal 2 pemain harus sudah memilih nama.");
      g.phase = "input";
      return {};

    case "submit": {
      const me = requirePlayer(g, a);
      if (g.phase !== "input") fail("Fase menulis sudah ditutup.");
      const facts = (Array.isArray(a.facts) ? a.facts : []).map((x) => clean(x)).filter(Boolean).slice(0, g.n);
      const assumptions = (Array.isArray(a.assumptions) ? a.assumptions : [])
        .map((x) => ({ target: clean(x?.target, 30), text: clean(x?.text) }))
        .filter((x) => x.text && x.target && x.target !== me && g.names.includes(x.target))
        .slice(0, g.n);
      if (facts.length < g.n) fail(`Isi ${g.n} fakta tentang dirimu.`);
      if (assumptions.length < g.n) fail(`Isi ${g.n} asumsi lengkap dengan orangnya.`);
      g.submissions[me] = { facts, assumptions };
      return {};
    }

    case "answer": {
      const me = requirePlayer(g, a);
      const q = currentQ(g);
      if (!q || g.phase !== "question" || q.id !== a.qid) fail("Waktu habis.");
      if (now > g.deadline) fail("Waktu habis.");
      if (!eligible(g, q).includes(me)) fail("Kamu tidak menebak di soal ini.");
      if (q.answers[me]) fail("Sudah menjawab.");
      if (!g.participants.includes(a.guess) || a.guess === me) fail("Pilihan tidak valid.");
      q.answers[me] = { guess: a.guess, ms: now - g.startedAt };
      maybeEarlyReveal(g);
      return {};
    }

    case "confirm": {
      const me = requirePlayer(g, a);
      const q = currentQ(g);
      if (!q || g.phase !== "question" || q.id !== a.qid || q.type !== "assumption") fail("Tidak bisa.");
      if (me !== q.answer) fail("Bukan kamu yang dimaksud.");
      if (q.confirmation !== null) fail("Sudah dikonfirmasi.");
      q.confirmation = !!a.value;
      maybeEarlyReveal(g);
      return {};
    }

    // Dipanggil browser mana pun saat hitung mundur habis. Aman dipanggil berkali-kali.
    case "tick":
      if (g.phase === "question" && now >= g.deadline) {
        reveal(g);
        return {};
      }
      return { readOnly: true };

    case "reveal":
      requireHost(g, a);
      reveal(g);
      return {};

    case "next":
      requireHost(g, a);
      if (g.phase !== "reveal") fail("Belum bisa lanjut.");
      nextQuestion(g, now);
      return {};

    case "restart":
      requireHost(g, a);
      if (g.phase !== "final") fail("Permainan belum selesai.");
      Object.assign(g, {
        phase: "input",
        round: g.round + 1,
        submissions: {},
        participants: [],
        questions: [],
        qIndex: -1,
        scores: {},
        aiNote: "",
      });
      return {};

    default:
      fail("Aksi tidak dikenal.");
  }
}

function leaderboard(g) {
  return g.participants
    .map((name) => ({ name, score: g.scores[name] || 0 }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

function buildStats(g) {
  const right = {};
  const asked = {};
  for (const q of g.questions) {
    for (const a of Object.values(q.answers)) {
      asked[q.answer] = (asked[q.answer] || 0) + 1;
      if (a.correct) right[q.answer] = (right[q.answer] || 0) + 1;
    }
  }
  let mystery = null;
  let open = null;
  for (const p of g.participants) {
    if (!asked[p]) continue;
    const ratio = (right[p] || 0) / asked[p];
    if (!mystery || ratio < mystery.ratio) mystery = { name: p, ratio };
    if (!open || ratio > open.ratio) open = { name: p, ratio };
  }
  const as = g.questions.filter((q) => q.type === "assumption");
  return { mystery, open, assumptionsTrue: as.filter((q) => q.confirmation === true).length, assumptionsTotal: as.length };
}

/** State yang boleh dilihat semua orang (tanpa token & tanpa kunci jawaban soal yang sedang berjalan). */
export function publicState(g, version) {
  const s = {
    v: version,
    code: g.code,
    phase: g.phase,
    round: g.round,
    n: g.n,
    names: g.names,
    claimed: Object.keys(g.claims),
    questionSeconds: QUESTION_SECONDS,
    aiNote: g.aiNote,
  };
  if (g.phase === "input" || g.phase === "generating") s.submitted = Object.keys(g.submissions);
  if (g.phase === "question" || g.phase === "reveal") {
    const q = currentQ(g);
    s.question = {
      id: q.id,
      number: g.qIndex + 1,
      total: g.questions.length,
      type: q.type,
      question: q.question,
      options: g.participants,
      answered: Object.keys(q.answers),
      eligibleCount: eligible(g, q).length,
      confirmed: q.type === "assumption" ? q.confirmation !== null : null,
    };
    if (g.phase === "reveal") {
      Object.assign(s.question, {
        answer: q.answer,
        author: q.author,
        original: q.text,
        comment: q.comment,
        confirmation: q.confirmation,
        answers: q.answers,
        authorPoints: q.authorPoints || 0,
      });
    }
    s.deadline = g.deadline;
    s.leaderboard = leaderboard(g);
    s.isLast = g.qIndex >= g.questions.length - 1;
  }
  if (g.phase === "final") {
    s.leaderboard = leaderboard(g);
    s.recap = g.questions.map((q, i) => ({
      number: i + 1,
      type: q.type,
      question: q.question,
      original: q.text,
      answer: q.answer,
      author: q.author,
      confirmation: q.confirmation,
      answers: q.answers,
    }));
    s.stats = buildStats(g);
  }
  return s;
}
