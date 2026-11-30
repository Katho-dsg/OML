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
