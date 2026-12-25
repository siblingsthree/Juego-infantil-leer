#!/usr/bin/env node
'use strict';
/* Catálogo de la voz grabada: todo lo que Lía puede decir, en trozos. Escribe tools/voz.json con
   { clave: texto que se locuta }. La clave es el texto normalizado que busca js/audio.js.
   Las instrucciones fijas están en FRASES; sílabas, palabras y frases salen de js/data.js. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const DATA = vm.runInNewContext(fs.readFileSync(path.join(root, 'js/data.js'), 'utf8') + ';DATA');
const key = t => String(t).toLowerCase().replace(/[.,:;¿?¡!…"«»]/g, ' ').replace(/\s+/g, ' ').trim();

const FRASES = `
¡Hola!|India|Soy Lía, la lechuza. Toca un mundo para empezar a jugar.|Hoy ya hemos jugado. ¡Hasta mañana!
Hoy ya hemos jugado. Un adulto puede abrirlo en ajustes.|Primero termina la lección anterior.|Toca otra vez.
Cerrado. Primero termina la lección anterior.|¡Mira tus pegatinas!|Tu álbum está vacío. Completa una lección para ganar tu primera pegatina.
Has terminado la lección y hemos jugado un buen rato. Lo dejamos por hoy. Cuéntale a alguien qué has aprendido.
Lección completada. Ya la has practicado tres veces: se nota.|Lección completada. Cada vez que la repites, la aprendes mejor.|Lección completada. Si la repites otro día, ganarás otra estrella.
Hola. Vamos a jugar con las letras:|La vocal:|La letra:|Las sílabas:
Mi álbum de pegatinas.|Hasta mañana.|Siguiente lección.|Volver al bosque.|Jugar otra vez.|Ver las lecciones.|Volver atrás.|Ajustes para mayores.
Siguiente.|Ayuda para leer.|Ver cómo se hace.|Borrar todo.|Pista: ver la letra.|Listo: comprobar.|Ya lo dije.|Micrófono para hablar.|Oír la frase.|Pasar página.|La pregunta.
Esta es la hache. Es muda: no suena.|Escucha:|Esta letra suena:|Como en:|Con estas vocales, esta letra suena así:|Esta letra suena como en:|Con ella decimos:|Se llama:
Toca la letra:|Toca la sílaba:|Esa es la:|Busca la:|Esa es:|Es esta:|Tócala.
Forma la sílaba:|La vocal está bien.|¿Qué letra va delante?|La primera letra está bien.|¿Qué vocal va detrás?|Eso dice:|Escucha otra vez:|Arma la palabra.
Lee la palabra y toca su dibujo.|Lee la palabra. ¿Qué dice? Toca su dibujo.|Eso es:|Lee otra vez:
Sigue la letra con el dedo:|Sigue las letras con el dedo:|Ahora escribe tú, sin ayuda:|Mira cómo se hace. Empieza en el punto verde.|¡Qué bien escrito!
Empieza en el punto verde y sigue la flecha del lápiz.|Está del revés. Mira el punto verde: ahí empieza. Vuelve a hacerla.
Hazla más grande y con la forma de la letra gris. Puedes hacerla donde quieras.|Falta pintar más. Sigue toda la letra con el dedo.|Te saliste un poco. Intenta ir por encima de los puntos.
Casi. Vamos a decirlo juntos:|Ahora tú.|No puedo usar el micrófono. Dilo en voz alta y toca: ya lo dije.|No te he oído. Dilo más fuerte:
¿Qué dice? Toca el micrófono y dilo en voz alta.|Lee la palabra en voz alta. Toca el micrófono y dila.|Lee la frase en voz alta. Toca el micrófono y léela.
¿Con qué letra empieza?|Empieza por:|Escucha el principio:|¿Cuántas palmadas tiene?|Una palmada.|Dos palmadas.|Tres palmadas.|Cuatro palmadas.|Vamos a dar palmadas juntos:
Busca las parejas. Cada letra grande tiene su letra pequeña.|Busca las parejas. Toca dos cartas: la letra grande y su letra pequeña.
Busca todas las letras:|Hay tres.|Hay cuatro.|Falta una sílaba. ¿Cuál es?|¿Dónde pone?|Ahí pone:|Busca:|Escríbela con las letras.|Fórmala con las letras.|Ahora toca la:
Lee la frase y toca su dibujo.|Lee la frase y toca su dibujo. Si una palabra cuesta, tócala para oírla.|¡Muy bien leído!|Escucha la frase:|Busca su dibujo.
Ordena las palabras.|¡Has ordenado la frase entera!|¿Qué palabra va ahora?|Lee la frase. Si quieres, toca el altavoz para escucharla.|Lee la frase.|¡Has entendido el cuento!|Piensa en el cuento:
El reto del día.|¡Has conseguido el reto del día!|El reto de hoy ya está hecho. Mañana habrá otro.|Ha crecido una flor en tu jardín.|¡Tu flor es de oro!|¡Jardín completo!|Has ganado una pegatina especial.|Mi jardín.|Cada día que juegas crece una flor.
`.trim().split(/[|\n]/).map(s => s.trim()).filter(Boolean);

const out = {};
const add = (text, spoken = text) => { const k = key(text); if (k && !(k in out)) out[k] = spoken; };
const cap = s => s[0].toUpperCase() + s.slice(1);
const phrase = s => add(s, /[.?!:]$/.test(s) ? s.replace(/:$/, '.') : s + '.');

FRASES.forEach(phrase);
[...DATA.PRAISES, ...DATA.PRAISES_RETRY, ...DATA.RETRY].forEach(phrase);
for (const w of DATA.WORLDS) { add(w.title, titulo(w.title)); for (const l of w.lessons) if (!l.letter) add(l.title, cap(titulo(l.title))); }
/* Títulos con letras sueltas: se dice el nombre de la letra. */
function titulo(t) {
  let t2 = /^([A-ZÑ][a-z]?(, | y |$))+$/.test(t) ? t.replace(/[A-ZÑ][a-z]?(?=,| y |$)/g, m => (DATA.LETTERS[m.toLowerCase()] || { name: m }).name) : t;
  const NUM = { 1: 'uno', 2: 'dos', 3: 'tres', 5: 'cinco', 6: 'seis', 7: 'siete' };
  t2 = t2.replace(/\d/g, d => NUM[d]);
  return /[?!]$/.test(t2) ? t2 : t2 + '.';
}
for (const s of DATA.SENTENCES) phrase(s.t);
for (const st of DATA.STORIES) { phrase(st.title); st.lines.forEach(l => phrase(l.t)); phrase(st.q.t); }
const words = [...DATA.WORDS.map(x => x.w), ...DATA.initialWords().map(x => x.w), ...DATA.syllableCountWords().map(x => x.w), ...Object.values(DATA.LETTERS).map(x => x.word),
  ...DATA.CONSONANT_LESSONS.map(l => l.word).filter(Boolean),
  ...[...DATA.SENTENCES, ...DATA.STORIES.flatMap(s => s.lines)].flatMap(s => s.words)];
/* Sílabas y nombres de letra. Las que suenan igual (ba/va, ha/a, ge/je, lla/ya…) comparten grabación. */
const syl = [...DATA.CONSONANTS.flatMap(c => DATA.VOWELS.map(v => c + v)), ...DATA.VOWELS, ...DATA.INVERSE, ...DATA.BLENDS_L, ...DATA.BLENDS_R, ...DATA.WORDS.flatMap(x => x.s)];
const names = [...Object.values(DATA.LETTERS).map(x => x.name), 'cu'];
const canon = {}, alias = {};
for (const s of [...names, ...syl]) {
  const k = key(s); if (k in out || k in alias) continue;
  const snd = DATA.soundKey(k);
  if (snd in canon) { if (canon[snd] !== k) alias[k] = canon[snd]; } else { canon[snd] = k; add(k, cap(k) + '.'); }
}
for (const w of words) { const k = key(w); if (!(k in out) && !(k in alias)) add(k, cap(k) + '.'); }
fs.writeFileSync(path.join(root, 'tools/voz.json'), JSON.stringify({ clips: out, alias }, null, 1));
console.log(Object.keys(out).length, 'clips,', Object.keys(alias).length, 'alias,', Object.values(out).join(' ').length, 'caracteres');
