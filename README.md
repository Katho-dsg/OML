# Sitio web OML Producciones, Backline y RF

Propuesta del sitio publicada con GitHub Pages: https://katho-dsg.github.io/OML/

## Páginas

| Página | Archivo |
|---|---|
| Inicio | `index.html` |
| Servicios | `servicios.html` |
| Nosotros | `nosotros.html` |
| Trabaja con nosotros | `trabaja-con-nosotros.html` |
| Portal de pagos (prototipo) | `portal-de-pagos.html` |
| Panel administrativo (prototipo) | `admin.html` |

## Cómo editar

Las páginas de la raíz se generan. No las edites directamente:

- `src/pages/*.html`: contenido de cada página.
- `src/partials/`: menú, footer e íconos compartidos.
- `assets/css/oml.css` y `assets/js/`: estilos y comportamiento.
- `assets/img/`: imágenes temporales generadas con IA.

Después de editar, regenera las páginas:

```bash
python3 tools/build.py
```

## Panel administrativo

`admin.html` tiene registro e ingreso propios (código de autorización de prueba: `OML-2026`) y cinco perfiles:
Radicación, Aprobación operativa, Autorización de pago, Pagos y Administrador general.
En esta versión de prueba los datos se guardan en el navegador (localStorage); se borran con
`portal-de-pagos.html?reiniciar=1` (contratistas y cobros) y `admin.html?reiniciar=1` (administradores).
