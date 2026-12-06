// Kartu kenangan: fakta pilihan + foto grup + bingkai bergaya twibbon, digambar di <canvas>
// dan disimpan/dibagikan sebagai PNG. Semua diproses di perangkat; foto tidak dikirim ke server.
/* global t, I18N, ART */
(() => {
  const W = 1080;
  const SIZES = { feed: 1350, story: 1920 };
  const MAX = { feed: 3, story: 4 };
  const SHAPE_COLORS = ["#e21b3c", "#1368ce", "#ffa602", "#26890c"];
  const FONT = "Montserrat, 'Segoe UI', system-ui, sans-serif";

  const THEMES = {
    party: {
      bg: (c, h) => vgrad(c, h, "#5a1fb0", "#2b1a5e"),
      deco: "confetti",
      title: ["#ffffff", "#ffcc33", "#ff8fa3", "#7fd3ff"],
      sub: "rgba(255,255,255,.85)",
      frame: "#ffffff",
      card: "#ffffff",
      cardInk: "#1d1b2e",
      cardSub: "#6b6880",
      foot: "#ffffff",
      accent: "#ffcc33",
      swatch: "linear-gradient(135deg,#5a1fb0,#2b1a5e)",
    },
    sunny: {
      bg: (c, h) => vgrad(c, h, "#ffd84d", "#ffb020"),
      deco: "dots",
      title: ["#46178f", "#e21b3c", "#1368ce", "#26890c"],
      sub: "#46178f",
      frame: "#ffffff",
      polaroid: true,
      card: "#ffffff",
      cardInk: "#1d1b2e",
      cardSub: "#6b6880",
      foot: "#46178f",
      accent: "#46178f",
      swatch: "linear-gradient(135deg,#ffd84d,#ffb020)",
    },
    night: {
      bg: (c, h) => vgrad(c, h, "#101030", "#2a1450"),
      deco: "stars",
      title: ["#ffffff", "#00e5ff", "#ff4fd8", "#ffe600"],
      sub: "#b8f6ff",
      frame: "#00e5ff",
      card: "rgba(34,26,82,.94)",
      cardBorder: "#ff4fd8",
      cardInk: "#ffffff",
      cardSub: "#c9c3e6",
      foot: "#ffffff",
      accent: "#00e5ff",
      swatch: "linear-gradient(135deg,#101030,#ff4fd8)",
    },
  };

  function vgrad(c, h, a, b) {
    const g = c.createLinearGradient(0, 0, W * 0.3, h);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    return g;
  }
  function rr(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
  function shape(c, kind, cx, cy, s, color) {
    c.fillStyle = color;
    c.beginPath();
    if (kind === 0) {
      c.moveTo(cx, cy - s);
      c.lineTo(cx + s, cy + s * 0.85);
      c.lineTo(cx - s, cy + s * 0.85);
    } else if (kind === 1) {
      c.moveTo(cx, cy - s);
      c.lineTo(cx + s, cy);
      c.lineTo(cx, cy + s);
      c.lineTo(cx - s, cy);
    } else if (kind === 2) c.arc(cx, cy, s * 0.9, 0, Math.PI * 2);
    else c.rect(cx - s * 0.8, cy - s * 0.8, s * 1.6, s * 1.6);
    c.closePath();
    c.fill();
  }
  function wrap(c, text, maxW, maxLines) {
    const words = String(text).split(/\s+/);
    const lines = [];
    let line = "";
    for (const w of words) {
      const test = line ? line + " " + w : w;
      if (c.measureText(test).width > maxW && line) {
        lines.push(line);
        line = w;
      } else line = test;
    }
    if (line) lines.push(line);
    if (lines.length > maxLines) {
      lines.length = maxLines;
      let last = lines[maxLines - 1];
      while (c.measureText(last + "…").width > maxW && last.length) last = last.slice(0, -1);
      lines[maxLines - 1] = last.replace(/\s+$/, "") + "…";
    }
    return lines;
  }
  // Pseudo-acak yang stabil supaya hiasan tidak "melompat" setiap gambar ulang.
  function rng(seed) {
    let s = seed;
    return () => ((s = (s * 16807) % 2147483647) / 2147483647);
  }

  function drawDeco(c, th, h) {
    const r = rng(7);
    if (th.deco === "confetti") {
      for (let i = 0; i < 46; i++) {
        c.save();
        c.globalAlpha = 0.35 + r() * 0.4;
        c.translate(r() * W, r() * h);
        c.rotate(r() * Math.PI);
        shape(c, i % 4, 0, 0, 8 + r() * 14, SHAPE_COLORS[i % 4]);
        c.restore();
      }
    } else if (th.deco === "dots") {
      c.fillStyle = "rgba(255,255,255,.35)";
      for (let y = 30; y < h; y += 54) for (let x = (y / 54) % 2 ? 30 : 57; x < W; x += 54) {
        c.beginPath();
        c.arc(x, y, 5, 0, Math.PI * 2);
        c.fill();
      }
    } else {
      for (let i = 0; i < 90; i++) {
        c.fillStyle = `rgba(255,255,255,${0.2 + r() * 0.6})`;
        c.beginPath();
        c.arc(r() * W, r() * h, 1 + r() * 3, 0, Math.PI * 2);
        c.fill();
      }
    }
  }

  function drawTitle(c, th, y, size) {
    const letters = "Siapa Dia?".split("");
    c.font = `900 ${size}px ${FONT}`;
    c.textBaseline = "alphabetic";
    const widths = letters.map((ch) => c.measureText(ch).width);
    const total = widths.reduce((a, b) => a + b, 0);
    let x = (W - total) / 2;
    letters.forEach((ch, i) => {
      if (ch !== " ") {
        c.save();
        c.translate(x + widths[i] / 2, y);
        c.rotate(((i % 3) - 1) * 0.05);
        c.fillStyle = "rgba(0,0,0,.22)";
        c.fillText(ch, -widths[i] / 2, size * 0.07);
        c.fillStyle = th.title[i % th.title.length];
        c.fillText(ch, -widths[i] / 2, 0);
        c.restore();
      }
      x += widths[i];
    });
  }

  function drawPhoto(c, th, st, box) {
    const { x, y, w, h } = box;
    c.save();
    if (th.polaroid) {
      c.translate(x + w / 2, y + h / 2);
      c.rotate(-0.025);
      c.translate(-(x + w / 2), -(y + h / 2));
    }
    // bingkai
    const fp = th.polaroid ? 22 : 12;
    const fb = th.polaroid ? 70 : 12;
    c.shadowColor = "rgba(0,0,0,.3)";
    c.shadowBlur = 30;
    c.shadowOffsetY = 12;
    c.fillStyle = th.frame;
    rr(c, x - fp, y - fp, w + fp * 2, h + fp + fb, th.polaroid ? 10 : 34);
    c.fill();
    c.shadowColor = "transparent";
    // isi foto
    c.save();
    rr(c, x, y, w, h, th.polaroid ? 4 : 24);
    c.clip();
    if (st.img) {
      const iw = st.img.naturalWidth || st.img.width;
      const ih = st.img.naturalHeight || st.img.height;
      const s = Math.max(w / iw, h / ih) * st.zoom;
      const dw = iw * s;
      const dh = ih * s;
      st.ox = Math.max(-(dw - w) / 2, Math.min((dw - w) / 2, st.ox));
      st.oy = Math.max(-(dh - h) / 2, Math.min((dh - h) / 2, st.oy));
      c.drawImage(st.img, x + (w - dw) / 2 + st.ox, y + (h - dh) / 2 + st.oy, dw, dh);
    } else {
      c.fillStyle = th === THEMES.night ? "#1b1745" : "#efe9ff";
      c.fillRect(x, y, w, h);
      if (st.placeholder) {
        const pw = w * 0.86;
        const ph = pw * (200 / 560);
        c.drawImage(st.placeholder, x + (w - pw) / 2, y + h - ph - 20, pw, ph);
      }
      c.fillStyle = th === THEMES.night ? "#c9c3e6" : "#6b6880";
      c.font = `700 30px ${FONT}`;
      c.textAlign = "center";
      c.fillText(t("scNoPhoto"), x + w / 2, y + 70);
      c.textAlign = "left";
    }
    c.restore();
    if (th.polaroid) {
      c.fillStyle = "#46178f";
      c.font = `700 32px ${FONT}`;
      c.textAlign = "right"; // di kanan supaya tidak tertutup badge juara di kiri
      c.fillText(st.caption, x + w - 16, y + h + fb - 22);
      c.textAlign = "left";
    }
    c.restore();
    return fb;
  }

  function drawChamp(c, th, st, x, y) {
    if (!st.champ || !st.champName) return;
    const label = `🏆 ${t("scChamp")}: ${st.champName}`;
    c.font = `800 34px ${FONT}`;
    const w = c.measureText(label).width + 56;
    c.save();
    c.translate(x, y);
    c.rotate(-0.04);
    c.shadowColor = "rgba(0,0,0,.25)";
    c.shadowBlur = 16;
    c.shadowOffsetY = 6;
    c.fillStyle = "#ffcc33";
    rr(c, 0, -34, w, 68, 34);
    c.fill();
    c.shadowColor = "transparent";
    c.fillStyle = "#1d1b2e";
    c.fillText(label, 28, 12);
    c.restore();
  }

  function layoutCards(c, items, maxW, scale) {
    const qSize = Math.round(30 * scale);
    const aSize = Math.round(40 * scale);
    const pad = Math.round(26 * scale);
    const icon = Math.round(64 * scale);
    const textW = maxW - pad * 3 - icon;
    return items.map((it) => {
      c.font = `600 ${qSize}px ${FONT}`;
      const q = wrap(c, it.question, textW, 3);
      const h = pad * 2 + q.length * qSize * 1.28 + aSize * 1.35;
      return { it, q, h, qSize, aSize, pad, icon, textW };
    });
  }

  function drawCards(c, th, items, area, hide) {
    let scale = 1;
    let L = layoutCards(c, items, area.w, scale);
    const gap = 22;
    const total = () => L.reduce((s, l) => s + l.h, 0) + gap * Math.max(0, L.length - 1);
    while (total() > area.h && scale > 0.72) {
      scale -= 0.04;
      L = layoutCards(c, items, area.w, scale);
    }
    // Jangan pernah menimpa footer: kalau masih kepanjangan, kartu terakhir tidak digambar.
    while (L.length > 1 && total() > area.h) L.pop();
    let y = area.y + Math.max(0, (area.h - total()) / 2);
    L.forEach((l, i) => {
      const x = area.x;
      c.save();
      c.shadowColor = "rgba(0,0,0,.18)";
      c.shadowBlur = 18;
      c.shadowOffsetY = 8;
      c.fillStyle = th.card;
      rr(c, x, y, area.w, l.h, 26);
      c.fill();
      c.restore();
      if (th.cardBorder) {
        c.strokeStyle = th.cardBorder;
        c.lineWidth = 4;
        rr(c, x, y, area.w, l.h, 26);
        c.stroke();
      }
      // ikon bentuk berwarna
      const ix = x + l.pad;
      const iy = y + l.pad;
      c.fillStyle = SHAPE_COLORS[i % 4];
      rr(c, ix, iy, l.icon, l.icon, 14);
      c.fill();
      shape(c, i % 4, ix + l.icon / 2, iy + l.icon / 2, l.icon * 0.26, "#fff");
      // teks
      const tx = ix + l.icon + l.pad;
      let ty = y + l.pad + l.qSize;
      c.fillStyle = th.cardSub;
      c.font = `600 ${l.qSize}px ${FONT}`;
      for (const line of l.q) {
        c.fillText(line, tx, ty);
        ty += l.qSize * 1.28;
      }
      c.fillStyle = hide ? SHAPE_COLORS[i % 4] : th.cardInk;
      c.font = `900 ${l.aSize}px ${FONT}`;
      // Jawaban disembunyikan: jadi teka-teki untuk yang melihat kartu.
      let answer = hide ? `→ ${t("scHidden")}` : `→ ${l.it.answer}`;
      if (!hide && l.it.type === "assumption" && l.it.confirmation != null) answer += l.it.confirmation ? `  ✅ ${t("trueWord")}` : `  ❌ ${t("falseWord")}`;
      c.fillText(wrap(c, answer, l.textW, 1)[0], tx, ty + l.aSize * 0.35);
      y += l.h + gap;
    });
  }

  function draw(canvas, st) {
    const h = SIZES[st.fmt];
    if (canvas.height !== h) canvas.height = h;
    canvas.width = W;
    const c = canvas.getContext("2d");
    const th = THEMES[st.theme];
    const story = st.fmt === "story";
    c.fillStyle = th.bg(c, h);
    c.fillRect(0, 0, W, h);
    drawDeco(c, th, h);

    const pad = 64;
    const titleSize = story ? 124 : 104;
    let y = pad + titleSize * 0.82;
    if (story) y += 40;
    drawTitle(c, th, y, titleSize);
    c.font = `700 ${story ? 38 : 32}px ${FONT}`;
    c.fillStyle = th.sub;
    c.textAlign = "center";
    c.fillText(t(st.showAnswers ? "scTagline" : "scTaglineQuiz"), W / 2, y + (story ? 66 : 56));
    c.textAlign = "left";
    y += story ? 120 : 100;

    // Tinggi foto menyesuaikan jumlah fakta supaya kartu fakta selalu muat.
    const count = st.items.filter((it) => st.sel.has(it.key)).length;
    const photoH = story ? [820, 820, 780, 700, 620][count] ?? 620 : [600, 580, 480, 370][count] ?? 370;
    // bingkai polaroid punya tepi bawah tebal, jadi fotonya sedikit lebih pendek
    const photo = { x: pad + 16, y, w: W - (pad + 16) * 2, h: photoH - (th.polaroid ? (story ? 40 : 60) : 0) };
    const below = drawPhoto(c, th, st, photo);
    drawChamp(c, th, st, photo.x - 10, photo.y + photo.h + (th.polaroid ? 20 : 0));

    const footH = story ? 210 : 140;
    const items = st.items.filter((it) => st.sel.has(it.key));
    const area = { x: pad, y: photo.y + photo.h + below + (st.champ && st.champName ? 58 : 40), w: W - pad * 2, h: 0 };
    area.h = h - footH - 24 - area.y;
    if (items.length) drawCards(c, th, items, area, !st.showAnswers);

    // footer promosi, diukur dari tepi bawah gambar
    c.textAlign = "center";
    c.fillStyle = th.foot;
    c.font = `800 ${story ? 42 : 34}px ${FONT}`;
    c.fillText(t(st.showAnswers ? "scCta" : "scCtaQuiz"), W / 2, h - (story ? 170 : 116));
    c.fillStyle = th.accent;
    c.font = `900 ${story ? 50 : 42}px ${FONT}`;
    c.fillText(location.host, W / 2, h - (story ? 104 : 64));
    c.fillStyle = th.sub;
    c.font = `600 ${story ? 28 : 24}px ${FONT}`;
    c.fillText(`#SiapaDia · ${st.caption}`, W / 2, h - (story ? 52 : 26));
    c.textAlign = "left";
  }

  function placeholderImage() {
    if (!window.ART?.blob) return Promise.resolve(null);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 200" width="560" height="200">
      ${ART.blob(80, 120, 0.95, "#e21b3c", { mood: "grin", look: 4, arm: "wave" })}
      ${ART.blob(214, 132, 0.8, "#1368ce", { mood: "wow", look: 3 })}
      ${ART.blob(350, 132, 0.82, "#ffa602", { mood: "wink", look: -3 })}
      ${ART.blob(484, 118, 0.95, "#26890c", { mood: "smile", look: -4, arm: "up" })}</svg>`;
    return new Promise((res) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => res(null);
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    });
  }

  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

  async function open(S) {
    if (document.querySelector(".sc-overlay")) return;
    // Pilihan awal: fakta yang paling sedikit ditebak benar (paling mengejutkan).
    const items = (S.recap || []).map((r, i) => ({
      key: "k" + i,
      type: r.type,
      question: r.question,
      answer: r.answer,
      confirmation: r.confirmation,
      right: Object.values(r.answers || {}).filter((a) => a.correct).length,
    }));
    const pre = [...items].sort((a, b) => (a.type === b.type ? a.right - b.right : a.type === "fact" ? -1 : 1)).slice(0, 3);
    const st = {
      items,
      sel: new Set(pre.map((x) => x.key)),
      img: null,
      zoom: 1,
      ox: 0,
      oy: 0,
      theme: "party",
      fmt: "feed",
      champ: true,
      showAnswers: true,
      champName: S.leaderboard?.[0]?.score > 0 ? S.leaderboard[0].name : "",
      caption: new Date().toLocaleDateString(I18N.locale(), { day: "numeric", month: "long", year: "numeric" }),
      placeholder: null,
    };

    const el = document.createElement("div");
    el.className = "sc-overlay";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", t("scTitle"));
    const stepNames = [t("scStepFacts"), t("scStepPhoto"), t("scStepDesign"), t("scStepShare")];
    el.innerHTML = `<div class="sc-panel">
      <div class="sc-head"><h2>${t("scTitle")}</h2><button type="button" class="sc-x" aria-label="${t("close")}">✕</button></div>
      <div class="sc-body">
        <div class="sc-preview"><canvas aria-label="${t("scPreview")}"></canvas><p class="sc-hint" hidden>${t("scDragHint")}</p></div>
        <div class="sc-wizard">
          <ol class="sc-steps">${stepNames
            .map((n, i) => `<li><button type="button" data-go="${i}"><b>${i + 1}</b><span>${n}</span></button></li>`)
            .join("")}</ol>
          <div class="sc-stepwrap">
            <section class="sc-step"><h3>${t("scPickFacts")} <small id="scCount"></small></h3><div class="sc-facts">${items
              .map(
                (it) => `<label class="sc-fact"><input type="checkbox" value="${it.key}" ${st.sel.has(it.key) ? "checked" : ""}/>
                  <span><b>→ ${esc(it.answer)}</b><small>${esc(it.question)}</small></span></label>`
              )
              .join("") || `<p class="muted">${t("noAnswers")}</p>`}</div>
              <label class="sc-check sc-answers"><input type="checkbox" id="scShowAns" checked/> <span>${t("scShowAnswers")}<small>${t("scShowAnswersHint")}</small></span></label></section>
            <section class="sc-step" hidden><h3>${t("scPhoto")}</h3>
              <p class="sc-desc">${t("scPhotoDesc")}</p>
              <div class="sc-row">
                <label class="btn small">📷 ${t("scTakePhoto")}<input type="file" accept="image/*" capture="user" class="sc-file" hidden/></label>
                <label class="btn small alt">🖼️ ${t("scUpload")}<input type="file" accept="image/*" class="sc-file" hidden/></label>
                <button type="button" class="btn small ghost" id="scRemove" hidden>${t("scRemove")}</button>
              </div>
              <label class="sc-zoom" hidden>${t("scZoom")}<input type="range" min="1" max="3" step="0.01" value="1" id="scZoomIn"/></label>
            </section>
            <section class="sc-step" hidden><h3>${t("scDesign")}</h3>
              <div class="sc-themes">${Object.entries(THEMES)
                .map(([k, th]) => `<button type="button" class="sc-theme ${k === st.theme ? "on" : ""}" data-theme="${k}" style="background:${th.swatch}"><span>${t("scTheme_" + k)}</span></button>`)
                .join("")}</div>
              <h3>${t("scFormat")}</h3>
              <div class="sc-seg" role="group" aria-label="${t("scFormat")}">
                <button type="button" data-fmt="feed" class="on">${t("scFeed")}</button><button type="button" data-fmt="story">${t("scStory")}</button>
              </div>
              ${st.champName ? `<label class="sc-check"><input type="checkbox" id="scChamp" checked/> ${t("scShowChamp")}</label>` : ""}
            </section>
            <section class="sc-step sc-final" hidden><h3>${t("scReady")}</h3>
              <p class="sc-desc">${t("scReadyDesc")}</p>
              <button type="button" class="btn big" id="scSave">⬇ ${t("scSave")}</button>
              <button type="button" class="btn big alt" id="scShare" hidden>↗ ${t("scShare")}</button>
              <p class="sc-note">${t("scPrivacy")}</p>
            </section>
          </div>
          <div class="sc-nav">
            <button type="button" class="btn ghost" id="scBack">← ${t("scBack")}</button>
            <button type="button" class="btn" id="scNext">${t("scNext")} →</button>
          </div>
        </div>
      </div>
    </div>`;
    document.body.append(el);
    document.body.classList.add("sc-lock");
    const $ = (s) => el.querySelector(s);
    const canvas = $("canvas");

    let raf = 0;
    const redraw = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => draw(canvas, st));
    };
    const updateCount = () => {
      const max = MAX[st.fmt];
      $("#scCount").textContent = t("scMax", { n: st.sel.size, max });
      el.querySelectorAll(".sc-fact input").forEach((cb) => (cb.disabled = !cb.checked && st.sel.size >= max));
    };
    const close = () => {
      document.removeEventListener("keydown", onKey);
      document.body.classList.remove("sc-lock");
      if (st.img?.src?.startsWith("blob:")) URL.revokeObjectURL(st.img.src);
      el.remove();
    };
    const onKey = (e) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    $(".sc-x").onclick = close;
    el.addEventListener("click", (e) => {
      if (e.target === el) close();
    });

    el.querySelectorAll(".sc-fact input").forEach(
      (cb) =>
        (cb.onchange = () => {
          if (cb.checked) st.sel.add(cb.value);
          else st.sel.delete(cb.value);
          updateCount();
          redraw();
        })
    );
    el.querySelectorAll(".sc-file").forEach(
      (inp) =>
        (inp.onchange = () => {
          const f = inp.files?.[0];
          inp.value = "";
          if (!f) return;
          const img = new Image();
          img.onload = () => {
            if (st.img?.src?.startsWith("blob:")) URL.revokeObjectURL(st.img.src);
            Object.assign(st, { img, zoom: 1, ox: 0, oy: 0 });
            $("#scZoomIn").value = 1;
            $(".sc-zoom").hidden = false;
            $("#scRemove").hidden = false;
            $(".sc-hint").hidden = false;
            redraw();
          };
          img.onerror = () => alert(t("scBadImage"));
          img.src = URL.createObjectURL(f);
        })
    );
    $("#scRemove").onclick = () => {
      st.img = null;
      $(".sc-zoom").hidden = true;
      $("#scRemove").hidden = true;
      $(".sc-hint").hidden = true;
      redraw();
    };
    $("#scZoomIn").oninput = (e) => {
      st.zoom = Number(e.target.value);
      redraw();
    };
    el.querySelectorAll(".sc-theme").forEach(
      (b) =>
        (b.onclick = () => {
          st.theme = b.dataset.theme;
          el.querySelectorAll(".sc-theme").forEach((x) => x.classList.toggle("on", x === b));
          redraw();
        })
    );
    el.querySelectorAll("[data-fmt]").forEach(
      (b) =>
        (b.onclick = () => {
          st.fmt = b.dataset.fmt;
          el.querySelectorAll("[data-fmt]").forEach((x) => x.classList.toggle("on", x === b));
          // format feed memuat lebih sedikit kartu
          while (st.sel.size > MAX[st.fmt]) st.sel.delete([...st.sel].pop());
          el.querySelectorAll(".sc-fact input").forEach((cb) => (cb.checked = st.sel.has(cb.value)));
          updateCount();
          redraw();
        })
    );
    $("#scShowAns").onchange = (e) => {
      st.showAnswers = e.target.checked;
      redraw();
    };
    const champ = $("#scChamp");
    if (champ)
      champ.onchange = () => {
        st.champ = champ.checked;
        redraw();
      };

    // geser foto langsung di pratinjau
    let drag = null;
    canvas.addEventListener("pointerdown", (e) => {
      if (!st.img) return;
      drag = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const k = W / canvas.clientWidth;
      st.ox += (e.clientX - drag.x) * k;
      st.oy += (e.clientY - drag.y) * k;
      drag = { x: e.clientX, y: e.clientY };
      redraw();
    });
    const endDrag = () => (drag = null);
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);

    const toFile = () =>
      new Promise((res) => {
        draw(canvas, st);
        canvas.toBlob((b) => res(new File([b], `siapa-dia-${Date.now()}.png`, { type: "image/png" })), "image/png");
      });
    $("#scSave").onclick = async () => {
      const file = await toFile();
      const url = URL.createObjectURL(file);
      const a = Object.assign(document.createElement("a"), { href: url, download: file.name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    };
    const probe = new File([new Blob()], "x.png", { type: "image/png" });
    if (navigator.canShare?.({ files: [probe] })) {
      $("#scShare").hidden = false;
      $("#scShare").onclick = async () => {
        const file = await toFile();
        try {
          await navigator.share({ files: [file], title: "Siapa Dia?", text: t("scShareText", { url: location.origin }) });
        } catch {}
      };
    }

    // ---- wizard ----
    const steps = [...el.querySelectorAll(".sc-step")];
    let step = 0;
    const go = (n) => {
      step = Math.max(0, Math.min(steps.length - 1, n));
      steps.forEach((sec, i) => (sec.hidden = i !== step));
      el.querySelectorAll("[data-go]").forEach((b, i) => {
        b.classList.toggle("on", i === step);
        b.classList.toggle("done", i < step);
        if (i === step) b.setAttribute("aria-current", "step");
        else b.removeAttribute("aria-current");
      });
      $("#scBack").hidden = step === 0;
      $("#scNext").hidden = step === steps.length - 1;
      $(".sc-nav").classList.toggle("only-back", step === steps.length - 1);
      $(".sc-stepwrap").scrollTop = 0;
    };
    el.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => go(Number(b.dataset.go))));
    $("#scBack").onclick = () => go(step - 1);
    $("#scNext").onclick = () => go(step + 1);
    go(0);

    updateCount();
    try {
      await Promise.all([document.fonts.load(`900 100px Montserrat`), document.fonts.load(`600 30px Montserrat`), document.fonts.load(`800 36px Montserrat`)]);
    } catch {}
    st.placeholder = await placeholderImage();
    draw(canvas, st);
    $(".sc-x").focus();
  }

  window.ShareCard = { open, draw, THEMES };
})();
