'use strict';
/* Voz (clips grabados con ElevenLabs y, de reserva, Web Speech API) y efectos de sonido (WebAudio, sin archivos). */
const Voice = (() => {
  const synthOk = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  let seq = 0;
  let voices = [];
  let chosen = null;

  function refresh() {
    if (!synthOk) return;
    voices = speechSynthesis.getVoices().filter(v => /^es([-_]|$)/i.test(v.lang));
    const want = Settings.get().voiceURI;
    chosen = voices.find(v => v.voiceURI === want)
      || voices.find(v => /es[-_]ES/i.test(v.lang) && /google|mónica|monica|natural|neural/i.test(v.name))
      || voices.find(v => /es[-_]ES/i.test(v.lang))
      || voices[0] || null;
  }
  if (synthOk) {
    refresh();
    speechSynthesis.addEventListener('voiceschanged', refresh);
  }

  /* Devuelve una promesa que se resuelve al terminar (o tras un tope de tiempo:
     algunos navegadores no disparan onend después de cancel()).
     Manías de Safari (iPhone/iPad) que se evitan aquí:
     - cancel() seguido de speak() en el mismo instante deja la nueva frase "pendiente" sin sonar:
       solo se cancela si de verdad está hablando, y se espera un momento antes de hablar.
     - el sintetizador puede quedarse en pausa: se llama a resume() antes de hablar.
     - a veces una frase nunca arranca: si no empieza en 1,2 s, se reintenta una vez. */
  function synth(text, opts = {}) {
    return new Promise(resolve => {
      if (!synthOk || !text) return resolve();
      const my = ++seq;
      let done = false, started = false, retried = false, u = null;
      const finish = () => { if (!done) { done = true; resolve(); } };
      const build = () => {
        u = new SpeechSynthesisUtterance(text);
        if (!chosen) refresh();
        if (chosen) u.voice = chosen;
        u.lang = chosen ? chosen.lang : 'es-ES';
        u.rate = opts.rate != null ? opts.rate : Settings.get().rate;
        u.pitch = opts.pitch != null ? opts.pitch : 1.05;
        u.onstart = () => { started = true; };
        u.onend = finish;
        u.onerror = e => { if (e && e.error === 'interrupted' || e && e.error === 'canceled') finish(); else finish(); };
        return u;
      };
      const speakNow = () => {
        if (done || my !== seq) return finish();
        try { speechSynthesis.resume(); speechSynthesis.speak(build()); } catch (e) { return finish(); }
        setTimeout(() => {
          if (done || started || my !== seq) return;
          if (!retried) { retried = true; try { speechSynthesis.cancel(); } catch (e) { /* nada */ } setTimeout(speakNow, 120); }
          else finish();
        }, 1200);
      };
      try {
        const busy = speechSynthesis.speaking || speechSynthesis.pending;
        if (busy) { speechSynthesis.cancel(); setTimeout(speakNow, 80); } else speakNow();
        setTimeout(finish, Math.min(14000, 2500 + text.length * 120));
      } catch (e) { finish(); }
    });
  }

  /* ---------- Voz grabada de Lía (ElevenLabs) ----------
     js/voces.js trae el catálogo VOCES: { "texto normalizado": [archivo, segundos] }. Una frase se
     dice juntando clips: "Toca la sílaba: ma." = "toca la sílaba" + "ma". Los cortes van siempre en
     los signos de puntuación, donde una pausa suena natural. Si falta un solo trozo, la frase entera
     la dice la voz del dispositivo, para no mezclar dos voces. */
  const CLIPS = typeof VOCES !== 'undefined' ? VOCES : {};
  const hasClips = Object.keys(CLIPS).length > 0;
  const key = t => String(t).toLowerCase().replace(/[.,:;¿?¡!…"«»]/g, ' ').replace(/\s+/g, ' ').trim();
  const recorded = () => hasClips && Settings.get().voiceMode !== 'device';
  /* Trocea un texto en clips, buscando siempre el trozo más largo. Devuelve null si falta alguno. */
  function plan(text) {
    const parts = String(text).match(/[^.,:;?!…]+[.,:;?!…]*/g) || [];
    const segs = parts.map(p => ({ k: key(p), gap: /[.?!…]\s*$/.test(p) ? 0.28 : 0.12 })).filter(x => x.k);
    const out = [];
    for (let i = 0; i < segs.length;) {
      let j = segs.length, hit = null;
      for (; j > i; j--) { const k = segs.slice(i, j).map(x => x.k).join(' '); if (Object.hasOwn(CLIPS, k)) { hit = k; break; } }
      if (!hit) return null;
      out.push({ file: CLIPS[hit][0], dur: CLIPS[hit][1], gap: segs[j - 1].gap });
      i = j;
    }
    return out;
  }
  const missing = new Set(); // frases sin grabar, para las pruebas automáticas
  const speed = () => Math.max(0.6, Math.min(1.35, Settings.get().rate / 0.9));
  /* Un único elemento de audio reutilizado: iOS solo deja sonar sin toque previo al que ya sonó una vez. */
  const player = typeof Audio !== 'undefined' ? new Audio() : null;
  if (player) player.preload = 'auto';
  const urls = {};
  const ruta = f => `audio/voz/${f}.mp3?v=${VOCES_V}`;
  const url = f => (typeof VOCES_DATOS !== 'undefined' && VOCES_DATOS[f]) || urls[f] || ruta(f);
  /* Baja un clip por adelantado para que no haya hueco entre trozo y trozo. */
  function preload(f) {
    if (urls[f] || typeof VOCES_DATOS !== 'undefined' || !/^https?:/.test(location.protocol)) return Promise.resolve();
    return fetch(ruta(f)).then(r => (r.ok ? r.blob() : null)).then(b => { if (b) urls[f] = URL.createObjectURL(b); }).catch(() => {});
  }
  let release = null, talking = false;
  function setTalking(on) { talking = on; document.documentElement.classList.toggle('hablando', on); }
  function playClip(clip) {
    return new Promise(resolve => {
      let timer = 0;
      const finish = ok => { clearTimeout(timer); player.onended = player.onerror = null; if (release === finish) release = null; resolve(ok); };
      release = finish;
      player.onended = () => finish(true);
      player.onerror = () => finish(false);
      player.src = url(clip.file);
      player.playbackRate = player.defaultPlaybackRate = speed();
      timer = setTimeout(() => finish(true), clip.dur * 1000 / speed() + 2500);
      const p = player.play();
      if (p) p.catch(() => finish(false));
    });
  }
  async function playPlan(clips, my, text) {
    setTalking(true);
    clips.forEach(c => preload(c.file));
    for (let i = 0; i < clips.length; i++) {
      const ok = await playClip(clips[i]);
      if (my !== seq) return;
      if (!ok) { setTalking(false); return synth(text); }
      if (i < clips.length - 1) await new Promise(r => setTimeout(r, clips[i].gap * 1000 / speed()));
      if (my !== seq) return;
    }
    setTalking(false);
  }
  /* Dice un texto. La promesa se cumple al terminar o al ser interrumpida por otra frase. */
  function say(text, opts = {}) {
    if (!text) return Promise.resolve();
    Listen.stop(); // Lía nunca habla con el micrófono abierto: se oiría a sí misma
    stop();
    if (recorded()) {
      const clips = plan(text);
      if (clips && clips.length) { const my = ++seq; return playPlan(clips, my, text); }
      missing.add(String(text));
    }
    if (!synthOk) return Promise.resolve();
    setTalking(true);
    const mine = synth(text, opts); const my = seq;
    return mine.then(() => { if (my === seq) setTalking(false); });
  }
  function stop() {
    seq++;
    if (player && release) { player.pause(); release(false); }
    if (synthOk) try { if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel(); } catch (e) { /* nada */ }
    setTalking(false);
  }
  /* Milisegundos que dura un texto con la voz grabada (0 si no está grabado). */
  function duration(text) {
    const c = recorded() && plan(text);
    return c ? 1000 * c.reduce((a, x, i) => a + x.dur + (i < c.length - 1 ? x.gap : 0), 0) / speed() : 0;
  }
  const has = text => recorded() && !!plan(text);
  return { supported: synthOk || hasClips, hasClips, synthOk, recorded, say, stop, refresh, duration, has, missing, speaking: () => talking, voices: () => voices, current: () => chosen };
})();

const Sfx = (() => {
  let ctx = null;
  function ac() {
    if (!Settings.get().soundFx) return null;
    try {
      if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    } catch (e) { return null; }
  }
  function note(c, freq, t0, dur, type = 'sine', gain = 0.18) {
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(c.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  const PATTERNS = {
    tap: [[520, 0, 0.08, 'triangle']],
    ok: [[523, 0, 0.12], [659, 0.1, 0.12], [784, 0.2, 0.2]],
    no: [[392, 0, 0.14, 'sine', 0.1], [330, 0.13, 0.2, 'sine', 0.1]],  // dos notas suaves descendentes, sin zumbido
    win: [[523, 0, 0.14], [659, 0.12, 0.14], [784, 0.24, 0.14], [1046, 0.36, 0.35]],
    pop: [[880, 0, 0.06, 'triangle', 0.12]],
  };
  /* En iOS, un AudioContext activo impide que el reconocimiento de voz capture el micrófono. */
  async function suspend() { try { if (ctx && ctx.state === 'running') await ctx.suspend(); } catch (e) { /* nada */ } }
  async function resume() { try { if (ctx && ctx.state === 'suspended' && Settings.get().soundFx) await ctx.resume(); } catch (e) { /* nada */ } }
  function play(name) {
    const c = ac(); if (!c) return;
    const t = c.currentTime;
    (PATTERNS[name] || PATTERNS.tap).forEach(([f, dt, dur, type, gain]) => note(c, f, t + dt, dur, type, gain));
  }
  return { play, suspend, resume };
})();

/* Reconocimiento de voz (Web Speech API). Funciona en Chrome, Edge y Safari (iOS 14.5+);
   Chrome y Edge envían el audio a sus servidores, así que necesita conexión.
   Devuelve siempre un objeto { status, alternatives }, nunca lanza. */
const Listen = (() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const supported = !!SR;
  let active = null;

  /* Apaga el micrófono ya. Quien esperaba la respuesta recibe el estado 'stopped' y no debe decir nada.
     Regla: el micrófono solo está encendido mientras el botón dice "Te escucho…". Cada escucha se cierra
     con abort() aunque ya haya resultado, porque Safari no siempre se apaga ni avisa (onend) por su cuenta. */
  function stop() { if (active) active('stopped'); }
  addEventListener('pagehide', stop);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });

  let listen = function ({ lang = 'es-ES', timeout = 7000, onInterim = () => {} } = {}) {
    return new Promise(resolve => {
      if (!supported) return resolve({ status: 'unsupported', alternatives: [] });
      stop();
      Voice.stop();
      let rec;
      try { rec = new SR(); } catch (e) { return resolve({ status: 'error', alternatives: [] }); }
      rec.lang = lang; rec.interimResults = true; rec.maxAlternatives = 5; rec.continuous = false;
      let finals = [], interim = '', settled = false;
      const finish = (status) => {
        if (settled) return; settled = true;
        clearTimeout(timer); clearTimeout(grace);
        if (active === finish) active = null;
        off();
        Sfx.resume();
        const alts = status === 'stopped' ? [] : finals.length ? finals : (interim ? [interim] : []);
        resolve({ status: alts.length ? 'result' : status, alternatives: alts });
      };
      const off = () => { try { rec.abort(); } catch (e) { /* nada */ } };
      let grace = 0;
      active = finish;
      rec.onaudiostart = () => { if (settled) return off(); last.audio = true; };
      rec.onsoundstart = () => { last.sound = true; };
      rec.onspeechstart = () => { last.speech = true; };
      const timer = setTimeout(() => { try { rec.stop(); } catch (e) { /* nada */ } setTimeout(() => finish('nospeech'), 1500); }, timeout);
      rec.onresult = e => {
        if (settled) return;
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) { for (let j = 0; j < r.length; j++) finals.push(r[j].transcript); }
          else { interim = r[0].transcript; onInterim(interim); }
        }
        // Con una respuesta definitiva no se espera a que el navegador cierre: se cierra aquí.
        if (finals.length) { clearTimeout(grace); grace = setTimeout(() => finish('result'), 400); }
      };
      rec.onerror = e => {
        if (settled) return;
        const code = (e && e.error) || 'error';
        last.error = code;
        finish(code === 'not-allowed' || code === 'service-not-allowed' ? 'denied' : code === 'no-speech' ? 'nospeech' : code === 'network' ? 'network' : code === 'audio-capture' ? 'nomic' : 'error');
      };
      rec.onstart = () => { if (settled) return off(); last.started = true; };  // arrancó tarde: se apaga
      rec.onend = () => finish('nospeech');
      // Se pausa el motor de sonidos (iOS no captura el micrófono con Web Audio activo) y se arranca.
      Sfx.suspend().then(() => {
        if (settled) return;
        try { rec.start(); } catch (e) { last.error = String(e && e.message || e); finish('error'); }
      });
    });
  }
  /* Último intento, para la prueba de micrófono de los ajustes. */
  const last = { status: null, error: null, started: false, audio: false, sound: false, speech: false, alternatives: [] };
  function platformHint(status) {
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    // En iPhone cada navegador tiene su propio permiso: solo se nombra el que se identifica.
    const otro = ios && ([['CriOS', 'Chrome'], ['EdgiOS', 'Edge'], ['FxiOS', 'Firefox'], ['OPiOS|OPT/|OPR/', 'Opera'], ['DuckDuckGo|Ddg/', 'DuckDuckGo'], ['Ecosia', 'Ecosia'], ['Brave', 'Brave'], ['GSA/', 'Google']].find(([k]) => new RegExp(k).test(ua)) || [])[1];
    const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    const inFrame = window.top !== window.self;
    if (inFrame) return 'La página está dentro de otra (por ejemplo el enlace de Claude): ahí el micrófono está bloqueado. Abre la dirección de github.io directamente.';
    if (!supported) return ios ? 'Este navegador no reconoce voz. En iPhone o iPad usa Safari.' : 'Este navegador no reconoce voz. Usa Chrome, Edge o Safari.';
    if (status === 'denied') return ios
      ? (otro
        ? `Estás en ${otro}, no en Safari. Lo más fiable es abrir esta misma dirección en Safari. Si quieres seguir en ${otro}: Ajustes del iPhone → Apps → ${otro} → activa Micrófono y Reconocimiento de voz.`
        : 'No hay permiso de micrófono. Primero comprueba que estás en Safari (icono de la brújula azul): otros navegadores del iPhone suelen bloquearlo. En Safari: Ajustes del iPhone → Apps → Safari → Micrófono → Permitir; y Ajustes → General → Teclado → Activar dictado. Después cierra esta página y vuelve a abrirla.')
      : 'El navegador no tiene permiso de micrófono. Toca el candado o el icono junto a la dirección → Permisos → Micrófono → Permitir.';
    if (status === 'nomic') return 'No se encuentra ningún micrófono. Comprueba que otra app no lo esté usando.';
    if (status === 'network') return 'El reconocimiento necesita conexión a internet (Chrome y Edge envían el audio a sus servidores).';
    if (status === 'nospeech') {
      if (ios && standalone) return 'No se oyó nada. En iPhone, abierto desde el icono de pantalla de inicio, el reconocimiento a veces no arranca: prueba en Safari normal.';
      if (!last.audio) return 'El reconocimiento arrancó pero no llegó audio del micrófono. En iPhone: Ajustes → Apps → Safari → Micrófono → Permitir, y comprueba que ninguna otra app lo está usando.';
      if (!last.sound) return 'El micrófono capta pero no detectó sonido: habla más fuerte y más cerca.';
      if (!last.speech) return 'Detectó sonido pero no lo reconoció como habla: habla claro, una palabra, a unos 20 cm.';
      return 'Detectó habla pero no devolvió texto. En iPhone hace falta Ajustes → General → Teclado → Activar dictado y conexión a internet.';
    }
    return '';
  }
  const _listen = listen;
  listen = async function (opts) { last.status = null; last.error = null; last.started = false; last.audio = false; last.sound = false; last.speech = false; const r = await _listen(opts); last.status = r.status; last.alternatives = r.alternatives; return r; };

  /* Normaliza para comparar lo oído con lo esperado: sin tildes, sin signos, y con las
     equivalencias de pronunciación del español (b/v, ll/y, z/s, c/k, ce/se, ge/je, h muda). */
  function canon(s) {
    let t = String(s || '').toLowerCase().replace(/ñ/g, 'ni').replace(/ch/g, 'x').normalize('NFD').replace(/[̀-ͯ]/g, '');
    t = t.replace(/[^a-z]/g, '');
    t = t.replace(/qu/g, 'k').replace(/c([ei])/g, 's$1').replace(/c/g, 'k').replace(/z/g, 's')
      .replace(/g([ei])/g, 'j$1').replace(/gu([ei])/g, 'g$1').replace(/v/g, 'b').replace(/ll/g, 'y')
      .replace(/h/g, '').replace(/w/g, 'u');
    return t;
  }
  function distance(a, b) {
    const m = a.length, n = b.length; const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }
  /* ¿Alguna alternativa oída vale como el objetivo? Para sílabas basta con que lo oído empiece
     por la sílaba (un reconocedor suele completar "pa" como "papá" o "para"). */
  function matches(alternatives, target, { kind = 'syllable' } = {}) {
    const t = canon(target);
    if (!t) return false;
    return alternatives.some(a => {
      const words = String(a).toLowerCase().split(/\s+/).map(canon).filter(Boolean);
      const whole = canon(a);
      if (kind === 'syllable') return whole === t || words.some(w => w === t || w.startsWith(t)) || whole.startsWith(t);
      if (kind === 'sentence') {
        const need = String(target).toLowerCase().replace(/[.,¿?¡!]/g, '').split(/\s+/).map(canon).filter(w => w.length > 2);
        const got = need.filter(w => words.some(x => x === w || (w.length >= 4 && distance(x, w) <= 1)));
        return need.length ? got.length >= Math.ceil(need.length / 2) : false;
      }
      // Palabras: exacta, o con un solo error que no sea la primera letra (cambiar "pato" por "gato" sí es fallo).
      return whole === t || words.includes(t) || (t.length >= 5 && words.some(w => w[0] === t[0] && distance(w, t) <= 1));
    });
  }
  return { supported, listen: (...a) => listen(...a), stop, canon, matches, last, platformHint };
})();
