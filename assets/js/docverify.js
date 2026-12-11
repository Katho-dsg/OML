/* OML — Lectura de documentos en el navegador
   Lee el texto de los PDF (pdf.js) y, si el PDF es escaneado o el archivo es una foto,
   lo reconoce con OCR (Tesseract). Luego verifica que el nombre y la cédula del
   registro aparezcan en el documento. Las librerías están en assets/vendor y solo
   se cargan la primera vez que alguien sube un documento. */
(() => {
  const BASE = 'assets/vendor/';
  const loaded = {};
  const loadScript = src => loaded[src] || (loaded[src] = new Promise((ok, ko) => {
    const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => ko(new Error('No se pudo cargar ' + src));
    document.head.appendChild(s);
  }));

  async function pdfText(file) {
    await loadScript(BASE + 'pdfjs/pdf.min.js');
    const lib = window.pdfjsLib; lib.GlobalWorkerOptions.workerSrc = BASE + 'pdfjs/pdf.worker.min.js';
    const doc = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
    let text = '';
    for (let n = 1; n <= Math.min(doc.numPages, 3); n++) {
      const page = await doc.getPage(n);
      text += (await page.getTextContent()).items.map(it => it.str).join(' ') + '\n';
    }
    return { text, doc };
  }

  let ocrWorker = null;
  async function ocr(source) {
    await loadScript(BASE + 'tesseract/tesseract.min.js');
    if (!ocrWorker) {
      ocrWorker = await window.Tesseract.createWorker('spa', 1, {
        workerPath: BASE + 'tesseract/worker.min.js',
        corePath: BASE + 'tesseract/core/',
        langPath: BASE + 'tesseract/lang/',
        gzip: true
      });
    }
    return (await ocrWorker.recognize(source)).data.text;
  }

  async function renderPage(doc) {
    const page = await doc.getPage(1), vp = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas'); canvas.width = vp.width; canvas.height = vp.height;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    return canvas;
  }

  /* Devuelve el texto del archivo, sea PDF digital, PDF escaneado o imagen */
  async function readText(file) {
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (isPdf) {
      const { text, doc } = await pdfText(file);
      if (text.replace(/\s/g, '').length >= 40) return text;
      return ocr(await renderPage(doc));
    }
    return ocr(file);
  }

  const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

  /* Compara el texto del documento con el nombre y la cédula del registro */
  function match(text, name, cedula) {
    const T = ' ' + norm(text) + ' ', compact = T.replace(/ /g, '');
    if (compact.length < 20) return { readable: false };
    const words = norm(name).split(' ').filter(w => w.length > 1);
    const missing = words.filter(w => !T.includes(' ' + w + ' ') && !compact.includes(w));
    // Números con separadores (puntos, comas o espacios entre dígitos, como en las casillas del RUT)
    const numbers = (String(text).match(/\d[\d.,\s]{3,}\d/g) || []).map(n => n.replace(/\D/g, ''));
    const docOk = !!cedula && numbers.some(n => n.includes(cedula));
    return { readable: true, nameOk: missing.length === 0, missing, docOk };
  }

  window.omlDocs = { readText, match };
})();
