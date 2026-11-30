"""Genera index.html (raíz, para GitHub Pages) a partir de propuesta/inicio.html."""
import pathlib
root = pathlib.Path(__file__).resolve().parent.parent
s = (root / 'propuesta/inicio.html').read_text(encoding='utf8').replace('src="img/', 'src="propuesta/img/')
head = ('<!doctype html>\n<html lang="es">\n<head>\n<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
        '<meta name="description" content="OML Producciones, Backline y RF S.A.S. Producción técnica, backline, RF, pantallas LED y broadcast para eventos en vivo. Bogotá, cobertura nacional.">\n'
        '<style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0}img{max-width:100%}[hidden]{display:none!important}</style>\n')
i = s.index('<svg width="0"')
(root / 'index.html').write_text(head + s[:i] + '</head>\n<body>\n' + s[i:] + '\n</body>\n</html>\n', encoding='utf8')
