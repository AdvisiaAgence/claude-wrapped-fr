#!/usr/bin/env node
// Claude Wrapped: reads your local Claude Code history and builds a
// Wrapped-style story page. Everything stays on this computer.
//
//   node wrapped.mjs [--year 2026] [--name Alex] [--chat <claude.ai export .zip or folder>] [--out <dir>] [--no-open]
//
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { execSync, spawn } from 'node:child_process';
import { scanChatExport } from './chat-export.mjs';
import { mergeAgg, applyHistory, computeWrapped } from './core/compute.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.resolve(HERE, '..');

// ---------- args ----------
const argv = process.argv.slice(2);
const arg = (name, def) => { const i = argv.indexOf('--' + name); return i === -1 ? def : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
const YEAR = Number(arg('year', new Date().getFullYear()));
const OPEN = !argv.includes('--no-open');
// Par défaut : version « partage » (rien de personnel, que des gros chiffres, idéale à filmer ou à poster).
// --complet : version complète (premier prompt, projets, petits détails), à garder pour soi.
// (--video est accepté pour compatibilité : c'est la version partage.)
const VIDEO = !argv.includes('--complet');
const CHAT = (v => (v && v !== true ? String(v) : null))(arg('chat', null));
const OUT_DIR = path.resolve(String(arg('out', path.join(os.homedir(), 'claude-wrapped'))));
const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const log = (...a) => process.stderr.write(a.join(' ') + '\n');

// ---------- find transcripts ----------
const projectsDir = path.join(CLAUDE_DIR, 'projects');
if (!fs.existsSync(projectsDir) && !CHAT) {
  log(`Aucun historique Claude Code trouvé dans ${projectsDir}. Utilise Claude Code quelques jours, ou passe --chat <ton export claude.ai>.`);
  process.exit(2);
}
function walk(dir, out) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.jsonl')) {
      try { const st = fs.statSync(p); if (new Date(st.mtimeMs).getFullYear() >= YEAR) out.push({ p, size: st.size }); } catch {}
    }
  }
  return out;
}
const groups = [];
for (const d of (fs.existsSync(projectsDir) ? fs.readdirSync(projectsDir, { withFileTypes: true }) : [])) {
  if (!d.isDirectory()) continue;
  const files = walk(path.join(projectsDir, d.name), []);
  if (files.length) groups.push({ files, size: files.reduce((a, f) => a + f.size, 0) });
}
const totalFiles = groups.reduce((a, g) => a + g.files.length, 0);
const totalBytes = groups.reduce((a, g) => a + g.size, 0);
if (totalFiles) log(`Claude Wrapped ${YEAR}${VIDEO ? ' (version partage)' : ' (version complète)'} : lecture de ${totalFiles} fichiers de session (${(totalBytes / 1e9).toFixed(2)} Go) dans ${projectsDir}`);
const noHistory = () => {
  log(`\nAucune session Claude Code de ${YEAR} sur cet ordinateur : rien à résumer pour l'instant.`);
  log(`Années précédentes : ajoute --year ${YEAR - 1}. Tu utilises surtout l'app Claude ? Exporte tes données depuis claude.ai (Paramètres > Confidentialité > Exporter les données) et ajoute --chat <le zip>.`);
  process.exit(2);
};
if (!totalFiles && !CHAT) noHistory();

// ---------- scan in parallel (one project folder never splits across workers) ----------
const nWorkers = Math.max(1, Math.min(8, (os.cpus()?.length || 2) - 1, groups.length));
const buckets = Array.from({ length: nWorkers }, () => ({ files: [], size: 0 }));
groups.sort((a, b) => b.size - a.size);
for (const g of groups) { const b = buckets.reduce((m, x) => (x.size < m.size ? x : m)); b.files.push(...g.files.map(f => f.p)); b.size += g.size; }

const t0 = Date.now();
let doneFiles = 0, lastPct = 0;
const wall = new Uint8Array(367 * 1440);
const parts = await Promise.all(buckets.filter(b => b.files.length).map(b => new Promise((resolve, reject) => {
  const w = new Worker(path.join(HERE, 'scan-worker.mjs'), { workerData: { files: b.files, year: YEAR } });
  w.on('message', m => {
    if (m.progress) {
      doneFiles++;
      const pct = Math.floor((doneFiles / totalFiles) * 10) * 10;
      if (pct > lastPct) { lastPct = pct; log(`  ${pct}%`); }
    } else if (m.done) { for (let i = 0; i < wall.length; i++) wall[i] |= m.minuteMap[i]; resolve(m.done); }
  });
  w.on('error', reject);
})));
if (totalFiles) log(`  analysé en ${((Date.now() - t0) / 1000).toFixed(1)} s`);

// ---------- merge ----------
// ---------- merge ----------
const A = parts.reduce(mergeAgg, {});
A.hours ||= new Array(24).fill(0); A.weekdays ||= new Array(7).fill(0);
A.prompts ||= 0; A.sessions ||= []; A.days ||= {}; A.models ||= {};

// ---------- older activity Claude Code keeps outside transcripts ----------
const readOpt = p => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
const { extraDays, codeDayKeys } = applyHistory(A, { historyText: readOpt(path.join(CLAUDE_DIR, 'history.jsonl')), statsText: readOpt(path.join(CLAUDE_DIR, 'stats-cache.json')), YEAR });

// ---------- claude.ai chat export (optional) ----------
let chat = null;
if (CHAT) {
  try {
    const t1 = Date.now();
    const r = scanChatExport(CHAT, YEAR);
    if (!r.chat.conversations) {
      // The file was read but nothing in it was usable: say why instead of building an empty chat slide.
      const sn = r.seen, yrs = Object.keys(sn.years).sort().reverse();
      if (!sn.conversations) log(`\nThe chat export has no conversations in it.`);
      else if (!sn.inYear && yrs.length) log(`\nThe chat export has ${sn.conversations.toLocaleString()} chats, but none from ${YEAR}. It has chats from ${yrs.join(', ')}. Try --year ${yrs[0]}.`);
      else {
        log(`\nThe chat export has ${sn.conversations.toLocaleString()} chats and ${sn.messages.toLocaleString()} messages, but none could be read as your prompts. The export format may have changed.`);
        log(`  chat fields: ${(sn.convKeys || []).join(', ') || 'none'}`);
        log(`  message fields: ${(sn.msgKeys || []).join(', ') || 'none'}`);
      }
      throw new Error('nothing to add from it');
    }
    mergeAgg(A, r.agg);
    for (let i = 0; i < wall.length; i++) wall[i] |= r.minuteMap[i];
    chat = r.chat;
    log(`  chat export: ${chat.conversations.toLocaleString()} chats from ${YEAR} read in ${((Date.now() - t1) / 1000).toFixed(1)}s`);
  } catch (e) {
    log(`\nCouldn't read the chat export: ${e.message}`);
    if (!totalFiles) process.exit(2);
    log('Continuing with your Claude Code history only.');
  }
}
if (!A.prompts) noHistory();


const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
// ---------- name ----------
let name = arg('name', null);
// En version partage, aucun prénom n'est deviné : seul --name est affiché.
if ((!name || name === true) && VIDEO) name = 'You';
if (!name || name === true) {
  try { name = execSync('git config --global user.name', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().split(/\s+/)[0]; } catch {}
  if (!name) { try { name = os.userInfo().username; } catch { name = 'You'; } }
  name = cap(String(name));
}

const { data, models, persona, codeFirstDay } = computeWrapped({ A, wall, chat, YEAR, VIDEO, name, totalFiles, extraDays, codeDayKeys });

// ---------- render ----------
fs.mkdirSync(OUT_DIR, { recursive: true });
const SUFFIX = VIDEO ? '' : '-complet';
const jsonPath = path.join(OUT_DIR, `claude-wrapped-${YEAR}${SUFFIX}.json`);
fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2));
const tpl = fs.readFileSync(path.join(SKILL, 'assets', 'template.html'), 'utf8');
const html = tpl.replace('/*__WRAPPED_DATA__*/null', () => JSON.stringify(data).replace(/</g, '\\u003c'));
const htmlPath = path.join(OUT_DIR, `claude-wrapped-${YEAR}${SUFFIX}.html`);
fs.writeFileSync(htmlPath, html);

const t = data.totals;
log('');
log(`Terminé. ${VIDEO ? '' : (t.prompts || 0).toLocaleString('fr-FR') + ' prompts, '}${t.activeHours.toLocaleString('fr-FR')} heures, ${t.activeDays} jours actifs, modèle n°1 ${models[0]?.name || 'n/a'}${VIDEO ? '' : ', personnalité ' + persona.name}.`);
if (chat) log(`App Claude : ${chat.conversations.toLocaleString('fr-FR')} conversations, ${chat.messages.toLocaleString('fr-FR')} messages, ${chat.artifacts} artefacts.`);
if (data.coverage.partial) log(`Note : ton historique Claude Code commence le ${codeFirstDay}. Claude Code efface les transcripts après 30 jours sauf si cleanupPeriodDays est augmenté.`);
console.log(htmlPath);

if (OPEN) {
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', htmlPath], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('open', [htmlPath], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [htmlPath], { detached: true, stdio: 'ignore' }).unref();
  } catch {}
}

