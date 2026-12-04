/* global FACT_HINTS, FACT_EXAMPLES, ASSUMPTION_HINTS, ASSUMPTION_EXAMPLES */
// Klien: aksi dikirim ke /api/game, perubahan state diterima lewat Supabase Realtime
// (atau Server-Sent Events saat dijalankan lokal dengan `npm run dev`).
const $app = document.getElementById("app");
const $top = document.getElementById("topinfo");

let S = null; // state publik terakhir + turunan untuk pengguna ini
let MV = null; // pandangan pribadi untuk soal yang sedang berjalan (peran, jawabanku)
let lastKey = null;
let timerHandle = null;
let clockOffset = 0;
let CFG = null;
let sub = null; // langganan realtime aktif
const drafts = { facts: [], assumptions: [] };

const COLORS = ["c0", "c1", "c2", "c3", "c4", "c5", "c6", "c7"];
const SHAPES = ["▲", "◆", "●", "■", "★", "✚", "⬟", "♥"];
const SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm";

// ---------- helpers ----------
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const h = (html) => {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content;
};
function toast(msg, ms = 2600) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(t._h);
  t._h = setTimeout(() => (t.hidden = true), ms);
}
const store = {
  get(code) {
    try {
      return JSON.parse(localStorage.getItem("kq:" + code)) || {};
    } catch {
      return {};
    }
  },
  set(code, patch) {
    localStorage.setItem("kq:" + code, JSON.stringify({ ...store.get(code), ...patch }));
  },
};
const ACTIONS = {
  "host:create": "create", "player:claim": "claim", "player:leaveName": "leave", "host:setN": "setN",
  "host:startInput": "startInput", "host:setNames": "setNames", "host:release": "release",
  "player:submit": "submit", "host:generate": "generate", "player:answer": "answer",
  "player:confirm": "confirm", "host:reveal": "reveal", "host:next": "next", "host:restart": "restart",
};
async function api(action, payload = {}, { quiet = false } = {}) {
  const code = payload.code || S?.code;
  const saved = code ? store.get(code) : {};
  let res;
  try {
    const r = await fetch("/api/game", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, code, hostToken: saved.hostToken, playerToken: saved.playerToken, ...payload }),
    });
    res = await r.json().catch(() => ({ error: "Server tidak menjawab dengan benar." }));
  } catch {
    res = { error: "Koneksi terputus. Coba lagi." };
  }
  if (res.now) clockOffset = res.now - Date.now();
  if (res.error && !quiet) toast(res.error);
  if (res.state) applyState(res.state);
  return res;
}
const CLICK_SOUNDS = { "player:answer": "click", "player:confirm": "boing", "player:claim": "join", "player:submit": "pop" };
async function emit(event, payload = {}) {
  Sound.play(CLICK_SOUNDS[event] || "click");
  const res = await api(ACTIONS[event], payload);
  if (!res.error && (event === "player:answer" || event === "player:confirm")) refreshMyView(true);
  return res;
}
const pick = (arr, k) => [...arr].sort(() => Math.random() - 0.5).slice(0, k);
const colorOf = (name) => (S ? COLORS[S.names.indexOf(name) % COLORS.length] : "c0");
const avatar = (name) => `<span class="av ${colorOf(name)}">${esc((name || "?").slice(0, 1).toUpperCase())}</span>`;
const fmtPts = (n) => n.toLocaleString("id-ID");

// ---------- connection ----------
function roomFromUrl() {
  return new URLSearchParams(location.search).get("room")?.toUpperCase() || null;
}
function applyState(st) {
  if (!st) return;
  if (S && S.code === st.code && st.v < S.v) return; // pesan lama datang terlambat
  const saved = store.get(st.code);
  let me = saved.name && st.claimed.includes(saved.name) ? saved.name : null;
  if (saved.name && !me) {
    store.set(st.code, { name: null });
    if (S) toast("Namamu dilepas. Pilih nama lagi ya.");
  }
  if (st.phase === "lobby" || (S && st.round !== S.round)) {
    drafts.facts = [];
    drafts.assumptions = [];
  }
  const prev = S;
  const prevQ = S?.question?.id;
  const prevPhase = S?.phase;
  S = { ...st, me, isHost: !!saved.hostToken, online: st.claimed };
  S.mySubmission = me && st.submitted?.includes(me) ? {} : null;
  if (S.question) {
    const q = S.question;
    q.answeredCount = q.answered.length;
    if (MV && MV.qid === q.id) Object.assign(q, { role: MV.role, myAnswer: MV.myAnswer, myConfirmation: MV.myConfirmation });
    else q.role = "loading";
    if (q.id !== prevQ || st.phase !== prevPhase) refreshMyView();
  }
  soundForState(prev, S);
  render();
}
let mvBusy = false;
async function refreshMyView(force) {
  if (!S?.question || (mvBusy && !force)) return;
  mvBusy = true;
  const res = await api("myview", {}, { quiet: true });
  mvBusy = false;
  if (res.qid) {
    MV = { qid: res.qid, role: res.role, myAnswer: res.myAnswer, myConfirmation: res.myConfirmation };
    if (S?.question?.id === res.qid) {
      Object.assign(S.question, MV);
      render();
    }
  }
}
async function subscribe(code) {
  if (sub) sub();
  sub = null;
  if (!CFG) CFG = await fetch("/api/config").then((r) => r.json()).catch(() => ({ mode: "dev" }));
  if (CFG.mode === "supabase") {
    const { createClient } = await import(SUPABASE_JS);
    window.__sb ||= createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: false } });
    const ch = window.__sb
      .channel("room-" + code)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "rooms", filter: `code=eq.${code}` }, (p) =>
        applyState(p.new?.state)
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") api("state", { code }, { quiet: true }); // tutup celah sebelum tersambung
      });
    sub = () => window.__sb.removeChannel(ch);
  } else {
    const es = new EventSource("/api/stream?code=" + encodeURIComponent(code));
    es.onmessage = (e) => applyState(JSON.parse(e.data));
    sub = () => es.close();
  }
}
async function joinRoom(code) {
  const res = await api("state", { code });
  if (res.error) {
    history.replaceState(null, "", "/");
    renderHome();
    return;
  }
  if (roomFromUrl() !== code) history.replaceState(null, "", `/?room=${code}`);
  subscribe(code);
}
// Jaring pengaman jika ada pesan realtime yang terlewat.
setInterval(() => S && document.visibilityState === "visible" && api("state", {}, { quiet: true }), 15000);
document.addEventListener("visibilitychange", () => S && document.visibilityState === "visible" && api("state", {}, { quiet: true }));
// Saat hitung mundur habis, minta server membuka jawaban (aman dipanggil berkali-kali).
let tickSentAt = 0;
setInterval(() => {
  if (S?.phase === "question" && S.deadline && Date.now() + clockOffset > S.deadline + 300 && Date.now() - tickSentAt > 3000) {
    tickSentAt = Date.now();
    api("tick", {}, { quiet: true });
  }
}, 500);

// ---------- views ----------
// Esc menutup pop-up di halaman depan. Dipasang sekali; tidak pernah membatalkan tombol lain.
let closeSheets = null;
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !S && closeSheets) closeSheets();
});
const CHIPS = `<li><span>⚡</span> Realtime di semua HP</li><li><span>✨</span> Pertanyaan disusun AI</li><li><span>🔊</span> Musik & efek suara seru</li><li><span>🏆</span> Podium juara</li>`;
function render() {
  document.body.classList.toggle("is-home", !S);
  renderTop();
  const v = pickView();
  if (v.key === lastKey && v.patch) v.patch();
  else {
    lastKey = v.key;
    clearInterval(timerHandle);
    $app.replaceChildren(h(v.html()));
    v.bind?.();
  }
}

function renderTop() {
  const muted = Sound.isMuted();
  const btn = `<button class="pill sound" id="snd" aria-pressed="${muted}" title="${muted ? "Nyalakan suara" : "Matikan suara"}">${muted ? "🔇 Suara mati" : "🔊 Suara"}</button>`;
  $top.innerHTML = S
    ? `<span class="pill">Room <b>${esc(S.code)}</b></span>
    ${S.me ? `<span class="pill me">${avatar(S.me)} ${esc(S.me)}</span>` : ""}
    ${S.isHost ? `<span class="pill host">Host</span>` : ""}${btn}`
    : btn;
  document.getElementById("snd").onclick = () => {
    Sound.toggle();
    if (S) soundForState(null, S);
    renderTop();
  };
}

// ---------- suara & konfeti ----------
// Musik hanya di layar host (seperti layar besar di Kahoot); efek suara di semua perangkat.
function syncMusic(cur) {
  if (!cur?.isHost) return Sound.music(null);
  Sound.music({ lobby: "lobby", input: "lobby", generating: "lobby", question: "question" }[cur.phase] || null);
}
function soundForState(prev, cur) {
  syncMusic(cur);
  if (!prev || prev.code !== cur.code) return;
  if (cur.isHost && cur.claimed.length > prev.claimed.length) Sound.play("join");
  if (cur.isHost && (cur.submitted?.length || 0) > (prev.submitted?.length || 0)) Sound.play("pop");
  if (cur.phase === "input" && prev.phase === "lobby") Sound.play("start");
  if (cur.phase === "question" && (prev.phase !== "question" || prev.question?.id !== cur.question.id)) {
    Sound.setRate(1);
    Sound.play("start");
  }
  if (cur.phase === "reveal" && prev.phase === "question") {
    const mine = cur.me && cur.question.answers?.[cur.me];
    if (mine) Sound.play(mine.correct ? "correct" : "wrong");
    else if (MV?.qid === cur.question.id && MV.role === "guesser") Sound.play("timeup");
    else Sound.play("reveal");
  }
  if (cur.phase === "final" && prev.phase !== "final") {
    Sound.play("fanfare");
    confetti();
  }
}
function confetti() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cv = document.createElement("canvas");
  cv.className = "confetti";
  document.body.append(cv);
  const c = cv.getContext("2d");
  const W = (cv.width = innerWidth);
  const H = (cv.height = innerHeight);
  const colors = ["#e21b3c", "#1368ce", "#d89e00", "#26890c", "#ffcc33", "#864cbf"];
  const bits = Array.from({ length: 160 }, () => ({
    x: Math.random() * W,
    y: -20 - Math.random() * H * 0.5,
    vx: (Math.random() - 0.5) * 3,
    vy: 2 + Math.random() * 4,
    r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3,
    s: 6 + Math.random() * 8,
    col: colors[(Math.random() * colors.length) | 0],
  }));
  const end = performance.now() + 4500;
  (function frame(now) {
    c.clearRect(0, 0, W, H);
    for (const b of bits) {
      b.x += b.vx;
      b.y += b.vy;
      b.vy += 0.05;
      b.r += b.vr;
      c.save();
      c.translate(b.x, b.y);
      c.rotate(b.r);
      c.fillStyle = b.col;
      c.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2);
      c.restore();
    }
    if (now < end) requestAnimationFrame(frame);
    else cv.remove();
  })(performance.now());
}

function pickView() {
  if (!S) return homeView();
  const p = S.phase;
  if (p === "lobby") return S.isHost ? hostLobbyView() : S.me ? waitLobbyView() : claimView();
  if (!S.me && !S.isHost) return claimView();
  if (p === "input") return inputView();
  if (p === "generating") return generatingView();
  if (p === "question") return questionView();
  if (p === "reveal") return revealView();
  if (p === "final") return finalView();
  return homeView();
}

// ----- home -----
function renderHome() {
  S = null;
  lastKey = null;
  render();
}
function homeView() {
  return {
    key: "home",
    html: () => `
      ${ART.backdrop()}
      <section class="lp-hero">
        <div class="lp-copy">
          <span class="lp-badge">Game kuis untuk grup</span>
          <h1 class="lp-title" aria-label="Siapa Dia?">${["S", "i", "a", "p", "a"].map((c, i) => `<span class="t${i % 4}">${c}</span>`).join("")} ${["D", "i", "a", "?"].map((c, i) => `<span class="t${(i + 1) % 4}">${c}</span>`).join("")}</h1>
          <p class="lp-tag">Tulis fakta tentang dirimu, tebak-tebakan soal temanmu, lalu adu cepat menjawab: <b>ini tentang siapa?</b></p>
          <p class="lp-tag-short">Tebak fakta & asumsi tentang temanmu. <b>Ini tentang siapa?</b></p>
          <form class="lp-join" id="joinForm">
            <label for="joinCode" class="sr">Kode room</label>
            <input id="joinCode" maxlength="6" placeholder="KODE ROOM" autocomplete="off" required />
            <button class="btn big dark">Masuk</button>
          </form>
          <p class="lp-or">Jadi host? <a href="#create" class="lp-link" data-open="create">Buat room baru ↓</a></p>
        </div>
        <div class="lp-visual">${ART.hero()}</div>
      </section>

      <ul class="lp-chips lp-desk">${CHIPS}</ul>

      <div class="lp-scrim" data-sheet=""></div>
      <section class="lp-create lp-sheet" id="create" aria-label="Buat room">
        <div class="lp-sheet-head"><span class="lp-grip" aria-hidden="true"></span><h2>Buat room</h2><button type="button" class="lp-close" data-sheet="" aria-label="Tutup">✕</button></div>
        <form class="card lp-create-card" id="createForm">
          <div class="lp-create-head">
            <div class="lp-mini">${ART.icons.host()}</div>
            <div><h2>Buat room</h2><p class="muted">Kamu jadi host. Masukkan nama-nama pemain di grupmu.</p></div>
          </div>
          <label>Nama-nama pemain <small>(satu per baris)</small>
            <textarea id="names" rows="5" placeholder="Andi&#10;Budi&#10;Citra&#10;Dewi" required></textarea>
          </label>
          <label>Jumlah fakta & asumsi per orang
            <select id="nCount">${[1, 2, 3, 4, 5].map((n) => `<option ${n === 3 ? "selected" : ""}>${n}</option>`).join("")}</select>
          </label>
          <button class="btn big alt">Buat room</button>
        </form>
      </section>

      <section class="lp-steps lp-sheet" id="how" aria-label="Cara main">
        <div class="lp-sheet-head"><span class="lp-grip" aria-hidden="true"></span><h2>Cara main</h2><button type="button" class="lp-close" data-sheet="" aria-label="Tutup">✕</button></div>
        <h2 class="lp-desk">Cara main</h2>
        <ol>
          ${[
            ["host", "Buat room", "Host mengisi daftar nama pemain dan membagikan kode room."],
            ["name", "Pilih namamu", "Buka link atau masukkan kode, lalu pilih namamu. Satu nama untuk satu orang."],
            ["write", "Tulis fakta & asumsi", "Fakta unik tentang dirimu, dan tebakanmu tentang teman. Ada contoh pertanyaan sebagai panduan."],
            ["guess", "Tebak siapa!", "AI menyusun soal. Tebak pemilik fakta. Untuk asumsi, yang dimaksud menjawab benar atau salah."],
            ["win", "Naik podium", "Jawab cepat dan benar untuk poin terbanyak. Di akhir ada rekap semua jawaban."],
          ]
            .map(([icon, title, text], i) => `<li class="lp-step"><div class="lp-ic">${ART.icons[icon]()}<b>${i + 1}</b></div><h3>${title}</h3><p>${text}</p></li>`)
            .join("")}
        </ol>
        <ul class="lp-chips lp-mob">${CHIPS}</ul>
      </section>
      <footer class="lp-foot">Siapa Dia? · dibuat untuk grup yang ingin makin akrab</footer>
      <nav class="lp-tabs" aria-label="Menu">
        <button type="button" data-sheet="" class="on"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>Main</button>
        <button type="button" data-sheet="create"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7z"/></svg>Buat room</button>
        <button type="button" data-sheet="how"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 100 20 10 10 0 000-20zm1 16h-2v-2h2zm2.1-7.7l-.9.9c-.7.7-1.2 1.3-1.2 2.8h-2v-.5c0-1.1.5-2.1 1.2-2.8l1.2-1.3a2 2 0 10-3.4-1.4H8a4 4 0 118 0c0 .9-.4 1.7-.9 2.3z"/></svg>Cara main</button>
      </nav>`,
    bind() {
      // Di HP: "Buat room" & "Cara main" tampil sebagai pop-up dari bawah (bottom sheet).
      const mobile = () => matchMedia("(max-width: 760px)").matches;
      const openSheet = (id) => {
        $app.querySelectorAll(".lp-sheet").forEach((s) => s.classList.toggle("open", s.id === id));
        $app.querySelector(".lp-scrim")?.classList.toggle("open", !!id);
        $app.querySelectorAll(".lp-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.sheet === (id || "")));
        if (id === "create") setTimeout(() => document.getElementById("names")?.focus({ preventScroll: true }), 250);
      };
      $app.querySelectorAll("[data-sheet]").forEach((el) => (el.onclick = () => openSheet(el.dataset.sheet)));
      $app.querySelector("[data-open]").onclick = (e) => {
        if (!mobile()) return;
        e.preventDefault();
        openSheet("create");
      };
      closeSheets = () => openSheet("");
      document.getElementById("joinForm").onsubmit = (e) => {
        e.preventDefault();
        const code = document.getElementById("joinCode").value.trim().toUpperCase();
        if (code) joinRoom(code);
      };
      document.getElementById("createForm").onsubmit = async (e) => {
        e.preventDefault();
        const names = document.getElementById("names").value.split(/\n|,/);
        const n = Number(document.getElementById("nCount").value);
        const res = await emit("host:create", { names, n });
        if (res.code) {
          store.set(res.code, { hostToken: res.hostToken });
          history.replaceState(null, "", `/?room=${res.code}`);
          subscribe(res.code);
        }
      };
    },
  };
}

// ----- lobby -----
function nameButtons(forHost) {
  return S.names
    .map((n) => {
      const taken = S.claimed.includes(n);
      const online = S.online.includes(n);
      return `<button class="namebtn ${taken ? "taken" : ""}" data-name="${esc(n)}" ${taken ? "disabled" : ""}>
        ${avatar(n)} <span>${esc(n)}</span>
        ${taken ? "<small>sudah dipilih</small>" : forHost ? "<small>belum ada</small>" : ""}
      </button>`;
    })
    .join("");
}
async function claim(name) {
  const saved = store.get(S.code);
  const res = await emit("player:claim", { name, playerToken: saved.playerToken });
  if (res.playerToken) {
    store.set(S.code, { playerToken: res.playerToken, name: res.name });
    applyState({ ...S, v: S.v }); // perbarui "aku siapa" segera
  }
}
function claimView() {
  return {
    key: "claim:" + S.names.join("|") + S.claimed.join("|") + S.online.join("|"),
    html: () => `
      <div class="card narrow">
        <h2>Kamu siapa?</h2>
        <p class="muted">Pilih namamu. Satu nama hanya bisa dipakai satu orang.</p>
        <div class="names">${nameButtons(false)}</div>
        ${S.phase !== "lobby" ? `<p class="muted">Game sudah berjalan — kamu masih bisa masuk dengan nama yang belum dipakai.</p>` : ""}
      </div>`,
    bind() {
      $app.querySelectorAll(".namebtn:not(.taken)").forEach((b) => (b.onclick = () => claim(b.dataset.name)));
    },
  };
}
function waitLobbyView() {
  return {
    key: "wait:" + S.claimed.join("|") + S.online.join("|") + S.n,
    html: () => `
      <div class="card narrow center">
        <div class="bigav">${avatar(S.me)}</div>
        <h2>Halo, ${esc(S.me)}! 👋</h2>
        <p>Tunggu host memulai permainan…</p>
        <p class="muted">Nanti kamu akan menulis <b>${S.n} fakta</b> tentang dirimu dan <b>${S.n} asumsi</b> tentang teman-teman.</p>
        <div class="chips">${S.claimed.map((n) => `<span class="chip">${avatar(n)} ${esc(n)}</span>`).join("")}</div>
        <button class="btn ghost small" id="leave">Bukan saya, ganti nama</button>
      </div>`,
    bind() {
      document.getElementById("leave").onclick = () => emit("player:leaveName");
    },
  };
}
function hostLobbyView() {
  const link = `${location.origin}/?room=${S.code}`;
  return {
    key: "hostlobby:" + S.names.join("|") + S.claimed.join("|") + S.online.join("|") + S.n + S.me,
    html: () => `
      <div class="grid2">
        <div class="card center">
          <p class="muted">Ajak pemain membuka</p>
          <div class="joinlink">${esc(location.host)}</div>
          <p class="muted">dan masukkan kode</p>
          <div class="code">${esc(S.code)}</div>
          <button class="btn ghost small" id="copy">Salin link undangan</button>
          <hr />
          <label>Jumlah fakta & asumsi per orang
            <select id="nSel">${[1, 2, 3, 4, 5].map((n) => `<option ${n === S.n ? "selected" : ""}>${n}</option>`).join("")}</select>
          </label>
          <label>Kamu ikut main juga?
            <select id="playAs" ${S.me ? "disabled" : ""}>
              <option value="">— Tidak, saya hanya host —</option>
              ${S.names.map((n) => `<option ${n === S.me ? "selected" : ""} ${S.claimed.includes(n) && n !== S.me ? "disabled" : ""}>${esc(n)}</option>`).join("")}
            </select>
          </label>
          <button class="btn big" id="start">Mulai isi fakta & asumsi →</button>
          <p class="muted small">${S.claimed.length} dari ${S.names.length} pemain sudah bergabung</p>
        </div>
        <div class="card">
          <h3>Pemain</h3>
          <ul class="plist">
            ${S.names
              .map((n) => {
                const taken = S.claimed.includes(n);
                const on = S.online.includes(n);
                return `<li>${avatar(n)} <span class="grow">${esc(n)}</span>
                  <span class="status ${taken ? (on ? "on" : "off") : ""}">${taken ? "bergabung" : "menunggu"}</span>
                  ${taken ? `<button class="x" data-release="${esc(n)}" title="Lepas nama ini">⟲</button>` : ""}</li>`;
              })
              .join("")}
          </ul>
          <details>
            <summary>Ubah daftar nama</summary>
            <textarea id="editNames" rows="6">${esc(S.names.join("\n"))}</textarea>
            <button class="btn small" id="saveNames">Simpan</button>
          </details>
        </div>
      </div>`,
    bind() {
      document.getElementById("copy").onclick = () => {
        navigator.clipboard?.writeText(link);
        toast("Link disalin: " + link);
      };
      document.getElementById("nSel").onchange = (e) => emit("host:setN", { n: Number(e.target.value) });
      document.getElementById("playAs").onchange = (e) => e.target.value && claim(e.target.value);
      document.getElementById("start").onclick = () => emit("host:startInput");
      document.getElementById("saveNames").onclick = () =>
        emit("host:setNames", { names: document.getElementById("editNames").value.split(/\n|,/) });
      $app.querySelectorAll("[data-release]").forEach(
        (b) => (b.onclick = () => confirm(`Lepas nama ${b.dataset.release}?`) && emit("host:release", { name: b.dataset.release }))
      );
    },
  };
}

// ----- input -----
function progressHtml() {
  const players = S.claimed;
  return `<div class="progress">
    <b>${S.submitted.length}/${players.length}</b> pemain sudah mengirim
    <div class="chips">${players
      .map((n) => `<span class="chip ${S.submitted.includes(n) ? "done" : ""}">${avatar(n)} ${esc(n)} ${S.submitted.includes(n) ? "✓" : "…"}</span>`)
      .join("")}</div>
  </div>`;
}
function hostControlsInput() {
  if (!S.isHost) return "";
  const all = S.submitted.length >= S.claimed.length;
  return `<div class="hostbar">
    <button class="btn ${all ? "" : "alt"}" id="gen" ${S.submitted.length < 2 ? "disabled" : ""}>
      ${all ? "Semua siap — buat pertanyaan ✨" : "Buat pertanyaan sekarang (yang belum kirim dilewati)"}
    </button></div>`;
}
function inputView() {
  const submitted = !!S.mySubmission;
  const isPlayer = !!S.me;
  return {
    key: `input:${submitted}:${isPlayer}`,
    html: () => {
      if (!isPlayer || submitted) {
        return `<div class="card narrow center">
          <h2>${isPlayer ? "Terkirim! 🎉" : "Pemain sedang menulis…"}</h2>
          <p class="muted">${isPlayer ? "Tunggu teman-teman lain selesai menulis." : "Pertanyaan bisa dibuat setelah semua pemain mengirim."}</p>
          <div id="prog">${progressHtml()}</div>
          <div id="hc">${hostControlsInput()}</div>
        </div>`;
      }
      const others = S.claimed.filter((n) => n !== S.me);
      const allOthers = S.names.filter((n) => n !== S.me);
      const factHints = pick(FACT_HINTS, 4);
      const asHints = pick(ASSUMPTION_HINTS, 4);
      return `
        <form class="card wide" id="inForm">
          <h2>📝 Fakta tentang dirimu</h2>
          <p class="muted">Tulis ${S.n} hal tentang dirimu yang mungkin belum diketahui teman-teman. Makin unik, makin seru!</p>
          <div class="hints" id="factHints"><span>Butuh ide?</span>${factHints.map((x) => `<span class="hint">${esc(x)}</span>`).join("")}
            <button type="button" class="link" data-more="fact">ide lain ↻</button></div>
          ${Array.from({ length: S.n }, (_, i) => `
            <label class="row"><span class="num">${i + 1}</span>
              <input data-fact="${i}" maxlength="200" placeholder="mis. ${esc(FACT_EXAMPLES[i % FACT_EXAMPLES.length])}" value="${esc(drafts.facts[i] || "")}" required />
            </label>`).join("")}

          <h2>🔮 Asumsi tentang orang lain</h2>
          <p class="muted">Pilih seorang teman dan tulis tebakanmu tentang dia. Nanti dia yang mengonfirmasi benar atau salah!</p>
          <div class="hints" id="asHints"><span>Butuh ide?</span>${asHints.map((x) => `<span class="hint">${esc(x)}</span>`).join("")}
            <button type="button" class="link" data-more="as">ide lain ↻</button></div>
          ${Array.from({ length: S.n }, (_, i) => {
            const cur = drafts.assumptions[i] || {};
            const defTarget = cur.target || others[i % Math.max(others.length, 1)] || allOthers[i % allOthers.length];
            return `<div class="row as">
              <span class="num">${i + 1}</span>
              <select data-target="${i}">${allOthers.map((n) => `<option ${n === defTarget ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>
              <input data-as="${i}" maxlength="200" placeholder="mis. ${esc(ASSUMPTION_EXAMPLES[i % ASSUMPTION_EXAMPLES.length])}" value="${esc(cur.text || "")}" required />
            </div>`;
          }).join("")}
          <p class="muted small">Tips: tulis sopan ya — asumsi akan dibacakan ke semua orang (nama tidak disebut, tapi yang dimaksud akan mengonfirmasi).</p>
          <button class="btn big">Kirim</button>
          <div id="prog">${progressHtml()}</div>
          <div id="hc">${hostControlsInput()}</div>
        </form>`;
    },
    patch() {
      const prog = document.getElementById("prog");
      if (prog) prog.innerHTML = progressHtml();
      const hc = document.getElementById("hc");
      if (hc) {
        hc.innerHTML = hostControlsInput();
        bindGen();
      }
    },
    bind() {
      bindGen();
      const form = document.getElementById("inForm");
      if (!form) return;
      const sync = () => {
        drafts.facts = [...form.querySelectorAll("[data-fact]")].map((i) => i.value);
        drafts.assumptions = [...form.querySelectorAll("[data-as]")].map((i, k) => ({
          text: i.value,
          target: form.querySelector(`[data-target="${k}"]`).value,
        }));
      };
      form.oninput = sync;
      form.onchange = sync;
      sync();
      form.querySelectorAll("[data-more]").forEach(
        (b) =>
          (b.onclick = () => {
            const isFact = b.dataset.more === "fact";
            const box = document.getElementById(isFact ? "factHints" : "asHints");
            box.querySelectorAll(".hint").forEach((el) => el.remove());
            const list = pick(isFact ? FACT_HINTS : ASSUMPTION_HINTS, 4);
            box.querySelector("span").after(...list.map((x) => Object.assign(document.createElement("span"), { className: "hint", textContent: x })));
          })
      );
      form.onsubmit = async (e) => {
        e.preventDefault();
        sync();
        await emit("player:submit", { facts: drafts.facts, assumptions: drafts.assumptions });
      };
    },
  };
}
function bindGen() {
  const g = document.getElementById("gen");
  if (g)
    g.onclick = () => {
      const missing = S.claimed.filter((n) => !S.submitted.includes(n));
      if (missing.length && !confirm(`${missing.join(", ")} belum mengirim dan tidak akan ikut. Lanjut?`)) return;
      emit("host:generate");
    };
}

function generatingView() {
  return {
    key: "gen",
    html: () => `<div class="card narrow center">
      <div class="spinner"></div>
      <h2>AI sedang meracik pertanyaan…</h2>
      <p class="muted">Bersiap! Sebentar lagi kuis dimulai.</p>
      ${S.isHost ? `<p class="muted small">Macet lebih dari 1 menit? <button class="link" id="regen">Coba lagi</button></p>` : ""}
    </div>`,
    bind() {
      const r = document.getElementById("regen");
      if (r) r.onclick = () => emit("host:generate");
    },
  };
}

// ----- question -----
function startTimer() {
  clearInterval(timerHandle);
  let lastSec = null;
  const tick = () => {
    const el = document.getElementById("timer");
    const bar = document.getElementById("tbar");
    if (!el || !S.deadline) return;
    const left = Math.max(0, S.deadline - (Date.now() + clockOffset));
    const sec = Math.ceil(left / 1000);
    if (sec !== lastSec) {
      // detik-detik terakhir: musik dipercepat & bunyi tik (host dan yang belum menjawab)
      if (lastSec !== null && sec > 0 && sec <= 5 && (S.isHost || (S.question?.role === "guesser" && !S.question.myAnswer))) {
        Sound.play("tick", sec <= 3);
      }
      if (sec <= 5) Sound.setRate(1.3);
      lastSec = sec;
    }
    el.textContent = sec;
    bar.style.width = (left / (S.questionSeconds * 1000)) * 100 + "%";
  };
  tick();
  timerHandle = setInterval(tick, 200);
}
function questionHeader(q) {
  return `<div class="qhead">
    <span class="tag ${q.type}">${q.type === "fact" ? "FAKTA" : "ASUMSI"}</span>
    <span class="muted">Soal ${q.number}/${q.total}</span>
  </div>`;
}
function questionView() {
  const q = S.question;
  return {
    key: `q:${q.id}:${q.role}:${q.myAnswer ?? ""}:${q.myConfirmation ?? ""}`,
    html: () => {
      let body = "";
      if (q.role === "guesser" && !q.myAnswer) {
        body = `<div class="answers">${q.options
          .filter((n) => n !== S.me)
          .map(
            (n, i) => `<button class="ans ${COLORS[i % COLORS.length]}" data-guess="${esc(n)}">
              <span class="shape">${SHAPES[i % SHAPES.length]}</span>${esc(n)}</button>`
          )
          .join("")}</div>`;
      } else if (q.role === "guesser") {
        body = `<div class="waitbox">Jawabanmu: <b>${esc(q.myAnswer)}</b><br/><span class="muted">Menunggu yang lain…</span></div>`;
      } else if (q.role === "target") {
        body =
          q.myConfirmation === null || q.myConfirmation === undefined
            ? `<div class="waitbox target">🎯 <b>Ini tentang kamu!</b><br/>Apakah asumsi ini benar?
                <div class="tf"><button class="btn yes" data-conf="1">Benar 👍</button><button class="btn no" data-conf="0">Salah 👎</button></div>
                <span class="muted small">Jangan kasih tahu yang lain dulu 🤫</span></div>`
            : `<div class="waitbox">Kamu menjawab: <b>${q.myConfirmation ? "Benar" : "Salah"}</b><br/><span class="muted">Ssst… tunggu yang lain menebak.</span></div>`;
      } else if (q.role === "owner") {
        body = `<div class="waitbox">🤫 <b>Ini faktamu!</b><br/>Pasang wajah datar dan lihat siapa yang bisa menebak.</div>`;
      } else if (q.role === "author") {
        body = `<div class="waitbox">✍️ <b>Ini asumsimu!</b><br/>Kalau yang dimaksud bilang benar, kamu dapat bonus ${300} poin.</div>`;
      } else if (q.role === "loading") {
        body = `<div class="waitbox"><span class="muted">Memuat…</span></div>`;
      } else {
        body = `<div class="options-preview">${q.options.map((n, i) => `<span class="chip ${COLORS[i % COLORS.length]}">${SHAPES[i % SHAPES.length]} ${esc(n)}</span>`).join("")}</div>`;
      }
      return `<div class="stage">
        ${questionHeader(q)}
        <h1 class="question">${esc(q.question)}</h1>
        <div class="timerrow"><div class="tbar"><div id="tbar"></div></div><span id="timer" class="timer"></span></div>
        ${body}
        <div class="foot"><span id="cnt">${q.answeredCount}/${q.eligibleCount} sudah menjawab${q.type === "assumption" ? (q.confirmed ? " · ✓ sudah dikonfirmasi" : " · menunggu konfirmasi") : ""}</span>
        ${S.isHost ? `<button class="btn small alt" id="revealNow">Buka jawaban</button>` : ""}</div>
      </div>`;
    },
    patch() {
      const c = document.getElementById("cnt");
      if (c)
        c.textContent = `${q.answeredCount}/${q.eligibleCount} sudah menjawab${q.type === "assumption" ? (q.confirmed ? " · ✓ sudah dikonfirmasi" : " · menunggu konfirmasi") : ""}`;
    },
    bind() {
      startTimer();
      $app.querySelectorAll("[data-guess]").forEach(
        (b) =>
          (b.onclick = () => {
            $app.querySelectorAll("[data-guess]").forEach((x) => (x.disabled = true));
            emit("player:answer", { qid: q.id, guess: b.dataset.guess });
          })
      );
      $app.querySelectorAll("[data-conf]").forEach(
        (b) => (b.onclick = () => emit("player:confirm", { qid: q.id, value: b.dataset.conf === "1" }))
      );
      const r = document.getElementById("revealNow");
      if (r) r.onclick = () => emit("host:reveal");
    },
  };
}

// ----- reveal -----
function miniBoard(list, max = 5) {
  return `<ol class="board">${list
    .slice(0, max)
    .map((p, i) => `<li class="${p.name === S.me ? "mine" : ""}"><span class="rank">${i + 1}</span>${avatar(p.name)}<span class="grow">${esc(p.name)}</span><b>${fmtPts(p.score)}</b></li>`)
    .join("")}</ol>`;
}
function revealView() {
  const q = S.question;
  return {
    key: `rev:${q.id}`,
    html: () => {
      const mine = S.me && q.answers[S.me];
      let myLine = "";
      if (mine) myLine = mine.correct ? `<div class="result ok">Benar! +${fmtPts(mine.points)}</div>` : `<div class="result bad">Kurang tepat 😅 (kamu jawab ${esc(mine.guess)})</div>`;
      else if (q.role === "guesser") myLine = `<div class="result bad">Waktu habis ⏰</div>`;
      if (q.role === "author" && q.authorPoints) myLine = `<div class="result ok">Asumsimu benar! +${q.authorPoints}</div>`;
      const conf =
        q.type === "assumption"
          ? `<div class="confirm ${q.confirmation === true ? "yes" : q.confirmation === false ? "no" : ""}">
              ${esc(q.answer)} bilang asumsi ini: <b>${q.confirmation === true ? "BENAR ✅" : q.confirmation === false ? "SALAH ❌" : "tidak dijawab"}</b>
              <div class="muted small">Asumsi dari ${esc(q.author)}${q.authorPoints ? ` (+${q.authorPoints} poin)` : ""}: “${esc(q.original)}”</div>
            </div>`
          : `<div class="muted small">Fakta asli: “${esc(q.original)}”</div>`;
      const guesses = Object.entries(q.answers);
      return `<div class="stage">
        ${questionHeader(q)}
        <p class="question small">${esc(q.question)}</p>
        <div class="reveal">
          <div class="bigav">${avatar(q.answer)}</div>
          <h1>${esc(q.answer)}</h1>
          ${q.comment ? `<p class="comment">${esc(q.comment)}</p>` : ""}
          ${conf}
        </div>
        ${myLine}
        <div class="grid2">
          <div class="card">
            <h3>Tebakan</h3>
            ${guesses.length ? `<ul class="plist">${guesses
              .sort((a, b) => b[1].points - a[1].points)
              .map(([n, a]) => `<li>${avatar(n)} <span class="grow">${esc(n)} → ${esc(a.guess)}</span><span class="${a.correct ? "okc" : "badc"}">${a.correct ? "+" + fmtPts(a.points) : "✗"}</span></li>`)
              .join("")}</ul>` : `<p class="muted">Tidak ada yang menjawab.</p>`}
          </div>
          <div class="card"><h3>Papan skor</h3>${miniBoard(S.leaderboard)}</div>
        </div>
        ${S.isHost ? `<div class="hostbar"><button class="btn big" id="next">${S.isLast ? "Lihat hasil akhir 🏆" : "Soal berikutnya →"}</button></div>` : `<p class="muted center">Menunggu host melanjutkan…</p>`}
      </div>`;
    },
    bind() {
      const n = document.getElementById("next");
      if (n) n.onclick = () => emit("host:next");
    },
  };
}

// ----- final -----
function finalView() {
  return {
    key: "final",
    html: () => {
      const lb = S.leaderboard;
      const podium = [lb[1], lb[0], lb[2]]
        .map((p, i) =>
          p
            ? `<div class="pod p${[2, 1, 3][i]}">${avatar(p.name)}<b>${esc(p.name)}</b><span>${fmtPts(p.score)}</span><div class="block">${[2, 1, 3][i]}</div></div>`
            : `<div class="pod empty"></div>`
        )
        .join("");
      const st = S.stats;
      return `<div class="stage">
        <h1 class="center">🏆 Hasil Akhir</h1>
        <div class="podium">${podium}</div>
        <div class="grid3">
          ${st.mystery ? `<div class="card stat">🕵️ <b>Paling misterius</b><br/>${esc(st.mystery.name)}<span class="muted small">paling jarang ditebak benar</span></div>` : ""}
          ${st.open ? `<div class="card stat">📖 <b>Paling mudah dibaca</b><br/>${esc(st.open.name)}<span class="muted small">paling sering ditebak benar</span></div>` : ""}
          <div class="card stat">🔮 <b>Asumsi yang benar</b><br/>${st.assumptionsTrue}/${st.assumptionsTotal}<span class="muted small">tebakan tentang teman yang tepat</span></div>
        </div>
        <div class="card"><h3>Peringkat lengkap</h3>${miniBoard(lb, 100)}</div>
        <div class="card">
          <h3>Rekap semua jawaban</h3>
          ${S.recap
            .map(
              (r) => `<details class="recap">
                <summary><span class="tag ${r.type}">${r.type === "fact" ? "FAKTA" : "ASUMSI"}</span> ${esc(r.question)} <b>→ ${esc(r.answer)}</b>
                  ${r.type === "assumption" ? `<span class="${r.confirmation ? "okc" : "badc"}">${r.confirmation === true ? "✅ benar" : r.confirmation === false ? "❌ salah" : "—"}</span>` : ""}</summary>
                <p class="muted small">${r.type === "fact" ? `Fakta dari ${esc(r.author)}` : `Asumsi ${esc(r.author)} tentang ${esc(r.answer)}`}: “${esc(r.original)}”</p>
                <ul class="plist">${Object.entries(r.answers)
                  .map(([n, a]) => `<li>${avatar(n)} <span class="grow">${esc(n)} menebak ${esc(a.guess)}</span><span class="${a.correct ? "okc" : "badc"}">${a.correct ? "✓ +" + fmtPts(a.points) : "✗"}</span></li>`)
                  .join("") || `<li class="muted">Tidak ada jawaban</li>`}</ul>
              </details>`
            )
            .join("")}
        </div>
        ${S.isHost ? `<div class="hostbar"><button class="btn big" id="again">Main lagi dengan grup yang sama</button></div>` : ""}
      </div>`;
    },
    bind() {
      const a = document.getElementById("again");
      if (a)
        a.onclick = () => {
          drafts.facts = [];
          drafts.assumptions = [];
          emit("host:restart");
        };
    },
  };
}

// ---------- mulai ----------
const startCode = roomFromUrl();
if (startCode) joinRoom(startCode);
else renderHome();
