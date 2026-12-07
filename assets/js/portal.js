/* OML — Portal de pagos (prototipo navegable, sin servidor) */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const say = msg => window.omlSay && window.omlSay(msg);
  const VIEWS = ['inicio', 'ingresar', 'registro', 'panel', 'radicar'];
  const PRIVATE = ['panel', 'radicar'];
  let logged = false;
  /* MODO DEMOSTRACIÓN: avanza sin validar campos ni archivos y completa con datos de ejemplo.
     Para volver a las validaciones reales, cambia DEMO a false. */
  const DEMO = true;

  /* ---------- Vistas por hash (#ingresar, #panel…) ---------- */
  function show() {
    let v = location.hash.slice(1);
    if (v === 'preguntas') { setView('inicio'); setTimeout(() => $('#preguntas')?.scrollIntoView(), 30); return; }
    if (!VIEWS.includes(v)) v = 'inicio';
    if (PRIVATE.includes(v) && !logged && !DEMO) { v = 'ingresar'; history.replaceState(null, '', '#ingresar'); }
    setView(v);
  }
  function setView(v) {
    $$('.pview').forEach(el => el.classList.toggle('on', el.dataset.view === v));
    window.scrollTo(0, 0);
    if (v === 'radicar') resetRadicar();
  }
  window.addEventListener('hashchange', show);

  /* ---------- Interruptor temporal: navegar sin llenar datos (solo para revisar la propuesta) ---------- */
  let FREE = false;
  try { FREE = localStorage.getItem('oml-portal-libre') === '1'; } catch (_) {}
  const freeBox = $('#freeMode');
  if (freeBox) {
    freeBox.checked = FREE;
    freeBox.addEventListener('change', () => {
      FREE = freeBox.checked;
      try { localStorage.setItem('oml-portal-libre', FREE ? '1' : '0'); } catch (_) {}
      $$('.field.invalid').forEach(f => f.classList.remove('invalid'));
      say(FREE ? 'Puedes avanzar sin llenar los datos.' : 'Los campos obligatorios vuelven a pedirse.');
    });
  }

  /* ---------- Validación de un bloque de campos ---------- */
  function valid(scope) {
    if (FREE) return true;
    let first = null;
    // En modo demostración solo se validan los campos marcados como siempre obligatorios
    $$(DEMO ? '[required][data-always]' : '[required]', scope).forEach(el => {
      if (el.closest('[hidden]') || el.disabled) return;
      if (el.type === 'checkbox') return;
      const bad = el.type === 'file' ? !el.files.length
        : el.type === 'email' ? !/^\S+@\S+\.\S+$/.test(el.value.trim())
        : !el.value.trim();
      el.closest('.field')?.classList.toggle('invalid', bad);
      if (bad && !first) first = el;
    });
    if (first) { first.focus(); say('Completa los campos obligatorios para continuar.'); return false; }
    if (DEMO) return true;
    const ok = $$('input[type=checkbox][required]', scope).find(c => !c.checked);
    if (ok) { say('Marca la casilla de confirmación para continuar.'); ok.focus(); return false; }
    return true;
  }
  document.addEventListener('input', e => {
    const f = e.target.closest('.p-area .field.invalid');
    if (f && (e.target.value || '').trim()) f.classList.remove('invalid');
  });

  /* ---------- Ingresar con cédula + código ---------- */
  $('#loginA').addEventListener('submit', e => {
    e.preventDefault();
    const doc = $('#l-doc'); doc.value = doc.value.replace(/\D/g, '');
    if (!valid(e.target)) return;
    const mail = $('#r-email').value.trim();
    $('#mailTo').textContent = mail.includes('@') ? 'a ' + mail.slice(0, 2) + '•••••@' + mail.split('@')[1] : 'al correo que registraste';
    $('[data-login="1"]').hidden = true; $('[data-login="2"]').hidden = false; $('#l-code').focus();
  });
  $('#loginB').addEventListener('submit', e => {
    e.preventDefault();
    const c = $('#l-code'); c.value = c.value.replace(/\D/g, '');
    if (!DEMO && c.value.length !== 6) { c.closest('.field').classList.add('invalid'); c.focus(); return; }
    logged = true; location.hash = 'panel';
    $('[data-login="1"]').hidden = false; $('[data-login="2"]').hidden = true; c.value = '';
  });
  $('#resend').addEventListener('click', () => say('Te enviamos un código nuevo.'));
  $('#logout').addEventListener('click', () => { logged = false; });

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
      form.closest('.p-card').scrollIntoView({ block: 'start' });
    };
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (!valid(steps[i])) return;
      if (i < steps.length - 1) { i++; paint(); } else onDone();
    });
    back.addEventListener('click', () => { if (i > 0) { i--; paint(); } });
    return { reset() { i = 0; paint(); } };
  }

  /* Registro */
  const reg = $('#regForm'); reg.dataset.final = 'Crear mi perfil';
  wizard(reg, null, () => {
    logged = true;
    $('#uName').textContent = $('#r-name').value.trim().split(' ')[0] || 'Carlos';
    $('#uSub').textContent = 'Tu perfil quedó creado. Tus documentos fijos ya están guardados.';
    setBank(true);
    $('#claims').innerHTML = '<tr><td colspan="5" style="color:#55605D">Todavía no tienes cobros radicados.</td></tr>';
    location.hash = 'panel';
    say('Perfil creado. Ya puedes radicar tu primer cobro.');
  });

  /* Documento fijo vencido: se actualiza desde el panel */
  function setBank(ok) {
    $('#bankPill').className = 'pill ' + (ok ? 'ok' : 'err');
    $('#bankPill').textContent = ok ? 'Vigente' : 'Vencida';
    $('#bankTxt').textContent = ok ? 'Actualizada hoy' : 'Venció el 12 jun 2026';
    $('#bankUp').classList.toggle('on', !ok);
  }
  $('#bankFile').addEventListener('change', e => { if (e.target.files.length) { setBank(true); say('Certificación bancaria actualizada.'); } });

  /* Radicar */
  const rad = $('#radForm'); rad.dataset.final = 'Enviar cobro';
  const KEY = 'oml-portal-borrador';
  const draftIds = ['c-ev', 'c-from', 'c-to', 'c-val', 'c-role', 'c-obs'];
  const money = v => '$ ' + (Number(String(v).replace(/\D/g, '')) || (DEMO ? 850000 : 0)).toLocaleString('es-CO');
  const fdate = v => v ? new Date(v + 'T12:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const fileName = id => $('#' + id).files[0]?.name || (DEMO ? 'archivo-de-ejemplo.pdf' : '');
  const evName = () => $('#c-ev').value || 'Concierto · Bogotá · 28 nov 2026';
  const dates = () => ($('#c-from').value && $('#c-to').value) ? `${fdate($('#c-from').value)} – ${fdate($('#c-to').value)}` : '27 – 28 nov 2026';

  $('#c-val').addEventListener('blur', e => { if (e.target.value.trim()) e.target.value = money(e.target.value); });
  $('#c-gen').addEventListener('change', e => {
    const inp = $('#c-f1'), field = $('#ccField');
    inp.required = !e.target.checked; field.style.opacity = e.target.checked ? .45 : 1;
    inp.disabled = e.target.checked; field.classList.remove('invalid');
  });
  draftIds.forEach(id => $('#' + id).addEventListener('input', () => {
    try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(draftIds.map(k => [k, $('#' + k).value])))); } catch (_) {}
  }));

  const radW = wizard(rad, i => {
    if (i !== 2) return;
    const rows = [
      ['Evento', evName()],
      ['Fechas trabajadas', dates()],
      ['Valor a cobrar', money($('#c-val').value)],
      ['Rol', $('#c-role').value || '—'],
      ['Cuenta de cobro', $('#c-gen').checked ? 'Se genera automáticamente en PDF' : fileName('c-f1')],
      ['Planilla PILA', fileName('c-f2')],
      ['Informe de actividades', $('#c-f3').files[0]?.name || 'No adjunto'],
      ['Documentos fijos', 'Cédula, RUT y certificación bancaria (ya cargados)']
    ];
    $('#sum').innerHTML = rows.map(([k, v]) => `<li><span>${k}</span><b></b></li>`).join('');
    $$('#sum b').forEach((b, k) => { b.textContent = rows[k][1]; });
  }, () => {
    const n = 'OML-2026-' + String(168 + $$('#claims tr').length).padStart(4, '0');
    $('#radNum').textContent = n;
    const tr = document.createElement('tr');
    tr.innerHTML = '<td class="rad"></td><td></td><td class="num"></td><td class="num"></td><td><span class="pill info">Radicado</span></td>';
    const tds = $$('td', tr);
    tds[0].textContent = n; tds[1].textContent = evName().split(' · ').slice(0, 2).join(' · ');
    tds[2].textContent = fdate(new Date().toISOString().slice(0, 10)); tds[3].textContent = money($('#c-val').value);
    const body = $('#claims'); if (body.querySelector('td[colspan]')) body.innerHTML = '';
    body.prepend(tr);
    try { localStorage.removeItem(KEY); } catch (_) {}
    $('#radFlow').hidden = true; $('#radDone').hidden = false; window.scrollTo(0, 0);
  });

  function resetRadicar() {
    $('#radFlow').hidden = false; $('#radDone').hidden = true;
    rad.reset(); $$('.file', rad).forEach(f => { f.classList.remove('has-file'); const n = $('.file-name', f); n.textContent = n.dataset.empty; });
    $('#c-f1').required = true; $('#c-f1').disabled = false; $('#ccField').style.opacity = 1;
    $$('.field.invalid', rad).forEach(f => f.classList.remove('invalid'));
    try { const d = JSON.parse(localStorage.getItem(KEY) || 'null'); if (d) { draftIds.forEach(k => { if (d[k]) $('#' + k).value = d[k]; }); say('Recuperamos el borrador que dejaste.'); } } catch (_) {}
    radW.reset();
  }

  show();
})();
