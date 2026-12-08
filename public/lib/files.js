export async function fileKind(file) {
  if (!file || file.size < 4 || file.size > 5 * 1024 * 1024) throw Error('Choose a nonempty file under 5 MB.');
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const starts = (arr) => arr.every((n, i) => bytes[i] === n);
  const type = starts([37, 80, 68, 70, 45]) ? 'application/pdf' : starts([137, 80, 78, 71, 13, 10, 26, 10]) ?
    'image/png' : starts([255, 216, 255]) ? 'image/jpeg' : '';
  if (!type || (file.type && type !== file.type)) throw Error('Use a PDF, PNG, or JPEG with matching file contents.');
  return type;
}

// Check dimensions before an image decoder allocates a bitmap.
async function checkDimensions(file, type) {
  const data = new DataView(await file.arrayBuffer());
  let width = 0,
    height = 0;
  if (type === 'image/png' && data.byteLength >= 24) {
    width = data.getUint32(16);
    height = data.getUint32(20);
  } else if (type === 'image/jpeg') {
    let pos = 2;
    while (pos + 4 <= data.byteLength && data.getUint8(pos) === 255) {
      const marker = data.getUint8(pos + 1);
      if (marker === 255) {
        pos++;
        continue;
      }
      if (marker === 217 || marker === 218) break;
      const length = data.getUint16(pos + 2);
      if (length < 2 || pos + 2 + length > data.byteLength) break;
      if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker) && length >= 8) {
        height = data.getUint16(pos + 5);
        width = data.getUint16(pos + 7);
        break;
      }
      pos += 2 + length;
    }
  }
  if (!width || !height) throw Error('The image size could not be read. Try another PNG or JPEG.');
  if (width * height > 12000000) throw Error('Choose a smaller image, up to 12 megapixels.');
}
export async function extract(file) {
  const type = await fileKind(file);
  let text = '',
    note = '';
  if (type === 'application/pdf') {
    const pdfjs = await import('/vendor/pdf.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.mjs';
    const task = pdfjs.getDocument({
      data: await file.arrayBuffer(),
      isEvalSupported: false,
      useSystemFonts: false,
      stopAtErrors: true
    });
    try {
      const doc = await task.promise;
      for (let i = 1; i <= Math.min(6, doc.numPages); i++) {
        const page = await doc.getPage(i);
        const data = await page.getTextContent();
        text += data.items.map(x => (x.str || '') + (x.hasEOL ? '\n' : ' ')).join('') + '\n';
      }
      if (doc.numPages > 6) note = 'Only the first six pages were read.';
    } finally {
      await task.destroy();
    }
  } else {
    await checkDimensions(file, type);
    const {
      default: ocr
    } = await import('/vendor/ocr.mjs');
    const worker = await ocr.createWorker('eng', 1, {
      workerPath: '/vendor/worker.min.js',
      corePath: '/vendor/tesseract-core-lstm.js',
      langPath: '/vendor',
      workerBlobURL: false
    });
    try {
      text = (await worker.recognize(file)).data.text;
      note = 'English text recognition can misread names and numbers.';
    } finally {
      await worker.terminate();
    }
  }
  if (!text.trim()) throw Error('No readable text was found. Type the details or try a clearer file.');
  if (text.length > 2400) note += ' Text was shortened to 2,400 characters.';
  return {
    text: text.trim().slice(0, 2400),
    note
  };
}
