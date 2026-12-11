# Plan: asistente virtual de tareas desde WhatsApp

**Proyecto:** OML Producciones, Backline y RF
**Estado:** planeación (no hay código todavía)
**Fecha:** diciembre de 2026

---

## 1. Qué queremos lograr

Un asistente que lea los chats de WhatsApp que llegan, entienda la conversación completa y saque de ahí las tareas pendientes, ordenadas y listas para marcar como hechas.

Ejemplos de lo que debe entender:

| Mensaje que llega | Tarea que debe crear |
|---|---|
| "Hola, necesito una cotización para un evento" | **Enviar cotización a Laura Gómez.** Contexto: evento corporativo, falta fecha y aforo (preguntar). |
| "Don Óscar, recuerde lo que quedamos pendiente" | **Confirmar con Óscar el concierto del 20 de enero en Medellín.** Lo saca del historial del chat, no solo del último mensaje. |
| "¿Me puede mandar la cuenta de cobro?" | **Enviar cuenta de cobro a Productora XYZ.** |
| "Gracias, todo perfecto" | No crea nada. |
| "Ya le envié la cotización" (mensaje del propio usuario) | Propone marcar como hecha la tarea "Enviar cotización a…". |

Hay dos formas de mostrar las tareas, y este plan cubre ambas:

- **Versión A, Google Tasks:** la persona ve las tareas en Gmail, Google Calendar y la app de Google Tasks en el celular, y las va chuleando.
- **Versión B, sistema propio en el panel de OML:** una sección nueva en `admin.html`, más moldeable (prioridades, responsables, estados, ver el chat original, etc.).

Las dos comparten el mismo "cerebro". Lo único que cambia es dónde se guardan y se muestran las tareas, así que se pueden tener las dos al tiempo.

### Lo que NO hace (por ahora)

- No responde mensajes automáticamente. Solo lee y crea tareas.
- No lee grupos ni estados de WhatsApp (se puede activar después).
- No transcribe notas de voz en la primera fase (ver fase 4).

---

## 2. Arquitectura general

```
 WhatsApp ──► Evolution API ──(webhook)──► Servicio "Asistente OML"
                                               │
                                               ├─ 1. Guarda el mensaje (base de datos)
                                               ├─ 2. Espera a que el chat se quede quieto (2–3 min)
                                               ├─ 3. Envía el historial a DeepSeek
                                               ├─ 4. Recibe tareas en formato JSON
                                               ├─ 5. Evita duplicados (compara con tareas abiertas)
                                               │
                                               └─ 6. Envía la tarea al destino:
                                                     ├─ Versión A: Google Tasks
                                                     └─ Versión B: Panel OML (admin.html)
```

### Componentes

| Pieza | Qué hace | Tecnología propuesta |
|---|---|---|
| **Evolution API** | Conecta el número de WhatsApp y avisa cada mensaje nuevo. | Ya existente o por instalar (Docker). |
| **Servicio Asistente OML** | Recibe los avisos, guarda, analiza y crea tareas. | Node.js + TypeScript (Fastify). |
| **Base de datos** | Mensajes, contactos, análisis y tareas. | Versión A: SQLite. Versión B: PostgreSQL (Supabase). |
| **DeepSeek** | Lee la conversación y decide qué tareas hay. | API de DeepSeek (compatible con el formato de OpenAI). |
| **Destino de tareas** | Donde la persona ve y marca las tareas. | Google Tasks o Panel OML. |
| **Servidor** | Mantiene todo prendido 24/7. | VPS (el mismo de Evolution API) o Railway/Render. |

> **Importante:** el sitio de OML está en GitHub Pages, que es estático. El servicio del asistente **no** puede vivir ahí; necesita un servidor propio.

---

## 3. El núcleo compartido (igual para A y B)

### 3.1 Recepción de mensajes (Evolution API)

- Configurar en Evolution el webhook de la instancia apuntando a `https://<servidor>/webhook/evolution`.
- Activar solo el evento `MESSAGES_UPSERT` (mensajes nuevos).
- Proteger el webhook con un token secreto en la URL o en un encabezado; rechazar todo lo que no lo traiga.
- De cada mensaje se guarda:
  - `remoteJid` (número del chat), `pushName` (nombre del contacto),
  - `fromMe` (si lo escribió el usuario o el cliente),
  - texto (`conversation` o `extendedTextMessage.text`, o la descripción de imagen/documento),
  - fecha (`messageTimestamp`) e ID del mensaje (para no guardar dos veces el mismo).
- Se ignoran: grupos (`@g.us`), estados (`status@broadcast`), reacciones y mensajes vacíos.
- Los mensajes propios (`fromMe = true`) **sí se guardan**: dan contexto y sirven para detectar tareas ya cumplidas ("ya le mandé la cotización").

### 3.2 Esperar a que la conversación termine (debounce)

La gente escribe en varios mensajes seguidos ("hola" … "don Óscar" … "necesito una cotización" … "para el sábado"). Analizar cada uno por separado crea tareas incompletas y gasta dinero.

- Cada mensaje nuevo reinicia un temporizador de **2–3 minutos** para ese chat.
- Cuando el chat se queda quieto, se analiza **una sola vez**.
- Tope de seguridad: si el chat sigue activo más de 15 minutos, se analiza de todas formas.

### 3.3 Análisis con DeepSeek

**Qué se le envía:**

1. Instrucciones fijas (el "prompt de sistema") que explican el negocio de OML: producción de eventos, backline, RF, cotizaciones, cuentas de cobro, conciertos, etc.
2. Datos del contacto (nombre, número).
3. Los **últimos 30–50 mensajes** del chat (o los de los últimos 30 días), marcando quién dijo qué.
4. Las **tareas abiertas** que ya existen con ese contacto (para actualizar en vez de duplicar).

**Qué debe devolver (JSON estricto):**

```json
{
  "acciones": [
    {
      "tipo": "crear | actualizar | completar | ninguna",
      "tarea_id_existente": null,
      "titulo": "Enviar cotización de sonido y backline a Óscar Pérez",
      "categoria": "cotizacion | seguimiento | evento | pago | documento | otro",
      "prioridad": "alta | media | baja",
      "fecha_limite": "2027-01-15",
      "contexto": "Concierto el 20 de enero en Medellín, aforo 800 personas. Pidió RF para 6 micrófonos. Falta confirmar horario de montaje.",
      "datos_faltantes": ["horario de montaje", "dirección del lugar"],
      "confianza": 0.86,
      "mensajes_origen": ["ID1", "ID2"]
    }
  ]
}
```

**Reglas del prompt:**

- Una tarea = una acción concreta que debe hacer el usuario de OML, escrita en infinitivo ("Enviar…", "Confirmar…", "Revisar…").
- Si el mensaje dice "lo que quedamos" o "lo pendiente", buscar en el historial qué era. Si no se encuentra, crear "Revisar con [contacto] qué quedó pendiente" con confianza baja.
- Saludos, agradecimientos y charla no generan tareas.
- No inventar fechas, precios ni datos: si faltan, van en `datos_faltantes`.
- Con confianza menor a 0,6, la tarea se marca como **"por confirmar"** en lugar de crearse directamente.

**Configuración técnica:**

- Endpoint: `https://api.deepseek.com` (formato compatible con OpenAI).
- Modelo: el modelo de chat vigente de DeepSeek (confirmar nombre al implementar).
- Modo JSON activado (`response_format: json_object`) y validación del resultado con un esquema (Zod). Si el JSON no es válido, se reintenta una vez.
- Temperatura baja (0,1–0,3) para respuestas consistentes.

### 3.4 Evitar duplicados

- Antes de crear, se comparan las tareas abiertas del mismo contacto. El propio modelo decide si es `crear` o `actualizar` (por eso se le envían las tareas abiertas).
- Segunda barrera en el código: si el título nuevo es muy parecido a uno abierto del mismo contacto, se actualiza en vez de crear.
- Cada mensaje se analiza una sola vez (se guarda qué mensajes ya entraron en un análisis).

### 3.5 Detección de tareas cumplidas

- Si el usuario escribe algo como "ya le envié la cotización" o el cliente dice "recibido, gracias", el modelo devuelve `completar`.
- Por seguridad, en la versión A se agrega una nota "Posiblemente cumplida" en vez de cerrarla sola. En la versión B se muestra un botón "Confirmar que se hizo".

### 3.6 Modelo de datos (base)

| Tabla | Campos principales |
|---|---|
| `contactos` | id, número, nombre, empresa, notas |
| `mensajes` | id_whatsapp, contacto_id, de_mi (sí/no), texto, tipo, fecha |
| `analisis` | id, contacto_id, fecha, mensajes_incluidos, respuesta_json, costo_tokens |
| `tareas` | id, contacto_id, título, contexto, categoría, prioridad, fecha_límite, estado, confianza, id_externo (Google), creada, actualizada |

---

## 4. Versión A: Google Tasks

### Cómo se ve para el usuario

- En el celular (app Google Tasks), en Gmail y en Google Calendar aparece una lista **"WhatsApp – Pendientes"** (o varias listas por categoría).
- Cada tarea trae:
  - **Título:** `[ALTA] Enviar cotización a Óscar Pérez`
  - **Notas:** el contexto, los datos que faltan y un enlace directo al chat: `https://wa.me/57300XXXXXXX`
  - **Fecha:** si se mencionó una.
- La persona marca la tarea como hecha y queda ordenado.

### Implementación

1. Crear un proyecto en Google Cloud y activar la **Google Tasks API**.
2. Configurar la pantalla de consentimiento de OAuth y crear credenciales de tipo "aplicación web".
3. Pantalla de vinculación única: el usuario entra a `https://<servidor>/google/conectar`, acepta los permisos (alcance `https://www.googleapis.com/auth/tasks`) y el servicio guarda el **token de actualización** cifrado.
4. Al arrancar, el servicio crea (si no existe) la lista "WhatsApp – Pendientes" y guarda su ID.
5. Acciones del asistente → Google Tasks:
   - `crear` → `tasks.insert`
   - `actualizar` → `tasks.patch` (título, notas, fecha)
   - `completar` → agregar nota "Posiblemente cumplida" (o `status: completed` si se decide automatizarlo)
6. Sincronización de vuelta cada 5–10 minutos: leer qué tareas marcó el usuario como completadas, para que el asistente no las reabra ni las duplique.

### Opciones de organización

- **Opción 1 (recomendada para empezar):** una sola lista, con la prioridad y la categoría en el título: `[ALTA][Cotización] …`.
- **Opción 2:** una lista por categoría: "Cotizaciones", "Seguimientos", "Eventos", "Pagos".

### Limitaciones de Google Tasks

- No tiene campo de prioridad, etiquetas ni responsables (en cuentas personales): se simulan en el título.
- La fecha límite es solo el día, sin hora.
- No permite ver el chat original dentro de la tarea, solo un enlace a WhatsApp.
- No hay estadísticas ni vista del equipo.

### Ventajas

- Muy rápida de poner en marcha.
- Sin interfaz que construir: Google ya la tiene en el celular y el computador.
- Gratis.

---

## 5. Versión B: sistema propio conectado al panel de OML

### Cómo se ve para el usuario

Una sección nueva en el panel administrativo (`admin.html`) llamada **"Tareas de WhatsApp"**, con:

- **Vista de tablero (kanban):** Por confirmar → Pendiente → En curso → Hecha / Descartada.
- **Vista de lista** con filtros por prioridad, categoría, contacto, responsable y fecha.
- **Ficha de cada tarea:**
  - título, contexto, datos que faltan y prioridad (editables),
  - responsable (persona del equipo OML),
  - **los mensajes del chat que originaron la tarea**, para entenderla sin abrir WhatsApp,
  - botón "Abrir chat en WhatsApp",
  - historial de cambios (quién la movió y cuándo).
- **Bandeja "Por confirmar":** las tareas con confianza baja esperan a que una persona las apruebe o descarte con un clic.
- **Botones de calificación (útil / no útil):** sirven para mejorar las instrucciones del asistente con el tiempo.
- **Resumen del día:** cuántas tareas nuevas, vencidas y cerradas; tiempo promedio de respuesta a cotizaciones.
- **Ficha del contacto:** todas las tareas y conversaciones de un cliente en un solo lugar.

### Conexión con OML

- El panel actual guarda los datos en el navegador (`localStorage`), lo que sirve para el prototipo pero no para datos que llegan desde un servidor. La versión B necesita una **base de datos real**.
- **Propuesta: Supabase (PostgreSQL alojado):**
  - El servicio del asistente escribe las tareas en Supabase.
  - `admin.html` (que sigue en GitHub Pages) las lee directamente con la librería de Supabase.
  - Inicio de sesión con usuarios reales y reglas de acceso por perfil.
  - **Tiempo real:** cuando el asistente crea una tarea, aparece en el panel sin recargar.
  - Este mismo paso sirve después para migrar el resto del panel (cobros, contratistas) fuera de `localStorage`.
- **Alternativa:** que el propio servicio del asistente exponga una API (REST) con su base de datos, y `admin.html` la consulte. Más control, pero más trabajo de autenticación y seguridad.
- Nuevo perfil o permiso en el panel: **"Comercial / Tareas"**, además de Administrador general.
- A futuro: convertir una tarea de tipo "evento" en un **evento de OML**, o una tarea "cotización" en una **cotización formal**, enlazada con el resto del sistema.

### Opcional: sincronizar B con Google Tasks

Como el destino es intercambiable, la versión B puede enviar también una copia a Google Tasks, para tener lo mejor de los dos: el panel completo en OML y el recordatorio en el celular.

### Ventajas y costos

- Totalmente moldeable: campos, estados, reportes, varios usuarios y responsables.
- Integrado con el resto de OML.
- Requiere construir la interfaz, el inicio de sesión real y la base de datos: más tiempo.

---

## 6. Comparación

| Aspecto | A. Google Tasks | B. Sistema propio OML |
|---|---|---|
| Tiempo para tenerlo funcionando | Corto | Medio-largo |
| Interfaz | La de Google (lista para usar) | Hay que construirla |
| Celular | App de Google Tasks | Panel web (adaptable a celular) |
| Prioridad, categorías, responsables | Simulados en el título | Campos reales |
| Ver el chat que originó la tarea | Solo enlace | Sí, dentro de la tarea |
| Varias personas del equipo | Limitado | Sí, con perfiles |
| Bandeja "por confirmar" | No (se marca en el título) | Sí |
| Reportes y estadísticas | No | Sí |
| Conexión con cobros, eventos, cotizaciones | No | Sí |
| Costo de infraestructura | Servidor + DeepSeek | Servidor + DeepSeek + Supabase (plan gratis al inicio) |

**Recomendación:** construir el núcleo una sola vez, lanzar primero la **versión A** para validar con uso real que el asistente detecta bien las tareas, y luego construir la **versión B** sobre la misma base. El código tendrá una pieza "destino de tareas" con dos implementaciones (`GoogleTasksDestino` y `OmlPanelDestino`), para activar una, la otra o ambas con una opción de configuración.

---

## 7. Infraestructura y costos aproximados

| Concepto | Costo estimado |
|---|---|
| Servidor (VPS 2 GB RAM o Railway/Render) | 5–12 USD/mes (si Evolution ya tiene VPS, puede ser el mismo) |
| DeepSeek | Muy bajo: centavos de dólar por cientos de conversaciones analizadas (confirmar tarifa vigente) |
| Google Tasks API | Gratis |
| Supabase (solo versión B) | Plan gratuito al inicio; ~25 USD/mes si crece |
| Dominio/subdominio para el webhook (ej. `asistente.omlproducciones.com`) | Incluido si ya existe el dominio |

Variables de configuración (archivo `.env` en el servidor, **nunca en el repositorio**):

```
EVOLUTION_API_URL=
EVOLUTION_API_KEY=
EVOLUTION_INSTANCE=
WEBHOOK_SECRET=
DEEPSEEK_API_KEY=
GOOGLE_CLIENT_ID=            # versión A
GOOGLE_CLIENT_SECRET=        # versión A
SUPABASE_URL=                # versión B
SUPABASE_SERVICE_KEY=        # versión B
DEBOUNCE_SEGUNDOS=150
UMBRAL_CONFIANZA=0.6
```

---

## 8. Seguridad, privacidad y riesgos

- **Datos personales (Ley 1581 de 2012, Habeas Data):** los chats contienen datos de clientes. Conviene mencionar en la política de privacidad de OML que los mensajes se procesan con herramientas automáticas para gestionar solicitudes, y definir cuánto tiempo se guardan (propuesta: 90 días para mensajes y siempre para tareas).
- **DeepSeek procesa los datos en servidores en China.** Si eso no es aceptable para algún cliente, el código permitirá cambiar de proveedor de IA modificando solo la configuración.
- **Enviar solo lo necesario:** el texto de los mensajes y el nombre, sin fotos ni documentos.
- **Webhook protegido** con token secreto y HTTPS.
- **Claves** solo en el `.env` del servidor; el token de Google, cifrado en la base de datos.
- **WhatsApp:** Evolution API usa una conexión no oficial. Como el asistente solo lee, el riesgo de bloqueo es bajo, pero existe. No se enviarán mensajes automáticos.
- **Errores del modelo:** la bandeja "por confirmar" y el umbral de confianza evitan llenar la lista de tareas falsas.

| Riesgo | Mitigación |
|---|---|
| Tareas duplicadas | Se envían las tareas abiertas al modelo + comparación de títulos en el código |
| Tareas inventadas | Umbral de confianza, "por confirmar", prohibido inventar datos |
| El servidor se cae y se pierden mensajes | Evolution guarda los mensajes; al reiniciar se recuperan los recientes |
| Cambia la API de DeepSeek o de Evolution | Las dos integraciones aisladas en módulos pequeños |
| Costo de la IA se dispara | Debounce, límite de mensajes por análisis y registro del costo de cada análisis |

---

## 9. Fases de trabajo

### Fase 0: preparación
- [ ] Confirmar dónde está instalado Evolution API (o instalarlo) y qué número(s) se van a leer.
- [ ] Conseguir la clave de API de DeepSeek.
- [ ] Elegir el servidor y el subdominio del webhook.
- [ ] Reunir 20–30 conversaciones reales (anonimizadas) para probar el asistente.

### Fase 1: núcleo
- [ ] Proyecto Node.js + TypeScript con Fastify.
- [ ] Endpoint del webhook de Evolution con token secreto.
- [ ] Guardar contactos y mensajes (SQLite), ignorar grupos y estados.
- [ ] Temporizador por chat (debounce).
- [ ] Prompt, llamada a DeepSeek y validación del JSON.
- [ ] Lógica de crear / actualizar / completar sin duplicados.
- [ ] Pruebas con las conversaciones reales de la fase 0: medir cuántas tareas detecta bien.

### Fase 2: versión A (Google Tasks)
- [ ] Proyecto en Google Cloud, Tasks API y OAuth.
- [ ] Pantalla de vinculación de la cuenta de Google.
- [ ] Crear y actualizar tareas en la lista "WhatsApp – Pendientes".
- [ ] Sincronización de tareas completadas.
- [ ] Puesta en marcha en el servidor y **2 semanas de uso real**, ajustando el prompt.

### Fase 3: versión B (sistema propio OML)
- [ ] Crear el proyecto en Supabase y las tablas (contactos, mensajes, tareas, historial).
- [ ] Inicio de sesión real y reglas de acceso por perfil.
- [ ] El asistente escribe en Supabase (`OmlPanelDestino`).
- [ ] Sección "Tareas de WhatsApp" en `admin.html` (`src/pages/admin.html` + `assets/js/`), con tablero, lista, filtros y ficha.
- [ ] Bandeja "Por confirmar", responsables, historial de cambios y calificación útil / no útil.
- [ ] Actualización en tiempo real.
- [ ] Resumen del día.
- [ ] (Opcional) Copia a Google Tasks.

### Fase 4: mejoras
- [ ] Transcripción de notas de voz (con un servicio de transcripción) para que también generen tareas.
- [ ] Leer grupos seleccionados.
- [ ] Recordatorios: aviso cuando una tarea de alta prioridad lleva más de 24 horas sin atender.
- [ ] Convertir tareas en eventos o cotizaciones formales dentro de OML.
- [ ] Varios números de WhatsApp (uno por persona del equipo), cada uno con sus tareas.

---

## 10. Casos de prueba mínimos

| # | Conversación | Resultado esperado |
|---|---|---|
| 1 | Cliente nuevo: "Hola, buenas tardes" | Ninguna tarea |
| 2 | "Necesito cotización de sonido para 300 personas el 5 de febrero" | Crear: Enviar cotización (alta), fecha del evento en contexto |
| 3 | Mismo cliente al día siguiente: "¿Ya tiene la cotización?" | Actualizar la tarea existente (no duplicar), subir prioridad |
| 4 | "Don Óscar, recuerde lo que quedamos" + historial sobre un concierto | Crear: Confirmar el concierto X con Óscar, con los datos del historial |
| 5 | "Don Óscar, recuerde lo que quedamos" sin historial | Crear "Revisar con Óscar qué quedó pendiente", por confirmar |
| 6 | Usuario: "Listo, ya le envié la cotización" | Completar (o sugerir completar) la tarea de cotización |
| 7 | "Gracias, todo salió excelente" | Ninguna tarea |
| 8 | Cinco mensajes seguidos en un minuto | Un solo análisis, una sola tarea |
| 9 | Mensaje en un grupo | Ignorado |
| 10 | "Mándeme la cuenta de cobro y el RUT" | Crear una tarea con los dos documentos (o dos tareas, según la regla que se defina) |

---

## 11. Decisiones pendientes

1. ¿Cuántos números de WhatsApp se van a leer y de quién son?
2. ¿Dónde está (o dónde se instalará) Evolution API?
3. Versión A: ¿una sola lista o una lista por categoría?
4. ¿El asistente puede cerrar tareas solo o siempre debe pedir confirmación?
5. ¿Un mensaje con varias peticiones genera una tarea o varias?
6. Versión B: ¿quiénes del equipo van a usar el panel y con qué perfil?
7. ¿Es aceptable usar DeepSeek con los datos de los clientes o se prefiere otro proveedor?
