/* Core logic: pure functions, no DOM. Works in the browser (window.Core) and in Node (tests).
 * Single source of truth = data.sessions. Video/problem state, streaks, stats are all DERIVED,
 * so deleting or editing a session always keeps every number consistent. */
(function (root) {
  'use strict';
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parse = s => { const p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
  const diff = (a, b) => Math.round((parse(a) - parse(b)) / 864e5);
  const monday = s => addDays(s, -((parse(s).getDay() + 6) % 7));
  const toMin = t => { const p = String(t).split(':'); return (+p[0]) * 60 + (+p[1] || 0); };
  const hhmm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const num = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : d;
  const sessMin = s => (s.start && s.end)
    ? Math.max(0, ((toMin(s.end) - toMin(s.start) + 1440) % 1440) - (+s.breakMin || 0))
    : Math.max(0, +s.minutes || 0);
  const fmtMin = m => { m = Math.round(m); if (m < 60) return m + 'm'; const h = Math.floor(m / 60); return h + 'h' + (m % 60 ? ' ' + pad(m % 60) + 'm' : ''); };

  /* Workflow statuses. Each has a kind that decides what it means for the numbers:
     todo (nothing counted), progress (started), done (finished today), prior (finished before), skip (out of totals). */
  const KINDS = ['todo', 'progress', 'done', 'prior', 'skip'];
  const DEFAULT_STATUSES = () => [{ id: 'todo', name: 'Not started', kind: 'todo' }, { id: 'wip', name: 'In progress', kind: 'progress' }, { id: 'done', name: 'Done', kind: 'done' }, { id: 'prior', name: 'Already done', kind: 'prior' }, { id: 'skip', name: 'Skipped', kind: 'skip' }];
  function cleanStatuses(raw) {
    const seen = new Set(), out = [];
    for (const s of Array.isArray(raw) ? raw.slice(0, 16) : []) {
      if (!s || !/^[a-z0-9]{1,12}$/.test(String(s.id)) || seen.has(s.id) || !KINDS.includes(s.kind)) continue;
      seen.add(s.id); out.push({ id: s.id, name: str(s.name, 24) || s.id, kind: s.kind });
    }
    for (const d of DEFAULT_STATUSES()) if (!out.some(s => s.kind === d.kind)) out.push(seen.has(d.id) ? Object.assign(d, { id: d.id + 'x' }) : d);   // every kind keeps at least one status
    return out;
  }
  function defaults() {
    return {
      version: 1, rev: 0,
      settings: { name: '', startDate: '', targetDate: '', speed: 2, dailyHours: 2, weeklyHours: 14, revisionDays: 7,
        dayOff: 'None', restDays: [], focusSection: 'auto', theme: 'auto', lastCourse: 'namaste', statuses: DEFAULT_STATUSES() },
      sessions: [], flags: { videos: {}, problems: {} }, custom: [], courses: [], removed: [], meta: {}, active: null, backupNudge: ''
    };
  }
  /* Per-item flags (skip, confidence 1-5, own speed, note): keep only known fields on valid ids. */
  function cleanFlags(raw) {
    const clean = (src, idOk) => {
      const o = {}; if (!src || typeof src !== 'object') return o;
      for (const id of Object.keys(src)) {
        const f = src[id]; if (!idOk(id) || !f || typeof f !== 'object') continue;
        const c = {}; if (f.skip) c.skip = true; if (f.prior) c.prior = true;   // prior = already known before using the tracker
        if (+f.conf >= 1 && +f.conf <= 5) c.conf = Math.round(+f.conf);
        if (typeof f.st === 'string' && /^[a-z0-9]{1,12}$/.test(f.st)) c.st = f.st;   // chosen workflow status
        if (typeof f.note === 'string' && f.note) c.note = f.note.slice(0, 2000);
        o[id] = c;
      }
      return o;
    };
    raw = raw || {};
    return { videos: clean(raw.videos, id => vKey(id) != null), problems: clean(raw.problems, id => /^[\w:-]{1,40}$/.test(id)) };
  }
  /* Accept anything (old file, hand-edited, imported) and return a safe, complete object. */
  function normalize(raw) {
    const d = defaults(); if (!raw || typeof raw !== 'object') return d;
    const s = Object.assign({}, d.settings, raw.settings || {});
    delete s.speed;   // old files had a playback speed; estimates now use the video length
    s.dailyHours = Math.max(0, num(+s.dailyHours, 2));
    s.weeklyHours = Math.max(0, num(+s.weeklyHours, 14)); s.revisionDays = Math.max(1, Math.round(num(+s.revisionDays, 7)));
    s.statuses = cleanStatuses(s.statuses);
    s.startDate = ISO_DATE.test(s.startDate) ? s.startDate : ''; s.targetDate = ISO_DATE.test(s.targetDate) ? s.targetDate : '';
    s.restDays = Array.isArray(s.restDays) ? s.restDays.filter(x => ISO_DATE.test(x)) : [];
    const out = Object.assign(d, { version: 1, rev: Math.max(0, Math.floor(num(+raw.rev, 0))), settings: s });
    out.sessions = (Array.isArray(raw.sessions) ? raw.sessions : []).filter(x => x && ISO_DATE.test(x.date)).map(x => ({
      id: String(x.id || Math.random().toString(36).slice(2, 10)), date: x.date, start: x.start || '', end: x.end || '',
      breakMin: Math.min(1440, Math.max(0, +x.breakMin || 0)), minutes: Math.min(1440, Math.max(0, +x.minutes || 0)), type: String(x.type || '').slice(0, 20), focus: Math.min(5, Math.max(0, Math.round(+x.focus || 0))),
      note: String(x.note || '').slice(0, 500), quick: !!x.quick, created: +x.created || Date.now(),
      videos: (Array.isArray(x.videos) ? x.videos : []).filter(e => e && vKey(e.id) != null).map(e => ({ id: vKey(e.id), status: e.status === 'progress' ? 'progress' : 'done', pct: Math.min(1, Math.max(0, num(+e.pct, 0))) })),
      problems: (Array.isArray(x.problems) ? x.problems : []).filter(e => e && /^[\w:-]{1,40}$/.test(String(e.id))).map(e => ({ id: String(e.id), result: ['solved', 'hints', 'solution', 'attempted', 'revised'].includes(e.result) ? e.result : 'solved', minutes: Math.min(1000, Math.max(0, +e.minutes || 0)) }))
    }));
    out.flags = cleanFlags(raw.flags);
    out.custom = (Array.isArray(raw.custom) ? raw.custom : []).filter(c => c && c.name).map((c, i) => ({ id: String(c.id || 'c' + (i + 1)).slice(0, 12), course: typeof c.course === 'string' && /^[a-z0-9-]{2,20}$/.test(c.course) ? c.course : 'namaste', topic: Math.max(0, Math.floor(+c.topic || 0)), name: String(c.name), level: ['Easy', 'Medium', 'Hard'].includes(c.level) ? c.level : 'Medium', link: /^https?:\/\//i.test(String(c.link || '')) ? String(c.link) : '' }));
    { const used = new Set(); let n = 0; for (const cp of out.custom) { if (/^c\d+$/.test(cp.id) && !used.has(cp.id)) { used.add(cp.id); continue; } while (used.has('c' + (++n)) || out.custom.some(o => o !== cp && o.id === 'c' + n)); cp.id = 'c' + n; used.add(cp.id); } }   // custom ids: c<number>, unique
    out.removed = [...new Set((Array.isArray(raw.removed) ? raw.removed : []).filter(x => typeof x === 'string' && /^[a-z0-9-]{2,20}$/.test(x)))].slice(0, 20);   // built-in courses the user deleted
    const seen = new Set(['namaste']);
    out.courses = (Array.isArray(raw.courses) ? raw.courses : []).map(cleanCourse).filter(c => c && !seen.has(c.id) && seen.add(c.id)).slice(0, MAX_COURSES);
    out.meta = {}; const rm = raw.meta && typeof raw.meta === 'object' ? raw.meta : {};
    for (const id of seen) { const m = rm[id] || {}; out.meta[id] = { target: ISO_DATE.test(m.target) ? m.target : '', archived: !!m.archived, focus: m.focus == null ? 'auto' : String(m.focus).slice(0, 6) }; }
    if (out.settings.targetDate && !out.meta.namaste.target) out.meta.namaste.target = out.settings.targetDate;
    if (out.settings.focusSection && out.settings.focusSection !== 'auto' && out.meta.namaste.focus === 'auto') out.meta.namaste.focus = String(out.settings.focusSection);
    out.settings.lastCourse = seen.has(String(out.settings.lastCourse)) ? out.settings.lastCourse : 'namaste';
    out.active = raw.active && typeof raw.active === 'object' && +raw.active.startedAt > 0 ? { startedAt: +raw.active.startedAt, breakMs: Math.max(0, +raw.active.breakMs || 0), pausedAt: Math.max(0, +raw.active.pausedAt || 0), draft: raw.active.draft && typeof raw.active.draft === 'object' ? raw.active.draft : null } : null;
    out.backupNudge = String(raw.backupNudge || '');
    return out;
  }

  /* ---------- courses ----------
   * A course is plain data: sections, optional timed videos, topics, problems. The built-in Namaste
   * course keeps its bare numeric ids (so old progress files still work); every other course gets
   * ids like "a2z:17". Sessions only ever store those ids, so adding a course never touches history. */
  const vKey = x => /^\d+$/.test(String(x)) && +x > 0 ? +x : /^[a-z0-9-]{2,20}:\d{1,7}$/.test(String(x)) ? String(x) : null;
  const str = (x, n) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, n);
  const url = x => /^https?:\/\//i.test(String(x || '')) ? String(x).slice(0, 400) : '';
  const COLORS = ['#6366f1', '#f97316', '#10b981', '#ec4899', '#0ea5e9', '#eab308', '#8b5cf6', '#14b8a6'];
  const slug = s => String(s || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20);
  /* Validate and trim a course definition (from a file, an import or the data file). Returns null if unusable. */
  const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
  const MAX_COURSES = 12; // added courses kept per data file; the UI refuses more rather than dropping them on reload
  function cleanCourse(raw) {
    if (!raw || typeof raw !== 'object' || !/^[a-z0-9-]{2,20}$/.test(String(raw.id)) || raw.id === 'namaste') return null;
    const secs = (Array.isArray(raw.sections) ? raw.sections : []).slice(0, 400).map((x, i) => ({ id: i, name: str(x && x.name, 80) || 'Section ' + (i + 1), group: str(x && x.group, 80) }));
    if (!secs.length) secs.push({ id: 0, name: 'All', group: '' });
    const topics = (Array.isArray(raw.topics) ? raw.topics : []).slice(0, 400).map(t => str(t, 80) || 'Topic');
    const ok = new Set(), videos = [];
    for (const v of (Array.isArray(raw.videos) ? raw.videos : []).slice(0, 4000)) {
      const vid = Math.floor(+v.id); if (!v || !(vid > 0 && vid <= 9999999) || ok.has(vid)) continue; ok.add(vid);
      videos.push({ id: vid, sec: Math.min(secs.length - 1, Math.max(0, Math.floor(+v.sec || 0))), title: str(v.title, 160) || 'Lesson ' + v.id, len: +v.len > 0 ? Math.min(86400, Math.round(+v.len)) : null, url: url(v.url) });
    }
    const pids = new Set(), problems = [];
    for (const p of (Array.isArray(raw.problems) ? raw.problems : []).slice(0, 4000)) {
      const pid = Math.floor(+p.id); if (!p || !(pid > 0 && pid <= 9999999) || pids.has(pid)) continue; pids.add(pid);
      const links = (Array.isArray(p.links) ? p.links : []).slice(0, 8).map(l => ({ l: str(l && l.l, 6), u: url(l && l.u) })).filter(l => l.u && l.l);
      problems.push({ id: pid, topic: Math.min(Math.max(0, topics.length - 1), Math.max(0, Math.floor(+p.topic || 0))), name: str(p.name, 160) || 'Problem ' + p.id,
        level: ['Easy', 'Medium', 'Hard'].includes(p.level) ? p.level : 'Medium', companies: str(p.companies, 200), link: url(p.link) || (links[0] ? links[0].u : ''), editorial: url(p.editorial), links,
        video: +p.video > 0 && ok.has(+p.video) ? +p.video : null, t: +p.t > 0 ? Math.min(86400, Math.floor(+p.t)) : 0,
        num: str(p.num, 8), tags: (Array.isArray(p.tags) ? p.tags : []).slice(0, 8).map(x => str(x, 30)).filter(Boolean), pro: !!p.pro });
    }
    if (!videos.length && !problems.length) return null;
    if (!topics.length) topics.push('Problems');
    return { id: raw.id, aligned: !!raw.aligned, name: str(raw.name, 60) || raw.id, color: /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : '', kind: videos.length && problems.length ? 'mixed' : videos.length ? 'videos' : 'problems', sections: secs, topics, videos, problems };
  }
  /* Striver's A2Z sheet: steps > sub_steps > topics with LeetCode / Coding Ninjas / GFG / TUF+ / YouTube links. */
  function fromA2Z(j) {
    const steps = Array.isArray(j) ? j : j && Array.isArray(j.data) ? j.data : null;
    if (!steps || !steps.length || !steps.some(x => x && Array.isArray(x.sub_steps))) return null;
    const sections = [], topics = [], videos = [], problems = []; let n = 0;
    for (const st of steps) for (const ss of (st.sub_steps || [])) {
      const si = sections.length, group = 'Step ' + st.step_no + ': ' + str(st.step_title, 60);
      sections.push({ name: str(ss.sub_step_title, 70), group }); topics.push(str(ss.sub_step_title, 70));
      for (const t of (ss.topics || [])) {
        n++; const id = n, name = str(t.question_title, 160);
        const links = [['LC', t.lc_link], ['CN', t.cs_link], ['GFG', t.gfg_link], ['TUF', t.plus_link], ['BLOG', t.post_link]].filter(x => url(x[1])).map(x => ({ l: x[0], u: x[1] }));
        if (url(t.yt_link)) videos.push({ id, sec: si, title: name, len: null, url: t.yt_link });
        problems.push({ id, topic: si, name, level: ['Easy', 'Medium', 'Hard'][t.difficulty] || 'Medium', links, link: links.length ? links[0].u : '', video: url(t.yt_link) ? id : null });
      }
    }
    return { name: "Striver's A2Z DSA", aligned: true, sections, topics, videos, problems };
  }
  /* Turn any supported JSON (native format or A2Z) into a clean course definition with a unique id. */
  function importCourse(json, takenIds, nameHint) {
    const raw = fromA2Z(json) || (json && typeof json === 'object' && !Array.isArray(json) ? json : null);
    if (!raw) throw new Error('Not a course file. Use the native format (see README) or the A2Z sheet JSON.');
    const name = str(raw.name || nameHint, 60) || 'My course'; let id = slug(raw.id || name) || 'course', k = 2, base = id.slice(0, 16);
    while (takenIds.includes(id) || id === 'namaste') id = base + '-' + k++;
    const c = cleanCourse(Object.assign({}, raw, { id, name }));
    if (!c) throw new Error('That file has no videos or problems I can use.');
    return c;
  }
  /* Give a course definition its runtime shape: namespaced ids, lookup maps, repeat detection. */
  /* Each problem gets a short permanent code, e.g. NC150-017: course prefix + its number in that course. */
  const PREFIX = { namaste: 'NM', 'strivers-a2z': 'A2Z', 'neetcode-150': 'NC150', 'blind-75': 'B75' };
  const prefixOf = (cid, name) => (Object.hasOwn(PREFIX, cid) && PREFIX[cid]) || ((String(name).match(/[A-Za-z0-9]+/g) || []).map(w => /^\d+$/.test(w) ? w : w[0]).join('').toUpperCase().slice(0, 6) || 'C');
  const codeOf = (prefix, rid) => prefix + '-' + (typeof rid === 'number' ? String(rid).padStart(3, '0') : String(rid).toUpperCase());
  function prepare(def, idx, usedPrefixes) {
    const cid = def.id || 'namaste', ns = x => x == null ? x : (cid === 'namaste' ? x : cid + ':' + x);
    const c = Object.assign({}, def, { id: cid, idx: idx || 0, color: def.color || COLORS[(idx || 0) % COLORS.length], name: def.name || 'Namaste DSA' });
    c.videos = def.videos.map(v => Object.assign({}, v, { id: ns(v.id), rid: v.id, cid }));
    c.prefix = prefixOf(cid, c.name);
    if (usedPrefixes) { const base = c.prefix; for (let n = 2; usedPrefixes.has(c.prefix); n++) c.prefix = base + n; usedPrefixes.add(c.prefix); }   // two courses never share codes
    c.problems = def.problems.map(p => Object.assign({}, p, { id: ns(p.id), rid: p.id, video: ns(p.video), cid, code: codeOf(c.prefix, p.id) }));
    c.sections = def.sections.map((x, i) => Object.assign({ id: i }, x)); c.topics = def.topics.slice();
    const first = {}; c.vById = {}; c.pById = {};
    c.videos.forEach(v => { if (first[v.title] == null) first[v.title] = v.id; v.dupOf = first[v.title] !== v.id ? first[v.title] : 0; c.vById[v.id] = v; });
    c.problems.forEach(p => { c.pById[p.id] = p; });
    return c;
  }
  /* All courses merged for id lookups (a session item id is globally unique). */
  function merge(courses) {
    const m = { videos: [], problems: [], vById: {}, pById: {}, courses, byId: {} };
    for (const c of courses) { m.byId[c.id] = c; m.videos.push(...c.videos); m.problems.push(...c.problems); Object.assign(m.vById, c.vById); Object.assign(m.pById, c.pById); }
    return m;
  }
  const customOf = (course, data) => data.custom.filter(c => c.course === course.id).map(c => ({ id: c.id, cid: course.id, topic: Math.min(c.topic, course.topics.length), name: c.name, level: c.level, companies: '', link: c.link, editorial: '', video: null, custom: true, code: codeOf(course.prefix, c.id) }));
  const allProblems = (course, data) => course.problems.concat(customOf(course, data));

  /* ---- derive(): small steps, each returns plain data. State is rebuilt from the session log every time. ---- */
  const LEVEL_NAMES = ['Easy', 'Medium', 'Hard'];
  const MAX_STREAK_DAYS = 4000;   // 4000 days ≈ 11 years of streak look-back
  const newLv = () => ({ Easy: { total: 0, solved: 0 }, Medium: { total: 0, solved: 0 }, Hard: { total: 0, solved: 0 } });
  const newTotals = () => ({ vTotal: 0, vDone: 0, vProg: 0, secTotal: 0, secCovered: 0, realDone: 0, realLeft: 0, pTotal: 0, pSolved: 0, pQueue: 0, vPrior: 0, pPrior: 0 });
  const newDay = () => ({ min: 0, vDone: 0, pSolved: 0, pMin: 0, vReal: 0, touched: 0, sessions: 0 });
  const bySession = (a, b) => { const x = a.date + (a.start || ''), y = b.date + (b.start || ''); return x < y ? -1 : x > y ? 1 : a.created - b.created; };

  /* Blank status records for every video and problem of every course. */
  function seedItems(courses, data) {
    const V = {}, P = {}, probs = [];
    for (const c of courses) {
      c.videos.forEach(v => { V[v.id] = { id: v.id, cid: c.id, status: v.dupOf ? 'repeat' : 'new', pct: 0, done: null, last: null }; });
      for (const p of allProblems(c, data)) { probs.push(p); P[p.id] = { id: p.id, cid: c.id, status: 'new', attempts: 0, minutes: 0, solved: null, result: null, last: null, revised: 0, lastRevised: null, due: null }; }
    }
    return { V, P, probs };
  }
  /* Replay the session log in time order into per-item and per-day facts. */
  function replaySessions(sessions, S, day) {
    const { V, P } = S;
    for (const s of sessions.slice().sort(bySession)) {
      const d = day(s.date); d.sessions += s.quick ? 0 : 1; d.min += sessMin(s);
      if (s.videos.length || s.problems.length) d.touched++;
      for (const e of s.videos) {
        const v = V[e.id]; if (!v || v.status === 'repeat') continue;
        if (!v.last || s.date > v.last) v.last = s.date;
        if (e.status === 'done') { if (!v.done || s.date < v.done) v.done = s.date; v.pct = 1; } else v.pct = Math.max(v.pct, e.pct);
      }
      for (const e of s.problems) {
        const p = P[e.id]; if (!p) continue;
        if (!p.last || s.date > p.last) p.last = s.date;
        d.pMin += e.minutes;
        if (e.result === 'revised' && !p.solved) { p.attempts++; p.minutes += e.minutes; p.solved = s.date; p.result = 'solved'; }
        else if (e.result === 'revised') { p.revised++; if (!p.lastRevised || s.date > p.lastRevised) p.lastRevised = s.date; }
        else {
          p.attempts++; p.minutes += e.minutes;
          if (e.result !== 'attempted') { if (!p.solved || s.date < p.solved) p.solved = s.date; p.result = e.result; }
        }
      }
    }
  }
  /* Turn the facts into a status per item, plus each solved problem's next revision date. */
  function settleStatuses(data, S) {
    const { V, P, probs } = S, st = data.settings, wipOf = f => { const s = f.st && st.statuses.find(x => x.id === f.st); return !!s && s.kind === 'progress'; };
    for (const id in V) {
      const v = V[id], f = data.flags.videos[id] || {};
      if (v.status === 'repeat') continue;
      v.prior = !!f.prior && !f.skip && !v.done;   // real work wins over a done-before flag   // done before: counts as finished, but never as study time, streak or pace
      v.status = f.skip ? 'skipped' : v.done || v.prior ? 'done' : (v.pct > 0 || v.last || wipOf(f)) ? 'progress' : 'new';
      if (v.done || v.prior) v.pct = 1;
    }
    for (const p of probs) {
      const q = P[p.id], f = data.flags.problems[p.id] || {};
      const watched = p.video && V[p.video] && V[p.video].status === 'done';
      q.prior = !!f.prior && !f.skip && !q.solved;
      q.status = f.skip ? 'skipped' : q.solved || q.prior ? 'solved' : (q.attempts > 0 || q.minutes > 0 || wipOf(f)) ? 'attempted' : watched ? 'ready' : 'new';
      if (q.solved && !q.prior) {
        const base = q.result === 'hints' || q.result === 'solution' ? 2 : st.revisionDays;
        q.due = addDays(q.lastRevised && q.lastRevised > q.solved ? q.lastRevised : q.solved, base * Math.pow(2, Math.min(q.revised, 5)));
      }
    }
  }
  /* Videos that count towards a course (not repeats, not skipped). Also credits finished videos and solved problems to their day. */
  function creditDays(courses, S, day) {
    const { V, P, probs } = S, counted = {};
    for (const c of courses) {
      counted[c.id] = c.videos.filter(v => V[v.id].status !== 'repeat' && V[v.id].status !== 'skipped');
      for (const v of counted[c.id]) { const x = V[v.id]; if (x.status !== 'done' || !x.done || x.prior) continue; const d = day(x.done); d.vDone++; d.vReal += (v.len || 0) / 60; }
    }
    for (const p of probs) { const q = P[p.id]; if (q.status === 'solved' && q.solved && !q.prior) day(q.solved).pSolved++; }
    return counted;
  }
  /* Streak across all courses. Rest days neither extend nor break it. */
  function computeStreak(days, st, today) {
    const keys = Object.keys(days).sort(), start = st.startDate || keys[0] || today;
    const isRest = d => st.dayOff === DOW[parse(d).getDay()] || st.restDays.includes(d);
    let run = 0, longest = 0, runY = 0;
    for (let d = start, i = 0; d <= today && i < MAX_STREAK_DAYS; d = addDays(d, 1), i++) {
      if (d === today) runY = run;
      if (days[d] && days[d].active) run++; else if (!isRest(d)) run = 0;
      if (run > longest) longest = run;
    }
    if (start > today) { run = 0; runY = 0; }
    const activeToday = !!(days[today] && days[today].active), restToday = isRest(today);
    const streak = { cur: (activeToday || restToday) ? run : runY, longest, activeToday, restToday, atRisk: !activeToday && !restToday && runY > 0 };
    let last = null; for (const k of keys) if (days[k].active) last = k;
    return { start, streak, last, isRest };
  }
  /* One course's totals, sections, topics, levels and pace (time-based when lessons have lengths, else item-based). */
  function courseStats(c, counted, S, today) {
    const { V, P, probs } = S;
    const X = { id: c.id, T: Object.assign(newTotals(), { vTotal: counted.length }), lv: newLv(), first: null, last: null };
    X.sec = c.sections.map(s => ({ id: s.id, name: s.name, group: s.group || '', total: 0, done: 0, secTotal: 0, covered: 0, realLeft: 0, first: null, last: null }));
    for (const v of counted) {
      const x = V[v.id], sec = X.sec[v.sec], len = v.len || 0, cov = x.status === 'done' ? len : len * x.pct, t = X.T;
      sec.total++; sec.secTotal += len; sec.covered += cov; sec.realLeft += (len - cov) / 60;
      t.secTotal += len; t.secCovered += cov; if (!x.prior) t.realDone += cov / 60; t.realLeft += (len - cov) / 60;
      if (x.prior) t.vPrior++;
      if (x.status === 'done') { sec.done++; t.vDone++; if (x.done && (!sec.first || x.done < sec.first)) sec.first = x.done; if (x.done && (!sec.last || x.done > sec.last)) sec.last = x.done; } else if (x.status === 'progress') t.vProg++;
      const fd = x.done || x.last; if (fd && (!X.first || fd < X.first)) X.first = fd; if (x.last && (!X.last || x.last > X.last)) X.last = x.last;
    }
    const blank = name => ({ name, total: 0, solved: 0, min: 0, nmin: 0 });
    X.topics = c.topics.map((n, i) => Object.assign(blank(n), { id: i })); X.topics.push(Object.assign(blank('Other (my own)'), { id: X.topics.length }));
    X.probs = probs.filter(p => p.cid === c.id);
    for (const p of X.probs) {
      const q = P[p.id], tp = X.topics[p.custom ? X.topics.length - 1 : p.topic] || X.topics[X.topics.length - 1];
      if (q.last && (!X.first || q.last < X.first)) X.first = q.last; if (q.last && (!X.last || q.last > X.last)) X.last = q.last;
      if (q.status === 'skipped') continue;
      const t = X.T; t.pTotal++; tp.total++; X.lv[p.level].total++;
      if (q.status === 'solved') { t.pSolved++; tp.solved++; X.lv[p.level].solved++; if (q.prior) t.pPrior++; if (q.minutes) { tp.min += q.minutes; tp.nmin++; } }
      if (q.status === 'ready' || q.status === 'attempted') t.pQueue++;
    }
    const t = X.T;
    X.start = X.first || today; X.elapsed = Math.max(1, diff(today, X.start) + 1);
    const itemsLeft = (t.vTotal - t.vDone) + (t.pTotal - t.pSolved), itemsDone = t.vDone + t.pSolved - t.vPrior - t.pPrior;   // pace counts only what was done here
    if (t.secTotal > 0) { X.perDay = t.realDone / X.elapsed; X.eta = t.vDone >= t.vTotal ? 'done' : X.perDay > 0 ? addDays(today, Math.ceil(t.realLeft / X.perDay)) : null; X.unit = 'hours'; }
    else { X.perDay = itemsDone / X.elapsed; X.eta = itemsLeft <= 0 && t.vTotal + t.pTotal > 0 ? 'done' : X.perDay > 0 ? addDays(today, Math.ceil(itemsLeft / X.perDay)) : null; X.unit = 'items'; }
    X.pct = (t.vTotal + t.pTotal) ? (t.vDone + t.pSolved) / (t.vTotal + t.pTotal) : 0;
    X.secDone = X.sec.filter(s => s.total && s.done >= s.total).length;
    return X;
  }

  /* Everything the UI shows comes from here. `courses` = one prepared course or an array of them.
   * Global numbers (days, streak, hours) span every course; D.per[courseId] holds each course's own totals. */
  function derive(courses, data, today) {
    courses = Array.isArray(courses) ? courses : [courses];
    const st = data.settings, days = {};
    const day = d => days[d] || (days[d] = newDay());
    const S = seedItems(courses, data);
    replaySessions(data.sessions, S, day);
    settleStatuses(data, S);
    const counted = creditDays(courses, S, day);
    for (const k in days) { const d = days[k]; d.hours = (d.min > 0 ? d.min : d.vReal + d.pMin) / 60; d.active = d.hours > 0 || d.vDone > 0 || d.pSolved > 0 || d.touched > 0; }
    const { start, streak, last, isRest } = computeStreak(days, st, today);

    const per = {}, T = Object.assign(newTotals(), { hours: 0, activeDays: 0, secDone: 0 }), lv = newLv();
    for (const c of courses) {
      const X = per[c.id] = courseStats(c, counted[c.id], S, today);
      for (const k in X.T) T[k] += X.T[k];
      T.secDone += X.secDone;
      for (const k of LEVEL_NAMES) { lv[k].total += X.lv[k].total; lv[k].solved += X.lv[k].solved; }
    }
    for (const k in days) { T.hours += days[k].hours; if (days[k].active) T.activeDays++; }
    const wk = monday(today);
    const sumRange = (a, b, f) => { let x = 0; for (let d = a; d <= b; d = addDays(d, 1)) if (days[d]) x += f(days[d]); return x; };
    const week = { start: wk, hours: sumRange(wk, today, d => d.hours), videos: sumRange(wk, today, d => d.vDone), problems: sumRange(wk, today, d => d.pSolved), active: sumRange(wk, today, d => d.active ? 1 : 0), lastHours: sumRange(addDays(wk, -7), addDays(wk, -1), d => d.hours) };
    const f0 = courses.length ? per[courses[0].id] : { sec: [], topics: [], eta: null, perDay: 0, elapsed: 1 };   /* single-course shortcuts (tests, simple callers) */
    return { V: S.V, P: S.P, days, start, streak, last, T, lv, per, week, probs: S.probs, isRest, sec: f0.sec, topics: f0.topics, eta: f0.eta, perDay: f0.perDay, elapsed: f0.elapsed };
  }

  /* Lists for the dashboard / composer */
  function resumeList(course, D) {
    return course.videos.filter(v => D.V[v.id].status === 'progress').sort((a, b) => (D.V[b.id].last || '') < (D.V[a.id].last || '') ? -1 : 1);
  }
  function nextList(course, D, data, n) {
    const mf = (data.meta && data.meta[course.id]) ? data.meta[course.id].focus : 'auto', f = mf && mf !== 'auto' ? mf : (course.id === 'namaste' ? data.settings.focusSection : 'auto'), out = [];
    for (const v of course.videos) { if (D.V[v.id].status !== 'new') continue; if (f !== 'auto' && String(v.sec) !== String(f)) continue; out.push(v); if (out.length >= n) break; }
    return out;
  }
  function queueList(D, n, cid) {
    const L = D.probs.filter(p => (!cid || p.cid === cid) && (D.P[p.id].status === 'attempted' || D.P[p.id].status === 'ready'));
    L.sort((a, b) => (D.P[a.id].status === 'attempted' ? 0 : 1) - (D.P[b.id].status === 'attempted' ? 0 : 1));
    return n ? L.slice(0, n) : L;
  }
  function dueList(D, today, cid) {
    return D.probs.filter(p => (!cid || p.cid === cid) && D.P[p.id].status === 'solved' && D.P[p.id].due && D.P[p.id].due <= today).sort((a, b) => D.P[a.id].due < D.P[b.id].due ? -1 : 1);
  }
  function daysList(D, today, n) { const out = []; for (let i = n - 1; i >= 0; i--) { const d = addDays(today, -i); out.push({ date: d, hours: D.days[d] ? D.days[d].hours : 0, vDone: D.days[d] ? D.days[d].vDone : 0 }); } return out; }
  function weeksList(D, today, n) { const out = [], w0 = monday(today); for (let i = n - 1; i >= 0; i--) { const a = addDays(w0, -7 * i); let h = 0; for (let k = 0; k < 7; k++) { const d = D.days[addDays(a, k)]; if (d) h += d.hours; } out.push({ date: a, hours: h }); } return out; }

  const api = { KINDS, DEFAULT_STATUSES, cleanStatuses, prefixOf, MAX_COURSES, vKey, cleanCourse, fromA2Z, importCourse, merge, COLORS, ymd, parse, addDays, diff, monday, toMin, hhmm, DOW, sessMin, fmtMin, defaults, normalize, prepare, allProblems, derive, resumeList, nextList, queueList, dueList, daysList, weeksList };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(typeof window !== 'undefined' ? window : globalThis);
