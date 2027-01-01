// Reads the words in a photo or a scanned page, on this device. Tesseract and its English, Hindi and Telugu files come
// with the app, so nothing is sent anywhere. It loads them the first time a scan is read.
let worker = null;
async function reader(languages) {
  if (worker?.languages === languages) return worker;
  const lib = await import('tesseract.js'), { createWorker } = lib.default ?? lib;
  await worker?.terminate();
  const base = new URL('scan/', document.baseURI).href;
  worker = await createWorker(languages.split('+'), 1, { workerPath: `${base}worker.min.js`, corePath: base.slice(0, -1), langPath: base.slice(0, -1), workerBlobURL: false, gzip: true });
  worker.languages = languages;
  return worker;
}

/** [languages] is a function, so that a change in the settings is taken up at the next scan. */
export function scanner(languages, onWork = () => {}) {
  const words = async (canvas) => {
    onWork('Reading a scan. This can take a while.');
    const { data } = await (await reader(languages())).recognize(canvas, {}, { blocks: true });
    return (data.blocks ?? []).flatMap((b) => b.paragraphs).flatMap((p) => p.lines).flatMap((l) => l.words).filter((w) => w.text.trim() && w.confidence > 20)
      .map((w) => ({ text: w.text, box: [w.bbox.x0 / canvas.width, w.bbox.y0 / canvas.height, w.bbox.x1 / canvas.width, w.bbox.y1 / canvas.height], confidence: w.confidence / 100 }));
  };
  const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) });
  return {
    async pdfPage(page) {
      const at = page.getViewport({ scale: 1 }), scale = Math.min(2.5, 2600 / Math.max(at.width, at.height));
      const viewport = page.getViewport({ scale }), canvas = canvasOf(viewport.width, viewport.height);
      await page.render({ canvas, viewport }).promise;
      return words(canvas);
    },
    async photo(bytes) {
      const image = await createImageBitmap(new Blob([bytes]));
      const scale = Math.min(1, 2600 / Math.max(image.width, image.height)), canvas = canvasOf(image.width * scale, image.height * scale);
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      return words(canvas);
    },
  };
}
