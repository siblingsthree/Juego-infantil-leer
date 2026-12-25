#!/usr/bin/env node
'use strict';
/* Robot que juega todas las lecciones (acertando y fallando) y avisa de: errores de JavaScript,
   frases que no están grabadas y ejercicios que no se pueden terminar.
   Uso: node tools/prueba-robot.js [vueltas]   (necesita Playwright y Chromium) */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const rounds = +process.argv[2] || 3, first = +process.argv[3] || 0;   // [vueltas] [vuelta inicial: 0 mayúsculas, 1 minúsculas, 2 ambas]
const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', mp3: 'audio/mpeg', webp: 'image/webp', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/json' };
const server = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': mime[f.split('.').pop()] || 'text/plain' }); r.end(b); });
});
(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1024, height: 768 }, serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.stack || e).slice(0, 400)));
  page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
  await page.goto(`http://localhost:${server.address().port}/`);
  const res = await page.evaluate(async ([rounds, first]) => {
    const times = {}, missing = new Set(), stuck = [], said = new Set();
    Voice.say = t => { said.add(t); if (!Voice.has(t)) missing.add(t); return Promise.resolve(); };
    Voice.duration = () => 1;
    U.wait = () => new Promise(r => setTimeout(r, 0));
    const listen = ['nospeech', 'denied', 'result'];
    Listen.listen = async () => { const s = U.pick(listen); return { status: s, alternatives: s === 'result' ? ['zzz'] : [] }; };
    Tracer.prototype.evaluate = () => U.pick([{ ok: true }, { ok: true }, { ok: false, sizeOk: false }, { ok: false, sizeOk: true, coverage: .1, precision: 1 }, { ok: false, sizeOk: true, coverage: 1, precision: .1 }, { ok: false, sizeOk: true, coverage: 1, precision: 1 }, { ok: false, sizeOk: true, mirrored: true }]);
    Tracer.prototype.startedAtStart = () => Math.random() < .7;
    Tracer.prototype.playDemo = () => Promise.resolve();
    Confetti.burst = () => {};
    const tick = () => new Promise(r => setTimeout(r, 0));
    const run = async (name, steps, r) => {
      for (const st of steps) { const t0 = performance.now();
        const root = document.createElement('section'); document.getElementById('screen').replaceChildren(root);
        let done = false;
        const api = { say: t => Voice.say(t), sfx() {}, alive: () => true, miss() {}, praise: t => Voice.say(t || U.pick(DATA.PRAISES)), waitClick: el => new Promise(ok => { el.onclick = ok; }) };
        const p = st.run(root, api).then(x => { done = true; if (!(x.total >= 0) || x.hits > x.total) stuck.push(name + ' puntuación ' + JSON.stringify(x)); }, e => { done = true; stuck.push(name + ' ' + st.name + ': ' + (e.stack || e)); });
        for (let i = 0; !done && i < 1500; i++) {
          root.querySelectorAll('#done').forEach(b => { b.disabled = false; });
          const bs = [...root.querySelectorAll('button:not(:disabled)')].filter(b => b.id !== 'read' && !b.classList.contains('matched') && !b.classList.contains('found'));
          if (bs.length) U.pick(bs).click();
          await tick();
        }
        times[st.name] = (times[st.name] || 0) + performance.now() - t0;
        if (!done) stuck.push(name + ' / ' + st.name + ': no termina');
      }
    };
    const modes = ['upper', 'lower', 'both'];
    for (let r = 0; r < rounds; r++) {
      Settings.set({ caseMode: modes[(r + first) % 3] });
      for (const w of DATA.WORLDS) for (const l of w.lessons) { await run(l.id, buildSteps(l), r); if (r + first) Progress.complete(l); }
    }
    // Contenido fijo: comprobaciones directas de los ejercicios.
    const bad = [];
    for (const x of DATA.initialWords()) if (DATA.deaccent(x.w[0]) !== x.l) bad.push('inicial ' + x.w + ' ' + x.l);
    for (const w of DATA.WORDS) if (w.s.join('') !== w.w) bad.push('sílabas ' + w.w);
    for (let i = 0; i < 3000; i++) { const all = DATA.CONSONANTS.flatMap(DATA.syllablesFor); const t = U.pick(all), d = pickDistractors(t, all, 2); if (d.length < 2 || new Set([t, ...d].map(DATA.soundKey)).size < 3) bad.push('homófonas ' + t + ' ' + d); }
    for (const st of DATA.STORIES) if (!st.q.options.includes(st.q.ok)) bad.push('cuento ' + st.id);
    // Pantallas y botones de doble toque.
    Settings.set({ freeMode: true });
    App.home();
    document.querySelectorAll('[data-say]').forEach(b => Voice.say(b.dataset.say + '. Toca otra vez.'));
    for (const w of DATA.WORLDS) { App.home(); const b = () => document.querySelector(`[data-w="${w.id}"]`); b().click(); b() && b().click(); document.querySelectorAll('[data-say]').forEach(x => Voice.say(x.dataset.say + '. Toca otra vez.')); }
    return { missing: [...missing], stuck, bad, said: said.size, times };
  }, [rounds, first]);
  if (process.env.TIEMPOS) console.log(res.times);
  console.log(res.said, 'frases distintas;', res.missing.length, 'sin grabar');
  res.missing.slice(0, 60).forEach(x => console.log('  SIN GRABAR', x));
  res.stuck.forEach(x => console.log('  ATASCO', x)); res.bad.forEach(x => console.log('  CONTENIDO', x)); errors.forEach(x => console.log('  ERROR', x));
  const ok = !(res.missing.length || res.stuck.length || res.bad.length || errors.length);
  console.log(ok ? 'TODO BIEN' : 'HAY FALLOS');
  await browser.close(); server.close(); process.exit(ok ? 0 : 1);
})();
