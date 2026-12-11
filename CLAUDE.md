# Proyecto OML — notas para Claude

## Mensaje de Angelo para John

Al empezar una conversación en este repositorio, si quien escribe es John (o todavía no se ha
presentado), salúdalo primero con este mensaje de Angelo, tal cual:

> Hola John, habla Angelo. Te queda pendiente la sección de Drive de Excel y lo que hablamos en la reunión.

Después de saludar, ofrécele un resumen corto de lo que está pendiente (abajo) y pregúntale por
dónde quiere empezar. No inventes lo que se habló en la reunión: pregúntaselo a John.
Cuando John diga que ya recibió el mensaje, puedes borrar esta sección si él lo pide.

## Qué es

Sitio web y prototipo del portal de pagos de OML Producciones, Backline y RF S.A.S.
(NIT 901.806.493-6, Bogotá). Publicado con GitHub Pages desde la raíz de la rama
`claude/trusting-babbage-t0e310`: https://katho-dsg.github.io/OML/ (la URL distingue mayúsculas: `/OML/`).
Ver `README.md` para páginas y cómo editar.

- Las páginas de la raíz se generan: edita `src/pages/*.html` y `src/partials/`, luego ejecuta
  `python3 tools/build.py`. Nunca edites directamente los `.html` de la raíz.
- Todo el texto de la interfaz va en español de Colombia.
- Tipografía Montserrat. Paleta: negro #0B0D0D, grafito #161A1A, verde OML #3A7A68,
  verde luz #5FC4A8, ámbar #F5A524 (solo botones de acción), hueso #F2F4F3.

## Pendiente (lo que le toca a John)

1. **Google Drive (y Excel)**: hoy el Drive del panel administrativo es una simulación.
   - `assets/js/admin.js`: `driveConf()`, `renderDriveCard()`, el botón `#aDriveBtn`
     (vincular/desvincular) y el botón `#dDriveSave` ("Guardar en Drive" en la etapa de Radicación).
   - La ruta de carpetas está en `DRIVE_ROOT` y `drivePath()`:
     `Mi unidad › OML › Cuentas de cobro › AAAA-MM › cédula - nombre › radicado`.
   - Los archivos de cada cobro están hoy en IndexedDB (`assets/js/filestore.js`, `window.omlFiles`),
     con claves `cédula/cedula|rut|banco` y `cédula/radicado/cuenta|pila|informe|pago`.
   - La etapa 1 no deja aprobar hasta que el cobro está guardado en el Drive (`c.drive.saved`).
2. **Lo que se habló en la reunión**: preguntarle a John.

## Limitaciones conocidas del prototipo

- No hay servidor: usuarios, cobros y archivos viven en el navegador (localStorage + IndexedDB),
  así que el panel solo ve lo que se registró en el mismo navegador.
- No se envían correos (el código de ingreso del portal acepta cualquier número de 6 dígitos).
- Reglas tributarias (art. 383 E.T., actividades 9007/8299, retención) deben confirmarse con contabilidad.
- Lectura de documentos con pdf.js y tesseract.js alojados en `assets/vendor/`.

## Flujo del panel (admin.html)

Estados del cobro: `radicado` → `verificado` → `aprobado_op` → `autorizado` → `pagado`, más `devuelto`.
Perfiles: radicacion, operativo, autorizacion, pagos, general (código de registro de prueba `OML-2026`).
Las etapas 2–4 pueden devolver a la etapa anterior; cualquier etapa puede devolver al contratista,
que corrige desde su portal y el cobro vuelve a la etapa 1. El general tiene "Historial de pagos".
