#!/usr/bin/env python3
"""Corta las grabaciones largas de ElevenLabs en un mp3 por frase y escribe js/voces.js.
Uso: python3 tools/cortar-voz.py CARPETA   (necesita ffmpeg y numpy)
CARPETA contiene parejas NN.mp3 + NN.json. El json es la lista [[clave, texto], …] en el orden grabado,
con al menos 1 segundo de silencio entre frases. Una clave null descarta ese trozo, y si una clave se repite
gana el último archivo por orden alfabético (así se corrigen tomas malas sin tocar las demás). Las claves y los alias salen de tools/voz.json."""
import sys, json, re, hashlib, pathlib, subprocess, unicodedata
import numpy as np
root = pathlib.Path(__file__).resolve().parent.parent
src = pathlib.Path(sys.argv[1]); out = root / 'audio/voz'; out.mkdir(parents=True, exist_ok=True)
SR, HOP = 44100, 441
cat = json.loads((root / 'tools/voz.json').read_text(encoding='utf-8'))

def rms(a):
    n = len(a) // HOP
    return np.sqrt((a[:n * HOP].reshape(n, HOP) ** 2).mean(1))

def slug(k, used):
    s = k.replace('ñ', 'nh')
    # Las tildes cambian la palabra (papa / papá): se conserva la diferencia en el nombre del archivo.
    s = re.sub('[áéíóú]', lambda m: {'á': 'a1', 'é': 'e1', 'í': 'i1', 'ó': 'o1', 'ú': 'u1'}[m.group(0)], s)
    s = ''.join(c for c in unicodedata.normalize('NFD', s) if c.isascii())
    s = re.sub(r'[^a-z0-9]+', '-', s).strip('-')[:40]
    b, i = s, 2
    while s in used: s, i = f'{b}-{i}', i + 1
    used.add(s); return s

trozos, clips, used, peor = {}, {}, set(), 999
for meta in sorted(src.glob('*.json')):
    items = json.loads(meta.read_text(encoding='utf-8'))
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(meta.with_suffix('.mp3')), '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    a = np.frombuffer(raw, np.float32); r = rms(a); on = np.flatnonzero(r > .006)
    gaps = sorted(((y - x, x, y) for x, y in zip(on, on[1:]) if y - x > 5), reverse=True)
    n = len(items) - 1
    # Los N-1 silencios más largos separan las frases; tiene que haber un salto claro con las pausas internas.
    margen = gaps[n - 1][0] - (gaps[n][0] if len(gaps) > n else 0) if n else 999
    peor = min(peor, margen)
    if margen < 12: sys.exit(f'{meta.stem}: silencios dudosos {[int(g[0]) for g in gaps[:n + 3]]}')
    cortes = sorted((x, y) for _, x, y in gaps[:n])
    ini = [on[0]] + [y for _, y in cortes]; fin = [x for x, _ in cortes] + [on[-1]]
    for (k, _), s, e in zip(items, ini, fin):
        if k: trozos[k] = a[max(0, s - 4) * HOP:(e + 9) * HOP].copy()
for k, c in trozos.items():
    f = int(.012 * SR); c[:f] *= np.linspace(0, 1, f); f = int(.05 * SR); c[-f:] *= np.linspace(1, 0, f)
    v = rms(c); v = v[v > .01]
    g = min(.11 / np.sqrt((v ** 2).mean()), .89 / np.abs(c).max())   # mismo volumen en todas, sin saturar
    name = slug(k, used)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-i', '-', '-c:a', 'libmp3lame', '-b:a', '64k', str(out / f'{name}.mp3')], input=(c * g).astype(np.float32).tobytes(), check=True)
    clips[k] = [name, round(len(c) / SR, 2)]
falta = [k for k in cat['clips'] if k not in clips]
sobra = [k for k in clips if k not in cat['clips']]
if falta: sys.exit(f'Faltan grabaciones: {falta}')
for f in out.glob('*.mp3'):
    if f.stem not in used: print('sin usar:', f.name)
for k, v in cat['alias'].items(): clips[k] = clips[v]
# Huella de todas las grabaciones: va en la dirección de cada clip y en sw.js, así ninguna copia antigua se cuela al regrabar.
ver = hashlib.md5(b''.join((out / f'{n}.mp3').read_bytes() for n in sorted(used))).hexdigest()[:8]
sw = root / 'sw.js'; sw.write_text(re.sub(r"VOZ_V = '[^']*'", f"VOZ_V = '{ver}'", sw.read_text(encoding='utf-8')), encoding='utf-8')
filas = ',\n'.join(f'  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v)}' for k, v in clips.items())
(root / 'js/voces.js').write_text("'use strict';\n/* Generado por tools/cortar-voz.py. Frase normalizada -> [archivo de audio/voz, segundos]. */\nconst VOCES_V = '" + ver + "';\nconst VOCES = {\n" + filas + '\n};\n', encoding='utf-8')
print(len(used), 'clips;', len(cat['alias']), 'alias; margen mínimo entre pausas', peor * 10, 'ms; sobran', sobra)
