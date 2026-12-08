import {
  cp,
  mkdir,
  readdir
} from 'node:fs/promises';
import path from 'node:path';
if (process.env.WORKERS_CI && process.env.WORKERS_CI_BRANCH !== 'main') {
  throw Error('Development builds are local. Public previews require owner approval.');
}
const dest = 'public/vendor';
await mkdir(dest, {
  recursive: true
});
const root = 'node_modules';
const assets = [
  ['pdfjs-dist/legacy/build/pdf.min.mjs', 'pdf.mjs'],
  ['pdfjs-dist/legacy/build/pdf.worker.min.mjs', 'pdf.worker.mjs'],
  ['tesseract.js/dist/tesseract.esm.min.js', 'ocr.mjs'],
  ['tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['tesseract.js-core/tesseract-core-lstm.js', 'tesseract-core-lstm.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm', 'tesseract-core-lstm.wasm'],
  ['pdfjs-dist/LICENSE', 'LICENSE-pdf.txt'],
  ['tesseract.js/LICENSE.md', 'LICENSE-ocr.txt'],
  ['tesseract.js-core/LICENSE', 'LICENSE-core.txt'],
  ['tesseract.js/dist/worker.min.js.LICENSE.txt', 'LICENSE-ocr-worker.txt']
];
for (const [from, to] of assets) await cp(path.join(root, from), path.join(dest, to));
const language = path.join(root, '@tesseract.js-data/eng');
const dir = (await readdir(language)).filter(n => n.startsWith('4.0.0')).sort((a, b) => Number(b.includes('best_int')) -
  Number(a.includes('best_int')))[0];
if (!dir) throw Error('Install the English OCR language package.');
await cp(path.join(language, dir, 'eng.traineddata.gz'), path.join(dest, 'eng.traineddata.gz'));
