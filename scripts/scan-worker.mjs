// Claude Wrapped : analyse un lot de transcripts Claude Code (.jsonl) dans un worker Node
// et renvoie des agrégats fusionnables. Lecture seule. La logique est dans core/scan.mjs.
import { parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import { createScanner } from './core/scan.mjs';

const { files, year } = workerData;
const scanner = createScanner(year);
const PREFIX = Buffer.from('{"type":"');

function processFile(file) {
  let stat;
  try { stat = fs.statSync(file); } catch { return; }
  const S = scanner.beginFile(file, stat.size);
  const onLine = (buf) => {
    // Filtre rapide sur les octets : les lignes de métadonnées ne sont jamais converties en texte.
    if (buf.length > 12 && buf.compare(PREFIX, 0, PREFIX.length, 0, PREFIX.length) === 0) {
      const head = buf.subarray(9, 24).toString('latin1');
      if (!head.startsWith('user"') && !head.startsWith('assistant"')) return;
    }
    scanner.line(S, buf.toString('utf8'));
  };
  const fd = fs.openSync(file, 'r');
  const CHUNK = 1 << 22;
  const buf = Buffer.allocUnsafe(CHUNK);
  let carry = null, pos = 0;
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, CHUNK, pos);
      if (n <= 0) break;
      pos += n;
      let data = buf.subarray(0, n);
      if (carry) { data = Buffer.concat([carry, data]); carry = null; }
      let start = 0;
      for (;;) {
        const nl = data.indexOf(10, start);
        if (nl === -1) { carry = Buffer.from(data.subarray(start)); break; }
        if (nl > start) onLine(data.subarray(start, nl));
        start = nl + 1;
      }
    }
    if (carry && carry.length) onLine(carry);
  } finally { fs.closeSync(fd); }
  scanner.endFile(S);
}

for (const f of files) {
  try { processFile(f); } catch (e) { /* fichier illisible : ignoré */ }
  parentPort.postMessage({ progress: 1 });
}
const { A, minuteMap } = scanner.finish();
parentPort.postMessage({ done: A, minuteMap });
