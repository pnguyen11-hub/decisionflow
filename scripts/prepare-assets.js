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

// Keep the presentation in sync with the student's exact homepage text.
const {readFile,writeFile}=await import('node:fs/promises');
const page='public/presentation.html';
const homepage=await readFile('public/index.html','utf8');
const problem=homepage.match(/<div class="lines" id="problem-lines">[\s\S]*?<\/div>/)?.[0];
const deck=await readFile(page,'utf8');
const block=/<!-- problem -->[\s\S]*?<!-- end problem -->/;
if(!problem || problem.match(/<p>/g)?.length!==3 || !block.test(deck))throw Error('Check the three problem lines.');
const updated=deck.replace(block,()=>'<!-- problem -->'+problem+'<!-- end problem -->');
if(updated!==deck)await writeFile(page,updated);
