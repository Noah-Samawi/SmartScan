// Kostenlose Texterkennung auf dem Gerät. Die großen Bibliotheken werden erst bei Bedarf geladen.

/** Im Browser liegen die Dateien neben der App, in der Mac/PC-App liefert sie ein eigenes Protokoll aus. */
const assetBase = () => (location.protocol === 'file:' ? 'smartscan-assets://ocr' : new URL('ocr', document.baseURI).href);

const MAX_PDF_PAGES = 15;

async function openPdf(pdf: Blob) {
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  lib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).href;
  return lib.getDocument({ data: new Uint8Array(await pdf.arrayBuffer()) });
}

export async function readText({ pages, pdf }: { pages: Blob[]; pdf: Blob | null }): Promise<string> {
  const images: Array<Blob | HTMLCanvasElement> = [...pages];
  if (pdf) {
    const task = await openPdf(pdf);
    try {
      const doc = await task.promise;
      const count = Math.min(doc.numPages, MAX_PDF_PAGES);
      const texts: string[] = [];
      for (let n = 1; n <= count; n++) {
        const { items } = await (await doc.getPage(n)).getTextContent();
        texts.push(items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : ' ') : '')).join(''));
      }
      const text = texts.join('\n\n');
      // Digitale PDFs enthalten den Text schon, nur gescannte brauchen die Bilderkennung
      if (text.replace(/\s/g, '').length > 40) return text;
      for (let n = 1; n <= count; n++) {
        const page = await doc.getPage(n);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(3, 2200 / Math.max(base.width, base.height)) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        await page.render({ canvas, viewport }).promise;
        images.push(canvas);
      }
    } finally {
      await task.destroy();
    }
  }
  if (images.length === 0) return '';

  const { createWorker } = await import('tesseract.js');
  const base = assetBase();
  const worker = await createWorker('deu', 1, {
    workerPath: `${base}/worker.min.js`, corePath: base, langPath: base,
  });
  try {
    const out: string[] = [];
    for (const image of images) out.push((await worker.recognize(image)).data.text);
    return out.join('\n\n');
  } finally {
    await worker.terminate();
  }
}
