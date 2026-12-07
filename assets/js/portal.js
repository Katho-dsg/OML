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

  /* ---------- Almacenamiento local ---------- */
  const K = { users: 'oml-portal-usuarios', session: 'oml-portal-sesion', draft: 'oml-portal-borrador', seq: 'oml-portal-consecutivo' };
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (_) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  if (new URLSearchParams(location.search).get('reiniciar') === '1') {
    Object.values(K).forEach(k => { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (_) {} });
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

  /* ---------- Vistas por hash (#ingresar, #panel…) ---------- */
  function show() {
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
    if (v === 'radicar') resetRadicar();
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
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (!valid(steps[i])) return;
      if (onStep && onStep(i, 'leave') === false) return;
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
  const regW = wizard(reg, (i, phase) => {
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
      docs: { cedula: { file: $('#r-f1').files[0].name, date: d }, rut: { file: $('#r-f2').files[0].name, date: d }, banco: { file: $('#r-f3').files[0].name, date: d } },
      claims: [], created: d
    };
    putUser(u); setSession(u);
    reg.reset(); clearFiles(reg);
    location.hash = 'panel';
    say('Tu perfil quedó creado. Ya puedes radicar tu primer cobro.');
  });

  /* ---------- Panel ---------- */
  const STATE = { radicado: ['info', 'Radicado'], revision: ['warn', 'En revisión'], aprobado: ['brand', 'Aprobado'], pagado: ['ok', 'Pagado'] };
  function renderPanel() {
    if (!current) return;
    current = getUser(current.doc) || current;
    $('#uName').textContent = current.name.split(' ')[0];
    $('#uSub').textContent = `Cédula ${current.doc} · ${current.bank}, cuenta ${current.accType.toLowerCase()} ${current.acc}`;
    const body = $('#claims');
    body.innerHTML = '';
    if (!current.claims.length) body.innerHTML = '<tr><td colspan="5" class="empty">Todavía no tienes cobros radicados.</td></tr>';
    current.claims.forEach(c => {
      const tr = document.createElement('tr');
      tr.innerHTML = '<td class="rad"></td><td></td><td class="num"></td><td class="num"></td><td><span></span></td>';
      const t = $$('td', tr); const [cls, label] = STATE[c.state] || STATE.radicado;
      t[0].textContent = c.id; t[1].textContent = c.event; t[2].textContent = fdate(c.date); t[3].textContent = money(c.value);
      const pill = $('span', t[4]); pill.className = 'pill ' + cls; pill.textContent = label;
      body.appendChild(tr);
    });
    const list = $('#docsList'); list.innerHTML = '';
    [['cedula', 'Cédula'], ['rut', 'RUT'], ['banco', 'Certificación bancaria']].forEach(([key, label]) => {
      const doc = current.docs[key];
      const li = document.createElement('li');
      li.innerHTML = `<b></b><small></small><span class="pill ok">Vigente</span>
        <label class="file inline-file"><svg><use href="#i-up"/></svg><span><span class="file-name" data-empty="Actualizar documento">Actualizar documento</span><small>PDF, JPG o PNG · máx. ${MAX_MB} MB</small></span><input type="file" accept=".pdf,image/*" aria-label="Actualizar ${label}"></label>`;
      $('b', li).textContent = label;
      $('small', li).textContent = `${doc.file} · cargado el ${fdate(doc.date)}`;
      $('input', li).addEventListener('change', e => {
        const f = e.target.files[0]; if (!f) return;
        if (f.size > MAX_MB * 1024 * 1024) { say(`El archivo pesa más de ${MAX_MB} MB.`); e.target.value = ''; return; }
        current.docs[key] = { file: f.name, date: today() }; putUser(current); renderPanel();
        say(`${label} actualizada.`);
      });
      list.appendChild(li);
    });
  }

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
    if (phase === 'leave' && i === 0) {
      const from = $('#c-from').value, to = $('#c-to').value;
      if (to < from) { setErr($('#c-to'), 'La fecha final no puede ser anterior a la fecha de inicio.'); $('#c-to').focus(); return false; }
      if (to > today()) { setErr($('#c-to'), 'Solo puedes cobrar días que ya trabajaste.'); $('#c-to').focus(); return false; }
      if (!Number(digits($('#c-val').value))) { setErr($('#c-val'), 'Escribe un valor mayor a cero.'); $('#c-val').focus(); return false; }
    }
    if (phase || i !== 2) return;
    const rows = [
      ['Evento', $('#c-ev').value],
      ['Fechas trabajadas', `${fdate($('#c-from').value)} – ${fdate($('#c-to').value)}`],
      ['Valor a cobrar', money($('#c-val').value)],
      ['Rol', $('#c-role').value || '—'],
      ['Cuenta de cobro', $('#c-gen').checked ? 'Se genera automáticamente en PDF' : fileName('c-f1')],
      ['Planilla PILA', fileName('c-f2')],
      ['Informe de actividades', fileName('c-f3') || 'No adjunto'],
      ['Documentos fijos', 'Cédula, RUT y certificación bancaria (ya cargados)']
    ];
    $('#sum').innerHTML = rows.map(() => '<li><span></span><b></b></li>').join('');
    $$('#sum li').forEach((li, k) => { $('span', li).textContent = rows[k][0]; $('b', li).textContent = rows[k][1]; });
  }, () => {
    const seq = load(K.seq, 0) + 1; save(K.seq, seq);
    const id = `OML-${new Date().getFullYear()}-${String(seq).padStart(4, '0')}`;
    current = getUser(current.doc);
    current.claims.unshift({
      id, event: $('#c-ev').value.split(' · ').slice(0, 2).join(' · '), date: today(), value: digits($('#c-val').value),
      from: $('#c-from').value, to: $('#c-to').value, state: 'radicado'
    });
    putUser(current);
    try { localStorage.removeItem(K.draft); } catch (_) {}
    $('#radNum').textContent = id;
    $('#radMail').textContent = mask(current.email);
    $('#radFlow').hidden = true; $('#radDone').hidden = false; window.scrollTo(0, 0);
  });

  function resetRadicar() {
    $('#radFlow').hidden = false; $('#radDone').hidden = true;
    rad.reset(); clearFiles(rad);
    $('#c-f1').required = true; $('#c-f1').disabled = false; $('#ccField').style.opacity = 1;
    $('#c-from').max = $('#c-to').max = today();
    const d = load(K.draft, null);
    if (d && Object.values(d).some(Boolean)) { draftIds.forEach(k => { if (d[k]) $('#' + k).value = d[k]; }); say('Recuperamos el borrador que dejaste.'); }
    radW.reset();
  }

  show();
})();
