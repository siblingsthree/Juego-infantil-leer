#!/usr/bin/env python3
"""Genera dist/bosque-de-letras.html: el juego completo en un solo archivo (CSS, JS, letras, dibujos y voz incrustados).
Útil para enviarlo por correo o abrirlo sin servidor. Con --fragment escribe la versión sin
<html>/<head>/<body> que usan los Artifacts de Claude."""
import base64, json, re, sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
html = (root / 'index.html').read_text(encoding='utf-8')

TIPOS = {'.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.mp3': 'audio/mpeg'}
def data(p):
    return 'data:%s;base64,%s' % (TIPOS[p.suffix], base64.b64encode(p.read_bytes()).decode())

def css_todo(css):
    css = css.replace("@import url('fuentes.css');", (root / 'css/fuentes.css').read_text(encoding='utf-8'))
    return re.sub(r"url\('\.\./([^']+)'\)", lambda m: "url('%s')" % data(root / m.group(1)), css)

def inline(block_name, render):
    global html
    pat = re.compile(r'<!-- build:%s -->(.*?)<!-- endbuild -->' % block_name, re.S)
    m = pat.search(html)
    assert m, block_name
    srcs = re.findall(r'(?:href|src)="([^"]+)"', m.group(1))
    html = html[:m.start()] + ''.join(render((root / s).read_text(encoding='utf-8')) for s in srcs) + html[m.end():]

inline('css', lambda css: '<style>\n%s\n</style>\n' % css_todo(css))
inline('js', lambda js: '<script>\n%s\n</script>\n' % js.replace('</script>', '<\\/script>'))

# La voz va en base64 suelto y se convierte en direcciones data: al arrancar (cientos de data: en el HTML dan problemas en algunos visores).
voz = {f.stem: base64.b64encode(f.read_bytes()).decode() for f in sorted((root / 'audio/voz').glob('*.mp3'))}
img = {k: data(root / 'img' / f) for k, f in {'lia': 'lia.webp', 'feliz': 'lia-feliz.webp', 'duerme': 'lia-duerme.webp'}.items()}
html = html.replace('<script>', '<script>\nconst VOCES_DATOS = %s;\nfor (const k in VOCES_DATOS) VOCES_DATOS[k] = "data:audio/mpeg;base64," + VOCES_DATOS[k];\nconst IMG_DATOS = %s;\n</script>\n<script>' % (json.dumps(voz), json.dumps(img)), 1)
html = re.sub(r'<link rel="manifest"[^>]*>\s*', '', html)
html = re.sub(r'href="(img/[^"]+\.png)"', lambda m: 'href="%s"' % data(root / m.group(1)), html)

out_dir = root / 'dist'; out_dir.mkdir(exist_ok=True)
(out_dir / 'bosque-de-letras.html').write_text(html, encoding='utf-8')
print('escrito dist/bosque-de-letras.html', len(html), 'bytes')

if '--fragment' in sys.argv:
    frag = html
    frag = re.sub(r'^.*?<head>\s*', '', frag, flags=re.S)
    frag = re.sub(r'<meta charset[^>]*>\s*|<meta name="viewport"[^>]*>\s*|<link rel="icon"[^>]*>\s*|<link rel="apple-touch-icon"[^>]*>\s*', '', frag)
    frag = frag.replace('</head>\n<body>\n', '').replace('</body>\n</html>\n', '')
    target = pathlib.Path(sys.argv[sys.argv.index('--fragment') + 1])
    target.write_text(frag, encoding='utf-8')
    print('escrito', target, len(frag), 'bytes')
