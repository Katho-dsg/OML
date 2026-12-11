/* OML — Archivos de los documentos (versión de prueba sin servidor)
   Guarda los archivos que sube el freelance en IndexedDB del navegador, para que el
   panel administrativo pueda verlos y descargarlos. Incluye un generador de PDF simple
   para la cuenta de cobro automática y los documentos de ejemplo. */
(() => {
  const DB = 'oml-archivos', STORE = 'files';
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((ok, ko) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
  }));
  const tx = async (mode, fn) => { const d = await db(); return new Promise((ok, ko) => { const t = d.transaction(STORE, mode); const req = fn(t.objectStore(STORE)); t.oncomplete = () => ok(req && req.result); t.onerror = () => ko(t.error); }); };

  const put = (key, blob, name) => tx('readwrite', s => s.put({ blob, name: name || blob.name || 'documento', type: blob.type || 'application/octet-stream', date: new Date().toISOString() }, key)).catch(() => null);
  const get = key => key ? tx('readonly', s => s.get(key)).catch(() => null) : Promise.resolve(null);
  const clear = () => tx('readwrite', s => s.clear()).catch(() => null);

  async function open(key) {
    const rec = await get(key); if (!rec) return false;
    const url = URL.createObjectURL(rec.blob);
    const w = window.open(url, '_blank');
    if (w) w.opener = null; else download(key);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  }
  async function download(key) {
    const rec = await get(key); if (!rec) return false;
    const url = URL.createObjectURL(rec.blob), a = document.createElement('a');
    a.href = url; a.download = rec.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  }

  /* PDF de una página con texto (Helvetica, WinAnsi para tildes y ñ) */
  function pdf(lines) {
    const enc = t => String(t).replace(/[\\()]/g, m => '\\' + m);
    let y = 760, content = 'BT\n';
    lines.forEach(l => {
      const [text, size = 11, bold = false] = Array.isArray(l) ? l : [l];
      content += `/${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 56 ${y} Tm (${enc(text)}) Tj\n`;
      y -= size + (size > 12 ? 12 : 7);
    });
    content += 'ET';
    const objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`
    ];
    let out = '%PDF-1.4\n'; const offs = [];
    objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
    out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) { const c = out.charCodeAt(i); bytes[i] = c < 256 ? c : 63; }
    return new Blob([bytes], { type: 'application/pdf' });
  }

  window.omlFiles = { put, get, open, download, clear, pdf };
})();
