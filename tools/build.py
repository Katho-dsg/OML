"""Arma las páginas del sitio OML.

Cada archivo de src/pages/ empieza con una línea de configuración:
<!--{"title": "...", "desc": "...", "nav": "servicios", "scripts": ["assets/js/portal.js"], "body": "clase"}-->
y su contenido es el <main> de la página. El script le agrega el <head>, el menú,
el footer y los scripts comunes, y escribe el resultado en la raíz del repositorio
(que es lo que publica GitHub Pages).

Uso: python3 tools/build.py
"""
import hashlib
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
NAVS = ["inicio", "servicios", "nosotros", "trabaja", "portal"]

HEAD = """<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{title}</title>
<meta name="description" content="{desc}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800&display=swap">
<link rel="stylesheet" href="assets/css/oml.css?v={v:assets/css/oml.css}">
</head>
<body{body}>
"""


def versioned(html):
    """Cambia {v:ruta} por un código corto que cambia cada vez que el archivo cambia."""
    def ver(m):
        return hashlib.md5((ROOT / m.group(1)).read_bytes()).hexdigest()[:8]
    return re.sub(r"\{v:([^}]+)\}", ver, html)


def part(name):
    return (SRC / "partials" / name).read_text(encoding="utf8")


def build(page):
    text = page.read_text(encoding="utf8")
    first, _, main = text.partition("\n")
    cfg = json.loads(re.fullmatch(r"<!--(.*)-->", first.strip()).group(1))
    header = part("header.html")
    for key in NAVS:
        header = header.replace("{{cur:%s}}" % key, ' aria-current="page"' if key == cfg["nav"] else "")
    scripts = ["assets/js/oml.js"] + cfg.get("scripts", [])
    body_cls = f' class="{cfg["body"]}"' if cfg.get("body") else ""
    html = (
        HEAD.replace("{title}", cfg["title"]).replace("{desc}", cfg["desc"]).replace("{body}", body_cls)
        + part("sprite.html")
        + header
        + main
        + part("footer.html")
        + "".join(f'<script src="{s}?v={{v:{s}}}"></script>\n' for s in scripts)
        + "</body>\n</html>\n"
    )
    (ROOT / page.name).write_text(versioned(html), encoding="utf8")
    return page.name


if __name__ == "__main__":
    for p in sorted((SRC / "pages").glob("*.html")):
        print("ok", build(p))
