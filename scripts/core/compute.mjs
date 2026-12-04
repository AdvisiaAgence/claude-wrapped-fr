// Claude Wrapped FR : calcul des statistiques, sans dépendance à Node.
// Utilisé par scripts/wrapped.mjs ; réutilisable tel quel dans un navigateur.

export const pad = n => (n < 10 ? '0' + n : '' + n);
export const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const baseName = p => String(p).split(/[\\/]/).filter(Boolean).pop() || null;

export function mergeAgg(acc, p) {
  for (const [k, v] of Object.entries(p)) {
    if (typeof v === 'number') acc[k] = (acc[k] || 0) + v;
    else if (Array.isArray(v) && k === 'sessions') acc[k] = (acc[k] || []).concat(v);
    else if (Array.isArray(v)) acc[k] = (acc[k] || new Array(v.length).fill(0)).map((x, i) => x + v[i]);
    else if (k === 'firstPrompt') { if (v && (!acc[k] || v.ts < acc[k].ts)) acc[k] = v; }
    else if (k === 'longestPrompt') { if (v && (!acc[k] || v.words > acc[k].words)) acc[k] = v; }
    else if (v && typeof v === 'object') {
      acc[k] ||= {};
      for (const [kk, vv] of Object.entries(v)) {
        if (typeof vv === 'number') acc[k][kk] = (acc[k][kk] || 0) + vv;
        else { const t = (acc[k][kk] ||= {}); for (const [a, b] of Object.entries(vv)) t[a] = (t[a] || 0) + b; }
      }
    }
  }
  return acc;
}

// Activité plus ancienne gardée hors des transcripts : history.jsonl et stats-cache.json.
export function applyHistory(A, { historyText, statsText, YEAR }) {
  const pad_ = n => (n < 10 ? '0' + n : '' + n);
  const dayKey_ = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const transcriptDays = new Set(Object.keys(A.days).filter(k => A.days[k].prompts || A.days[k].msgs));
  let extraDays = 0, extraPrompts = 0;
  try {
    const lines = String(historyText || '').split('\n');
    for (const l of lines) {
      if (!l) continue;
      let o; try { o = JSON.parse(l); } catch { continue; }
      const d = new Date(o.timestamp);
      if (d.getFullYear() !== YEAR) continue;
      const k = dayKey(d);
      if (transcriptDays.has(k)) continue;
      const t = String(o.display || '').trim();
      if (!t) continue;
      const dd = (A.days[k] ||= { prompts: 0, msgs: 0, minutes: 0, tokens: 0, sessions: 0, history: true });
      dd.prompts++; A.prompts++; extraPrompts++;
      A.hours[d.getHours()]++; A.weekdays[d.getDay()]++;
      if (!A.firstPrompt || d.getTime() < A.firstPrompt.ts) A.firstPrompt = { ts: d.getTime(), text: t.replace(/\s+/g, ' ').slice(0, 160), project: o.project ? baseName(o.project) : null };
    }
  } catch {}
  try {
    const sc = JSON.parse(statsText || '{}');
    for (const a of sc.dailyActivity || []) {
      if (!a.date?.startsWith(String(YEAR)) || transcriptDays.has(a.date)) continue;
      const dd = (A.days[a.date] ||= { prompts: 0, msgs: 0, minutes: 0, tokens: 0, sessions: 0, history: true });
      if (!dd.sessions && a.sessionCount) { dd.sessions = a.sessionCount; A.extraSessions = (A.extraSessions || 0) + a.sessionCount; }
      if (!dd.msgs && a.messageCount) dd.msgs = Math.round(a.messageCount / 2);
    }
  } catch {}
  for (const k of Object.keys(A.days)) if (!transcriptDays.has(k)) extraDays++;
  // Claude Code coverage, before chats fill in the rest of the year.
  const codeDayKeys = Object.keys(A.days).filter(k => A.days[k].prompts || A.days[k].msgs).sort();
  return { extraDays, codeDayKeys };
}

export function computeWrapped({ A, wall, chat = null, YEAR, VIDEO = false, name = 'Toi', totalFiles = 0, extraDays = 0, codeDayKeys = [] }) {
  // ---------- models & value ----------
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  function prettyModel(id) {
    const s = id.replace(/^claude-/, '').replace(/-\d{8}$/, '').replace(/\[.*\]$/, '');
    let m = s.match(/^(opus|sonnet|haiku|fable|mythos)-(\d+)(?:-(\d{1,2}))?(?:-|$)/);
    if (m) return { family: m[1], ver: Number(m[2] + '.' + (m[3] || 0)), name: `${cap(m[1])} ${m[2]}${m[3] ? '.' + m[3] : ''}` };
    m = s.match(/^(\d+)(?:-(\d))?-(opus|sonnet|haiku)/);
    if (m) return { family: m[3], ver: Number(m[1] + '.' + (m[2] || 0)), name: `${cap(m[3])} ${m[1]}${m[2] ? '.' + m[2] : ''}` };
    return { family: 'other', ver: 0, name: id };
  }
  // USD per million tokens: [input, output, cache read]. Cache writes are billed at 1.25x input.
  function price(family, v) {
    switch (family) {
      case 'fable': case 'mythos': return v >= 5.2 ? [8, 40, 0.2] : v >= 5.1 ? [10, 50, 0.25] : [10, 50, 1];
      case 'opus': return v >= 5.5 ? [4, 20, 0.2] : v >= 4.5 ? [5, 25, 0.5] : [15, 75, 1.5];
      case 'sonnet': return v >= 5.5 ? [2, 10, 0.1] : v >= 5 ? [2, 10, 0.2] : [3, 15, 0.3];
      case 'haiku': return v >= 5.5 ? [0.1, 0.5, 0.01] : v >= 4.5 ? [1, 5, 0.1] : v >= 3.5 ? [0.8, 4, 0.08] : [0.25, 1.25, 0.03];
      default: return [3, 15, 0.3];
    }
  }
  const modelRows = {};
  let usd = 0, tokIn = 0, tokOut = 0, tokCR = 0, tokCW = 0;
  for (const [id, m] of Object.entries(A.models)) {
    const pm = prettyModel(id);
    const [pi, po, pr] = price(pm.family, pm.ver);
    const cost = (m.input * pi + m.output * po + m.cacheRead * pr + m.cacheWrite * pi * 1.25) / 1e6;
    usd += cost; tokIn += m.input; tokOut += m.output; tokCR += m.cacheRead; tokCW += m.cacheWrite;
    const r = (modelRows[pm.name] ||= { name: pm.name, family: pm.family, msgs: 0, tokens: 0, output: 0, usd: 0 });
    r.msgs += m.msgs; r.tokens += m.input + m.output + m.cacheRead + m.cacheWrite; r.output += m.output; r.usd += cost;
  }
  const totalMsgs = Object.values(modelRows).reduce((a, r) => a + r.msgs, 0) || 1;
  const models = Object.values(modelRows).sort((a, b) => b.msgs - a.msgs)
    .map(r => ({ ...r, share: r.msgs / totalMsgs, usd: Math.round(r.usd) }));
  
  // ---------- days, streaks, time ----------
  const activeDayKeys = Object.keys(A.days).filter(k => A.days[k].prompts || A.days[k].msgs).sort();
  let longest = 0, run = 0, prev = null, longestEnd = null;
  for (const k of activeDayKeys) {
    const d = new Date(k + 'T12:00:00');
    run = prev && Math.round((d - prev) / 864e5) === 1 ? run + 1 : 1;
    if (run > longest) { longest = run; longestEnd = k; }
    prev = d;
  }
  const activeMinutes = A.sessions.reduce((a, s) => a + s.activeMin, 0); // Claude-time, parallel sessions add up
  let wallMinutes = 0; const wallByDay = {};
  const Y0 = new Date(YEAR, 0, 1).getTime();
  for (let i = 0; i < wall.length; i++) if (wall[i]) { wallMinutes++; const k = dayKey(new Date(Y0 + i * 60000)); wallByDay[k] = (wallByDay[k] || 0) + 1; }
  const tokenDays = activeDayKeys.filter(k => A.days[k].tokens > 0).length || 1;
  const biggest = activeDayKeys.reduce((b, k) => (!b || A.days[k].prompts > A.days[b].prompts ? k : b), null);
  const sessionsMain = A.sessions.filter(s => s.prompts > 0);
  const longestSession = sessionsMain.reduce((b, s) => (!b || s.activeMin > b.activeMin ? s : b), null);
  const sortedLens = sessionsMain.map(s => s.activeMin).sort((a, b) => a - b);
  const medianSession = sortedLens.length ? sortedLens[Math.floor(sortedLens.length / 2)] : 0;
  
  // ---------- projects, use cases, tools ----------
  const projMap = {};
  for (const s of sessionsMain) {
    const name = s.project || 'unknown';
    const p = (projMap[name] ||= { name, minutes: 0, sessions: 0, prompts: 0 });
    p.minutes += s.activeMin; p.sessions++; p.prompts += s.prompts;
  }
  const projects = Object.values(projMap).sort((a, b) => b.minutes - a.minutes || b.prompts - a.prompts);
  const caseMap = {};
  for (const s of sessionsMain) { const c = (caseMap[s.cat] ||= { name: s.cat, sessions: 0, prompts: 0 }); c.sessions++; c.prompts += s.prompts; }
  const caseTotal = sessionsMain.reduce((a, s) => a + s.prompts, 0) || 1;
  const useCases = Object.values(caseMap).sort((a, b) => b.prompts - a.prompts).map(c => ({ ...c, share: c.prompts / caseTotal }));
  const top = (o, n = 10) => Object.entries(o || {}).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));
  const toolTotal = Object.values(A.tools || {}).reduce((a, b) => a + b, 0);
  const langTotal = Object.values(A.langs || {}).reduce((a, b) => a + b, 0) || 1;
  const langs = top(A.langs, 8).map(l => ({ ...l, share: l.count / langTotal }));
  
  // ---------- percentile (estimate) ----------
  // Benchmark: Anthropic's Claude Code cost docs say the average is about $13 per developer per
  // active day, under $30 for 90% of users. Modeled as a log-normal with median $8.33, sigma 1.0.
  function phi(z) { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const d = 0.3989423 * Math.exp(-z * z / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; }
  const perDay = usd / tokenDays;
  const topRaw = perDay > 0 ? (1 - phi((Math.log(perDay) - Math.log(8.33)) / 1.0)) * 100 : 100;
  const BUCKETS = [0.01, 0.1, 0.5, 1, 2, 3, 5, 10, 15, 20, 25, 30, 40, 50];
  const topPct = BUCKETS.find(b => topRaw <= b) ?? null;
  
  // ---------- personality ----------
  const T = A.tools || {};
  const builds = (T.Edit || 0) + (T.Write || 0) + (T.MultiEdit || 0) + (T.NotebookEdit || 0);
  const reads = (T.Read || 0) + (T.Grep || 0) + (T.Glob || 0) + (T.WebFetch || 0) + (T.WebSearch || 0) + (T.LS || 0);
  const hoursTotal = A.hours.reduce((a, b) => a + b, 0) || 1;
  const share = (from, to) => { let n = 0; for (let h = from; h !== to; h = (h + 1) % 24) n += A.hours[h]; return n / hoursTotal; };
  const sessionsN = Math.max(1, sessionsMain.length);
  const activeDaysN = Math.max(1, activeDayKeys.length);
  const clamp = x => Math.max(0, Math.min(1, x));
  const caseShare = name => (caseMap[name]?.prompts || 0) / caseTotal;
  const traits = {
    build: builds / Math.max(1, builds + reads),
    night: share(21, 4),
    early: share(5, 10),
    delegate: clamp((A.subagentsSpawned || 0) / sessionsN / 3),
    marathon: clamp(medianSession / 90),
    polite: clamp(((A.please || 0) + (A.thanks || 0)) / Math.max(1, A.prompts) / 0.25),
    toolsmith: clamp((((T.Skill || 0) + (T.MCP || 0)) / Math.max(1, toolTotal)) / 0.08 + (A.slashPrompts || 0) / Math.max(1, A.prompts) * 2),
    shipper: clamp((A.gitCommits || 0) / activeDaysN / 3),
    research: reads / Math.max(1, builds + reads),
    variety: clamp(projects.length / 25),
    speed: clamp(sessionsN / activeDaysN / 8),
  };
  const ARCHETYPES = [
    { key: 'architect', name: 'L’Architecte', score: traits.build * 0.6 + traits.marathon * 0.4, colors: ['#FF6B35', '#FFD23F'],
      tagline: 'Tu es venu construire, et tu as beaucoup construit.', desc: 'L’essentiel de ton temps avec Claude a servi à fabriquer : nouveaux fichiers, grosses modifs, systèmes entiers. Tu penses en plans et tu laisses Claude poser les briques.' },
    { key: 'owl', name: 'Le Noctambule', score: traits.night * 1.6, colors: ['#5B2EFF', '#00E5FF'],
      tagline: 'Tes meilleures idées arrivent la nuit.', desc: 'Une grosse partie de tes prompts est tombée après 21 h. Pendant que tout le monde dormait, Claude et toi, vous livriez.' },
    { key: 'lark', name: 'Le Lève-tôt', score: traits.early * 1.4, colors: ['#FFB703', '#FF5D8F'],
      tagline: 'Un café, puis Claude.', desc: 'Tu abats l’essentiel avant que les autres ouvrent leur ordinateur. C’est le matin que la magie opère.' },
    { key: 'delegator', name: 'Le Délégateur', score: traits.delegate * 1.1, colors: ['#00C2A8', '#B4FF39'],
      tagline: 'Pourquoi tout faire seul quand on peut diriger une équipe ?', desc: 'Tu as lancé des sous-agents comme un manager au budget de recrutement illimité. Tu pilotes Claude comme une équipe, pas comme un chat.' },
    { key: 'shipper', name: 'Le Livreur', score: traits.shipper, colors: ['#FF3D71', '#FFC93C'],
      tagline: 'Pas commité, pas arrivé.', desc: 'Tes sessions finissent en commits. Pour toi, Claude est un coéquipier qui doit sortir les choses de l’atelier.' },
    { key: 'toolsmith', name: 'L’Outilleur', score: traits.toolsmith * 0.9, colors: ['#7B2FF7', '#F72585'],
      tagline: 'Tu as fabriqué les outils qui fabriquent le reste.', desc: 'Skills, commandes et connecteurs font tourner ton workflow. Tu as transformé Claude en machine sur mesure.' },
    { key: 'marathoner', name: 'Le Marathonien', score: traits.marathon * 0.85, colors: ['#0EAD69', '#3BCEAC'],
      tagline: 'Tu ne lances pas une session. Tu t’y installes.', desc: 'Tes sessions sont longues et profondes. Quand tu attrapes un problème, tu ne le lâches pas avant qu’il soit réglé.' },
    { key: 'speedrunner', name: 'Le Speedrunner', score: (1 - traits.marathon) * 0.45 + traits.speed * 0.45, colors: ['#FF006E', '#3A86FF'],
      tagline: 'J’arrive, je fais, je passe à la suite.', desc: 'Beaucoup de sessions courtes et nettes. Tu sais exactement ce que tu veux, tu le demandes, et tu enchaînes.' },
    { key: 'wordsmith', name: 'La Plume', score: caseShare('Écriture & contenu') * 1.8, colors: ['#E63946', '#F1FAEE'],
      tagline: 'Ton clavier a une voix.', desc: 'Scripts, posts, emails et plans. Claude a été ton partenaire d’écriture plus que ton partenaire de code.' },
    { key: 'detective', name: 'Le Détective', score: caseShare('Correction de bugs') * 1.8 + traits.research * 0.15, colors: ['#2EC4B6', '#CBF3F0'],
      tagline: 'Aucun bug ne te survit.', desc: 'Tu as passé l’année à traquer ce qui cassait, et pourquoi. Les messages d’erreur ne te font pas peur : ils te disent où chercher.' },
    { key: 'explorer', name: 'L’Explorateur', score: traits.variety * 0.6 + traits.research * 0.3, colors: ['#FB8500', '#8ECAE6'],
      tagline: 'Un nouveau projet à chaque clignement d’yeux.', desc: 'Tu as sauté entre plus de projets que la plupart des gens en une carrière. La curiosité est ton système d’exploitation.' },
    { key: 'diplomat', name: 'Le Diplomate', score: traits.polite * 0.8, colors: ['#FF8FAB', '#FFE5EC'],
      tagline: 'De la politesse, même avec les machines.', desc: 'Tu as dit s’il te plaît et merci plus que presque tout le monde. Le jour où l’IA prend le pouvoir, tu es sur la liste des gentils.' },
  ];
  const persona = ARCHETYPES.reduce((b, a) => (a.score > b.score ? a : b));
  const runnerUp = ARCHETYPES.filter(a => a !== persona).reduce((b, a) => (a.score > b.score ? a : b));
  const meanHour = A.hours.reduce((a, n, h) => a + n * h, 0) / hoursTotal;
  const code = [
    traits.build >= 0.3 ? 'B' : 'R',
    (A.subagentsSpawned || 0) / sessionsN >= 0.5 ? 'D' : 'S',
    traits.night > traits.early || meanHour >= 15 ? 'O' : 'L',
    medianSession >= 20 ? 'M' : 'Q',
  ].join('');
  const codeLegend = {
    B: ['Bâtisseur', 'Tu écris plus que tu ne lis.'], R: ['Lecteur', 'Tu explores avant de toucher à quoi que ce soit.'],
    D: ['Délégateur', 'Tu confies le travail à des sous-agents.'], S: ['Solo', 'Claude et toi, en tête-à-tête.'],
    O: ['Noctambule', 'Tu es au top en fin de journée.'], L: ['Lève-tôt', 'Tu es au top le matin.'],
    M: ['Marathon', 'Des sessions longues et profondes.'], Q: ['Rapide', 'Des sessions courtes et nettes.'],
  };
  
  // ---------- assemble ----------
  const heat = {};
  for (const k of activeDayKeys) heat[k] = A.days[k].prompts || Math.max(1, Math.round((A.days[k].msgs || 0) / 4));
  const peakHour = A.hours.indexOf(Math.max(...A.hours));
  const fmtHour = h => `${h} h`;
  const clockLabel = peakHour >= 21 || peakHour < 4 ? 'un oiseau de nuit' : peakHour < 10 ? 'un lève-tôt' : peakHour < 13 ? 'un bâtisseur du matin' : peakHour < 18 ? 'un bosseur de l’après-midi' : 'un livreur du soir';
  const firstDay = activeDayKeys[0] || null;
  const yearStart = `${YEAR}-01-01`;
  const codeFirstDay = codeDayKeys[0] || null;
  const coverageGap = codeFirstDay ? Math.round((new Date(codeFirstDay) - new Date(yearStart)) / 864e5) : 0;
  
  const data = {
    version: 1, year: YEAR, name, video: VIDEO, generatedAt: new Date().toISOString(),
    coverage: { firstDay, lastDay: activeDayKeys.at(-1) || null, codeFirstDay, partial: coverageGap > 20, fromHistoryDays: extraDays, files: totalFiles, chat: !!chat },
    totals: {
      sessions: sessionsMain.length + (A.extraSessions || 0), prompts: A.prompts || 0, replies: A.assistantTurns || 0,
      activeHours: Math.round(wallMinutes / 60), minutes: Math.round(wallMinutes), claudeHours: Math.round(activeMinutes / 60), activeDays: activeDayKeys.length, longestStreak: longest, streakEnd: longestEnd,
      tokens: tokIn + tokOut + tokCR + tokCW, input: tokIn, output: tokOut, cacheRead: tokCR, cacheWrite: tokCW,
      claudeWords: A.claudeWords || 0, promptWords: A.promptWords || 0, linesWritten: A.linesWritten || 0,
      filesTouched: A.filesTouched || 0, subagents: A.subagentsSpawned || 0, commits: A.gitCommits || 0, pushes: A.gitPushes || 0,
      webSearches: A.webSearches || 0, webFetches: A.webFetches || 0, toolCalls: toolTotal, projects: projects.length,
      versions: Object.keys(A.versions || {}).length, medianSessionMin: medianSession,
      chats: chat?.conversations || 0, codeSessions: sessionsMain.filter(s => s.entry !== 'claude.ai').length,
    },
    chat,
    value: { usd: Math.round(usd), perActiveDay: Math.round(perDay * 100) / 100, topPct, benchmark: 'Anthropic : environ 13 $ par développeur et par jour actif, moins de 30 $ pour 90 % des utilisateurs' },
    models: models.slice(0, 6),
    projects: projects.slice(0, 5).map(p => ({ name: p.name, hours: Math.round(p.minutes / 6) / 10, sessions: p.sessions, prompts: p.prompts })),
    skills: top(A.skills, 5), slash: top(A.slash, 5), tools: top(A.tools, 8),
    mcp: top(Object.fromEntries(Object.entries(A.mcp || {}).filter(([k]) => !/^[0-9a-f]{8}-[0-9a-f]{4}/i.test(k))), 5), agentTypes: top(A.agentTypes, 5),
    langs, useCases: useCases.slice(0, 8),
    clock: { hours: A.hours, peakHour, peakLabel: fmtHour(peakHour), label: clockLabel }, weekdays: A.weekdays,
    heat,
    biggestDay: biggest ? { date: biggest, prompts: A.days[biggest].prompts, hours: Math.round((wallByDay[biggest] || 0) / 6) / 10, claudeHours: Math.round(A.days[biggest].minutes / 6) / 10, sessions: A.days[biggest].sessions } : null,
    longestSession: longestSession ? { project: longestSession.project, minutes: longestSession.activeMin, date: dayKey(new Date(longestSession.start)), prompts: longestSession.prompts } : null,
    receipts: {
      absolutelyRight: A.absolutelyRight || 0, greatQuestion: A.greatQuestion || 0, please: A.please || 0, thanks: A.thanks || 0,
      sorry: A.sorry || 0, swears: A.swears || 0, pushback: A.pushback || 0, interrupts: A.interrupts || 0, allCaps: A.allCaps || 0,
      questions: A.questions || 0, wow: A.wow || 0,
    },
    firstPrompt: A.firstPrompt ? { date: dayKey(new Date(A.firstPrompt.ts)), text: A.firstPrompt.text, project: A.firstPrompt.project } : null,
    entrypoints: A.entrypoints || {},
    personality: { key: persona.key, name: persona.name, tagline: persona.tagline, desc: persona.desc, colors: persona.colors, runnerUp: runnerUp.name,
      code, legend: code.split('').map(c => ({ letter: c, word: codeLegend[c][0], line: codeLegend[c][1] })),
      traits: [
        { label: 'Bâtisseur', value: traits.build }, { label: 'Noctambule', value: traits.night },
        { label: 'Délégateur', value: traits.delegate }, { label: 'Marathonien', value: traits.marathon },
      ] },
  };
  
  // ---------- mode vidéo : on retire tout ce qui est personnel ----------
  if (VIDEO) {
    data.firstPrompt = null;
    data.projects = [];
    data.totals.prompts = null;      // sous-compté (les sessions pilotées à distance ne comptent pas)
    data.totals.projects = null;
    data.totals.promptWords = null;
    if (data.longestSession) data.longestSession = { minutes: data.longestSession.minutes };
    if (data.biggestDay) data.biggestDay = { date: data.biggestDay.date, hours: data.biggestDay.hours, claudeHours: data.biggestDay.claudeHours, sessions: data.biggestDay.sessions };
    if (data.chat) data.chat.longest = null;
    data.mcp = []; data.agentTypes = []; data.slash = []; data.entrypoints = {};
    data.receipts = {};
  }
  return { data, models, persona, codeFirstDay };
}
