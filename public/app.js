/* global HINTS, I18N, t, ART, Sound, ShareCard */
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
      body: JSON.stringify({ action, code, lang: I18N.lang, hostToken: saved.hostToken, playerToken: saved.playerToken, ...payload }),
    });
    res = await r.json().catch(() => ({ error: t("badServer") }));
  } catch {
    res = { error: t("connLost") };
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
const fmtPts = (n) => Number(n || 0).toLocaleString(I18N.locale());
const hints = () => HINTS[I18N.lang] || HINTS.id;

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
    if (S) toast(t("released"));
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
const chipsHtml = () => ["⚡", "✨", "🔊", "🏆"].map((ic, i) => `<li><span>${ic}</span> ${t("chips")[i]}</li>`).join("");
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
  const other = I18N.lang === "id" ? "en" : "id";
  const btns = `<button class="pill sound" id="snd" aria-pressed="${muted}" title="${t(muted ? "soundOffTitle" : "soundOnTitle")}" aria-label="${t(muted ? "soundOffTitle" : "soundOnTitle")}">${(([ico, ...rest]) => `${ico}<span class="lbl"> ${rest.join(" ")}</span>`)(t(muted ? "soundOff" : "soundOn").split(" "))}</button>
    <button class="pill sound lang" id="lang" title="${t("langSwitchTitle")}" aria-label="${t("langSwitchTitle")}"><b class="${I18N.lang === "id" ? "cur" : ""}">ID</b><span>|</span><b class="${I18N.lang === "en" ? "cur" : ""}">EN</b></button>`;
  $top.innerHTML = S
    ? `<span class="pill">${t("room")} <b>${esc(S.code)}</b></span>
    ${S.me ? `<span class="pill me">${avatar(S.me)} ${esc(S.me)}</span>` : ""}
    ${S.isHost ? `<span class="pill host">${t("host")}</span>` : ""}${btns}`
    : btns;
  document.getElementById("snd").onclick = () => {
    Sound.toggle();
    if (S) soundForState(null, S);
    renderTop();
  };
  document.getElementById("lang").onclick = () => {
    I18N.set(other);
    lastKey = null; // paksa gambar ulang semua teks
    render();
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
  const sheetHead = (title) =>
    `<div class="lp-sheet-head"><span class="lp-grip" aria-hidden="true"></span><h2>${title}</h2><button type="button" class="lp-close" data-sheet="" aria-label="${t("close")}">✕</button></div>`;
  return {
    key: "home:" + I18N.lang,
    html: () => `
      ${ART.backdrop()}
      <section class="lp-hero">
        <div class="lp-copy">
          <span class="lp-badge">${t("badge")}</span>
          <h1 class="lp-title" aria-label="Siapa Dia?">${["S", "i", "a", "p", "a"].map((c, i) => `<span class="t${i % 4}">${c}</span>`).join("")} ${["D", "i", "a", "?"].map((c, i) => `<span class="t${(i + 1) % 4}">${c}</span>`).join("")}</h1>
          <p class="lp-tag">${t("tagline")}</p>
          <p class="lp-tag-short">${t("taglineShort")}</p>
          <form class="lp-join" id="joinForm">
            <label for="joinCode" class="sr">${t("roomCode")}</label>
            <input id="joinCode" maxlength="6" placeholder="${t("roomCodePh")}" autocomplete="off" required />
            <button class="btn big dark">${t("enter")}</button>
          </form>
          <p class="lp-or">${t("beHost")} <a href="#create" class="lp-link" data-open="create">${t("createNew")}</a></p>
        </div>
        <div class="lp-visual">${ART.hero()}</div>
      </section>

      <ul class="lp-chips lp-desk">${chipsHtml()}</ul>

      <div class="lp-scrim" data-sheet=""></div>
      <section class="lp-create lp-sheet" id="create" aria-label="${t("createRoom")}">
        ${sheetHead(t("createRoom"))}
        <form class="card lp-create-card" id="createForm">
          <div class="lp-create-head">
            <div class="lp-mini">${ART.icons.host()}</div>
            <div><h2>${t("createRoom")}</h2><p class="muted">${t("createDesc")}</p></div>
          </div>
          <label>${t("playerNames")} <small>${t("onePerLine")}</small>
            <textarea id="names" rows="5" placeholder="${esc(t("namesPh"))}" required></textarea>
          </label>
          <label>${t("perPerson")}
            <select id="nCount">${[1, 2, 3, 4, 5].map((n) => `<option ${n === 3 ? "selected" : ""}>${n}</option>`).join("")}</select>
          </label>
          <p class="muted small">${t("roomLangNote")}</p>
          <button class="btn big alt">${t("createRoom")}</button>
        </form>
      </section>

      <section class="lp-steps lp-sheet" id="how" aria-label="${t("howTo")}">
        ${sheetHead(t("howTo"))}
        <h2 class="lp-desk">${t("howTo")}</h2>
        <ol>
          ${["host", "name", "write", "guess", "win"]
            .map((icon, i) => {
              const [title, text] = t("steps")[i];
              return `<li class="lp-step"><div class="lp-ic">${ART.icons[icon]()}<b>${i + 1}</b></div><h3>${title}</h3><p>${text}</p></li>`;
            })
            .join("")}
        </ol>
        <ul class="lp-chips lp-mob">${chipsHtml()}</ul>
      </section>
      <footer class="lp-foot">${t("footer")}</footer>
      <nav class="lp-tabs" aria-label="Menu">
        <button type="button" data-sheet="" class="on"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>${t("tabPlay")}</button>
        <button type="button" data-sheet="create"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7z"/></svg>${t("createRoom")}</button>
        <button type="button" data-sheet="how"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 100 20 10 10 0 000-20zm1 16h-2v-2h2zm2.1-7.7l-.9.9c-.7.7-1.2 1.3-1.2 2.8h-2v-.5c0-1.1.5-2.1 1.2-2.8l1.2-1.3a2 2 0 10-3.4-1.4H8a4 4 0 118 0c0 .9-.4 1.7-.9 2.3z"/></svg>${t("howTo")}</button>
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
      return `<button class="namebtn ${taken ? "taken" : ""}" data-name="${esc(n)}" ${taken ? "disabled" : ""}>
        ${avatar(n)} <span>${esc(n)}</span>
        ${taken ? `<small>${t("taken")}</small>` : forHost ? `<small>${t("notYet")}</small>` : ""}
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
    key: "claim:" + I18N.lang + S.names.join("|") + S.claimed.join("|"),
    html: () => `
      <div class="card narrow">
        <h2>${t("whoAreYou")}</h2>
        <p class="muted">${t("pickYourName")}</p>
        <div class="names">${nameButtons(false)}</div>
        ${S.phase !== "lobby" ? `<p class="muted">${t("lateJoin")}</p>` : ""}
      </div>`,
    bind() {
      $app.querySelectorAll(".namebtn:not(.taken)").forEach((b) => (b.onclick = () => claim(b.dataset.name)));
    },
  };
}
function waitLobbyView() {
  return {
    key: "wait:" + I18N.lang + S.claimed.join("|") + S.n,
    html: () => `
      <div class="card narrow center">
        <div class="bigav">${avatar(S.me)}</div>
        <h2>${t("hello", { name: esc(S.me) })}</h2>
        <p>${t("waitHost")}</p>
        <p class="muted">${t("youWillWrite", { n: S.n })}</p>
        <div class="chips">${S.claimed.map((n) => `<span class="chip">${avatar(n)} ${esc(n)}</span>`).join("")}</div>
        <button class="btn ghost small" id="leave">${t("notMe")}</button>
      </div>`,
    bind() {
      document.getElementById("leave").onclick = () => emit("player:leaveName");
    },
  };
}
function hostLobbyView() {
  const link = `${location.origin}/?room=${S.code}`;
  return {
    key: "hostlobby:" + I18N.lang + S.names.join("|") + S.claimed.join("|") + S.n + S.me,
    html: () => `
      <div class="grid2">
        <div class="card center">
          <p class="muted">${t("invitePlayers")}</p>
          <div class="joinlink">${esc(location.host)}</div>
          <p class="muted">${t("andEnterCode")}</p>
          <div class="code">${esc(S.code)}</div>
          <button class="btn ghost small" id="copy">${t("copyInvite")}</button>
          <hr />
          <label>${t("perPerson")}
            <select id="nSel">${[1, 2, 3, 4, 5].map((n) => `<option ${n === S.n ? "selected" : ""}>${n}</option>`).join("")}</select>
          </label>
          <label>${t("alsoPlay")}
            <select id="playAs" ${S.me ? "disabled" : ""}>
              <option value="">${t("hostOnly")}</option>
              ${S.names.map((n) => `<option ${n === S.me ? "selected" : ""} ${S.claimed.includes(n) && n !== S.me ? "disabled" : ""}>${esc(n)}</option>`).join("")}
            </select>
          </label>
          <button class="btn big" id="start">${t("startWriting")}</button>
          <p class="muted small">${t("joinedCount", { a: S.claimed.length, b: S.names.length })}</p>
        </div>
        <div class="card">
          <h3>${t("players")}</h3>
          <ul class="plist">
            ${S.names
              .map((n) => {
                const taken = S.claimed.includes(n);
                return `<li>${avatar(n)} <span class="grow">${esc(n)}</span>
                  <span class="status ${taken ? "on" : ""}">${t(taken ? "joined" : "waiting")}</span>
                  ${taken ? `<button class="x" data-release="${esc(n)}" title="${t("releaseTitle")}">⟲</button>` : ""}</li>`;
              })
              .join("")}
          </ul>
          <details>
            <summary>${t("editNames")}</summary>
            <textarea id="editNames" rows="6">${esc(S.names.join("\n"))}</textarea>
            <button class="btn small" id="saveNames">${t("save")}</button>
          </details>
        </div>
      </div>`,
    bind() {
      document.getElementById("copy").onclick = () => {
        navigator.clipboard?.writeText(link);
        toast(t("linkCopied", { link }));
      };
      document.getElementById("nSel").onchange = (e) => emit("host:setN", { n: Number(e.target.value) });
      document.getElementById("playAs").onchange = (e) => {
        if (e.target.value) claim(e.target.value);
      };
      document.getElementById("start").onclick = () => emit("host:startInput");
      document.getElementById("saveNames").onclick = () =>
        emit("host:setNames", { names: document.getElementById("editNames").value.split(/\n|,/) });
      $app.querySelectorAll("[data-release]").forEach(
        (b) =>
          (b.onclick = () => {
            if (confirm(t("releaseConfirm", { name: b.dataset.release }))) emit("host:release", { name: b.dataset.release });
          })
      );
    },
  };
}

// ----- input -----
function progressHtml() {
  const players = S.claimed;
  return `<div class="progress">
    ${t("submittedCount", { a: S.submitted.length, b: players.length })}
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
      ${t(all ? "genAllReady" : "genNow")}
    </button></div>`;
}
function inputView() {
  const submitted = !!S.mySubmission;
  const isPlayer = !!S.me;
  const H = hints();
  return {
    key: `input:${I18N.lang}:${submitted}:${isPlayer}`,
    html: () => {
      if (!isPlayer || submitted) {
        return `<div class="card narrow center">
          <h2>${t(isPlayer ? "sent" : "playersWriting")}</h2>
          <p class="muted">${t(isPlayer ? "waitOthersWrite" : "canGenerateAfter")}</p>
          <div id="prog">${progressHtml()}</div>
          <div id="hc">${hostControlsInput()}</div>
        </div>`;
      }
      const others = S.claimed.filter((n) => n !== S.me);
      const allOthers = S.names.filter((n) => n !== S.me);
      return `
        <form class="card wide" id="inForm">
          <h2>${t("factsTitle")}</h2>
          <p class="muted">${t("factsDesc", { n: S.n })}</p>
          <div class="hints" id="factHints"><span>${t("needIdea")}</span>${pick(H.facts, 4).map((x) => `<span class="hint">${esc(x)}</span>`).join("")}
            <button type="button" class="link" data-more="fact">${t("moreIdeas")}</button></div>
          ${Array.from({ length: S.n }, (_, i) => `
            <label class="row"><span class="num">${i + 1}</span>
              <input data-fact="${i}" maxlength="200" placeholder="${esc(t("eg", { x: H.factEx[i % H.factEx.length] }))}" value="${esc(drafts.facts[i] || "")}" required />
            </label>`).join("")}

          <h2>${t("asTitle")}</h2>
          <p class="muted">${t("asDesc")}</p>
          <div class="hints" id="asHints"><span>${t("needIdea")}</span>${pick(H.as, 4).map((x) => `<span class="hint">${esc(x)}</span>`).join("")}
            <button type="button" class="link" data-more="as">${t("moreIdeas")}</button></div>
          ${Array.from({ length: S.n }, (_, i) => {
            const cur = drafts.assumptions[i] || {};
            const defTarget = cur.target || others[i % Math.max(others.length, 1)] || allOthers[i % allOthers.length];
            return `<div class="row as">
              <span class="num">${i + 1}</span>
              <select data-target="${i}">${allOthers.map((n) => `<option ${n === defTarget ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>
              <input data-as="${i}" maxlength="200" placeholder="${esc(t("eg", { x: H.asEx[i % H.asEx.length] }))}" value="${esc(cur.text || "")}" required />
            </div>`;
          }).join("")}
          <p class="muted small">${t("politeTip")}</p>
          <button class="btn big">${t("send")}</button>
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
            const list = pick(isFact ? H.facts : H.as, 4);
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
      if (missing.length && !confirm(t("missingConfirm", { names: missing.join(", ") }))) return;
      emit("host:generate");
    };
}

function generatingView() {
  return {
    key: "gen:" + I18N.lang,
    html: () => `<div class="card narrow center">
      <div class="spinner"></div>
      <h2>${t("generating")}</h2>
      <p class="muted">${t("getReady")}</p>
      ${S.isHost ? `<p class="muted small">${t("stuck")} <button class="link" id="regen">${t("retry")}</button></p>` : ""}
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
const kindLabel = (type) => t(type === "fact" ? "FACT" : "ASSUMPTION");
function questionHeader(q) {
  return `<div class="qhead">
    <span class="tag ${q.type}">${kindLabel(q.type)}</span>
    <span class="muted">${t("questionN", { a: q.number, b: q.total })}</span>
  </div>`;
}
function countText(q) {
  return t("answeredCount", { a: q.answeredCount, b: q.eligibleCount }) + (q.type === "assumption" ? t(q.confirmed ? "confirmed" : "awaitingConfirm") : "");
}
function questionView() {
  const q = S.question;
  return {
    key: `q:${I18N.lang}:${q.id}:${q.role}:${q.myAnswer ?? ""}:${q.myConfirmation ?? ""}`,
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
        body = `<div class="waitbox">${t("yourAnswer", { x: esc(q.myAnswer) })}<br/><span class="muted">${t("waitOthers")}</span></div>`;
      } else if (q.role === "target") {
        body =
          q.myConfirmation === null || q.myConfirmation === undefined
            ? `<div class="waitbox target">${t("aboutYou")}
                <div class="tf"><button class="btn yes" data-conf="1">${t("yes")}</button><button class="btn no" data-conf="0">${t("no")}</button></div>
                <span class="muted small">${t("dontTell")}</span></div>`
            : `<div class="waitbox">${t("youAnswered", { x: t(q.myConfirmation ? "trueWord" : "falseWord") })}<br/><span class="muted">${t("shh")}</span></div>`;
      } else if (q.role === "owner") {
        body = `<div class="waitbox">${t("yourFact")}</div>`;
      } else if (q.role === "author") {
        body = `<div class="waitbox">${t("yourAssumption", { n: 300 })}</div>`;
      } else if (q.role === "loading") {
        body = `<div class="waitbox"><span class="muted">${t("loading")}</span></div>`;
      } else {
        body = `<div class="options-preview">${q.options.map((n, i) => `<span class="chip ${COLORS[i % COLORS.length]}">${SHAPES[i % SHAPES.length]} ${esc(n)}</span>`).join("")}</div>`;
      }
      return `<div class="stage">
        ${questionHeader(q)}
        <h1 class="question">${esc(q.question)}</h1>
        <div class="timerrow"><div class="tbar"><div id="tbar"></div></div><span id="timer" class="timer"></span></div>
        ${body}
        <div class="foot"><span id="cnt">${countText(q)}</span>
        ${S.isHost ? `<button class="btn small alt" id="revealNow">${t("revealNow")}</button>` : ""}</div>
      </div>`;
    },
    patch() {
      const c = document.getElementById("cnt");
      if (c) c.textContent = countText(q);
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
    key: `rev:${I18N.lang}:${q.id}`,
    html: () => {
      const mine = S.me && q.answers[S.me];
      let myLine = "";
      if (mine) myLine = mine.correct ? `<div class="result ok">${t("correct", { p: fmtPts(mine.points) })}</div>` : `<div class="result bad">${t("wrong", { x: esc(mine.guess) })}</div>`;
      else if (q.role === "guesser") myLine = `<div class="result bad">${t("timeUp")}</div>`;
      if (q.role === "author" && q.authorPoints) myLine = `<div class="result ok">${t("yourAsCorrect", { p: q.authorPoints })}</div>`;
      const verdict = q.confirmation === true ? t("TRUE") : q.confirmation === false ? t("FALSE") : t("noReply");
      const conf =
        q.type === "assumption"
          ? `<div class="confirm ${q.confirmation === true ? "yes" : q.confirmation === false ? "no" : ""}">
              ${t("saysAssumption", { name: esc(q.answer), x: verdict })}
              <div class="muted small">${t("assumptionFrom", { name: esc(q.author), pts: q.authorPoints ? t("ptsSuffix", { p: q.authorPoints }) : "", text: esc(q.original) })}</div>
            </div>`
          : `<div class="muted small">${t("originalFact", { text: esc(q.original) })}</div>`;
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
            <h3>${t("guesses")}</h3>
            ${guesses.length ? `<ul class="plist">${guesses
              .sort((a, b) => b[1].points - a[1].points)
              .map(([n, a]) => `<li>${avatar(n)} <span class="grow">${esc(n)} → ${esc(a.guess)}</span><span class="${a.correct ? "okc" : "badc"}">${a.correct ? "+" + fmtPts(a.points) : "✗"}</span></li>`)
              .join("")}</ul>` : `<p class="muted">${t("nobodyAnswered")}</p>`}
          </div>
          <div class="card"><h3>${t("scoreboard")}</h3>${miniBoard(S.leaderboard)}</div>
        </div>
        ${S.isHost ? `<div class="hostbar"><button class="btn big" id="next">${t(S.isLast ? "seeResults" : "nextQuestion")}</button></div>` : `<p class="muted center">${t("waitHostNext")}</p>`}
      </div>`;
    },
    bind() {
      const n = document.getElementById("next");
      if (n) n.onclick = () => emit("host:next");
    },
  };
}

// ----- final -----
function aiNoteText(note) {
  if (!note) return "";
  if (typeof note === "string") return note; // room lama
  if (note.ai) return t("aiUsed");
  const why = note.error ? t("aiErr")[note.error] : "";
  return why ? `${t("aiTemplate").replace(/\.$/, "")} (${why}).` : t("aiTemplate");
}
function finalView() {
  return {
    key: "final:" + I18N.lang,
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
      const note = aiNoteText(S.aiNote);
      return `<div class="stage">
        <h1 class="center">${t("finalResults")}</h1>
        ${note ? `<p class="muted center small">${esc(note)}</p>` : ""}
        <div class="podium">${podium}</div>
        <div class="sc-cta"><button class="btn big sc-open" id="memory">${t("scOpen")}</button><p>${t("scOpenSub")}</p></div>
        <div class="grid3">
          ${st.mystery ? `<div class="card stat">🕵️ <b>${t("mostMysterious")}</b><br/>${esc(st.mystery.name)}<span class="muted small">${t("mostMysteriousSub")}</span></div>` : ""}
          ${st.open ? `<div class="card stat">📖 <b>${t("easiestRead")}</b><br/>${esc(st.open.name)}<span class="muted small">${t("easiestReadSub")}</span></div>` : ""}
          <div class="card stat">🔮 <b>${t("trueAssumptions")}</b><br/>${st.assumptionsTrue}/${st.assumptionsTotal}<span class="muted small">${t("trueAssumptionsSub")}</span></div>
        </div>
        <div class="card"><h3>${t("fullRanking")}</h3>${miniBoard(lb, 100)}</div>
        <div class="card">
          <h3>${t("recap")}</h3>
          ${S.recap
            .map(
              (r) => `<details class="recap">
                <summary><span class="tag ${r.type}">${kindLabel(r.type)}</span> ${esc(r.question)} <b>→ ${esc(r.answer)}</b>
                  ${r.type === "assumption" ? `<span class="${r.confirmation ? "okc" : "badc"}">${r.confirmation === true ? t("recapTrue") : r.confirmation === false ? t("recapFalse") : "—"}</span>` : ""}</summary>
                <p class="muted small">${r.type === "fact" ? t("factFrom", { name: esc(r.author) }) : t("assumptionAbout", { a: esc(r.author), b: esc(r.answer) })}: “${esc(r.original)}”</p>
                <ul class="plist">${Object.entries(r.answers)
                  .map(([n, a]) => `<li>${avatar(n)} <span class="grow">${t("guessed", { a: esc(n), b: esc(a.guess) })}</span><span class="${a.correct ? "okc" : "badc"}">${a.correct ? "✓ +" + fmtPts(a.points) : "✗"}</span></li>`)
                  .join("") || `<li class="muted">${t("noAnswers")}</li>`}</ul>
              </details>`
            )
            .join("")}
        </div>
        ${S.isHost ? `<div class="hostbar"><button class="btn big" id="again">${t("playAgain")}</button></div>` : ""}
      </div>`;
    },
    bind() {
      document.getElementById("memory").onclick = () => ShareCard.open(S);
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
