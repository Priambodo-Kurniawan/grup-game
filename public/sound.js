// Efek suara & musik orisinal, disintesis langsung dengan Web Audio API (tanpa file audio).
// window.Sound: unlock(), play(name, ...args), music(name|null), setRate(r), toggle(), isMuted()
(() => {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null;
  let master, sfxBus, musicBus, noiseBuf;
  let muted = false;
  try {
    muted = localStorage.getItem("sd:muted") === "1";
  } catch {}

  const midi = (m) => 440 * 2 ** ((m - 69) / 12);

  function ensure() {
    if (ctx || !AC) return ctx;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(ctx.destination);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = 0.8;
    sfxBus.connect(master);
    musicBus = ctx.createGain();
    musicBus.gain.value = 0.32;
    musicBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  function tone(freq, t, dur, { type = "square", g = 0.2, to = null, out = sfxBus, attack = 0.005, lp = null } = {}) {
    const o = ctx.createOscillator();
    const a = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    a.gain.setValueAtTime(0.0001, t);
    a.gain.linearRampToValueAtTime(g, t + attack);
    a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (lp) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = lp;
      node.connect(f);
      node = f;
    }
    node.connect(a).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  function noise(t, dur, { g = 0.3, freq = 2000, q = 1, type = "bandpass", out = sfxBus, to = null } = {}) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    f.Q.value = q;
    const a = ctx.createGain();
    a.gain.setValueAtTime(g, t);
    a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(a).connect(out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  const FX = {
    // tombol biasa: "blip"
    click(t) {
      tone(880, t, 0.07, { type: "square", g: 0.1, to: 520 });
    },
    // pemain bergabung: "bloop" naik
    join(t) {
      tone(midi(72), t, 0.1, { type: "triangle", g: 0.3 });
      tone(midi(79), t + 0.07, 0.18, { type: "triangle", g: 0.3 });
    },
    // kirim fakta: "pop" gelembung
    pop(t) {
      tone(420, t, 0.12, { type: "sine", g: 0.4, to: 1300 });
    },
    // konfirmasi target: "boing" pegas
    boing(t) {
      const o = ctx.createOscillator();
      const a = ctx.createGain();
      const lfo = ctx.createOscillator();
      const lg = ctx.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(180, t);
      o.frequency.exponentialRampToValueAtTime(520, t + 0.45);
      lfo.frequency.value = 22;
      lg.gain.value = 40;
      lfo.connect(lg).connect(o.frequency);
      a.gain.setValueAtTime(0.35, t);
      a.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.connect(a).connect(sfxBus);
      o.start(t);
      lfo.start(t);
      o.stop(t + 0.55);
      lfo.stop(t + 0.55);
    },
    // soal baru: "swoosh" + arpeggio naik
    start(t) {
      noise(t, 0.35, { g: 0.25, freq: 400, to: 4000, q: 0.7 });
      [60, 64, 67, 72, 76].forEach((m, i) => tone(midi(m), t + 0.05 + i * 0.06, 0.16, { type: "square", g: 0.11 }));
    },
    // detik terakhir
    tick(t, urgent) {
      tone(urgent ? 1560 : 1040, t, 0.05, { type: "square", g: urgent ? 0.16 : 0.1 });
      if (urgent) tone(780, t + 0.09, 0.04, { type: "square", g: 0.08 });
    },
    // jawaban benar: "ta-da!" ceria
    correct(t) {
      [72, 76, 79].forEach((m, i) => tone(midi(m), t + i * 0.08, 0.16, { type: "square", g: 0.13 }));
      [84, 88, 91].forEach((m) => tone(midi(m), t + 0.26, 0.6, { type: "triangle", g: 0.14 }));
      noise(t + 0.26, 0.5, { g: 0.08, freq: 9000, type: "highpass" });
    },
    // jawaban salah: "wah wah wah waaah" trombone sedih
    wrong(t) {
      const notes = [
        [63, 0.28],
        [62, 0.28],
        [61, 0.28],
        [60, 0.9],
      ];
      let at = t;
      notes.forEach(([m, d], i) => {
        const last = i === notes.length - 1;
        tone(midi(m), at, d, { type: "sawtooth", g: 0.16, lp: 900, attack: 0.03, to: last ? midi(m) * 0.94 : null });
        at += d;
      });
    },
    // waktu habis: bel "bzzzt"
    timeup(t) {
      tone(150, t, 0.7, { type: "sawtooth", g: 0.16, lp: 1200 });
      tone(157, t, 0.7, { type: "square", g: 0.08, lp: 1200 });
    },
    // buka jawaban: drumroll + simbal + akor
    reveal(t) {
      const n = 22;
      for (let i = 0; i < n; i++) noise(t + i * 0.035, 0.05, { g: 0.06 + 0.12 * (i / n), freq: 1800, q: 0.8 });
      const hit = t + n * 0.035;
      noise(hit, 0.9, { g: 0.2, freq: 6000, type: "highpass" });
      tone(70, hit, 0.4, { type: "sine", g: 0.5, to: 40 });
      [67, 72, 76, 79].forEach((m) => tone(midi(m), hit, 0.7, { type: "triangle", g: 0.12 }));
    },
    // podium: fanfare kemenangan
    fanfare(t) {
      const seq = [
        [67, 0.12],
        [67, 0.12],
        [67, 0.12],
        [72, 0.5],
        [null, 0.08],
        [71, 0.14],
        [72, 0.14],
        [76, 0.8],
      ];
      let at = t;
      for (const [m, d] of seq) {
        if (m) {
          tone(midi(m), at, d * 1.1, { type: "square", g: 0.12, lp: 3000 });
          tone(midi(m - 12), at, d * 1.1, { type: "triangle", g: 0.12 });
        }
        at += d;
      }
      [72, 76, 79, 84].forEach((m) => tone(midi(m), at - 0.8, 1.2, { type: "triangle", g: 0.1 }));
      for (let i = 0; i < 6; i++) noise(at - 0.8 + i * 0.12, 0.25, { g: 0.08, freq: 7000, type: "highpass" });
    },
  };

  // ---- musik latar (pola orisinal, diputar berulang) ----
  const SONGS = {
    lobby: {
      bpm: 116,
      bass: [48, 0, 48, 0, 55, 0, 55, 0, 57, 0, 57, 0, 55, 0, 55, 0, 53, 0, 53, 0, 48, 0, 48, 0, 55, 0, 55, 0, 43, 0, 47, 0],
      lead: [76, 0, 79, 81, 79, 0, 76, 0, 74, 76, 0, 72, 0, 0, 0, 0, 76, 0, 79, 81, 84, 0, 81, 79, 76, 0, 74, 0, 72, 0, 0, 0],
      leadType: "square",
    },
    question: {
      bpm: 148,
      bass: [45, 45, 57, 45, 45, 57, 45, 57, 43, 43, 55, 43, 44, 44, 56, 44],
      lead: [69, 0, 72, 0, 76, 0, 72, 0, 67, 0, 71, 0, 68, 0, 71, 0],
      leadType: "triangle",
    },
  };
  let current = null;
  let wanted = null;
  let timer = null;
  let step = 0;
  let nextT = 0;
  let rate = 1;

  function schedule() {
    const s = SONGS[current];
    if (!s || !ctx) return;
    const len = s.bass.length;
    while (nextT < ctx.currentTime + 0.15) {
      const dur = 60 / (s.bpm * rate) / 2;
      const i = step % len;
      if (s.bass[i]) tone(midi(s.bass[i]), nextT, dur * 0.9, { type: "triangle", g: 0.32, out: musicBus });
      if (s.lead[i]) tone(midi(s.lead[i]), nextT, dur * 0.8, { type: s.leadType, g: 0.1, out: musicBus, lp: 2600 });
      if (i % 4 === 0) tone(120, nextT, 0.14, { type: "sine", g: 0.4, to: 45, out: musicBus });
      if (i % 4 === 2) noise(nextT, 0.08, { g: 0.08, freq: 2500, q: 0.7, out: musicBus });
      noise(nextT, 0.025, { g: 0.03, freq: 9000, type: "highpass", out: musicBus });
      nextT += dur;
      step++;
    }
  }
  function stopMusic() {
    clearInterval(timer);
    timer = null;
    current = null;
  }
  function syncMusic() {
    if (wanted === current) return;
    stopMusic();
    if (!wanted || muted || !ctx || ctx.state !== "running") return;
    current = wanted;
    step = 0;
    rate = 1;
    nextT = ctx.currentTime + 0.08;
    timer = setInterval(schedule, 30);
  }

  window.Sound = {
    unlock() {
      const c = ensure();
      if (!c) return;
      if (c.state === "suspended") c.resume().then(syncMusic, () => {});
      else syncMusic();
    },
    play(name, ...args) {
      if (muted || !ensure() || ctx.state !== "running" || !FX[name]) return;
      try {
        FX[name](ctx.currentTime + 0.01, ...args);
      } catch {}
    },
    music(name) {
      wanted = name || null;
      syncMusic();
    },
    setRate(r) {
      rate = r;
    },
    toggle() {
      muted = !muted;
      try {
        localStorage.setItem("sd:muted", muted ? "1" : "0");
      } catch {}
      if (ctx) master.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.02);
      if (muted) stopMusic();
      else this.unlock();
      return muted;
    },
    isMuted: () => muted,
  };
  // Browser hanya mengizinkan suara setelah interaksi pertama.
  for (const ev of ["pointerdown", "keydown", "touchstart"]) addEventListener(ev, () => window.Sound.unlock(), { passive: true });
})();
