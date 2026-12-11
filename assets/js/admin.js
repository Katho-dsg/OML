/* OML — Panel administrativo (versión de prueba sin servidor)
   Lee los perfiles y cobros que el portal de pagos guarda en este navegador (localStorage)
   y los mueve por cuatro etapas: radicación → aprobación operativa → autorización → pago.
   Para borrar todo: admin.html?reiniciar=1 */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const say = msg => window.omlSay && window.omlSay(msg);
  const K = { users: 'oml-portal-usuarios', admins: 'oml-admin-usuarios', session: 'oml-admin-sesion', drive: 'oml-admin-drive' };
  const AUTH_CODE = 'OML-2026';
  const TOPE = 1700000, CORTE = 25;
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (_) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  if (new URLSearchParams(location.search).get('reiniciar') === '1') {
    [K.admins, K.session, K.drive].forEach(k => { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (_) {} });
    history.replaceState(null, '', location.pathname);
    setTimeout(() => say('Se borraron las cuentas de administrador de este navegador.'), 300);
  }

  /* ---------- Formatos ---------- */
  const digits = v => String(v || '').replace(/\D/g, '');
  const money = v => '$ ' + (Number(digits(v)) || 0).toLocaleString('es-CO');
  const today = () => new Date().toISOString().slice(0, 10);
  const fdate = v => v ? new Date(v.slice(0, 10) + 'T12:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const fstamp = v => new Date(v).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const addYear = d => { const x = new Date(d + 'T12:00:00'); x.setFullYear(x.getFullYear() + 1); return x.toISOString().slice(0, 10); };
  const monthOf = d => (d || today()).slice(0, 7);
  async function hash(text) {
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (_) { let h = 0; for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) | 0; return 'x' + h; }
  }

  /* ---------- Perfiles y etapas ---------- */
  const ROLES = {
    radicacion: { n: 1, label: 'Radicación', stage: 'radicado', desc: 'Revisas los cobros recién enviados: documentos, retenciones y archivos en el Drive.' },
    operativo: { n: 2, label: 'Aprobación operativa', stage: 'verificado', desc: 'Apruebas el servicio prestado por los freelance: turnos y transportes.' },
    autorizacion: { n: 3, label: 'Autorización de pago', stage: 'aprobado_op', desc: 'Autorizas el pago si cumple la norma, teniendo en cuenta los pagos anteriores.' },
    pagos: { n: 4, label: 'Pagos', stage: 'autorizado', desc: 'Subes el soporte del pago y confirmas que quedó pagado.' },
    general: { n: 0, label: 'Administrador general', stage: null, desc: 'Ves y gestionas las cuatro etapas.' }
  };
  const STAGES = [
    { key: 'radicado', label: 'Por verificar', role: 'radicacion', cls: 'info' },
    { key: 'verificado', label: 'Por aprobar', role: 'operativo', cls: 'warn' },
    { key: 'aprobado_op', label: 'Por autorizar', role: 'autorizacion', cls: 'warn' },
    { key: 'autorizado', label: 'Por pagar', role: 'pagos', cls: 'brand' },
    { key: 'pagado', label: 'Pagados', role: null, cls: 'ok' },
    { key: 'devuelto', label: 'Devueltos', role: null, cls: 'err' }
  ];
  const stageOf = key => STAGES.find(s => s.key === (key === 'revision' ? 'verificado' : key === 'aprobado' ? 'autorizado' : key)) || STAGES[0];
  const NEXT = { radicado: 'verificado', verificado: 'aprobado_op', aprobado_op: 'autorizado', autorizado: 'pagado' };

  /* ---------- Datos de contratistas y cobros ---------- */
  const users = () => load(K.users, {});
  function allClaims() {
    const out = [];
    Object.values(users()).forEach(u => (u.claims || []).forEach(c => out.push({ u, c })));
    return out.sort((a, b) => (b.c.date || '').localeCompare(a.c.date || '') || b.c.id.localeCompare(a.c.id));
  }
  function updateClaim(doc, id, fn) {
    const all = users(); const u = all[doc]; if (!u) return null;
    const c = u.claims.find(x => x.id === id); if (!c) return null;
    fn(c, u); save(K.users, all); return { u, c };
  }

  /* ---------- Google Drive (vista previa sin conexión real) ---------- */
  const driveConf = () => load(K.drive, null);
  const DRIVE_ROOT = 'Mi unidad › OML › Cuentas de cobro';
  const drivePath = (u, c) => `${DRIVE_ROOT} › ${monthOf(c.date)} › ${u.doc} - ${u.name} › ${c.id}`;
  function driveState(c) {
    if (c.drive && c.drive.saved) return { cls: 'ok', label: 'Guardado' };
    if (!driveConf()) return { cls: 'info', label: 'Sin vincular' };
    return { cls: 'warn', label: 'Pendiente' };
  }
  function renderDriveCard() {
    const card = $('#aDrive'), conf = driveConf();
    card.hidden = !(tab === 'radicado' || tab === 'todos');
    $('#aDrivePill').className = 'pill ' + (conf ? 'ok' : 'err');
    $('#aDrivePill').textContent = conf ? 'Vinculado' : 'No vinculado';
    $('#aDriveText').textContent = conf
      ? `Conectado con ${conf.account}. Los cobros se guardan en "${DRIVE_ROOT}", en una carpeta por mes y por contratista.`
      : 'Vincula el Drive de OML para guardar automáticamente los documentos de cada cobro radicado.';
    const btn = $('#aDriveBtn');
    btn.className = 'btn btn-sm ' + (conf ? 'btn-line' : 'btn-cta');
    btn.textContent = conf ? 'Desvincular' : 'Vincular Google Drive';
  }

  /* ---------- Sesión de administrador ---------- */
  let admin = null;
  try { const m = sessionStorage.getItem(K.session); if (m) admin = load(K.admins, {})[m] || null; } catch (_) {}
  const setSession = a => { admin = a; try { a ? sessionStorage.setItem(K.session, a.email) : sessionStorage.removeItem(K.session); } catch (_) {} };

  function setErr(el, msg) {
    const box = el.closest('.field'); if (!box) return;
    box.classList.toggle('invalid', msg !== null);
    const err = $('.err', box); if (err && msg) { err.dataset.base = err.dataset.base || err.textContent; err.textContent = msg; } else if (err && err.dataset.base) err.textContent = err.dataset.base;
  }
  function required(form) {
    let first = null;
    $$('[required]', form).forEach(el => {
      const bad = !el.value.trim() || (el.type === 'email' && !/^\S+@\S+\.\S+$/.test(el.value.trim())) || (el.dataset.min && el.value.length < +el.dataset.min);
      setErr(el, bad ? '' : null); if (bad && !first) first = el;
    });
    if (first) { first.focus(); say('Revisa los campos marcados en rojo.'); }
    return !first;
  }
  document.addEventListener('input', e => { const f = e.target.closest('.field.invalid'); if (f && e.target.value) setErr(e.target, null); });

  function showTab(name) {
    $$('.tabs [data-tab]').forEach(x => { x.classList.toggle('on', x.dataset.tab === name); x.setAttribute('aria-selected', String(x.dataset.tab === name)); });
    $$('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== name; });
  }
  $$('.tabs [data-tab]').forEach(t => t.addEventListener('click', () => showTab(t.dataset.tab)));

  $('#aSignup').addEventListener('submit', async e => {
    e.preventDefault();
    if (!required(e.target)) return;
    const mail = $('#a-s-mail').value.trim().toLowerCase();
    if ($('#a-s-pass').value !== $('#a-s-pass2').value) { setErr($('#a-s-pass2'), 'Las contraseñas no coinciden.'); $('#a-s-pass2').focus(); return; }
    if ($('#a-s-code').value.trim().toUpperCase() !== AUTH_CODE) { setErr($('#a-s-code'), 'El código de autorización no es válido.'); $('#a-s-code').focus(); return; }
    const admins = load(K.admins, {});
    if (admins[mail]) { setErr($('#a-s-mail'), 'Ya existe una cuenta con este correo. Usa la opción Ingresar.'); return; }
    admins[mail] = { name: $('#a-s-name').value.trim(), email: mail, role: $('#a-s-role').value, hash: await hash(mail + '|' + $('#a-s-pass').value), created: today() };
    save(K.admins, admins); setSession(admins[mail]); e.target.reset();
    say(`Cuenta creada con el perfil ${ROLES[admins[mail].role].label}.`); show();
  });
  $('#aLogin').addEventListener('submit', async e => {
    e.preventDefault();
    if (!required(e.target)) return;
    const mail = $('#a-l-mail').value.trim().toLowerCase(), a = load(K.admins, {})[mail];
    if (!a || a.hash !== await hash(mail + '|' + $('#a-l-pass').value)) { setErr($('#a-l-pass'), 'El correo o la contraseña no son correctos.'); $('#a-l-pass').focus(); return; }
    setSession(a); e.target.reset(); show();
  });
  $('#aLogout').addEventListener('click', () => { setSession(null); tab = null; filter = null; closeDrawer(); showTab('login'); show(); say('Cerraste sesión.'); });

  /* ---------- Panel ---------- */
  let tab = null, filter = null, month = '';
  const monthSel = document.createElement('select');
  monthSel.id = 'aMonth'; monthSel.className = 'month-sel'; monthSel.hidden = true; monthSel.setAttribute('aria-label', 'Filtrar por mes de pago');
  $('#aSearch').before(monthSel);
  monthSel.addEventListener('change', () => { month = monthSel.value; render(); });
  function show() {
    $$('.aview').forEach(v => v.classList.toggle('on', v.dataset.aview === (admin ? 'panel' : 'acceso')));
    document.body.classList.toggle('admin-app', !!admin);
    window.scrollTo(0, 0);
    if (!admin) return;
    const r = ROLES[admin.role];
    $('#aName').textContent = admin.name;
    $('#aMail').textContent = admin.email;
    $('#aAvatar').textContent = admin.name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
    $('#aRoleLabel').textContent = r.n ? `Perfil ${r.n} · ${r.label}` : r.label;
    if (!tab) tab = r.stage || 'todos';
    render();
  }
  const ICON = {
    radicado: '<path d="M7 3h7l5 5v13H7z M14 3v5h5 M10 13h6 M10 17h4" />',
    verificado: '<path d="M8 7h8M8 12h8M8 17h5"/><rect x="4" y="3" width="16" height="18" rx="2"/>',
    aprobado_op: '<path d="M5 12.5l4.5 4.5L19 7.5"/><circle cx="12" cy="12" r="9.5"/>',
    autorizado: '<path d="M4 7h16v12H4z M4 11h16 M8 15h3"/>',
    devuelto: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    pagado: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
    todos: '<path d="M4 6h16M4 12h16M4 18h16"/>'
  };
  const icon = k => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;
  const canAct = stageKey => admin && (admin.role === 'general' || ROLES[admin.role].stage === stageKey);

  function render() {
    const list = allClaims();
    // Contadores por etapa
    $('#aPipeline').innerHTML = STAGES.map(s => {
      const n = list.filter(x => stageOf(x.c.state).key === s.key).length;
      return `<button type="button" class="pipe ${s.cls}${filter === s.key ? ' on' : ''}" data-filter="${s.key}"><b>${n}</b><span>${s.label}</span></button>`;
    }).join('');
    $$('#aPipeline .pipe').forEach(b => b.addEventListener('click', () => { tab = 'todos'; filter = filter === b.dataset.filter ? null : b.dataset.filter; render(); }));
    // Barra lateral: las cuatro etapas y todos los cobros
    const items = [...STAGES.slice(0, 4).map(s => ({ key: s.key, n: ROLES[s.role].n, label: ROLES[s.role].label, count: list.filter(x => stageOf(x.c.state).key === s.key).length, waiting: s.key === 'radicado' ? list.filter(x => x.c.state === 'devuelto').length : 0, mine: canAct(s.key) })),
      { key: 'devuelto', n: null, label: 'Devueltos al contratista', count: list.filter(x => x.c.state === 'devuelto').length, mine: true, back: true },
      ...(admin.role === 'general' ? [{ key: 'pagado', n: null, label: 'Historial de pagos', count: list.filter(x => x.c.state === 'pagado').length, mine: true, hist: true }] : []),
      { key: 'todos', n: null, label: 'Todos los cobros', count: list.length, mine: true }];
    $('#aSide').innerHTML = items.map(t => `<button type="button" class="side-item${tab === t.key ? ' on' : ''}${t.key === 'devuelto' ? ' sep' : ''}" data-stab="${t.key}" aria-current="${tab === t.key ? 'page' : 'false'}">
        ${icon(t.key)}<span class="si-text">${t.n ? `<small>Etapa ${t.n}</small>` : t.back ? '<small>Esperan corrección</small>' : t.hist ? '<small>Cuentas pagadas</small>' : '<small>Vista general</small>'}${esc(t.label)}${t.waiting ? `<small class="si-wait">+ ${t.waiting} devuelto${t.waiting === 1 ? '' : 's'} esperando corrección</small>` : ''}</span>
        <em class="${t.count && t.key !== 'todos' && t.mine && !t.back && !t.hist ? 'hot' : ''}">${t.count}</em>${t.mine ? '' : '<i class="lock" title="Solo lectura">Solo lectura</i>'}</button>`).join('');
    $$('#aSide [data-stab]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.stab; filter = null; $('#aSearch').value = ''; month = ''; render(); window.scrollTo(0, 0); }));
    $('#aPipeline').hidden = tab !== 'todos';
    // Lista
    const q = $('#aSearch').value.trim().toLowerCase();
    let rows = list;
    // Radicación también ve los devueltos: siguen siendo suyos mientras el contratista corrige
    if (tab === 'radicado') rows = rows.filter(x => x.c.state === 'radicado' || x.c.state === 'devuelto').sort((a, b) => (a.c.state === 'devuelto') - (b.c.state === 'devuelto'));
    else if (tab !== 'todos') rows = rows.filter(x => stageOf(x.c.state).key === tab);
    const hist = tab === 'pagado';
    const payDate = c => (c.payment && c.payment.date) || (c.history || []).filter(h => h.stage === 'pagado').map(h => h.date.slice(0, 10)).pop() || c.date || '';
    if (hist) {
      const months = [...new Set(rows.map(x => payDate(x.c).slice(0, 7)).filter(Boolean))].sort().reverse();
      if (month && !months.includes(month)) month = '';
      monthSel.innerHTML = '<option value="">Todos los meses</option>' + months.map(m => `<option value="${m}"${m === month ? ' selected' : ''}>${new Date(m + '-15').toLocaleDateString('es-CO', { month: 'long', year: 'numeric' })}</option>`).join('');
      if (month) rows = rows.filter(x => payDate(x.c).startsWith(month));
      rows = rows.slice().sort((a, b) => payDate(b.c).localeCompare(payDate(a.c)));
    }
    monthSel.hidden = !hist;
    if (tab === 'todos' && filter) rows = rows.filter(x => stageOf(x.c.state).key === filter);
    if (q) rows = rows.filter(x => [x.c.id, x.u.name, x.u.doc, x.c.event].join(' ').toLowerCase().includes(q));
    const st = STAGES.find(s => s.key === tab);
    const back = tab === 'devuelto';
    $('#aStep').textContent = tab === 'todos' ? 'Vista general' : back ? 'Seguimiento' : hist ? 'Administrador general' : `Etapa ${ROLES[st.role].n} de 4`;
    $('#aListTitle').textContent = tab === 'todos' ? (filter ? `Todos los cobros · ${stageOf(filter).label}` : 'Todos los cobros') : back ? 'Devueltos al contratista' : hist ? 'Historial de pagos' : ROLES[st.role].label;
    $('#aListDesc').textContent = tab === 'todos' ? 'La etapa en que está cada cobro. Toca un contador para filtrar.' : hist ? 'Todas las cuentas de cobro que ya se pagaron, de la más reciente a la más antigua. Filtra por mes o busca por contratista, cédula o radicado.' : back ? 'Cobros que esperan una corrección del contratista. Cuando lo corrige desde su portal, vuelve a la etapa 1. Radicación también puede retomarlo.' : `${ROLES[st.role].desc} Abre un cobro para revisarlo.`;
    $('#aReadOnly').hidden = tab === 'todos' || back || hist || canAct(tab);
    renderDriveCard();
    const nBack = tab === 'radicado' ? rows.filter(x => x.c.state === 'devuelto').length : 0, nRad = rows.length - nBack;
    const paidTotal = rows.reduce((t, x) => t + Number((x.c.payment && x.c.payment.value) || x.c.value || 0), 0);
    $('#aCount').textContent = hist
      ? `${rows.length} cuenta${rows.length === 1 ? '' : 's'} de cobro pagada${rows.length === 1 ? '' : 's'} · ${money(paidTotal)} en total`
      : tab === 'radicado' && nBack
      ? `${nRad} por verificar · ${nBack} devuelto${nBack === 1 ? '' : 's'} esperando corrección del contratista${q ? ' (búsqueda)' : ''}`
      : `${rows.length} cobro${rows.length === 1 ? '' : 's'}${q ? ' que coinciden con la búsqueda' : ''}`;
    $('#aRows').innerHTML = rows.length ? rows.map(({ u, c }) => {
      const s = stageOf(c.state);
      return `<tr><td class="rad">${esc(c.id)}</td><td><b>${esc(u.name)}</b><small class="sub-cell">C.C. ${esc(Number(u.doc).toLocaleString('es-CO'))}</small></td>
        <td>${c.type === 'reintegro' ? 'Reintegro' : 'Servicio'}</td><td>${esc(c.event)}</td><td class="num">${fdate(c.date)}</td><td class="num">${money(hist && c.payment ? c.payment.value : c.value)}</td>
        <td><span class="pill ${s.cls}">${esc(s.key === 'devuelto' ? 'Devuelto · espera corrección' : s.key === 'pagado' ? `Pagado el ${fdate(payDate(c))}` : s.label)}</span>${hist && c.payment && c.payment.ref ? `<small class="sub-cell">Ref. ${esc(c.payment.ref)}</small>` : ''}</td>
        <td><span class="pill ${driveState(c).cls}">${driveState(c).label}</span></td>
        <td><button type="button" class="btn ${canAct(s.key) && s.key !== 'devuelto' ? 'btn-cta' : 'btn-line'} btn-sm" data-open="${esc(u.doc)}|${esc(c.id)}">${canAct(s.key) && s.key !== 'devuelto' ? 'Revisar' : 'Ver'}</button></td></tr>`;
    }).join('') : `<tr><td colspan="9" class="empty">${list.length ? (tab === 'devuelto' ? 'No hay cobros devueltos.' : hist ? 'Todavía no hay cuentas de cobro pagadas.' : 'No hay cobros en esta etapa.') : 'Todavía no hay cobros. Los contratistas los radican desde el portal de pagos, o puedes cargar cobros de ejemplo.'}</td></tr>`;
    $$('#aRows [data-open]').forEach(b => b.addEventListener('click', () => { const [d, id] = b.dataset.open.split('|'); openDrawer(d, id); }));
  }
  $('#aSearch').addEventListener('input', render);
  $('#aDriveBtn').addEventListener('click', () => {
    if (driveConf()) { try { localStorage.removeItem(K.drive); } catch (_) {} say('Google Drive desvinculado.'); }
    else { save(K.drive, { account: 'drive@omlproducciones.co (ejemplo)', linkedBy: admin.name, date: new Date().toISOString() }); say('Google Drive vinculado (vista previa).'); }
    render();
  });

  /* ---------- Detalle de un cobro ---------- */
  const drawer = $('#aDrawer');
  function closeDrawer() { drawer.hidden = true; document.body.style.overflow = ''; }
  $$('[data-close]', drawer).forEach(b => b.addEventListener('click', closeDrawer));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !drawer.hidden) closeDrawer(); });

  function checks(u, c) {
    const out = [];
    const rut = u.docs && u.docs.rut, rutOk = rut && rut.date && addYear(rut.date) >= today() && ['9007', '8299'].includes(rut.ciiu);
    out.push([rutOk, rutOk ? `RUT vigente hasta el ${fdate(addYear(rut.date))}, rige la actividad ${rut.ciiu}.` : 'El RUT está vencido o no tiene la actividad 9007 u 8299.']);
    const month = monthOf(c.date);
    const servMonth = (u.claims || []).filter(x => x.type !== 'reintegro' && x.state !== 'devuelto' && monthOf(x.date) === month);
    const total = servMonth.reduce((a, x) => a + Number(x.value || 0), 0);
    if (c.type === 'reintegro') out.push([true, 'Reintegro de gastos: no hace base para planilla ni suma al tope.']);
    else if (total >= TOPE) {
      const pila = (c.files && c.files.pila) || (u.docs && u.docs.pila && u.docs.pila.expires >= month + '-' + CORTE);
      out.push([!!pila, pila ? `El contratista llegó al tope (${money(total)} de ${money(TOPE)} este mes) y tiene planilla PILA vigente.` : `Llegó al tope (${money(total)} de ${money(TOPE)}) y no tiene planilla PILA vigente.`]);
    } else out.push([true, `Lleva ${money(total)} de ${money(TOPE)} en prestación de servicio este mes: no requiere planilla.`]);
    const dup = (u.claims || []).find(x => x.id !== c.id && x.state !== 'devuelto' && x.event === c.event && x.from === c.from && x.to === c.to && x.type === c.type);
    out.push([!dup, dup ? `Posible cobro duplicado: ${dup.id} tiene el mismo evento y las mismas fechas.` : 'No hay otro cobro con el mismo evento y fechas.']);
    if (c.op && Number(c.op.value) !== Number(c.value)) out.push([true, `Operaciones aprobó ${money(c.op.value)} de ${money(c.value)} solicitados.`]);
    return out;
  }

  const manualTag = d => d && d.check === 'manual' ? ' · ⚠ revisar a mano' : '';
  function openDrawer(doc, id) {
    const u = users()[doc]; const c = u && u.claims.find(x => x.id === id); if (!c) return;
    const s = stageOf(c.state), act = canAct(s.key);
    const rut = (u.docs && u.docs.rut) || {};
    const ret = c.type === 'reintegro' ? 'No aplica: es un reintegro de gastos' : rut.ciiu === '8299' ? 'Aplica (rige la actividad 8299)' : 'No aplica (rige la actividad 9007)';
    const drive = drivePath(u, c), ds = driveState(c), conf = driveConf();
    const files = c.files || {};
    $('#dStage').textContent = `${c.id} · ${s.label}`;
    const idx = { radicado: 0, verificado: 1, revision: 1, aprobado_op: 2, autorizado: 3, aprobado: 3, pagado: 4 }[c.state];
    const stepNames = ['Radicación', 'Aprobación operativa', 'Autorización de pago', 'Pagos'];
    const stepper = `<ol class="d-steps${c.state === 'devuelto' ? ' back' : ''}">${stepNames.map((n, k) => `<li class="${idx > k ? 'past' : idx === k ? 'cur' : ''}"><span>${idx > k ? '✓' : k + 1}</span>${n}</li>`).join('')}</ol>`;
    $('#dTitle').textContent = u.name;
    const info = [
      ['Cédula', Number(u.doc).toLocaleString('es-CO')], ['Contacto', `${u.phone} · ${u.email}`], ['Cuenta', `${u.bank}, ${String(u.accType || '').toLowerCase()} ${u.acc}`],
      ['Tipo de cobro', c.type === 'reintegro' ? `Reintegro: ${(c.concepts || []).join(', ').toLowerCase()}` : 'Prestación de servicio'],
      ['Evento', c.event], ['Fechas trabajadas', `${fdate(c.from)} – ${fdate(c.to)}`], ['Valor solicitado', money(c.value)], ['Rol', c.role || '—'],
      ['Retención en la fuente', ret], ['Artículo 383 E.T.', c.type === 'reintegro' ? 'No aplica' : c.art383 ? 'Sí, aplicar' : 'No aplicar'],
      ['Observaciones del contratista', c.notes || '—']
    ];
    const docs = [
      ['Cédula', u.docs?.cedula?.file && u.docs.cedula.file + manualTag(u.docs.cedula), u.docs?.cedula?.key || `${u.doc}/cedula`],
      ['RUT', rut.file ? `${rut.file} · actividad ${rut.ciiu} · vence ${fdate(addYear(rut.date))}${manualTag(rut)}` : null, rut.key || `${u.doc}/rut`],
      ['Certificación bancaria', u.docs?.banco?.file && u.docs.banco.file + manualTag(u.docs.banco), u.docs?.banco?.key || `${u.doc}/banco`],
      ['Cuenta de cobro', files.cuenta, c.fileKeys?.cuenta || `${u.doc}/${c.id}/cuenta`],
      ['Planilla PILA', files.pila || (u.docs?.pila ? `${u.docs.pila.file} (vigente hasta ${fdate(u.docs.pila.expires)})` : null), c.fileKeys?.pila || u.docs?.pila?.key || `${u.doc}/${c.id}/pila`],
      ['Informe de actividades', files.informe, c.fileKeys?.informe || `${u.doc}/${c.id}/informe`]
    ];
    if (c.payment) docs.push(['Soporte del pago', c.payment.file, c.payment.key]);
    const hist = (c.history || []).map(h => `<li><b>${esc(h.stage === 'radicado' && (!h.label || h.label === 'Radicado') ? 'Radicado por el contratista' : h.label || stageOf(h.stage).label)}</b><span>${esc(h.by)} · ${fstamp(h.date)}</span>${h.note ? `<em>${esc(h.note)}</em>` : ''}</li>`).join('');
    let html = stepper + (c.state === 'devuelto' ? '<p class="d-warn">Este cobro fue devuelto al contratista y espera su corrección.</p>' : '') + `<dl class="info-grid">${info.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <h3 class="d-h">Documentos</h3>
      <ul class="d-docs">${docs.map(([k, v, key]) => `<li><span>${esc(k)}</span><b>${v ? esc(v) : '<i>No adjunto</i>'}</b>${v && key ? `<span class="doc-btns" data-key="${esc(key)}"><button type="button" class="doc-btn" data-view="${esc(key)}">Ver</button><button type="button" class="doc-btn" data-dl="${esc(key)}">Descargar</button></span>` : ''}</li>`).join('')}</ul>
      <div class="drive-box ${ds.cls}">
        <div class="drive-box-head"><b>Google Drive</b><span class="pill ${ds.cls}">${ds.label}</span></div>
        <p class="drive-path">${esc(drive)}</p>
        ${c.drive && c.drive.saved
          ? `<p class="muted">Guardado el ${fstamp(c.drive.date)} por ${esc(c.drive.by)}: ${esc(c.drive.files.join(', '))}.</p>`
          : conf
            ? `<p class="muted">Los documentos aún no están en el Drive.</p>${act && s.key === 'radicado' ? '<button class="btn btn-cta btn-sm" type="button" id="dDriveSave">Guardar en Drive</button>' : ''}`
            : '<p class="muted">El Drive de OML no está vinculado. Vincúlalo desde la sección Radicación para guardar los documentos.</p>'}
      </div>`;

    if (act && s.key === 'radicado') html += `
      <form class="d-form" novalidate data-act="verificado">
        <h3 class="d-h">1. Radicación: verificar</h3>
        <label class="check"><input type="checkbox" required> Los documentos están completos y legibles.</label>
        ${['cedula', 'rut', 'banco'].some(k => u.docs?.[k]?.check === 'manual') ? '<p class="check-auto warn">⚠ Uno o más documentos no se pudieron leer automáticamente: compara el nombre y la cédula a mano antes de marcar.</p>' : ''}
        <label class="check"><input type="checkbox" required> El nombre y la cédula coinciden en todos los documentos.</label>
        <label class="check"><input type="checkbox" required> La retención está revisada: ${esc(ret.toLowerCase())}.</label>
        <p class="check-auto ${ds.cls}">${ds.cls === 'ok' ? '✓ Los documentos están guardados en el Drive.' : '✗ Falta guardar los documentos en el Drive (botón "Guardar en Drive" arriba).'}</p>
        ${actions('✓ Aprobar radicación · pasa a Aprobación operativa')}
      </form>`;
    if (act && s.key === 'verificado') html += `
      <form class="d-form" novalidate data-act="aprobado_op">
        <h3 class="d-h">2. Aprobación operativa</h3>
        ${c.type === 'reintegro'
          ? `<p class="muted">Confirma los gastos de ${esc((c.concepts || []).join(', ').toLowerCase())} del evento.</p>
             <label class="check"><input type="checkbox" required> Los transportes y gastos corresponden al evento y están soportados.</label>`
          : `<div class="field"><label for="d-turnos">Turnos trabajados *</label><input id="d-turnos" type="number" min="1" step="1" required></div>
             <label class="check"><input type="checkbox" required> El servicio se prestó según lo programado (${esc(c.event)}, ${fdate(c.from)} – ${fdate(c.to)}).</label>
             <label class="check"><input type="checkbox" id="d-trans"> Incluye transporte aprobado por operaciones.</label>`}
        <div class="field"><label for="d-val">Valor aprobado *</label><input id="d-val" inputmode="numeric" required value="${esc(money(c.value))}"></div>
        ${actions('✓ Aprobar servicio · pasa a Autorización de pago')}
      </form>`;
    if (act && s.key === 'aprobado_op') {
      const ck = checks(u, c), ok = ck.every(x => x[0]);
      const prev = (u.claims || []).filter(x => x.id !== c.id);
      html += `
      <form class="d-form" novalidate data-act="autorizado" data-blocked="${ok ? '' : '1'}">
        <h3 class="d-h">3. Autorización de pago</h3>
        <ul class="d-checks">${ck.map(([g, t]) => `<li class="${g ? 'ok' : 'bad'}">${g ? '✓' : '✗'} ${esc(t)}</li>`).join('')}</ul>
        ${c.op ? `<p class="muted">Operaciones: ${c.op.turnos ? c.op.turnos + ' turno(s), ' : ''}${c.op.transporte ? 'con transporte, ' : ''}valor aprobado ${money(c.op.value)}.</p>` : ''}
        <h4 class="d-h4">Pagos anteriores del contratista</h4>
        ${prev.length ? `<table class="tbl mini"><tbody>${prev.map(x => `<tr><td class="rad">${esc(x.id)}</td><td>${x.type === 'reintegro' ? 'Reintegro' : 'Servicio'}</td><td class="num">${fdate(x.date)}</td><td class="num">${money(x.value)}</td><td><span class="pill ${stageOf(x.state).cls}">${esc(stageOf(x.state).label)}</span></td></tr>`).join('')}</tbody></table>` : '<p class="muted">Es su primer cobro.</p>'}
        ${ok ? '' : '<p class="d-warn">No se puede autorizar: hay validaciones sin cumplir. Devuelve el cobro con una observación.</p>'}
        ${actions('✓ Autorizar pago · pasa a Pagos', !ok)}
      </form>`;
    }
    if (act && s.key === 'autorizado') html += `
      <form class="d-form" novalidate data-act="pagado">
        <h3 class="d-h">4. Pago</h3>
        <p class="muted">Valor autorizado: <b>${money(c.op ? c.op.value : c.value)}</b> a ${esc(u.bank)}, cuenta ${esc(String(u.accType || '').toLowerCase())} ${esc(u.acc)}.</p>
        <div class="grid2">
          <div class="field"><label for="d-pdate">Fecha del pago *</label><input id="d-pdate" type="date" max="${today()}" value="${today()}" required></div>
          <div class="field"><label for="d-pval">Valor pagado *</label><input id="d-pval" inputmode="numeric" required value="${esc(money(c.op ? c.op.value : c.value))}"></div>
          <div class="field full"><label for="d-pref">Número de transacción o referencia *</label><input id="d-pref" required></div>
          <div class="field full"><label for="d-pfile">Soporte del pago *</label><input id="d-pfile" type="file" accept=".pdf,image/*" required></div>
        </div>
        ${actions('✓ Confirmar pago · queda Pagado')}
      </form>`;
    if (s.key === 'devuelto' && canAct('radicado')) html += `
      <form class="d-form" novalidate data-act="retomar">
        <h3 class="d-h">¿Lo devolviste por error?</h3>
        <p class="muted">El contratista puede corregirlo desde su portal y vuelve solo a la etapa 1. Si lo devolviste por error, retómalo aquí.</p>
        <div class="field full"><label>Nota <span class="opt">(opcional)</span></label><textarea class="d-note" placeholder="Por qué se retoma."></textarea></div>
        <div class="d-actions"><button class="btn btn-line" type="submit" data-kind="retomar">↺ Retomar en etapa 1 · Radicación</button></div>
      </form>`;
    if (!act && s.key !== 'pagado' && s.key !== 'devuelto') html += `<p class="d-ro">Este cobro está en la etapa <b>${esc(s.label.toLowerCase())}</b>. Lo gestiona el perfil ${esc(ROLES[s.role].n + '. ' + ROLES[s.role].label)}.</p>`;
    if (c.payment) html += `<p class="d-paid">Pagado el ${fdate(c.payment.date)} por ${money(c.payment.value)} · referencia ${esc(c.payment.ref)} · soporte ${esc(c.payment.file)}.</p>`;
    html += `<h3 class="d-h">Historial</h3><ol class="timeline">${hist}</ol>`;
    $('#dBody').innerHTML = html;

    // La cuenta de cobro automática se puede volver a generar con los datos del cobro
    const cuentaKey = c.fileKeys?.cuenta || `${u.doc}/${c.id}/cuenta`;
    const regenCuenta = async () => {
      if (!window.omlFiles || !/generada|^cuenta-de-cobro-/.test(files.cuenta || '')) return false;
      const tipo = c.type === 'reintegro' ? `Reintegro de gastos (${(c.concepts || []).join(', ').toLowerCase()})` : 'Prestación de servicio';
      const cc = `C.C. ${Number(u.doc).toLocaleString('es-CO')}`;
      const blob = window.omlFiles.pdf([
        ['CUENTA DE COBRO N.º ' + c.id, 16, true], 'Bogotá, ' + fdate(c.date), '',
        ['OML PRODUCCIONES, BACKLINE Y RF S.A.S.', 12, true], 'NIT 901.806.493-6', '',
        ['DEBE A:', 12, true], String(u.name).toUpperCase(), `${cc} · ${u.city || ''}`, '',
        ['LA SUMA DE:', 12, true], money(c.value) + ' (pesos colombianos)', '',
        ['POR CONCEPTO DE:', 12, true], `${tipo} en ${c.event}`, `Fechas: ${fdate(c.from)} a ${fdate(c.to)}${c.role ? ' · Rol: ' + c.role : ''}`,
        c.type === 'reintegro' ? 'No hace base para planilla.' : `Aplicar artículo 383 del Estatuto Tributario: ${c.art383 ? 'Sí' : 'No'}`, '',
        ['PAGO A:', 12, true], `${u.bank}, cuenta ${String(u.accType || '').toLowerCase()} terminada en ${String(u.acc || '').replace(/\D/g, '').slice(-4)}`, '', '', '',
        '______________________________', u.name, cc, '',
        ['Generada en el portal de pagos de OML.', 8]
      ]);
      await window.omlFiles.put(cuentaKey, blob, `cuenta-de-cobro-${c.id}.pdf`);
      return true;
    };
    const available = async key => !!(window.omlFiles && await window.omlFiles.get(key)) || (key === cuentaKey && await regenCuenta());
    $$('.doc-btns', $('#dBody')).forEach(async box => {
      if (await available(box.dataset.key)) return;
      box.outerHTML = '<span class="doc-miss" title="Se subió antes de que el portal guardara copias, o desde otro navegador">Sin copia · pídele que lo vuelva a subir</span>';
    });
    $$('[data-view],[data-dl]', $('#dBody')).forEach(b => b.addEventListener('click', async () => {
      const ok = window.omlFiles && await (b.dataset.view ? window.omlFiles.open(b.dataset.view) : window.omlFiles.download(b.dataset.dl));
      if (!ok) say('Este archivo no está disponible en este navegador: se subió desde otro equipo o se borraron los datos de prueba.');
    }));
    $('#dDriveSave')?.addEventListener('click', () => {
      const names = [u.docs?.cedula?.file, u.docs?.rut?.file, u.docs?.banco?.file, files.cuenta, files.pila, files.informe].filter(Boolean);
      updateClaim(u.doc, c.id, x => { x.drive = { saved: true, date: new Date().toISOString(), by: admin.name, path: drive, files: names }; });
      say(`${c.id}: ${names.length} documentos guardados en el Drive.`); render(); openDrawer(u.doc, c.id);
    });
    const retake = $('#dBody .d-form[data-act="retomar"]');
    if (retake) retake.addEventListener('submit', e => { e.preventDefault(); move(u.doc, c.id, 'radicado', $('.d-note', retake).value.trim(), 'Retomado en radicación'); });
    const form = $('#dBody .d-form:not([data-act="retomar"])');
    const si = STAGES.findIndex(x => x.key === s.key), prevStage = si > 0 && si < 4 ? STAGES[si - 1] : null;
    if (form && prevStage) {
      const b = document.createElement('button');
      b.className = 'btn btn-line'; b.type = 'submit'; b.dataset.kind = 'prev';
      b.textContent = `← Devolver a etapa ${ROLES[prevStage.role].n} · ${ROLES[prevStage.role].label}`;
      $('.d-actions', form).prepend(b);
      $('.d-note', form).placeholder = 'Qué debe corregir el contratista, o qué debe revisar de nuevo la etapa anterior.';
      $('.d-note', form).previousElementSibling.innerHTML = 'Observación <span class="opt">(obligatoria si devuelves el cobro)</span>';
    }
    if (form) {
      const approve = $('.btn-approve', form), msg = $('.ready-msg', form);
      const missing = () => {
        if (form.dataset.blocked) return 'Hay validaciones sin cumplir: devuelve el cobro con una observación.';
        if (form.dataset.act === 'verificado' && !(users()[u.doc].claims.find(x => x.id === c.id).drive || {}).saved) return driveConf() ? 'Falta guardar los documentos en el Drive.' : 'Falta vincular el Drive y guardar los documentos.';
        const left = $$('input[required]', form).filter(i => i.type === 'checkbox' ? !i.checked : i.type === 'file' ? !i.files.length : !i.value.trim()).length;
        return left ? `Falta completar ${left} punto${left === 1 ? '' : 's'} de la revisión.` : '';
      };
      const paintReady = () => { const m = missing(); approve.setAttribute('aria-disabled', String(!!m)); msg.textContent = m || 'Todo listo: puedes aprobar y pasar el cobro a la siguiente etapa.'; msg.classList.toggle('ok', !m); };
      form.addEventListener('input', paintReady); form.addEventListener('change', paintReady); paintReady();
      form.addEventListener('submit', e => { e.preventDefault(); act_((e.submitter && e.submitter.dataset.kind) || 'next'); });
      function act_(kind) {
        const note = $('.d-note', form).value.trim();
        if (kind === 'back' || kind === 'prev') {
          if (!note) { $('.d-note', form).focus(); $('.d-note', form).classList.add('bad'); say(kind === 'prev' ? 'Escribe qué debe revisar de nuevo la etapa anterior.' : 'Escribe la observación para el contratista.'); return; }
          if (kind === 'prev') { move(u.doc, c.id, prevStage.key, note, `Devuelto a ${ROLES[prevStage.role].label.toLowerCase()}`); return; }
          move(u.doc, c.id, 'devuelto', note, `Devuelto al contratista en ${ROLES[s.role].label.toLowerCase()}`); return;
        }
        if (form.dataset.blocked) { say('Hay validaciones sin cumplir. Devuelve el cobro con una observación.'); return; }
        if (form.dataset.act === 'verificado' && !(users()[u.doc].claims.find(x => x.id === c.id).drive || {}).saved) { say(driveConf() ? 'Primero guarda los documentos en el Drive.' : 'Vincula el Drive de OML y guarda los documentos antes de verificar.'); return; }
        const miss = $$('input[required]', form).find(i => i.type === 'checkbox' ? !i.checked : i.type === 'file' ? !i.files.length : !i.value.trim());
        if (miss) { miss.focus(); say('Completa la revisión antes de continuar.'); return; }
        const next = form.dataset.act, extra = {};
        if (next === 'aprobado_op') extra.op = { turnos: $('#d-turnos') ? Number($('#d-turnos').value) : null, transporte: !!($('#d-trans') && $('#d-trans').checked), value: digits($('#d-val').value) };
        if (next === 'pagado') { const f = $('#d-pfile').files[0], key = `${u.doc}/${c.id}/pago`; window.omlFiles && window.omlFiles.put(key, f); extra.payment = { date: $('#d-pdate').value, value: digits($('#d-pval').value), ref: $('#d-pref').value.trim(), file: f.name, key }; }
        const labels = { verificado: 'Verificado en radicación', aprobado_op: 'Servicio aprobado por operaciones', autorizado: 'Pago autorizado', pagado: 'Pago confirmado' };
        move(u.doc, c.id, next, note, labels[next], extra);
      }
    }
    drawer.hidden = false; document.body.style.overflow = 'hidden';
    $('.drawer-card').scrollTop = 0; $('.drawer-x').focus();
  }
  function actions(label, disabled) {
    return `<div class="field full"><label>Observación <span class="opt">(obligatoria si devuelves el cobro)</span></label><textarea class="d-note" placeholder="Qué debe corregir el contratista, o una nota interna."></textarea></div>
      <p class="ready-msg" aria-live="polite"></p>
      <div class="d-actions"><button class="btn btn-line" type="submit" data-kind="back">Devolver al contratista</button><button class="btn btn-cta btn-approve" type="submit" data-kind="next"${disabled ? ' aria-disabled="true"' : ''}>${esc(label)}</button></div>`;
  }
  function move(doc, id, state, note, label, extra = {}) {
    const r = updateClaim(doc, id, c => {
      Object.assign(c, extra); c.state = state;
      (c.history = c.history || []).push({ stage: state, label, by: `${admin.name} (${ROLES[admin.role].label})`, date: new Date().toISOString(), note });
    });
    if (!r) return;
    closeDrawer(); render();
    const st = stageOf(state);
    say(state === 'devuelto' ? `${id} devuelto al contratista. Lo encuentras en "Devueltos al contratista".` : /^Devuelto a|^Retomado/.test(label) ? `${id}: ${label.toLowerCase()}. Ahora está en la etapa ${ROLES[st.role].n}.` : `${id}: ${label.toLowerCase()}.`);
  }

  /* ---------- Cobros de ejemplo ---------- */
  $('#aSeed').addEventListener('click', () => {
    const all = users(), m = today().slice(0, 8), prevM = (() => { const d = new Date(); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 8); })();
    const docsFor = (ciiu, acts) => ({ cedula: { file: 'cedula.pdf', date: m + '01' }, rut: { file: 'rut.pdf', date: m + '01', ciiu, acts }, banco: { file: 'certificacion-bancaria.pdf', date: m + '01' } });
    const h = (stage, label, by, note = '') => ({ stage, label, by, date: new Date().toISOString(), note });
    const cl = (id, o) => { const c = Object.assign({ id, event: 'Concierto · Bogotá', date: m + '05', from: m + '03', to: m + '04', value: '600000', type: 'servicio', concepts: [], art383: false, role: 'Técnico de backline', notes: '', files: { cuenta: `cuenta-${id}.pdf`, pila: null, informe: null }, history: [h('radicado', 'Radicado', 'Contratista')] }, o); if (c.state !== 'radicado' && c.state !== 'devuelto') c.drive = { saved: true, date: new Date().toISOString(), by: 'Equipo OML (Radicación)', files: ['cedula.pdf', 'rut.pdf', 'certificacion-bancaria.pdf', c.files.cuenta] }; return c; };
    const demo = {
      '52345678': { name: 'Laura Gómez Ruiz', doc: '52345678', phone: '3109876543', email: 'laura@correo.com', city: 'Bogotá', bank: 'Davivienda', accType: 'Ahorros', acc: '•••0123', docs: docsFor('9007', ['9007', '8299']), demo: true, created: m + '01',
        claims: [cl('OML-EJ-0101', { state: 'radicado', value: '900000', event: 'Evento corporativo · Bogotá' }), cl('OML-EJ-0102', { state: 'verificado', type: 'reintegro', concepts: ['Transporte', 'Alimentación'], value: '150000', files: { cuenta: 'cuenta-OML-EJ-0102.pdf' }, history: [h('radicado', 'Radicado', 'Contratista'), h('verificado', 'Verificado en radicación', 'Equipo OML (Radicación)')] })] },
      '80123456': { name: 'Andrés Pérez Rojas', doc: '80123456', phone: '3001112233', email: 'andres@correo.com', city: 'Medellín', bank: 'Bancolombia', accType: 'Ahorros', acc: '•••4567', docs: docsFor('8299', ['8299']), demo: true, created: prevM + '01',
        claims: [
          cl('OML-EJ-0103', { state: 'aprobado_op', value: '1200000', event: 'Concierto · Medellín', art383: true, op: { turnos: 3, transporte: true, value: '1200000' }, history: [h('radicado', 'Radicado', 'Contratista'), h('verificado', 'Verificado en radicación', 'Equipo OML (Radicación)'), h('aprobado_op', 'Servicio aprobado por operaciones', 'Equipo OML (Aprobación operativa)')] }),
          cl('OML-EJ-0104', { state: 'autorizado', value: '600000', event: 'Feria · Barranquilla', op: { turnos: 2, transporte: false, value: '600000' }, history: [h('radicado', 'Radicado', 'Contratista'), h('verificado', 'Verificado', 'Equipo OML (Radicación)'), h('aprobado_op', 'Servicio aprobado', 'Equipo OML (Aprobación operativa)'), h('autorizado', 'Pago autorizado', 'Equipo OML (Autorización de pago)')] }),
          cl('OML-EJ-0100', { state: 'pagado', date: prevM + '10', from: prevM + '08', to: prevM + '09', value: '400000', event: 'Festival · Cali', payment: { date: prevM + '20', value: '400000', ref: 'TRX-88231', file: 'soporte-pago.pdf' }, history: [h('radicado', 'Radicado', 'Contratista'), h('pagado', 'Pago confirmado', 'Equipo OML (Pagos)')] })] },
      '1020304050': { name: 'Camila Torres Díaz', doc: '1020304050', phone: '3205556677', email: 'camila@correo.com', city: 'Bogotá', bank: 'Nequi', accType: 'Ahorros', acc: '•••6677', docs: docsFor('9007', ['9007']), demo: true, created: m + '01',
        claims: [
          cl('OML-EJ-0105', { state: 'devuelto', value: '500000', event: 'Lanzamiento de marca · Bogotá', history: [h('radicado', 'Radicado', 'Contratista'), h('devuelto', 'Devuelto en por verificar', 'Equipo OML (Radicación)', 'La cuenta de cobro no tiene firma. Súbela firmada, por favor.')] }),
          cl('OML-EJ-0106', { state: 'aprobado_op', value: '1800000', event: 'Concierto · Bogotá', op: { turnos: 4, transporte: true, value: '1800000' }, history: [h('radicado', 'Radicado', 'Contratista'), h('verificado', 'Verificado', 'Equipo OML (Radicación)'), h('aprobado_op', 'Servicio aprobado', 'Equipo OML (Aprobación operativa)')] })] }
    };
    let added = 0;
    const F = window.omlFiles, sample = (title, u, extra = []) => F ? F.pdf([[title, 16, true], ['DOCUMENTO DE EJEMPLO', 10, true], '', u.name.toUpperCase(), `C.C. ${Number(u.doc).toLocaleString('es-CO')}`, ...extra, '', ['Archivo generado para la demostración del panel de OML.', 8]]) : null;
    Object.values(demo).forEach(d => {
      if (all[d.doc]) return;
      all[d.doc] = d; added++;
      if (!F) return;
      [['cedula', 'Cédula de ciudadanía'], ['rut', 'Registro Único Tributario (RUT)'], ['banco', 'Certificación bancaria']].forEach(([k, t]) => {
        d.docs[k].key = `${d.doc}/${k}`; F.put(d.docs[k].key, sample(t, d, k === 'rut' ? [`Actividad económica: ${d.docs.rut.acts.join(', ')}`] : k === 'banco' ? [`${d.bank}, cuenta ${d.accType.toLowerCase()} ${d.acc}`] : []), d.docs[k].file);
      });
      d.claims.forEach(c => {
        c.fileKeys = { cuenta: `${d.doc}/${c.id}/cuenta` };
        F.put(c.fileKeys.cuenta, sample('CUENTA DE COBRO N.º ' + c.id, d, [`Evento: ${c.event}`, `Valor: ${money(c.value)}`]), c.files.cuenta);
        if (c.payment) { c.payment.key = `${d.doc}/${c.id}/pago`; F.put(c.payment.key, sample('SOPORTE DE PAGO', d, [`Referencia: ${c.payment.ref}`, `Valor pagado: ${money(c.payment.value)}`]), c.payment.file); }
      });
    });
    save(K.users, all); render();
    say(added ? `Se cargaron ${added} contratistas de ejemplo con sus cobros.` : 'Los cobros de ejemplo ya estaban cargados.');
  });

  show();
})();
