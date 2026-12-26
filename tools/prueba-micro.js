#!/usr/bin/env node
'use strict';
/* Comprueba que el micrófono se apaga siempre. Usa un reconocedor falso que, como Safari en iPhone,
   no se cierra ni avisa por su cuenta: solo se apaga con abort(). Los casos van en paralelo.
   Uso: node tools/prueba-micro.js   (necesita Playwright y Chromium) */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', mp3: 'audio/mpeg', webp: 'image/webp', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/json' };
const server = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': mime[f.split('.').pop()] || 'text/plain' }); r.end(b); });
});
/* oye: lo que "reconoce" ('' = silencio). cierra: si el navegador se comporta bien y avisa del final. */
const fake = () => {
  window.encendidos = new Set(); window.oye = ''; window.cierra = false;
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    start() {
      encendidos.add(this);
      setTimeout(() => { this.onstart?.(); this.onaudiostart?.(); }, 20);
      if (oye) setTimeout(() => {
        if (!encendidos.has(this)) return;
        const r = [{ transcript: oye }]; r.isFinal = true; this.onresult?.({ resultIndex: 0, results: [r] });
        if (cierra) { encendidos.delete(this); this.onend?.(); }
      }, 100);
    }
    stop() {}
    abort() { if (encendidos.delete(this)) setTimeout(() => { this.onerror?.({ error: 'aborted' }); this.onend?.(); }, 10); }
  };
};
/* Cada caso corre dentro de la página y devuelve true si, además de apagarse el micro, todo fue como debía. */
const cases = {
  'acierta': async t => { oye = 'pa'; await t.start(); t.mic(); await t.wait(1500); return t.done()?.hits === 1; },
  'acierta en un navegador que cierra bien': async t => { oye = 'pa'; cierra = true; await t.start(); t.mic(); await t.wait(1500); return t.done()?.hits === 1; },
  'dice otra cosa': async t => { oye = 'gato'; await t.start(); t.mic(); await t.wait(1200); return !t.done(); },
  'silencio hasta agotar el tiempo': async t => { await t.start(); t.mic(); await t.wait(9200); return !t.done() && !document.querySelector('.listening'); },
  'segundo intento tras un silencio': async t => { await t.start(); t.mic(); await t.wait(9200); oye = 'pa'; t.mic(); await t.wait(1500); return !!t.done(); },
  '"Ya lo dije" mientras escucha': async t => { oye = 'gato'; await t.start(); t.mic(); await t.wait(1200); oye = ''; t.mic(); await t.wait(150); document.querySelector('#say-actions .hint').click(); await t.wait(150); return true; },
  '"Siguiente" mientras escucha': async t => { oye = 'gato'; await t.start(); for (let i = 0; i < 2; i++) { t.mic(); await t.wait(1200); } oye = ''; t.mic(); await t.wait(150); document.querySelector('#say-actions .go').click(); await t.wait(150); return !!t.done(); },
  'salir al inicio mientras escucha': async t => { await t.start(); t.mic(); await t.wait(150); t.said.length = 0; App.home(); await t.wait(300); return !t.said.length; },
  'parar justo antes de que arranque': async t => { await t.start(); t.mic(); Listen.stop(); await t.wait(300); return true; },
  'pedir que Lía repita mientras escucha': async t => { await t.start(); t.mic(); await t.wait(150); document.querySelector('#sp').click(); await t.wait(200); return !document.querySelector('.listening'); },
  'cambiar de app o bloquear la pantalla': async t => { await t.start(); t.mic(); await t.wait(150); Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); await t.wait(200); return true; },
  'cerrar los ajustes durante la prueba de micro': async t => {
    document.querySelector('#btn-settings').click();
    const [a, b] = document.querySelector('.modal-card p b').textContent.split('+').map(Number);
    document.querySelector(`.gate [data-v="${a + b}"]`).click();
    document.querySelector('#micTest').click(); await t.wait(150); const was = encendidos.size === 1;
    document.querySelector('#close').click(); await t.wait(300); return was;
  },
};
(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch(); let bad = 0;
  await Promise.all(Object.entries(cases).map(async ([name, fn]) => {
    const page = await (await browser.newContext({ serviceWorkers: 'block' })).newPage(); const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(fake);
    await page.goto(`http://localhost:${server.address().port}/`);
    const res = await page.evaluate(async src => {
      Settings.set({ twoTap: false, freeMode: true, sessionMinutes: 0 });
      let done = null;
      const t = {
        said: [], wait: ms => new Promise(r => setTimeout(r, ms)), done: () => done, mic: () => document.querySelector('#mic').click(),
        start: async () => {
          const s = document.createElement('section'); s.className = 'stage'; document.getElementById('screen').replaceChildren(s);
          const api = { say: x => { t.said.push(x); return Voice.say(x); }, sfx() {}, alive: () => true, miss() {}, praise: () => t.wait(20) };
          A.saySyllable('p', 'a')(s, api).then(r => { done = r; }); await t.wait(100);
        },
      };
      const ok = await eval('(' + src + ')')(t);
      return { ok, on: encendidos.size };
    }, fn.toString());
    const ok = res.ok && res.on === 0 && !errors.length; if (!ok) bad++;
    console.log(ok ? 'bien ' : 'FALLO', name, ok ? '' : JSON.stringify({ ...res, errors }));
  }));
  await browser.close(); server.close();
  console.log(bad ? `${bad} FALLOS` : 'Todo bien: el micrófono se apaga en los ' + Object.keys(cases).length + ' casos');
  process.exit(bad ? 1 : 0);
})();
