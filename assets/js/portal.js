/* OML — Portal de pagos
   Versión de prueba sin servidor: el perfil y los cobros se guardan solo en el navegador
   de quien lo usa (localStorage). Para borrar todo, abrir: portal-de-pagos.html?reiniciar=1 */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const say = msg => window.omlSay && window.omlSay(msg);
  const VIEWS = ['inicio', 'ingresar', 'registro', 'panel', 'radicar'];
  const PRIVATE = ['panel', 'radicar'];
  const MAX_MB = 10;
  /* Tope mensual: al llegar a este valor cobrado en un mismo mes, la planilla PILA pasa a ser obligatoria */
  const TOPE = 1700000;
  const ALERTA = 0.8; // desde el 80 % del tope se avisa que se está llegando

  /* ---------- Almacenamiento local ---------- */
  const K = { users: 'oml-portal-usuarios', session: 'oml-portal-sesion', draft: 'oml-portal-borrador', seq: 'oml-portal-consecutivo' };
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (_) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  if (new URLSearchParams(location.search).get('reiniciar') === '1') {
    Object.values(K).forEach(k => { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (_) {} });
    window.omlFiles && window.omlFiles.clear();
    history.replaceState(null, '', location.pathname);
    setTimeout(() => say('Se borraron los perfiles y cobros guardados en este navegador.'), 300);
  }
  const users = () => load(K.users, {});
  const getUser = doc => users()[doc];
  const putUser = u => { const all = users(); all[u.doc] = u; save(K.users, all); };
  let current = null;
  try { const d = sessionStorage.getItem(K.session); if (d) current = getUser(d) || null; } catch (_) {}
  const setSession = u => { current = u; try { u ? sessionStorage.setItem(K.session, u.doc) : sessionStorage.removeItem(K.session); } catch (_) {} };

  /* ---------- Formatos ---------- */
  const digits = v => String(v || '').replace(/\D/g, '');
  const money = v => '$ ' + (Number(digits(v)) || 0).toLocaleString('es-CO');
  const today = () => new Date().toISOString().slice(0, 10);
  const fdate = v => v ? new Date(v + 'T12:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const mask = m => m.slice(0, 2) + '•••••@' + m.split('@')[1];

  /* ---------- RUT: vigencia de un año y actividad económica 9007 u 8299 ---------- */
  const shift = (iso, days = 0, years = 0) => { const d = new Date(iso + 'T12:00:00'); d.setFullYear(d.getFullYear() + years); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10); };
  const CIIU = {
    '9007': { name: 'Actividades de espectáculos musicales en vivo', ret: false },
    '8299': { name: 'Otras actividades de servicio de apoyo a las empresas', ret: true }
  };
  /* Regla: si aparece la 9007 rige la 9007 (no aplica retención), aunque también aparezca la 8299.
     Si solo aparece la 8299 (con o sin otras), aplica retención. Sin ninguna de las dos, no se acepta. */
  const ruling = acts => acts.includes('9007') ? '9007' : acts.includes('8299') ? '8299' : null;
  const actsText = r => {
    const list = (r.acts || [r.ciiu]).filter(a => CIIU[a]);
    return list.length > 1 ? `Actividades ${list.join(' y ')} · rige la ${r.ciiu}` : `Actividad ${r.ciiu}`;
  };
  function rutMessage(acts) {
    const r = ruling(acts);
    if (!acts.length) return null;
    if (!r) return ['err', 'Para trabajar con OML tu RUT debe tener la actividad 9007 (recomendada) o la 8299. Actualízalo en la DIAN y vuelve a subirlo.'];
    if (r === '9007' && acts.includes('8299')) return ['ok', 'Tu RUT tiene las dos actividades. Rige la 9007, así que no se aplica retención en la fuente a tus pagos.'];
    if (r === '9007') return ['ok', 'Rige la actividad 9007: no se aplica retención en la fuente a tus pagos.'];
    return ['warn', 'Rige la actividad 8299: se aplica retención en la fuente a tus pagos. Si trabajas en espectáculos en vivo, te recomendamos agregar la 9007 en tu RUT.'];
  }
  function rutStatus(r) {
    if (!r || !r.date || !CIIU[r.ciiu]) return { cls: 'err', label: 'Actualizar', ok: false };
    const exp = shift(r.date, 0, 1), t = today();
    if (t > exp) return { cls: 'err', label: 'Vencido', exp, ok: false };
    if (shift(t, 30) > exp) return { cls: 'warn', label: 'Vence pronto', exp, ok: true };
    return { cls: 'ok', label: 'Vigente', exp, ok: true };
  }
  function checkRut(p) {
    const d = $(`#${p}-rut-date`), box = $(`#${p}-ciiu-f`);
    const acts = $$(`input[name="${p}-ciiu"]:checked`).map(c => c.value), rule = ruling(acts);
    let first = null;
    if (!d.value) { setErr(d, ''); first = d; }
    else if (d.value > today()) { setErr(d, 'La fecha no puede ser futura.'); first = d; }
    else if (shift(d.value, 0, 1) < today()) { setErr(d, 'Tu RUT tiene más de un año. Descarga uno actualizado desde la DIAN y vuelve a subirlo.'); first = d; }
    else setErr(d, null);
    box.classList.toggle('invalid', !acts.length);
    if (!rule) first = first || $('input', box);
    if (first) { first.focus(); say(acts.length && !rule ? 'Tu RUT debe tener la actividad 9007 o la 8299.' : 'Revisa los datos del RUT.'); return null; }
    return { date: d.value, ciiu: rule, acts: acts.filter(a => CIIU[a]) };
  }
  function bindRut(p) {
    const d = $(`#${p}-rut-date`), hint = $(`#${p}-rut-hint`), msg = $(`#${p}-ciiu-msg`);
    hint.dataset.base = hint.textContent;
    d.max = today(); d.min = shift(today(), 0, -1);
    d.addEventListener('change', () => {
      const okDate = d.value && d.value <= today() && shift(d.value, 0, 1) >= today();
      hint.textContent = okDate ? `Válido para OML hasta el ${fdate(shift(d.value, 0, 1))}.` : hint.dataset.base;
      hint.classList.toggle('ok', !!okDate);
    });
    $$(`input[name="${p}-ciiu"]`).forEach(r => r.addEventListener('change', () => {
      $(`#${p}-ciiu-f`).classList.remove('invalid');
      const text = rutMessage($$(`input[name="${p}-ciiu"]:checked`).map(c => c.value));
      msg.hidden = !text;
      if (text) { msg.className = 'ciiu-msg ' + text[0]; msg.textContent = text[1]; }
    }));
  }
  function resetRut(p) {
    const hint = $(`#${p}-rut-hint`); hint.textContent = hint.dataset.base; hint.classList.remove('ok');
    $(`#${p}-ciiu-msg`).hidden = true; $(`#${p}-ciiu-f`).classList.remove('invalid');
  }

  /* ---------- Vistas por hash (#ingresar, #panel…) ---------- */
  /* Recordatorio del cierre de radicación (del 1 al 25 a las 12:00 m.) */
  function renderCutInner(w, left) {
    const date = $('#cutDate'); if (date) date.textContent = `${longDate(w.close)} a las 12:00 m.`;
    const lf = $('#cutLeft'); if (lf) lf.textContent = `${left[0].toUpperCase() + left.slice(1)}.`;
  }
  function renderCut() {
    const w = windowState();
    const left = w.days >= 1 ? `faltan ${w.days} día${w.days === 1 ? '' : 's'}` : w.hours >= 1 ? `faltan ${w.hours} hora${w.hours === 1 ? '' : 's'}` : 'cierra en minutos';
    const when = w.open
      ? `Radicación abierta hasta el ${longDate(w.close)} a las 12:00 m. (${left}).`
      : `La radicación de este mes ya cerró. Vuelve a abrir el ${longDate(w.nextOpen)}.`;
    $$('[data-cut]').forEach(el => { el.textContent = when; });
    const date = $('#cutDate'); if (date) date.textContent = `${longDate(w.close)} a las 12:00 m.`;
    const lf = $('#cutLeft'); if (lf) lf.textContent = w.open ? `${left[0].toUpperCase() + left.slice(1)}.` : `Ya cerró: vuelve a abrir el ${longDate(w.nextOpen)}.`;
    const np = $('#cutPanel p');
    if (np) {
      np.dataset.open = np.dataset.open || np.innerHTML;
      if (w.open) np.innerHTML = np.dataset.open, renderCutInner(w, left);
      else np.innerHTML = `<b>La radicación de este mes cerró el ${longDate(w.close)} a las 12:00 m.</b> Vuelve a abrir el ${longDate(w.nextOpen)}. Lo que radiques desde ese día entra en el siguiente periodo.`;
    }
    $('#cutPanel')?.classList.toggle('urgent', !w.open || w.days < 3);
    const cta = $('#radCta');
    if (cta) { cta.classList.toggle('is-off', !w.open); cta.setAttribute('aria-disabled', String(!w.open)); }
  }

  function show() {
    renderCut();
    let v = location.hash.slice(1);
    if (v === 'preguntas') { setView('inicio'); setTimeout(() => $('#preguntas')?.scrollIntoView(), 30); return; }
    if (!VIEWS.includes(v)) v = 'inicio';
    if (PRIVATE.includes(v) && !current) { v = 'ingresar'; history.replaceState(null, '', '#ingresar'); }
    setView(v);
  }
  function setView(v) {
    $$('.pview').forEach(el => el.classList.toggle('on', el.dataset.view === v));
    window.scrollTo(0, 0);
    if (v === 'panel') renderPanel();
    if (v === 'radicar') {
      const w = windowState();
      $('#radClosed').hidden = w.open; $('#radFlow').hidden = !w.open; $('#radDone').hidden = true;
      if (w.open) resetRadicar();
      else $('#radReopen').textContent = longDate(w.nextOpen);
    }
    if (v === 'ingresar') resetLogin();
    if (v === 'registro') regW.reset();
  }
  window.addEventListener('hashchange', show);

  /* ---------- Validación ---------- */
  function setErr(el, msg) {
    const box = el.closest('.field'); if (!box) return;
    const err = $('.err', box);
    if (msg && err) { err.dataset.base = err.dataset.base || err.textContent; err.textContent = msg; }
    else if (err && err.dataset.base) err.textContent = err.dataset.base;
    box.classList.toggle('invalid', !!msg || msg === '');
  }
  function valid(scope) {
    let first = null;
    $$('[required]', scope).forEach(el => {
      if (el.closest('[hidden]') || el.disabled || el.type === 'checkbox') return;
      let msg = null;
      if (el.type === 'file') {
        const f = el.files[0];
        if (!f) msg = '';
        else if (f.size > MAX_MB * 1024 * 1024) msg = `El archivo pesa más de ${MAX_MB} MB. Sube uno más liviano.`;
      } else if (!el.value.trim()) msg = '';
      else if (el.type === 'email' && !/^\S+@\S+\.\S+$/.test(el.value.trim())) msg = 'Escribe un correo válido, por ejemplo nombre@correo.com.';
      else if (el.dataset.digits && digits(el.value).length < +el.dataset.digits) msg = el.dataset.digitsMsg || '';
      setErr(el, msg); if (msg !== null && !first) first = el;
    });
    if (first) { first.focus(); say('Revisa los campos marcados en rojo.'); return false; }
    const box = $$('input[type=checkbox][required]', scope).find(c => !c.checked && !c.closest('[hidden]'));
    if (box) { say('Marca la casilla de autorización para continuar.'); box.focus(); return false; }
    return true;
  }
  document.addEventListener('input', e => {
    const f = e.target.closest('.p-area .field.invalid');
    if (f && (e.target.value || '').trim()) setErr(e.target, null);
  });
  document.addEventListener('change', e => {
    if (e.target.type === 'file' && e.target.files.length) setErr(e.target, null);
  });

  /* ---------- Ingresar con cédula + código ---------- */
  let pending = null;
  function resetLogin() { $('[data-login="1"]').hidden = false; $('[data-login="2"]').hidden = true; $('#l-code').value = ''; pending = null; }
  $('#loginA').addEventListener('submit', e => {
    e.preventDefault();
    const inp = $('#l-doc'); inp.value = digits(inp.value);
    if (!valid(e.target)) return;
    const u = getUser(inp.value);
    if (!u) { setErr(inp, 'No encontramos un perfil con esta cédula. Si es tu primera vez, regístrate.'); inp.focus(); return; }
    pending = u;
    $('#mailTo').textContent = 'a ' + mask(u.email);
    $('[data-login="1"]').hidden = true; $('[data-login="2"]').hidden = false; $('#l-code').focus();
  });
  $('#loginB').addEventListener('submit', e => {
    e.preventDefault();
    const c = $('#l-code'); c.value = digits(c.value);
    if (c.value.length !== 6) { setErr(c, 'El código tiene 6 dígitos.'); c.focus(); return; }
    setSession(pending); location.hash = 'panel';
    say(`Bienvenido, ${pending.name.split(' ')[0]}.`);
  });
  $('#resend').addEventListener('click', () => say('Te enviamos un código nuevo.'));
  $('#logout').addEventListener('click', () => { setSession(null); say('Cerraste sesión.'); });

  /* ---------- Nombre y cédula: deben coincidir en cada documento ---------- */
  const DOC_LABEL = { 'r-f1': 'la cédula', 'r-f2': 'el RUT', 'r-f3': 'la certificación bancaria', 'u-f2': 'el RUT' };
  const reads = new Map();
  const store = (key, file, name) => window.omlFiles ? window.omlFiles.put(key, file, name) : Promise.resolve();
  const regWho = () => ({ name: $('#r-name').value.trim(), doc: digits($('#r-doc').value) });
  const profileWho = () => ({ name: current.name, doc: current.doc });
  function showV(id, cls, text) {
    const v = $('#v-' + id); if (!v) return; v.className = 'verify' + (cls ? ' ' + cls : ''); v.textContent = text || '';
    $('#' + id)?.closest('.file')?.classList.toggle('bad', cls === 'bad');
  }
  const lastCheck = {};
  function readOf(input) {
    const f = input.files[0]; if (!f) return null;
    const cached = reads.get(input.id);
    if (cached && cached.file === f) return cached.pr;
    const pr = window.omlDocs ? window.omlDocs.readAll(f).catch(() => null) : Promise.resolve(null);
    reads.set(input.id, { file: f, pr });
    return pr;
  }
  /* Resultado: ok (coincide), manual (foto o escaneo que no se pudo confirmar: OML lo revisa a mano)
     o bloqueado (documento digital con otro nombre u otra cédula) */
  async function judge(res, label, who) {
    const manual = extra => ({ ok: true, manual: true, msg: `No pudimos confirmar automáticamente ${extra} en ${label}: la foto o el escaneo no se leyó con claridad. Puedes continuar; OML lo revisará manualmente. Si prefieres, sube una imagen más nítida.` });
    if (!res || !window.omlDocs) return manual('el nombre y la cédula');
    let m = window.omlDocs.match(res.text, who.name, who.doc);
    if (res.digital && !(m.readable && m.nameOk && m.docOk)) {
      res = await window.omlDocs.readImagesToo(res).catch(() => res);
      m = window.omlDocs.match(res.text, who.name, who.doc);
    }
    if (m.readable && m.nameOk && m.docOk) return { ok: true, msg: 'Nombre y cédula coinciden con tu registro.' };
    const bad = [];
    if (!m.readable || !m.nameOk) bad.push(m.readable ? `el nombre (no encontramos "${m.missing.join(' ')}")` : 'el nombre');
    if (!m.readable || !m.docOk) bad.push(`la cédula ${Number(who.doc).toLocaleString('es-CO')}`);
    // Se bloquea si el documento tiene texto digital con números de identificación (se leyó con certeza)
    // o si el OCR leyó claramente otro nombre y otro número; si no, queda para revisión manual.
    const sure = res.digital || window.omlDocs.ids(res.native).length > 0;
    const otherPerson = m.readable && m.missing.length === m.total && !m.docOk && window.omlDocs.ids(res.text).length > 0;
    if (sure || otherPerson) return { ok: false, msg: `En ${label} no coincide ${bad.join(' ni ')}. El nombre y la cédula deben ser exactamente los mismos de tu registro.` };
    return manual(bad.join(' ni '));
  }
  async function verifyInput(input, who) {
    const label = DOC_LABEL[input.id] || 'el documento';
    if (!input.files[0]) return false;
    showV(input.id, 'wait', `Leyendo ${label}… puede tardar unos segundos.`);
    const r = await judge(await readOf(input), label, who);
    showV(input.id, r.manual ? 'manual' : r.ok ? 'ok' : 'bad', r.msg);
    lastCheck[input.id] = r.manual ? 'manual' : r.ok ? 'ok' : 'bad';
    return r;
  }
  async function verifyAll(ids, who) {
    const results = await Promise.all(ids.map(id => verifyInput($('#' + id), who)));
    const firstBad = results.findIndex(r => !r || !r.ok);
    if (firstBad >= 0) { $('#' + ids[firstBad]).closest('.field').scrollIntoView({ block: 'center' }); say('Revisa los documentos marcados: el nombre y la cédula deben coincidir con tu registro.'); return false; }
    return true;
  }
  ['r-f1', 'r-f2', 'r-f3'].forEach(id => $('#' + id).addEventListener('change', e => {
    if (e.target.files[0]) verifyInput(e.target, regWho()); else showV(id, '', '');
  }));
  $('#u-f2').addEventListener('change', e => { if (e.target.files[0] && current) verifyInput(e.target, profileWho()); else showV('u-f2', '', ''); });

  /* ---------- Asistentes por pasos ---------- */
  function wizard(form, onStep, onDone) {
    const steps = $$('.wstep', form), bars = $$('.progress li', form);
    const back = $('[data-back]', form), next = $('[data-next]', form);
    let i = 0;
    const paint = () => {
      steps.forEach((s, k) => s.classList.toggle('on', k === i));
      bars.forEach((b, k) => { b.classList.toggle('cur', k === i); b.classList.toggle('past', k < i); });
      back.hidden = i === 0;
      next.innerHTML = (i === steps.length - 1 ? (form.dataset.final || 'Finalizar') : 'Continuar') + ' <svg><use href="#i-arrow"/></svg>';
      onStep && onStep(i);
    };
    let busy = false;
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (busy || !valid(steps[i])) return;
      let res = onStep && onStep(i, 'leave');
      if (res && typeof res.then === 'function') {
        busy = true; next.disabled = true; const label = next.innerHTML; next.textContent = 'Verificando documentos…';
        try { res = await res; } finally { busy = false; next.disabled = false; next.innerHTML = label; }
      }
      if (res === false) return;
      if (i < steps.length - 1) { i++; paint(); form.closest('.p-card').scrollIntoView({ block: 'start' }); } else onDone();
    });
    back.addEventListener('click', () => { if (i > 0) { i--; paint(); } });
    return { reset() { i = 0; paint(); } };
  }
  function clearFiles(form) {
    $$('.file', form).forEach(f => { f.classList.remove('has-file'); const n = $('.file-name', f); if (n) n.textContent = n.dataset.empty; });
    $$('.field.invalid', form).forEach(f => f.classList.remove('invalid'));
  }

  /* ---------- Registro ---------- */
  const reg = $('#regForm'); reg.dataset.final = 'Crear mi perfil';
  let regRut = null;
  const regW = wizard(reg, (i, phase) => {
    if (phase === 'leave' && i === 2) {
      regRut = checkRut('r'); if (!regRut) return false;
      return verifyAll(['r-f1', 'r-f2', 'r-f3'], regWho()).then(ok => ok || false);
    }
    if (phase === 'leave' && i === 0) {
      const d = $('#r-doc'); d.value = digits(d.value);
      if (getUser(d.value)) { setErr(d, 'Ya existe un perfil con esta cédula. Usa la opción Ingresar.'); d.focus(); return false; }
    }
  }, () => {
    const d = today();
    const u = {
      name: $('#r-name').value.trim(), doc: digits($('#r-doc').value), phone: $('#r-phone').value.trim(),
      email: $('#r-email').value.trim(), city: $('#r-city').value.trim(),
      bank: $('#r-bank').value, accType: $('#r-type').value, acc: '•••' + digits($('#r-acc').value).slice(-4),
      docs: { cedula: { file: $('#r-f1').files[0].name, date: d, check: lastCheck['r-f1'] }, rut: { file: $('#r-f2').files[0].name, date: regRut.date, ciiu: regRut.ciiu, acts: regRut.acts, uploaded: d, check: lastCheck['r-f2'] }, banco: { file: $('#r-f3').files[0].name, date: d, check: lastCheck['r-f3'] } },
      claims: [], created: d
    };
    [['cedula', 'r-f1'], ['rut', 'r-f2'], ['banco', 'r-f3']].forEach(([k, id]) => { u.docs[k].key = `${u.doc}/${k}`; store(u.docs[k].key, $('#' + id).files[0]); });
    putUser(u); setSession(u);
    reg.reset(); clearFiles(reg); resetRut('r'); ['r-f1', 'r-f2', 'r-f3'].forEach(id => { showV(id, '', ''); reads.delete(id); });
    location.hash = 'panel';
    say('Tu perfil quedó creado. Ya puedes radicar tu primer cobro.');
  });

  /* ---------- Panel ---------- */
  /* Estados que ve el contratista (el panel administrativo usa las etapas internas) */
  const STATE = {
    radicado: ['info', 'En radicación'], verificado: ['warn', 'En revisión'], revision: ['warn', 'En revisión'],
    aprobado_op: ['brand', 'Aprobando el pago'], autorizado: ['brand', 'Pago aprobado'], aprobado: ['brand', 'Pago aprobado'],
    pagado: ['ok', 'Pagado'], devuelto: ['err', 'Devuelto']
  };
  /* Avance del cobro en 4 pasos, según la etapa interna del panel administrativo */
  const STEPS = ['Radicación', 'Revisión', 'Aprobación del pago', 'Pagado'];
  const STEP_TEXT = {
    radicado: [0, 'OML está revisando tus documentos (radicación).'],
    verificado: [1, 'Tus documentos están completos. Operaciones está revisando el servicio que prestaste.'],
    revision: [1, 'Operaciones está revisando el servicio que prestaste.'],
    aprobado_op: [2, 'Tu servicio fue aprobado. Están aprobando tu pago.'],
    autorizado: [3, 'Tu pago fue aprobado y está programado. Pronto verás la confirmación.'],
    aprobado: [3, 'Tu pago fue aprobado y está programado.'],
    pagado: [4, '']
  };
  const progressRow = c => {
    const [idx, text] = STEP_TEXT[c.state] || STEP_TEXT.radicado;
    const tr = document.createElement('tr'); tr.className = 'progress-row';
    tr.innerHTML = `<td colspan="6"><ol class="c-steps">${STEPS.map((n, k) => `<li class="${idx > k || c.state === 'pagado' ? 'done' : idx === k ? 'cur' : ''}"><span>${idx > k || c.state === 'pagado' ? '✓' : k + 1}</span>${n}</li>`).join('')}</ol>${text ? '<p></p>' : ''}</td>`;
    if (text) $('p', tr).textContent = c.type === 'reintegro' ? text.replace('el servicio que prestaste', 'tus gastos').replace('Tu servicio fue aprobado', 'Tus gastos fueron aprobados') : text;
    return tr;
  };
  function renderPanel() {
    if (!current) return;
    current = getUser(current.doc) || current;
    $('#uName').textContent = current.name.split(' ')[0];
    renderTopeCard();
    $('#uSub').textContent = `Cédula ${current.doc} · ${current.bank}, cuenta ${current.accType.toLowerCase()} ${current.acc}`;
    const body = $('#claims');
    body.innerHTML = '';
    if (!current.claims.length) body.innerHTML = '<tr><td colspan="6" class="empty">Todavía no tienes cobros radicados.</td></tr>';
    current.claims.forEach(c => {
      const tr = document.createElement('tr');
      tr.innerHTML = '<td class="rad"></td><td></td><td></td><td class="num"></td><td class="num"></td><td><span></span></td>';
      const t = $$('td', tr); const [cls, label] = STATE[c.state] || STATE.radicado;
      t[0].textContent = c.id; t[1].textContent = c.type === 'reintegro' ? 'Reintegro' : 'Servicio';
      t[2].textContent = c.event; t[3].textContent = fdate(c.date); t[4].textContent = money(c.value);
      const pill = $('span', t[5]); pill.className = 'pill ' + cls; pill.textContent = label;
      body.appendChild(tr);
      const last = (c.history || []).slice(-1)[0];
      if (c.state !== 'devuelto' && c.state !== 'pagado') body.appendChild(progressRow(c));
      if (c.state === 'devuelto') {
        const nr = document.createElement('tr'); nr.className = 'note-row';
        nr.innerHTML = `<td colspan="6">${last && last.note ? '<b>Observación de OML:</b> <span></span>' : 'OML te devolvió este cobro.'}
          <div class="fix"><button type="button" class="btn btn-cta btn-sm fix-open">Corregir y volver a enviar</button>
          <form class="fix-form" hidden novalidate>
            <div class="field"><label>Nueva cuenta de cobro <span class="opt">(si te pidieron cambiarla)</span></label><input type="file" class="fix-file" accept=".pdf,image/*"></div>
            <div class="field"><label>¿Qué corregiste? *</label><textarea class="fix-note" required placeholder="Ej.: subí la cuenta de cobro firmada."></textarea></div>
            <div class="fix-actions"><button type="button" class="btn btn-line btn-sm fix-cancel">Cancelar</button><button type="submit" class="btn btn-cta btn-sm">Enviar corrección</button></div>
          </form></div></td>`;
        if (last && last.note) $('span', nr).textContent = last.note;
        const fo = $('.fix-form', nr), ob = $('.fix-open', nr);
        ob.addEventListener('click', () => { if (!windowState().open) { say('La radicación de este mes cerró el 25 a las 12:00 m. Podrás enviar la corrección desde el día 1.'); return; } fo.hidden = false; ob.hidden = true; $('.fix-note', fo).focus(); });
        $('.fix-cancel', nr).addEventListener('click', () => { fo.hidden = true; ob.hidden = false; });
        fo.addEventListener('submit', e => {
          e.preventDefault();
          const note = $('.fix-note', fo).value.trim(), f = $('.fix-file', fo).files[0];
          if (!note) { $('.fix-note', fo).focus(); say('Cuéntale a OML qué corregiste.'); return; }
          const u = getUser(current.doc), cl = u.claims.find(x => x.id === c.id);
          if (f) { cl.fileKeys = cl.fileKeys || {}; cl.fileKeys.cuenta = `${u.doc}/${cl.id}/cuenta`; cl.files.cuenta = f.name; store(cl.fileKeys.cuenta, f); }
          cl.state = 'radicado'; cl.drive = null;
          (cl.history = cl.history || []).push({ stage: 'radicado', label: 'Corregido y reenviado por el contratista', by: u.name, date: new Date().toISOString(), note });
          putUser(u); say(`${cl.id}: corrección enviada. OML lo revisará de nuevo.`); renderPanel();
        });
        body.appendChild(nr);
      } else if (c.state === 'pagado' && c.payment) {
        const nr = document.createElement('tr'); nr.className = 'note-row ok';
        nr.innerHTML = '<td colspan="6"></td>';
        $('td', nr).textContent = `Pagado el ${fdate(c.payment.date)} por ${money(c.payment.value)}${c.payment.ref ? ' · referencia ' + c.payment.ref : ''}.`;
        body.appendChild(nr);
      }
    });
    const list = $('#docsList'); list.innerHTML = '';
    const ps = pilaStatus(current);
    if (ps) {
      const li = document.createElement('li');
      li.innerHTML = '<b>Planilla PILA</b><small></small><span class="pill"></span>';
      $('small', li).textContent = `${current.docs.pila.file} · ${ps.text}. Se pide de nuevo al llegar al tope en un periodo sin planilla vigente.`;
      const pill = $('.pill', li); pill.classList.add(ps.cls); pill.textContent = ps.label;
      setTimeout(() => list.appendChild(li));
    }
    [['cedula', 'Cédula'], ['rut', 'RUT'], ['banco', 'Certificación bancaria']].forEach(([key, label]) => {
      const doc = current.docs[key];
      if (key === 'rut') {
        const st = rutStatus(doc);
        const li = document.createElement('li');
        li.innerHTML = '<b>RUT</b><small></small><span class="pill"></span><button class="btn btn-line rut-btn" type="button">Actualizar RUT</button>';
        $('small', li).textContent = CIIU[doc.ciiu]
          ? `${actsText(doc)} · generado el ${fdate(doc.date)} · ${st.ok ? 'válido hasta' : 'venció el'} ${fdate(st.exp)}`
          : 'Falta la fecha de generación y la actividad económica.';
        const pill = $('.pill', li); pill.classList.add(st.cls); pill.textContent = st.label;
        $('button', li).addEventListener('click', () => { const f = $('#rutForm'); li.appendChild(f); f.hidden = false; $('#u-f2').focus(); });
        list.appendChild(li);
        return;
      }
      const li = document.createElement('li');
      li.innerHTML = `<b></b><small></small><span class="pill ok">Vigente</span>
        <label class="file inline-file"><svg><use href="#i-up"/></svg><span><span class="file-name" data-empty="Actualizar documento">Actualizar documento</span><small>PDF, JPG o PNG · máx. ${MAX_MB} MB</small></span><input type="file" accept=".pdf,image/*" aria-label="Actualizar ${label}"></label>`;
      $('b', li).textContent = label;
      $('small', li).textContent = `${doc.file} · cargado el ${fdate(doc.date)}`;
      $('input', li).addEventListener('change', async e => {
        const f = e.target.files[0]; if (!f) return;
        if (f.size > MAX_MB * 1024 * 1024) { say(`El archivo pesa más de ${MAX_MB} MB.`); e.target.value = ''; return; }
        say(`Leyendo ${label.toLowerCase()}…`);
        const res = await (window.omlDocs ? window.omlDocs.readAll(f).catch(() => null) : null);
        const r = await judge(res, key === 'cedula' ? 'la cédula' : 'la certificación bancaria', profileWho());
        if (!r.ok) { say(r.msg); e.target.value = ''; renderPanel(); return; }
        current.docs[key] = { file: f.name, date: today(), check: r.manual ? 'manual' : 'ok', key: `${current.doc}/${key}` }; store(current.docs[key].key, f); putUser(current); renderPanel();
        say(`${label} actualizada. ${r.msg}`);
      });
      list.appendChild(li);
    });
  }

  /* Actualizar RUT desde el panel */
  const rutForm = $('#rutForm');
  const closeRut = () => { rutForm.reset(); clearFiles(rutForm); resetRut('u'); showV('u-f2', '', ''); reads.delete('u-f2'); rutForm.hidden = true; rutForm.closest('.p-card').appendChild(rutForm); };
  $('#rutCancel').addEventListener('click', closeRut);
  rutForm.addEventListener('submit', async e => {
    e.preventDefault();
    if (!valid(rutForm)) return;
    const r = checkRut('u'); if (!r) return;
    const btn = $('button[type=submit]', rutForm); btn.disabled = true; btn.textContent = 'Verificando…';
    const v = await verifyInput($('#u-f2'), profileWho());
    btn.disabled = false; btn.textContent = 'Guardar RUT';
    if (!v || !v.ok) { say('El nombre y la cédula del RUT deben coincidir con tu registro.'); return; }
    current.docs.rut = { file: $('#u-f2').files[0].name, date: r.date, ciiu: r.ciiu, acts: r.acts, uploaded: today(), check: v.manual ? 'manual' : 'ok', key: `${current.doc}/rut` };
    store(current.docs.rut.key, $('#u-f2').files[0]);
    putUser(current); closeRut(); renderPanel();
    say('RUT actualizado.');
  });

  /* ---------- Ventana de radicación, tope mensual y planilla PILA ----------
     La radicación abre el día 1 de cada mes y cierra el 25 a las 12:00 m. Lo cobrado por
     prestación de servicio se suma por mes (según la fecha en que se radica). Al llegar al
     tope se pide la planilla PILA, que queda guardada y es válida hasta el cierre del mes. */
  const CORTE = 25;
  const CORTE_HORA = 12; // 12:00 m. del día 25
  const PILA_AVISO = 5; // días antes del vencimiento para avisar que está por caducar
  const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const iso = (y, m, d) => new Date(Date.UTC(y, m, d, 12)).toISOString().slice(0, 10);
  const periodEnd = day => { const d = new Date((day || today()) + 'T12:00:00Z'); return iso(d.getUTCFullYear(), d.getUTCMonth(), CORTE); };
  const periodStart = end => end.slice(0, 8) + '01';
  const shortDate = v => { const d = new Date(v + 'T12:00:00Z'); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
  const periodLabel = end => `${shortDate(periodStart(end))} – ${shortDate(end)} ${end.slice(0, 4)}`;
  const daysTo = v => Math.round((Date.parse(v + 'T12:00:00Z') - Date.parse(today() + 'T12:00:00Z')) / 864e5);
  const claimPeriod = c => periodEnd(c.date);
  /* ¿Está abierta la radicación ahora? (del 1 a las 00:00 al 25 a las 12:00 m.) */
  function windowState(now = new Date()) {
    const y = now.getFullYear(), m = now.getMonth();
    const close = new Date(y, m, CORTE, CORTE_HORA, 0, 0);
    const open = now < close;
    const nextOpen = new Date(y, m + 1, 1);
    const ms = close - now, hours = Math.floor(ms / 36e5), days = Math.floor(hours / 24);
    return { open, close, nextOpen, days, hours };
  }
  const longDate = d => d.toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });

  /* Planilla guardada en el perfil: vigente hasta el corte del periodo en que se subió */
  function pilaStatus(u) {
    const pl = u && u.docs && u.docs.pila; if (!pl) return null;
    const left = daysTo(pl.expires);
    if (left < 0) return { cls: 'err', label: 'Caducada', text: `Caducó el ${fdate(pl.expires)}`, left, ok: false };
    if (left === 0) return { cls: 'warn', label: 'Caduca hoy', text: `Caduca hoy, ${fdate(pl.expires)}`, left, ok: true };
    if (left <= PILA_AVISO) return { cls: 'warn', label: 'A punto de caducar', text: `Caduca en ${left} día${left === 1 ? '' : 's'} (${fdate(pl.expires)})`, left, ok: true };
    return { cls: 'ok', label: 'Vigente', text: `Caduca en ${left} días (${fdate(pl.expires)})`, left, ok: true };
  }
  const pilaCovers = (u, end) => { const pl = u.docs && u.docs.pila; return !!pl && pl.expires >= end && periodEnd(pl.date) <= end; };

  /* Estado del tope para el periodo del cobro, sumando el valor que se está radicando */
  function topeState(u, end, value) {
    const used = (u.claims || []).filter(c => c.type !== 'reintegro' && claimPeriod(c) === end).reduce((acc, c) => acc + (Number(c.value) || 0), 0);
    const total = used + (Number(value) || 0), covered = pilaCovers(u, end);
    const level = total >= TOPE ? 'full' : total >= TOPE * ALERTA ? 'near' : 'ok';
    return { end, before: used, total, level, needPila: total >= TOPE && !covered, pilaDone: covered };
  }
  function topeText(st, withValue) {
    const per = `el periodo ${periodLabel(st.end)}`, t = money(st.total), rest = money(Math.max(TOPE - st.total, 0));
    if (st.level === 'full' && st.pilaDone) return `Llevas ${t} cobrados en ${per}. Tu planilla PILA está vigente para este periodo, no tienes que volver a subirla.`;
    if (st.level === 'full') return `${withValue ? 'Con este cobro llegas' : 'Llegaste'} al tope de ${money(TOPE)} en ${per} (total ${t}). Debes subir tu planilla PILA para poder radicar.`;
    if (st.level === 'near') return `Estás llegando al tope: llevas ${t} de ${money(TOPE)} en ${per}. Te faltan ${rest}; cuando lo alcances tendrás que subir tu planilla PILA.`;
    return `${withValue ? 'Con este cobro llevas' : 'Llevas'} ${t} de ${money(TOPE)} en ${per}. No necesitas planilla PILA hasta llegar al tope.`;
  }
  function renderTopeCard() {
    const end = periodEnd(today()), st = topeState(current, end, 0), left = daysTo(end);
    $('#topeMonth').textContent = `Periodo ${periodLabel(end)} · corte ${left === 0 ? 'hoy' : `en ${left} día${left === 1 ? '' : 's'}`}`;
    $('#topeUsed').textContent = money(st.total);
    const fill = $('#topeFill'); fill.style.width = Math.min(100, st.total / TOPE * 100) + '%'; fill.className = st.level;
    const msg = $('#topeMsg'); msg.className = 'tope-msg ' + (st.level === 'full' && st.pilaDone ? 'ok' : st.level); msg.textContent = topeText(st, false);
  }
  /* Tipo de cobro: solo la prestación de servicio hace base para planilla */
  const claimType = () => ($('input[name="c-type"]:checked') || {}).value || null;
  const isReintegro = () => claimType() === 'reintegro';
  const concepts = () => $$('input[name="c-concept"]:checked').map(c => c.value);
  const art383 = () => ($('input[name="c-383"]:checked') || {}).value || null;
  function radTope() {
    if (!current) return null;
    const st = topeState(current, periodEnd($('#c-to').value || today()), isReintegro() ? 0 : digits($('#c-val').value));
    if (isReintegro()) st.needPila = false;
    return st;
  }
  function paintTope() {
    const st = radTope(), box = $('#topeAlert');
    const has = digits($('#c-val').value) && st;
    box.hidden = !has;
    if (has && isReintegro()) {
      box.className = 'full tope-alert ok';
      box.textContent = `Los reintegros de viáticos, alimentación y transporte no hacen base para planilla ni suman al tope. En prestación de servicio llevas ${money(st.total)} de ${money(TOPE)} en el periodo ${periodLabel(st.end)}.`;
    } else if (has) { box.className = 'full tope-alert ' + (st.pilaDone && st.level === 'full' ? 'ok' : st.level); box.textContent = topeText(st, true); }
  }
  /* El campo de la planilla solo aparece cuando se llega al tope y no hay planilla vigente */
  function paintPila() {
    const st = radTope(); if (!st) return;
    const field = $('#pilaField'), inp = $('#c-f2');
    field.hidden = !st.needPila; inp.required = st.needPila;
    if (st.needPila) {
      $('#pilaNote').className = 'tope-alert full';
      $('#pilaNote').textContent = topeText(st, true) + ` La planilla quedará guardada y será válida hasta el ${fdate(periodEnd(today()))}.`;
    } else { field.classList.remove('invalid'); inp.value = ''; }
  }
  ['input', 'change'].forEach(ev => { $('#c-val').addEventListener(ev, paintTope); $('#c-to').addEventListener(ev, paintTope); });
  $$('input[name="c-type"]').forEach(r => r.addEventListener('change', () => {
    $('#c-type-f').classList.remove('invalid');
    $('#c-concepts-f').hidden = !isReintegro();
    paintTope();
  }));
  $$('input[name="c-concept"]').forEach(c => c.addEventListener('change', () => $('#c-concepts-f').classList.remove('invalid')));
  $$('input[name="c-383"]').forEach(c => c.addEventListener('change', () => $('#c-383-f').classList.remove('invalid')));

  /* ---------- Radicar ---------- */
  const rad = $('#radForm'); rad.dataset.final = 'Enviar cobro';
  const draftIds = ['c-ev', 'c-from', 'c-to', 'c-val', 'c-role', 'c-obs'];
  const fileName = id => $('#' + id).files[0]?.name;

  $('#c-val').addEventListener('blur', e => { if (digits(e.target.value)) e.target.value = money(e.target.value); });
  $('#c-gen').addEventListener('change', e => {
    const inp = $('#c-f1'), field = $('#ccField');
    inp.required = !e.target.checked; inp.disabled = e.target.checked;
    field.style.opacity = e.target.checked ? .45 : 1; field.classList.remove('invalid');
  });
  draftIds.forEach(id => $('#' + id).addEventListener('input', () => save(K.draft, Object.fromEntries(draftIds.map(k => [k, $('#' + k).value])))));

  const radW = wizard(rad, (i, phase) => {
    if (phase === 'leave' && i === 1 && !rutStatus(current.docs.rut).ok) { say('Actualiza tu RUT en Mis documentos para poder radicar.'); return false; }
    if (phase === 'leave' && i === 0) {
      if (!claimType()) { $('#c-type-f').classList.add('invalid'); $('input[name="c-type"]').focus(); say('Elige si es prestación de servicio o reintegro de gastos.'); return false; }
      if (isReintegro() && !concepts().length) { $('#c-concepts-f').classList.add('invalid'); $('input[name="c-concept"]').focus(); say('Marca qué gastos vas a reintegrar.'); return false; }
      const from = $('#c-from').value, to = $('#c-to').value;
      if (to < from) { setErr($('#c-to'), 'La fecha final no puede ser anterior a la fecha de inicio.'); $('#c-to').focus(); return false; }
      if (to > today()) { setErr($('#c-to'), 'Solo puedes cobrar días que ya trabajaste.'); $('#c-to').focus(); return false; }
      if (!Number(digits($('#c-val').value))) { setErr($('#c-val'), 'Escribe un valor mayor a cero.'); $('#c-val').focus(); return false; }
    }
    if (!phase && i === 1) { paintPila(); $('#c-383-f').hidden = isReintegro(); }
    if (phase === 'leave' && i === 1 && !isReintegro() && !art383()) { $('#c-383-f').classList.add('invalid'); $('input[name="c-383"]').focus(); say('Indica si deseas aplicar el artículo 383 del Estatuto Tributario.'); return false; }
    if (phase || i !== 2) return;
    const rows = [
      ['Tipo de cobro', isReintegro() ? `Reintegro de gastos: ${concepts().join(', ').toLowerCase()}` : 'Prestación de servicio'],
      ['Evento', $('#c-ev').value],
      ['Fechas trabajadas', `${fdate($('#c-from').value)} – ${fdate($('#c-to').value)}`],
      ['Valor a cobrar', money($('#c-val').value)],
      ['Rol', $('#c-role').value || '—'],
      ['Cuenta de cobro', $('#c-gen').checked ? 'Se genera automáticamente en PDF' : fileName('c-f1')],
      ['Planilla PILA', isReintegro() ? 'No aplica: el reintegro no hace base para planilla' : fileName('c-f2') || (radTope().pilaDone ? 'Vigente (ya está en tu perfil)' : 'No requerida: aún no llegas al tope')],
      ['Servicio cobrado en el periodo', `${money(radTope().total)} de ${money(TOPE)} (${periodLabel(radTope().end)})`],
      ['Informe de actividades', fileName('c-f3') || 'No adjunto'],
      ['Documentos fijos', 'Cédula, RUT y certificación bancaria (ya cargados)'],
      ['Artículo 383 E.T.', art383() === 'si' ? 'Sí, aplicar la tabla de retención del artículo 383' : 'No aplicar'],
      ['Retención en la fuente', CIIU[current.docs.rut.ciiu].ret ? `Aplica (rige la actividad ${current.docs.rut.ciiu})` : `No aplica (rige la actividad ${current.docs.rut.ciiu})`]
    ];
    if (isReintegro()) ['Retención en la fuente', 'Artículo 383 E.T.'].forEach(k => rows.splice(rows.findIndex(r => r[0] === k), 1));
    $('#sum').innerHTML = rows.map(() => '<li><span></span><b></b></li>').join('');
    $$('#sum li').forEach((li, k) => { $('span', li).textContent = rows[k][0]; $('b', li).textContent = rows[k][1]; });
  }, () => {
    if (!windowState().open) { say('La radicación de este mes cerró el 25 a las 12:00 m. Vuelve a intentarlo el día 1.'); location.hash = 'radicar'; setView('radicar'); return; }
    const seq = load(K.seq, 0) + 1; save(K.seq, seq);
    const id = `OML-${new Date().getFullYear()}-${String(seq).padStart(4, '0')}`;
    current = getUser(current.doc);
    current.claims.unshift({
      id, event: $('#c-ev').value.split(' · ').slice(0, 2).join(' · '), date: today(), value: digits($('#c-val').value),
      from: $('#c-from').value, to: $('#c-to').value, state: 'radicado', pila: !!$('#c-f2').files[0],
      type: claimType(), concepts: isReintegro() ? concepts() : [], art383: isReintegro() ? null : art383() === 'si',
      role: $('#c-role').value.trim(), notes: $('#c-obs').value.trim(),
      files: { cuenta: $('#c-gen').checked ? 'cuenta-de-cobro-generada.pdf' : fileName('c-f1'), pila: fileName('c-f2') || null, informe: fileName('c-f3') || null },
      history: [{ stage: 'radicado', by: current.name, date: new Date().toISOString(), note: '' }]
    });
    const cl = current.claims[0], base = `${current.doc}/${id}`;
    cl.fileKeys = {};
    if ($('#c-gen').checked && window.omlFiles) {
      const tipo = isReintegro() ? `Reintegro de gastos (${concepts().join(', ').toLowerCase()})` : 'Prestación de servicio';
      const pdfBlob = window.omlFiles.pdf([
        ['CUENTA DE COBRO N.º ' + id, 16, true], ['Bogotá, ' + fdate(today())], '',
        ['OML PRODUCCIONES, BACKLINE Y RF S.A.S.', 12, true], 'NIT 901.806.493-6', '',
        ['DEBE A:', 12, true], `${current.name.toUpperCase()}`, `C.C. ${Number(current.doc).toLocaleString('es-CO')} · ${current.city}`, '',
        ['LA SUMA DE:', 12, true], money($('#c-val').value) + ' (pesos colombianos)', '',
        ['POR CONCEPTO DE:', 12, true], `${tipo} en ${$('#c-ev').value}`, `Fechas: ${fdate($('#c-from').value)} a ${fdate($('#c-to').value)}${$('#c-role').value ? ' · Rol: ' + $('#c-role').value : ''}`,
        isReintegro() ? 'No hace base para planilla.' : `Aplicar artículo 383 del Estatuto Tributario: ${art383() === 'si' ? 'Sí' : 'No'}`, '',
        ['PAGO A:', 12, true], `${current.bank}, cuenta ${String(current.accType).toLowerCase()} terminada en ${current.acc.replace(/\D/g, '')}`, '', '', '',
        '______________________________', current.name, `C.C. ${Number(current.doc).toLocaleString('es-CO')}`, '',
        ['Generada en el portal de pagos de OML.', 8]
      ]);
      cl.fileKeys.cuenta = base + '/cuenta'; store(cl.fileKeys.cuenta, pdfBlob, `cuenta-de-cobro-${id}.pdf`);
      cl.files.cuenta = `cuenta-de-cobro-${id}.pdf`;
    } else if ($('#c-f1').files[0]) { cl.fileKeys.cuenta = base + '/cuenta'; store(cl.fileKeys.cuenta, $('#c-f1').files[0]); }
    if ($('#c-f2').files[0]) { cl.fileKeys.pila = base + '/pila'; store(cl.fileKeys.pila, $('#c-f2').files[0]); }
    if ($('#c-f3').files[0]) { cl.fileKeys.informe = base + '/informe'; store(cl.fileKeys.informe, $('#c-f3').files[0]); }
    if ($('#c-f2').files[0]) current.docs.pila = { file: $('#c-f2').files[0].name, date: today(), expires: periodEnd(today()), key: cl.fileKeys.pila };
    putUser(current);
    try { localStorage.removeItem(K.draft); } catch (_) {}
    $('#radNum').textContent = id;
    $('#radMail').textContent = mask(current.email);
    $('#radFlow').hidden = true; $('#radDone').hidden = false; window.scrollTo(0, 0);
  });

  function resetRadicar() {
    $('#radFlow').hidden = false; $('#radDone').hidden = true; $('#radClosed').hidden = true;
    rad.reset(); clearFiles(rad);
    $('#c-f1').required = true; $('#c-f1').disabled = false; $('#ccField').style.opacity = 1;
    $('#topeAlert').hidden = true; $('#c-f2').required = false; $('#pilaField').hidden = true;
    $('#c-concepts-f').hidden = true; $('#c-type-f').classList.remove('invalid'); $('#c-concepts-f').classList.remove('invalid'); $('#c-383-f').classList.remove('invalid');
    $('#c-from').max = $('#c-to').max = today();
    const st = rutStatus(current && current.docs.rut), box = $('#fixedBox');
    box.classList.toggle('bad', !st.ok);
    $('span', box).innerHTML = st.ok
      ? '<b>Tus documentos fijos ya están cargados.</b> Cédula, RUT y certificación bancaria se adjuntan automáticamente a este cobro.'
      : '<b>Tu RUT está vencido o le falta información.</b> Actualízalo en <a href="#panel">Mis documentos</a> para poder radicar este cobro.';
    const d = load(K.draft, null);
    if (d && Object.values(d).some(Boolean)) { draftIds.forEach(k => { if (d[k]) $('#' + k).value = d[k]; }); say('Recuperamos el borrador que dejaste.'); }
    radW.reset();
  }

  bindRut('r'); bindRut('u');
  show();
})();
