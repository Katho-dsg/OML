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

  /* Dibuja una página del PDF en alta resolución para leerla con OCR */
  async function renderPage(doc, n) {
    const page = await doc.getPage(n), vp = page.getViewport({ scale: 3 });
    const canvas = document.createElement('canvas'); canvas.width = vp.width; canvas.height = vp.height;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    return canvas;
  }
  /* Prepara una foto para el OCR: tamaño suficiente y escala de grises */
  async function prepareImage(file) {
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(3, Math.max(1, 2000 / Math.max(bmp.width, bmp.height)));
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
      const g = c.getContext('2d'); g.filter = 'grayscale(1) contrast(1.35)'; g.drawImage(bmp, 0, 0, c.width, c.height);
      return c;
    } catch (_) { return file; }
  }
  const richness = t => String(t || '').replace(/\s/g, '').length;

  /* Lee el archivo: texto del PDF y, si es una foto, un escaneo o un PDF con poco texto
     (por ejemplo, la marca de agua de una app de escaneo), también el OCR de las imágenes.
     digital = el PDF tiene texto propio abundante (como el RUT de la DIAN). */
  async function readAll(file) {
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!isPdf) return { text: await ocr(await prepareImage(file)), native: '', digital: false, ocr: true };
    const { text, doc } = await pdfText(file);
    const digital = richness(text) >= 200;
    if (digital) return { text, native: text, digital, ocr: false, doc };
    let ocrText = '';
    for (let n = 1; n <= Math.min(doc.numPages, 2); n++) ocrText += (await ocr(await renderPage(doc, n))) + '\n';
    return { text: text + '\n' + ocrText, native: text, digital: false, ocr: true };
  }
  /* Si un PDF digital no coincide, también se leen sus imágenes antes de decidir */
  async function readImagesToo(res) {
    if (!res.doc || res.ocr) return res;
    let ocrText = '';
    for (let n = 1; n <= Math.min(res.doc.numPages, 2); n++) ocrText += (await ocr(await renderPage(res.doc, n))) + '\n';
    return { ...res, text: res.text + '\n' + ocrText, ocr: true };
  }

  const readText = async file => (await readAll(file)).text;

  const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

  /* Compara el texto del documento con el nombre y la cédula del registro */
  /* Distancia de edición limitada: tolera una letra mal leída por el OCR */
  function near(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0, j = 0, diff = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++diff > 1) return false;
      if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
    }
    return diff + (a.length - i) + (b.length - j) <= 1;
  }
  function match(text, name, cedula) {
    const T = ' ' + norm(text) + ' ', compact = T.replace(/ /g, '');
    if (compact.length < 20) return { readable: false };
    const tokens = T.trim().split(' ');
    const words = norm(name).split(' ').filter(w => w.length > 1);
    const found = w => T.includes(' ' + w + ' ') || compact.includes(w) || (w.length >= 5 && tokens.some(t => near(t, w)));
    const missing = words.filter(w => !found(w));
    // Números con separadores (puntos, comas o espacios entre dígitos, como en las casillas del RUT).
    // Corrige confusiones típicas del OCR dentro de los números: O→0, l/I→1.
    const fixed = String(text).replace(/(?<=[\d.,])[Oo](?=[\d.,\s]|$)/g, '0').replace(/(?<=[\d.,])[lI|](?=[\d.,])/g, '1');
    const numbers = (fixed.match(/\d[\d.,\s]{3,}\d/g) || []).map(n => n.replace(/\D/g, ''));
    const docOk = !!cedula && numbers.some(n => n.includes(cedula));
    return { readable: true, nameOk: missing.length === 0, missing, total: words.length, docOk };
  }

  /* Números que parecen de identificación (6 a 11 dígitos) */
  const ids = text => (String(text || '').replace(/(?<=[\d.,])[Oo](?=[\d.,\s]|$)/g, '0').match(/\d[\d.,\s]{4,}\d/g) || [])
    .map(n => n.replace(/\D/g, '')).filter(n => n.length >= 6 && n.length <= 11);
  window.omlDocs = { readText, readAll, readImagesToo, match, ids };
})();
