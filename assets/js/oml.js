/* OML — comportamiento común a todas las páginas */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Aviso breve (toast) ---------- */
  const toast = $('#toast'); let tt;
  function say(msg) {
    if (!toast) return;
    toast.textContent = msg; toast.classList.add('show');
    clearTimeout(tt); tt = setTimeout(() => toast.classList.remove('show'), 2800);
  }
  window.omlSay = say;
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-soon]'); if (!a) return;
    e.preventDefault(); say(`${a.dataset.soon} se define con la cliente en la siguiente etapa.`);
  });

  /* ---------- Selector de tipografía (solo para revisar la propuesta) ---------- */
  const root = document.documentElement;
  const sw = document.createElement('div');
  sw.className = 'font-switch'; sw.setAttribute('role', 'group'); sw.setAttribute('aria-label', 'Tipografía de la propuesta');
  sw.innerHTML = '<span>Tipografía</span><button type="button" data-f="actual">Actual</button><button type="button" data-f="montserrat">Montserrat</button>';
  const paintSw = () => $$('button', sw).forEach(b => b.setAttribute('aria-pressed', String((b.dataset.f === 'montserrat') === root.classList.contains('font-mont'))));
  sw.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    root.classList.toggle('font-mont', b.dataset.f === 'montserrat');
    try { localStorage.setItem('oml-tipo', b.dataset.f); } catch (_) {}
    paintSw();
  });
  document.body.appendChild(sw); paintSw();

  /* ---------- Menú móvil ---------- */
  const mb = $('#menuBtn'), mn = $('#mnav');
  if (mb && mn) {
    mb.addEventListener('click', () => {
      const o = mn.classList.toggle('open');
      mb.setAttribute('aria-expanded', o); mb.setAttribute('aria-label', o ? 'Cerrar menú' : 'Abrir menú');
    });
    mn.addEventListener('click', e => { if (e.target.closest('a')) { mn.classList.remove('open'); mb.setAttribute('aria-expanded', 'false'); } });
  }

  /* ---------- Hero de Inicio: transición de tipografía en zoom ---------- */
  const hero = $('#hero');
  if (hero) {
    const slides = $$('.slide', hero), dots = $$('.dot', hero);
    const cnt = $('#cnt'), pauseBtn = $('#pause');
    const DUR = 6500; let i = 0, busy = false, timer, paused = false, hover = false;
    hero.style.setProperty('--dur', DUR + 'ms');
    const next = () => go((i + 1) % slides.length), prev = () => go((i + slides.length - 1) % slides.length);
    function go(n) {
      if (busy || n === i) return; busy = true;
      const cur = slides[i], nx = slides[n];
      cur.classList.remove('is-active'); cur.classList.add('is-leaving');
      nx.classList.add('is-entering', 'is-active'); void nx.offsetWidth;
      setTimeout(() => nx.classList.remove('is-entering'), reduce ? 20 : 380);
      dots.forEach((d, k) => d.setAttribute('aria-current', k === n ? 'true' : 'false'));
      if (cnt) cnt.textContent = n + 1; i = n;
      setTimeout(() => { cur.classList.remove('is-leaving'); busy = false; }, reduce ? 450 : 1150);
      schedule();
    }
    function schedule() { clearTimeout(timer); if (!paused && !hover) timer = setTimeout(next, DUR); }
    function restartDot() { const s = $('span', dots[i]); s.style.display = 'none'; void s.offsetWidth; s.style.display = ''; }
    dots.forEach((d, k) => d.addEventListener('click', () => go(k)));
    $('#next')?.addEventListener('click', next);
    $('#prev')?.addEventListener('click', prev);
    pauseBtn?.addEventListener('click', () => {
      paused = !paused; hero.classList.toggle('is-paused', paused || hover);
      pauseBtn.setAttribute('aria-label', paused ? 'Reproducir' : 'Pausar');
      $('use', pauseBtn).setAttribute('href', paused ? '#i-play' : '#i-pause');
      schedule();
    });
    hero.addEventListener('mouseenter', () => { hover = true; hero.classList.add('is-paused'); clearTimeout(timer); });
    hero.addEventListener('mouseleave', () => { hover = false; hero.classList.toggle('is-paused', paused); restartDot(); schedule(); });
    hero.addEventListener('keydown', e => { if (e.key === 'ArrowRight') next(); if (e.key === 'ArrowLeft') prev(); });
    let tx = null;
    hero.addEventListener('touchstart', e => { tx = e.touches[0].clientX; }, { passive: true });
    hero.addEventListener('touchend', e => {
      if (tx === null) return; const dx = e.changedTouches[0].clientX - tx;
      if (Math.abs(dx) > 50) (dx < 0 ? next : prev)(); tx = null;
    });
    schedule();
  }

  /* ---------- Cotizar: servicio preseleccionado ---------- */
  const pick = key => { const cb = $('#s-' + key); if (cb) cb.checked = true; };
  $$('[data-pick]').forEach(b => b.addEventListener('click', () => {
    pick(b.dataset.pick);
    setTimeout(() => $('#q-name')?.focus({ preventScroll: true }), 600);
  }));
  const fromUrl = new URLSearchParams(location.search).get('servicio');
  if (fromUrl) fromUrl.split(',').forEach(pick);

  /* ---------- Formularios de prototipo (cotizar, trabaja con nosotros) ---------- */
  $$('form.js-form').forEach(f => {
    f.addEventListener('submit', e => {
      e.preventDefault(); let first = null;
      $$('[required]', f).forEach(el => {
        if (el.type === 'checkbox') return;
        const box = el.closest('.field');
        const bad = el.type === 'file' ? !el.files.length : !el.value.trim();
        box?.classList.toggle('invalid', bad); if (bad && !first) first = el;
      });
      if (first) { first.focus(); return; }
      const ok = $('input[type=checkbox][required]', f);
      if (ok && !ok.checked) { say('Para enviar, autoriza el tratamiento de datos.'); ok.focus(); return; }
      f.classList.add('sent'); $('.done', f)?.setAttribute('tabindex', '-1'); $('.done', f)?.focus();
    });
    f.addEventListener('input', e => {
      const box = e.target.closest('.field.invalid');
      if (box && (e.target.value || '').trim()) box.classList.remove('invalid');
    });
  });

  /* ---------- Campos de archivo: muestran el nombre elegido ---------- */
  $$('.file input[type=file]').forEach(inp => inp.addEventListener('change', () => {
    const box = inp.closest('.file'), name = $('.file-name', box);
    if (inp.files.length) { box.classList.add('has-file'); box.closest('.field')?.classList.remove('invalid'); if (name) name.textContent = inp.files[0].name; }
    else { box.classList.remove('has-file'); if (name) name.textContent = name.dataset.empty || ''; }
  }));

  /* ---------- Videos: se reproducen en silencio solo cuando están a la vista ---------- */
  const vids = $$('video.vid');
  if (vids.length) {
    if (reduce || !('IntersectionObserver' in window)) {
      vids.forEach(v => { v.controls = true; v.preload = 'metadata'; });
    } else {
      const vio = new IntersectionObserver(entries => entries.forEach(en => {
        const v = en.target;
        if (en.isIntersecting) { v.play().catch(() => {}); } else { v.pause(); }
      }), { rootMargin: '120px 0px' });
      vids.forEach(v => vio.observe(v));
    }
  }

  /* ---------- Pestañas de servicios: marca la sección visible ---------- */
  const tabs = $$('.subnav a[href^="#"]');
  if (tabs.length && 'IntersectionObserver' in window) {
    const map = new Map(tabs.map(a => [a.getAttribute('href').slice(1), a]));
    const io = new IntersectionObserver(entries => entries.forEach(en => {
      if (en.isIntersecting) { tabs.forEach(a => a.removeAttribute('aria-current')); map.get(en.target.id)?.setAttribute('aria-current', 'true'); }
    }), { rootMargin: '-45% 0px -50% 0px' });
    map.forEach((_, id) => { const el = document.getElementById(id); if (el) io.observe(el); });
  }
})();
