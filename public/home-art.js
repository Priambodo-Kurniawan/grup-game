// Ilustrasi halaman depan: karakter "blob" dan ikon langkah, digambar sebagai SVG (orisinal, tanpa file gambar).
(() => {
  const C = { red: "#e21b3c", blue: "#1368ce", yellow: "#ffa602", green: "#26890c", purple: "#864cbf", teal: "#0aa3a3" };

  // Karakter blob bulat dengan wajah. mood: smile | grin | wow | wink
  function blob(x, y, s, color, { mood = "smile", look = 0, arm = null, hat = "" } = {}) {
    const mouth = {
      smile: `<path d="M-14 12 Q0 26 14 12" stroke="#2a1745" stroke-width="5" fill="none" stroke-linecap="round"/>`,
      grin: `<path d="M-17 9 Q0 32 17 9 Z" fill="#2a1745"/><path d="M-9 19 Q0 25 9 19 Z" fill="#ff7a9a"/>`,
      wow: `<ellipse cx="0" cy="16" rx="8" ry="10" fill="#2a1745"/>`,
      wink: `<path d="M-12 13 Q2 24 14 10" stroke="#2a1745" stroke-width="5" fill="none" stroke-linecap="round"/>`,
    }[mood];
    const eyeL = mood === "wink" ? `<path d="M-24 -8 q8 -7 16 0" stroke="#2a1745" stroke-width="5" fill="none" stroke-linecap="round"/>` : `<circle cx="-16" cy="-8" r="10" fill="#fff"/><circle cx="${-16 + look}" cy="-7" r="5" fill="#2a1745"/>`;
    const eyeR = `<circle cx="16" cy="-8" r="10" fill="#fff"/><circle cx="${16 + look}" cy="-7" r="5" fill="#2a1745"/>`;
    const arms = {
      up: `<path d="M44 0 Q66 -20 62 -48" stroke="${color}" stroke-width="12" fill="none" stroke-linecap="round"/><circle cx="62" cy="-50" r="9" fill="${color}"/>`,
      wave: `<path d="M-44 4 Q-70 -6 -72 -34" stroke="${color}" stroke-width="12" fill="none" stroke-linecap="round"/><circle cx="-72" cy="-36" r="9" fill="${color}"/>`,
      both: `<path d="M44 0 Q66 -20 62 -48" stroke="${color}" stroke-width="12" fill="none" stroke-linecap="round"/><circle cx="62" cy="-50" r="9" fill="${color}"/><path d="M-44 0 Q-66 -20 -62 -48" stroke="${color}" stroke-width="12" fill="none" stroke-linecap="round"/><circle cx="-62" cy="-50" r="9" fill="${color}"/>`,
    }[arm] || "";
    return `<g transform="translate(${x} ${y}) scale(${s})">
      <ellipse cx="0" cy="56" rx="46" ry="9" fill="rgba(0,0,0,.22)"/>
      ${arms}
      <path d="M-50 40 Q-58 -52 0 -56 Q58 -52 50 40 Q0 60 -50 40 Z" fill="${color}"/>
      <path d="M-50 40 Q0 60 50 40 Q46 52 0 56 Q-46 52 -50 40 Z" fill="rgba(0,0,0,.15)"/>
      <ellipse cx="-22" cy="-36" rx="14" ry="8" fill="rgba(255,255,255,.35)" transform="rotate(-25 -22 -36)"/>
      ${eyeL}${eyeR}
      <ellipse cx="-30" cy="8" rx="7" ry="4" fill="rgba(255,120,150,.55)"/>
      <ellipse cx="30" cy="8" rx="7" ry="4" fill="rgba(255,120,150,.55)"/>
      ${mouth}${hat}
    </g>`;
  }
  const crown = `<path d="M-26 -52 L-20 -78 L-8 -62 L0 -84 L8 -62 L20 -78 L26 -52 Z" fill="#ffcc33" stroke="#c98a00" stroke-width="3" stroke-linejoin="round"/>`;

  function bubble(x, y, text, rot = 0) {
    return `<g transform="translate(${x} ${y}) rotate(${rot})">
      <path d="M-30 -26 h60 a14 14 0 0 1 14 14 v24 a14 14 0 0 1 -14 14 h-34 l-14 14 v-14 h-12 a14 14 0 0 1 -14 -14 v-24 a14 14 0 0 1 14 -14 z" fill="#fff"/>
      <text x="0" y="12" text-anchor="middle" font-family="Montserrat, sans-serif" font-weight="900" font-size="34" fill="#46178f">${text}</text>
    </g>`;
  }

  const shapes = [
    (c) => `<path d="M0 -12 L12 10 L-12 10 Z" fill="${c}"/>`,
    (c) => `<path d="M0 -12 L12 0 L0 12 L-12 0 Z" fill="${c}"/>`,
    (c) => `<circle r="11" fill="${c}"/>`,
    (c) => `<rect x="-10" y="-10" width="20" height="20" rx="2" fill="${c}"/>`,
  ];

  function hero() {
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const names = t("heroNames");
    const [q1, q2] = t("heroQ");
    const tiles = [C.red, C.blue, C.yellow, C.green]
      .map((c, i) => [c, esc(names[i])])
      .map(([c, n], i) => {
        const x = 150 + (i % 2) * 134;
        const y = 168 + Math.floor(i / 2) * 58;
        return `<g transform="translate(${x} ${y})"><rect width="126" height="50" rx="8" fill="${c}"/><rect y="42" width="126" height="8" rx="4" fill="rgba(0,0,0,.18)"/>
          <g transform="translate(22 25)">${shapes[i]("#fff")}</g>
          <text x="44" y="32" font-family="Montserrat, sans-serif" font-weight="800" font-size="18" fill="#fff">${n}</text></g>`;
      })
      .join("");
    return `<svg class="lp-art" viewBox="0 0 560 430" role="img" aria-label="${esc(t("heroAlt"))}">
      <circle cx="280" cy="200" r="190" fill="rgba(255,255,255,.07)"/>
      <circle cx="280" cy="200" r="130" fill="rgba(255,255,255,.06)"/>
      <g class="lp-float f1" transform="translate(70 70)">${shapes[0](C.red)}</g>
      <g class="lp-float f2" transform="translate(500 60)">${shapes[1](C.blue)}</g>
      <g class="lp-float f3" transform="translate(536 150)">${shapes[2](C.yellow)}</g>
      <g class="lp-float f2" transform="translate(40 280)">${shapes[3](C.green)}</g>
      <!-- layar kuis -->
      <g>
        <rect x="132" y="58" width="296" height="250" rx="22" fill="#2a1745"/>
        <rect x="140" y="66" width="280" height="234" rx="16" fill="#f2effa"/>
        <rect x="150" y="78" width="70" height="20" rx="5" fill="${C.teal}"/>
        <text x="185" y="93" text-anchor="middle" font-family="Montserrat, sans-serif" font-weight="900" font-size="11" fill="#fff">${esc(t("FACT"))}</text>
        <circle cx="396" cy="88" r="15" fill="#46178f"/><text x="396" y="94" text-anchor="middle" font-family="Montserrat, sans-serif" font-weight="900" font-size="15" fill="#fff">12</text>
        <text x="280" y="126" text-anchor="middle" font-family="Montserrat, sans-serif" font-weight="800" font-size="17" fill="#1d1b2e">${esc(q1)}</text>
        <text x="280" y="148" text-anchor="middle" font-family="Montserrat, sans-serif" font-weight="800" font-size="17" fill="#1d1b2e">${esc(q2)}</text>
        ${tiles}
      </g>
      <!-- karakter -->
      <g class="lp-bob b1">${blob(78, 352, 0.95, C.red, { mood: "grin", look: 4, arm: "wave" })}</g>
      <g class="lp-bob b2">${blob(212, 372, 0.8, C.blue, { mood: "wow", look: 3 })}</g>
      <g class="lp-bob b3">${blob(352, 372, 0.82, C.yellow, { mood: "wink", look: -3, hat: crown })}</g>
      <g class="lp-bob b4">${blob(486, 350, 0.95, C.green, { mood: "smile", look: -4, arm: "up" })}</g>
      <g class="lp-float f1">${bubble(96, 232, "?", -8)}</g>
      <g class="lp-float f3">${bubble(470, 222, "!", 8)}</g>
    </svg>`;
  }

  // Ikon untuk langkah "Cara main" (viewBox 120x120)
  const ICONS = {
    host: () => `<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="56" fill="#f0e9ff"/>${blob(60, 70, 0.62, C.purple, { mood: "grin", hat: crown })}</svg>`,
    name: () => `<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="56" fill="#ffe9ec"/>
      <g transform="rotate(-8 60 60)"><rect x="18" y="32" width="84" height="58" rx="10" fill="#fff" stroke="${C.red}" stroke-width="4"/><rect x="18" y="32" width="84" height="20" rx="8" fill="${C.red}"/>
      <text x="60" y="47" text-anchor="middle" font-family="Montserrat, sans-serif" font-weight="900" font-size="11" fill="#fff">${t("nameTag")}</text>
      <path d="M32 74 q8 -14 16 0 t16 0 t16 0" stroke="#2a1745" stroke-width="5" fill="none" stroke-linecap="round"/></g></svg>`,
    write: () => `<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="56" fill="#fff4d6"/>
      <rect x="28" y="22" width="60" height="78" rx="8" fill="#fff" stroke="#e0d6c0" stroke-width="3"/>
      <path d="M38 44 h40 M38 58 h40 M38 72 h26" stroke="#c7bfae" stroke-width="5" stroke-linecap="round"/>
      <g transform="rotate(40 82 70)"><rect x="76" y="34" width="14" height="56" rx="3" fill="${C.yellow}"/><path d="M76 90 L83 104 L90 90 Z" fill="#f6d7a7"/><path d="M80.5 98 L83 104 L85.5 98 Z" fill="#2a1745"/><rect x="76" y="34" width="14" height="9" rx="3" fill="#ff7a9a"/></g></svg>`,
    guess: () => `<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="56" fill="#e3f0ff"/>
      ${[C.red, C.blue, C.yellow, C.green].map((c, i) => `<g transform="translate(${26 + (i % 2) * 36} ${26 + Math.floor(i / 2) * 36})"><rect width="32" height="32" rx="6" fill="${c}"/><g transform="translate(16 16) scale(.7)">${shapes[i]("#fff")}</g></g>`).join("")}</svg>`,
    win: () => `<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="56" fill="#e4f6dc"/>
      <rect x="20" y="70" width="26" height="30" fill="#c9c2db"/><rect x="47" y="56" width="26" height="44" fill="#ffcc33"/><rect x="74" y="80" width="26" height="20" fill="#e0a97a"/>
      <path d="M48 24 h24 v12 a12 12 0 0 1 -24 0 Z" fill="#ffcc33" stroke="#c98a00" stroke-width="2"/><rect x="56" y="46" width="8" height="8" fill="#c98a00"/>
      <text x="60" y="84" text-anchor="middle" font-family="Montserrat, sans-serif" font-weight="900" font-size="16" fill="#2a1745">1</text></svg>`,
  };

  // Pola bentuk melayang untuk latar halaman depan
  function backdrop() {
    const items = [
      [6, 18, 0, C.red, 1.6],
      [92, 12, 1, C.blue, 1.4],
      [84, 46, 2, C.yellow, 1.2],
      [4, 62, 3, C.green, 1.5],
      [48, 6, 2, C.purple, 1],
      [70, 88, 0, C.teal, 1.3],
      [18, 92, 1, C.yellow, 1.1],
    ];
    return `<div class="lp-backdrop" aria-hidden="true">${items
      .map(([l, t, k, c, s], i) => `<svg class="lp-float f${(i % 3) + 1}" style="left:${l}%;top:${t}%;width:${36 * s}px;height:${36 * s}px" viewBox="-14 -14 28 28">${shapes[k](c)}</svg>`)
      .join("")}</div>`;
  }

  window.ART = { hero, icons: ICONS, backdrop, blob };
})();
