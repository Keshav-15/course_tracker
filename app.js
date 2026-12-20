'use strict';
/* DSA Tracker UI. No frameworks, no network except the local server. All user text goes through
 * textContent (never innerHTML), so notes/names can never inject markup. */
const K = Core;
/* ready-made courses: loaded at start as built-ins, and offered in "Add a course" when removed */
const READY = [
  { id: 'strivers-a2z', url: '/courses/strivers-a2z.json', name: "Striver's A2Z DSA", blurb: 'Full A2Z sheet with the YouTube playlist: real lecture lengths, problem links and video timestamps.' },
  { id: 'neetcode-150', url: '/courses/neetcode-150.json', name: 'NeetCode 150', blurb: '150 LeetCode problems in 18 topics, easy to hard, with NeetCode video, LeetCode, NeetCode and code links.' },
  { id: 'blind-75', url: '/courses/blind-75.json', name: 'Blind 75', blurb: 'The classic 75 interview problems with NeetCode videos and links.' }];
let course, COURSES = [], BUILTIN = [], courseSig = '', data, D, mode = 'server', today = K.ymd(new Date());
let infoCache = null, courseQ = '', courseTab = {}, statsCourse = '', pf = { course: 'all', topic: 'all', level: 'all', status: 'all', q: '' }, conflictRev = 0, forceNext = false, route = 'today', saveT = null, saveState = 'saved', conflict = false, ticker = null, secFilter = 'all';
const root = document.getElementById('root');

/* ---------- tiny DOM helper ---------- */
const PROPS = new Set(['value', 'checked', 'disabled', 'selected', 'textContent', 'className']);
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const k in (props || {})) {
    const v = props[k]; if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'style') e.setAttribute('style', v);
    else if (PROPS.has(k)) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  if (props && typeof props.onclick === 'function' && /\bclick\b/.test(props.class || '') && tag === 'div') { e.tabIndex = 0; e.setAttribute('role', 'button'); } // keyboard + screen-reader access
  for (const c of kids.flat(3)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
/* replaceChildren would print the word "null"/"false": flatten and drop empties first */
const setKids = (el, ...kids) => el.replaceChildren(...kids.flat(3).filter(c => c != null && c !== false && c !== ''));
document.addEventListener('keydown', e => { const t = e.target; if ((e.key === 'Enter' || e.key === ' ') && t.matches && t.matches('div.click[role=button]')) { e.preventDefault(); t.click(); } });
/* give each form field's <label> a for/id link so screen readers announce it (labels are built without ids) */
let fieldSeq = 0;
function labelFields(scope) {
  for (const f of scope.querySelectorAll('.fld')) {
    const lab = f.querySelector('label.f'), ctl = f.querySelector('input,select,textarea'); if (!lab || !ctl || lab.htmlFor) continue;
    if (!ctl.id) ctl.id = 'fld' + (++fieldSeq); lab.htmlFor = ctl.id;
  }
}
/* a YouTube link that starts at second `t` (when given) */
const atTime = (url, t) => t > 0 ? url + (url.includes('?') ? '&' : '?') + 't=' + Math.floor(t) : url;
/* for a partly watched video: jump to where you stopped */
/* a link's site, found from its host: logo + short name. Unknown sites get text only. */
const SITES = { 'youtube.com': ['youtube', 'YT'], 'youtu.be': ['youtube', 'YT'], 'leetcode.com': ['leetcode', 'LC'], 'neetcode.io': ['neetcode', 'NC'], 'github.com': ['github', 'CODE'], 'geeksforgeeks.org': ['geeksforgeeks', 'GFG'], 'codingninjas.com': ['codingninjas', 'CN'], 'naukri.com': ['codingninjas', 'CN'], 'takeuforward.org': ['takeuforward', 'TUF'] };
function siteOf(u, label) {
  let host = ''; try { host = new URL(u).hostname.replace(/^www\./, ''); } catch (e) { /* keep text-only */ }
  const s = Object.entries(SITES).find(([d]) => host === d || host.endsWith('.' + d));
  return { icon: s ? s[1][0] : '', name: label === 'BLOG' ? 'BLOG' : s ? s[1][1] : label };
}
const siteIcon = icon => icon ? h('img', { class: 'sico', src: '/icons/' + icon + '.png', alt: '', width: 16, height: 16, loading: 'lazy' }) : null;
function siteLink(u, label, big) { const s = siteOf(u, label); return h('a', { class: 'btn lnk' + (big ? '' : ' sm'), href: u, title: s.name, target: '_blank', rel: 'noopener noreferrer', onclick: e => e.stopPropagation() }, siteIcon(s.icon), s.name); }
const watchUrl = v => { const x = D.V[v.id]; return atTime(v.url, x && x.status === 'progress' && v.len ? v.len * x.pct : 0); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const nice = s => { const d = K.parse(s); return K.DOW[d.getDay()] + ' ' + d.getDate() + ' ' + d.toLocaleString('en', { month: 'short' }); };
const niceY = s => nice(s) + ' ' + K.parse(s).getFullYear();
const pc = x => Math.round(x * 100);
const hrs = x => (Math.round(x * 10) / 10) + 'h';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ring = (p, label, color) => h('div', { class: 'ring', style: `--p:${p};--c:${color || 'var(--accent)'}` }, h('i', null, label));
const codeTag = p => p.code ? h('code', { class: 'pcode' }, p.code) : null;
const matchP = (p, q) => p.name.toLowerCase().includes(q) || (p.code || '').toLowerCase().includes(q);
const statusPill = (st, x) => pill(x && x.prior ? 'done' : st, x && x.prior ? 'Done before' : STATUS_TXT[st]);
const pill = (cls, text) => h('span', { class: 'pill ' + cls }, text);
const STATUS_TXT = { done: 'Done', progress: 'In progress', new: 'Not started', skipped: 'Skipped', repeat: 'Repeat', solved: 'Solved', attempted: 'Attempted', ready: 'Ready' };
const vTitle = id => course.vById[id] ? course.vById[id].title : '#' + id;
const pObj = id => D.probs.find(p => String(p.id) === String(id));
const cOf = x => course.byId[x.cid] || COURSES[0];
const secName = v => (cOf(v).sections[v.sec] || { name: '' }).name;
const topicName = p => { const t = cOf(p).topics[p.topic]; return p.custom || t == null ? 'Other (my own)' : t; };
const activeCourses = () => COURSES.filter(c => !(data.meta[c.id] || {}).archived);
const multi = () => activeCourses().length > 1;
/* A short scrolling menu under (or above) a button; closes on pick, outside click or Esc. The native one fills the screen on long lists. */
let menuClose = null;   // only one menu is ever open
function openMenu(btn, opts, cur, onpick, onclose) {
  if (menuClose) menuClose();
  const r = btn.getBoundingClientRect(), below = innerHeight - r.bottom, up = below < 240 && r.top > below;
  const list = h('div', { class: 'dd-list', role: 'listbox', style: `left:${Math.max(8, Math.min(r.left, innerWidth - 230))}px;min-width:${Math.max(r.width, 170)}px;` + (up ? `bottom:${innerHeight - r.top + 4}px;max-height:${Math.min(300, r.top - 12)}px` : `top:${r.bottom + 4}px;max-height:${Math.min(300, below - 12)}px`) },
    opts.map(([v, t, note]) => h('button', { type: 'button', role: 'option', class: 'dd-opt' + (v === cur ? ' on' : ''), 'aria-selected': v === cur, onclick: e => { e.stopPropagation(); close(); onpick(v, t); } }, t, note ? h('small', null, note) : null)));
  function close() { menuClose = null; list.remove(); document.removeEventListener('click', close); document.removeEventListener('keydown', keys, true); removeEventListener('resize', close); removeEventListener('scroll', sc, true); btn.setAttribute('aria-expanded', 'false'); if (onclose) onclose(); }
  function sc(e) { if (!list.contains(e.target)) close(); }   // page scroll closes it; scrolling the list itself does not
  function keys(e) {   // Esc closes, arrows move, Tab leaves
    if (e.key === 'Escape') { e.stopPropagation(); close(); btn.focus(); return; }
    if (e.key === 'Tab') { close(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault(); const o = [...list.querySelectorAll('.dd-opt')], i = o.indexOf(document.activeElement);
    o[e.key === 'Home' ? 0 : e.key === 'End' ? o.length - 1 : e.key === 'ArrowDown' ? Math.min(o.length - 1, i + 1) : Math.max(0, i - 1)].focus();
  }
  document.body.append(list); btn.setAttribute('aria-expanded', 'true'); menuClose = close;
  setTimeout(() => { if (!list.isConnected) return; document.addEventListener('click', close); document.addEventListener('keydown', keys, true); addEventListener('resize', close); addEventListener('scroll', sc, true); const on = list.querySelector('.on') || list.querySelector('.dd-opt'); if (on) { on.scrollIntoView({ block: 'nearest' }); on.focus({ preventScroll: true }); } }, 0);
  return close;
}
function dd(opts, value, onpick, label) {
  let cur = value, closeFn = null;
  const txt = () => (opts.find(([v]) => v === cur) || opts[0])[1];
  const btn = h('button', { type: 'button', class: 'dd-btn', 'aria-haspopup': 'listbox', 'aria-label': label || undefined, onclick: () => { if (closeFn) closeFn(); else closeFn = openMenu(btn, opts, cur, (v, t) => { cur = v; btn.firstChild.textContent = t; onpick(v); }, () => { closeFn = null; }); } }, h('span', null, txt()), h('i', { class: 'dd-chev' }));
  return h('div', { class: 'dd' }, btn);
}
const ctag = c => h('span', { class: 'ctag', style: `--cc:${c.color}` }, c.name);
const hasLen = c => c.videos.some(v => v.len);
/* rebuild the runtime courses whenever the set of imported courses changes */
function syncCourses() {
  const sig = data.courses.map(c => c.id + ':' + c.videos.length + ':' + c.problems.length).join('|') + '/' + data.removed.join(',');
  if (sig === courseSig) return; courseSig = sig;
  const mine = new Set(data.courses.map(c => c.id));
  const defs = BUILTIN.filter(d => !data.removed.includes(d.id) && !mine.has(d.id)).concat(data.courses);   // built-ins first, unless the user deleted them
  const used = new Set(); COURSES = defs.map((d, i) => K.prepare(d, i, used)); course = K.merge(COURSES);
}
const lenMin = v => (v.len || 0) / 60;   // video length: the tracker does not assume a playback speed

/* ---------- persistence ---------- */
function setSave(s) { saveState = s; const e = document.getElementById('savestat'); if (e) paintSave(e); }
function paintSave(e) {
  e.className = 'save' + (saveState === 'error' ? ' err' : '');
  setKids(e, h('b', null, saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'NOT SAVED' : mode === 'server' ? 'Saved ✓' : 'Saved in browser'),
    h('div', null, mode === 'server' ? 'to your PC file' : 'server not running'));
}
function save() { clearTimeout(saveT); setSave('saving'); saveT = setTimeout(flush, 250); }
let inflight = false, dirty = false;
async function flush() {
  clearTimeout(saveT); saveT = null;
  if (conflict) return;
  if (inflight) { dirty = true; return; }
  const body = JSON.stringify(data);
  if (mode !== 'server') { try { localStorage.setItem('dsa-tracker', body); setSave('saved'); } catch (e) { setSave('error'); } return; }
  inflight = true;
  try {
    const r = await fetch('/api/data', { method: 'PUT', headers: Object.assign({ 'Content-Type': 'application/json', 'X-Base-Rev': String(data.rev) }, forceNext ? { 'X-Force': '1' } : {}), body, keepalive: body.length < 60000 });
    if (r.status === 409) { conflict = true; conflictRev = (await r.json().catch(() => ({}))).rev; setSave('error'); render(); return; }
    if (r.status >= 400 && r.status < 500) { setSave('error'); toast('Could not save: the server refused the data (' + r.status + '). Your edits are still on this page.'); return; } // retrying a 4xx never helps
    if (!r.ok) throw new Error(r.status);
    forceNext = false; data.rev = (await r.json()).rev; localStorage.removeItem('dsa-tracker'); setSave(dirty ? 'saving' : 'saved');
  } catch (e) { setSave('error'); dirty = true; clearTimeout(saveT); saveT = setTimeout(flush, 4000); }
  finally { inflight = false; if (dirty && !conflict && !saveT) { dirty = false; flush(); } }
}
const flushIfPending = () => { if (saveT || dirty || saveState === 'error') flush(); };
window.addEventListener('pagehide', flushIfPending);
document.addEventListener('visibilitychange', () => { if (document.hidden) flushIfPending(); }); // large bodies cannot use keepalive, so save as soon as the tab is hidden
/* ---------- levels, badges, celebration ---------- */
const LEVELS = [['Newcomer', 0], ['Loop learner', 100], ['Array adept', 250], ['Pointer pro', 450], ['Recursion ranger', 700], ['Hash hero', 1000], ['Tree climber', 1400], ['DP dreamer', 1900], ['Graph guru', 2500], ['DSA master', 3200]];
function levelInfo() {
  const T = D.T, xp = (T.vDone - T.vPrior) * 10 + (T.pSolved - T.pPrior) * 15 +   // earlier study earns no XP
    T.activeDays * 5 + Math.floor(T.hours) * 2;
  let i = 0; while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1][1]) i++;
  const lo = LEVELS[i][1], hi = LEVELS[i + 1] ? LEVELS[i + 1][1] : lo;
  return { xp, n: i + 1, name: LEVELS[i][0], next: LEVELS[i + 1] ? LEVELS[i + 1][0] : null, pct: hi > lo ? clamp((xp - lo) / (hi - lo), 0, 1) : 1, toNext: Math.max(0, hi - xp) };
}
function badgeList() {
  const T = D.T, s = D.streak, secDone = T.secDone;
  const own = { vDone: T.vDone - T.vPrior, pSolved: T.pSolved - T.pPrior };   // earlier study earns no badges
  const B = (id, e, name, desc, cur, goal) => ({ id, e, name, desc, cur: Math.min(cur, goal), goal, got: cur >= goal });
  return [B('v1', '🌱', 'First step', 'Finish 1 video', own.vDone, 1), B('v10', '📺', 'On a roll', 'Finish 10 videos', own.vDone, 10), B('v50', '🎬', 'Binge learner', 'Finish 50 videos', own.vDone, 50), B('v130', '🏔', 'Halfway there', 'Finish 130 videos', own.vDone, 130),
    B('p1', '🧩', 'First solve', 'Solve 1 problem', own.pSolved, 1), B('p10', '⚡', 'Problem solver', 'Solve 10 problems', own.pSolved, 10), B('p50', '🔥', 'Code warrior', 'Solve 50 problems', own.pSolved, 50), B('p100', '👑', 'Century', 'Solve 100 problems', own.pSolved, 100),
    B('s3', '🔥', 'Warming up', '3-day streak', s.longest, 3), B('s7', '🚀', 'Week streak', '7-day streak', s.longest, 7), B('s30', '💎', 'Unstoppable', '30-day streak', s.longest, 30),
    B('h10', '⏱', 'Ten hours', 'Study 10 hours', Math.floor(T.hours), 10), B('h50', '🏋', 'Fifty hours', 'Study 50 hours', Math.floor(T.hours), 50), B('sec1', '🏁', 'Section clear', 'Complete a section', secDone, 1), B('sec5', '🗺', 'Explorer', 'Complete 5 sections', secDone, 5)];
}
let seenBadges = null, seenLevel = 0;
function confetti() {
  const cols = ['#7c5cff', '#ff7a1a', '#2ad4a0', '#ffc857', '#5b9bff', '#ff5d8f'];
  for (let i = 0; i < 46; i++) { const c = h('i', { class: 'confetti', style: `left:${Math.random() * 100}vw;background:${cols[i % cols.length]};--dx:${(Math.random() - .5) * 240}px;--rot:${Math.random() * 720}deg;animation-delay:${Math.random() * .35}s` }); document.body.append(c); setTimeout(() => c.remove(), 2400); }
}
function celebrate() {
  const L = levelInfo(), now = badgeList().filter(b => b.got).map(b => b.id), fresh = seenBadges ? now.filter(x => !seenBadges.includes(x)) : [];
  const up = seenBadges && L.n > seenLevel;
  seenBadges = now; seenLevel = L.n;
  if (!fresh.length && !up) return;
  const bs = badgeList().filter(b => fresh.includes(b.id));
  document.querySelectorAll('.cele').forEach(x => x.remove());
  const el = h('div', { class: 'cele', role: 'status' }, up ? '🎉 Level ' + L.n + ' · ' + L.name : bs[0].e + ' ' + bs[0].name, h('small', null, up && bs.length ? 'Also unlocked: ' + bs.map(b => b.name).join(', ') : bs.length ? bs[0].desc + (bs.length > 1 ? ' · +' + (bs.length - 1) + ' more' : '') : 'Keep it up!'));
  document.body.append(el); confetti(); setTimeout(() => el.remove(), 4200);
}
function greeting() { const hr = new Date().getHours(); return hr < 5 ? 'Late night' : hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening'; }
function motive() {
  const s = D.streak, T = D.T, g = data.settings.dailyHours, td = D.days[today] ? D.days[today].hours : 0;
  if (!data.sessions.length) return 'Log your first session to start your streak.';
  if (s.restToday) return 'Rest day. Your streak is paused, not broken.';
  if (g && td >= g) return 'Daily goal reached. Anything more is a bonus.';
  if (s.activeToday) return g ? Math.max(1, Math.round((g - td) * 60)) + ' min to your daily goal.' : 'Nice work today.';
  if (s.atRisk) return 'Study a little today to keep your ' + s.cur + '-day streak.';
  return T.vDone ? 'Pick up where you left off.' : 'Start with the first video.';
}
let edits = 0;   // counts every data change, so an old Undo can tell it is out of date
function commit(noRender) {
  edits++;
  today = K.ymd(new Date()); syncCourses(); D = K.derive(COURSES, data, today); applyTheme(); save(); if (!noRender) render(); celebrate();
}
function applyTheme() {
  const t = data.settings.theme, dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme:dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

/* ---------- toast / undo / modal / menu ---------- */
let toastT = null;
function toast(msg, undo) {
  document.querySelectorAll('.toast').forEach(x => x.remove()); clearTimeout(toastT); const e0 = edits;   // Undo only works while nothing else has changed
  const t = h('div', { class: 'toast', role: 'status' }, h('span', null, msg),
    undo && h('button', { onclick: () => { t.remove(); if (edits !== e0) { toast('Too much changed since then to undo.'); return; } undo(); } }, 'Undo'));
  document.body.append(t); toastT = setTimeout(() => t.remove(), undo ? 7000 : 3000);
}
const snap = (withActive, withCourses) => JSON.stringify(Object.assign({ s: data.sessions, f: data.flags, c: data.custom, st: withCourses ? data.settings : { lastCourse: data.settings.lastCourse } }, withActive ? { a: data.active } : {}, withCourses ? { co: data.courses, me: data.meta, rm: data.removed } : {}));
const restore = j => { const o = JSON.parse(j); data.sessions = o.s; data.flags = o.f; data.custom = o.c; if (o.st) Object.assign(data.settings, o.st); if ('a' in o) data.active = o.a; if (o.co) { data.courses = o.co; data.meta = o.me; data.removed = o.rm || []; } commit(); };
function modal(title, build, opts = {}) {
  const prev = document.activeElement;
  const isDirty = () => !!(opts.dirty && opts.dirty());
  const scrim = h('div', { class: 'scrim', onmousedown: e => { if (e.target === scrim && !opts.sticky && !isDirty()) close(); } });
  function close() { scrim.remove(); document.removeEventListener('keydown', esc); if (opts.onClose) opts.onClose(); if (prev && prev.focus) prev.focus(); }
  function esc(e) {
    if (e.key === 'Tab' && document.body.contains(scrim) && scrim === [...document.querySelectorAll('.scrim')].pop()) { /* keep focus inside the top dialog */
      const f = [...m.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex="0"]')].filter(x => x.offsetParent);
      if (!f.length) return; const a = f[0], z = f[f.length - 1];
      if (!m.contains(document.activeElement)) { e.preventDefault(); a.focus(); } else if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
      return;
    }
    if (e.key === 'Escape' && document.body.contains(scrim) && scrim === [...document.querySelectorAll('.scrim')].pop()) { if (isDirty() && !confirm('Discard this session? Your selections will be lost.')) return; close(); } }
  document.addEventListener('keydown', esc);
  const m = h('div', { class: 'modal' + (opts.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
  scrim.append(m); document.body.append(scrim);
  const api = { close, redraw: () => { const sc = m.querySelector('.body'), top = sc ? sc.scrollTop : 0, ch = m.querySelector('.chips.scroll'), left = ch ? ch.scrollLeft : 0, db = m.querySelector('.dbody'), dtop = db ? db.scrollTop : 0; setKids(m, ...build(api).filter(Boolean)); labelFields(m); const nb = m.querySelector('.body'); if (nb) nb.scrollTop = top; const nc = m.querySelector('.chips.scroll'); if (nc) nc.scrollLeft = left; const nd = m.querySelector('.dbody'); if (nd) nd.scrollTop = dtop; }, el: m };
  api.redraw(); const first = m.querySelector('[autofocus]'); if (first) first.focus();
  return api;
}
const stars = (val, set) => h('div', { class: 'stars', role: 'group', 'aria-label': 'rating' }, [1, 2, 3, 4, 5].map(n =>
  h('button', { type: 'button', class: n <= val ? 'on' : '', 'aria-label': n + ' stars', 'aria-pressed': n <= val ? 'true' : 'false', onclick: () => set(n === val ? 0 : n) }, '★')));

/* ---------- actions on data ---------- */
function newSession(o) { return Object.assign({ id: uid(), date: K.ymd(new Date()), start: '', end: '', breakMin: 0, minutes: 0, type: '', focus: 0, note: '', quick: true, created: Date.now(), videos: [], problems: [] }, o); }
/* one tap = "I did this": solving a sheet-style problem also marks its video watched */
function solveItems(p) {
  const o = { problems: [{ id: String(p.id), result: 'solved', minutes: 0 }] };
  if (cOf(p).aligned && p.video && D.V[p.video] && D.V[p.video].status !== 'done' && D.V[p.video].status !== 'skipped') o.videos = [{ id: p.video, status: 'done', pct: 1 }];
  return o;
}
/* what to do next in a course: sheet-style courses go in sheet order, others use the watched-then-solve queue */
function nextProblems(c, n) {
  if (c.aligned) return D.per[c.id].probs.filter(p => ['new', 'ready', 'attempted'].includes(D.P[p.id].status)).slice(0, n);
  return K.queueList(D, n, c.id);
}
function quickLog(msg, o) { const before = snap(); data.sessions.push(newSession(o)); commit(); toast(msg, () => restore(before)); }
function purge(kind, id) {
  const before = snap();
  data.sessions.forEach(s => { s[kind] = s[kind].filter(e => String(e.id) !== String(id)); });
  data.sessions = data.sessions.filter(s => !(s.quick && !s.videos.length && !s.problems.length));
  commit(); toast('Progress reset', () => restore(before));
}
function flag(kind, id, patch) { flagQuiet(kind, id, patch); commit(); }
/* "done before": already known from earlier study. Counts as finished but adds no time, streak or pace. A sheet-style problem carries its video with it. */
function setPrior(items, on) {
  for (const p of items) { flagQuiet('problems', p.id, { prior: on }); if (p.video && cOf(p).aligned) flagQuiet('videos', p.video, { prior: on }); }
  commit();
}

/* ---------- workflow statuses (Jira-style) ----------
   The menu on every video/problem lists the statuses from Settings. Each has a kind (todo, progress, done, prior, skip) that decides how it counts. */
const stList = () => data.settings.statuses;
const RESULT_TXT = { attempted: 'Attempted', solved: 'Solved', hints: 'Needed hints', solution: 'Saw solution', revised: 'Revised' };
const entryName = k => (stList().find(y => y.kind === (k === 'done' ? 'done' : 'progress')) || { name: STATUS_TXT[k] }).name;   // session entries use your status names
const KIND_NAME = { todo: 'Not started', progress: 'In progress', done: 'Done', prior: 'Done before', skip: 'Skipped' };
const KIND_CLS = { todo: 'new', progress: 'progress', done: 'done', prior: 'done', skip: 'skipped' };
const kindOfState = x => x.prior ? 'prior' : x.status === 'skipped' ? 'skip' : x.status === 'done' || x.status === 'solved' ? 'done' : x.status === 'progress' || x.status === 'attempted' ? 'progress' : 'todo';
function statusOf(type, id, x) {
  const k = kindOfState(x), f = data.flags[type][id] || {}, list = stList();
  return { k, s: list.find(y => y.id === f.st && y.kind === k) || list.find(y => y.kind === k) };   // a deleted or mismatched status falls back to the kind's main one
}
function setStatus(type, item, sid, after) {
  const s = stList().find(y => y.id === sid); if (!s) return;
  const isP = type === 'problems', x = isP ? D.P[item.id] : D.V[item.id], cur = kindOfState(x), before = snap(false, true);
  if (statusOf(type, item.id, x).s.id === sid) return;   // already in this status
  const main = stList().find(y => y.kind === s.kind) === s, aligned = isP && cOf(item).aligned && item.video;
  flagQuiet(type, item.id, { skip: false, prior: false, st: s.kind === 'progress' || !main ? s.id : '' });
  if (aligned && s.kind !== 'prior') flagQuiet('videos', item.video, { prior: false });
  if ((s.kind === 'todo' && cur !== 'todo') || ((s.kind === 'progress' || s.kind === 'prior') && cur === 'done') || (s.kind === 'progress' && cur === 'prior')) {   // moving back: drop the logged progress (Undo brings it back)
    const drop = [[type, item.id]].concat(aligned && s.kind === 'todo' && cur !== 'todo' ? [['videos', item.video]] : []);   // a sheet-style tick covers the video too
    data.sessions.forEach(e => { for (const [t, id] of drop) e[t] = e[t].filter(y => String(y.id) !== String(id)); }); data.sessions = data.sessions.filter(e => !(e.quick && !e.videos.length && !e.problems.length)); }
  if (s.kind === 'done' && cur !== 'done') data.sessions.push(newSession(isP ? solveItems(item) : { videos: [{ id: item.id, status: 'done', pct: 1 }] }));
  if (s.kind === 'prior') { flagQuiet(type, item.id, { prior: true }); if (aligned) flagQuiet('videos', item.video, { prior: true }); }
  if (s.kind === 'skip') flagQuiet(type, item.id, { skip: true });
  commit(); toast('Status: ' + s.name, () => restore(before)); if (after) after();
}
/* Split status button, like Jira: tap the name to move to the next status, tap the arrow to pick any status. */
function nextStatus(s) {
  const flow = stList().filter(y => y.kind === 'todo' || y.kind === 'progress' || y.kind === 'done'), i = flow.findIndex(y => y.id === s.id);
  return i < 0 ? flow.find(y => y.kind === 'progress') : flow[i + 1] || null;   // from Done there is no next: the arrow is the way out
}
/* a video's status inside the Log session drawer: every status you have set up. Done and in-progress kinds are logged in the session, the others (not started, done before, skipped) are applied when you save. */
function entryBtn(v, id, redraw) {
  const list = stList(), main = k => list.find(y => y.kind === k), cur = v.sid && list.find(y => y.id === v.sid) || (v.status === 'done' ? main('done') : v.status === 'progress' ? main('progress') : null) || main('todo');
  const nx = cur.kind === 'progress' ? main('done') : cur.kind === 'todo' ? main('progress') : null;
  return splitBtn({ name: cur.name, cls: KIND_CLS[cur.kind], next: nx, cur: cur.id, opts: list.map(y => [y.id, y.name, y.kind === 'prior' ? 'counts as done, no study time' : y.kind === 'skip' ? 'left out of the plan' : '']),
    pick: sid => { const y = list.find(z => z.id === sid); v.sid = sid; v.status = y.kind === 'done' ? 'done' : y.kind === 'progress' ? 'progress' : 'other';
      if (v.status === 'progress' && (!v.pct || v.pct >= 1)) v.pct = Math.max(0.5, (D.V[id] && D.V[id].pct < 1 ? D.V[id].pct : 0.5)); redraw(); } });
}
/* One split button for every status-like choice: tap the name = next step, arrow = pick from the list. o: { name, cls, next:{id,name}|null, opts:[[id,label,note]], cur, pick(id) } */
function splitBtn(o) {
  let close = null;
  const menu = e => { e.stopPropagation(); if (close) close(); else close = openMenu(wrap, o.opts, o.cur, id => o.pick(id), () => { close = null; }); };
  const main = h('button', { type: 'button', class: 'st-main', title: o.next ? 'Move to "' + o.next.name + '"' : 'Pick a status', onclick: e => { if (o.next) { e.stopPropagation(); o.pick(o.next.id); } else menu(e); } }, o.name);
  const arrow = h('button', { type: 'button', class: 'st-arrow', 'aria-haspopup': 'listbox', 'aria-label': 'Choose status', onclick: menu }, h('i', { class: 'dd-chev sm' }));
  const wrap = h('span', { class: 'pill st-split ' + o.cls, onclick: e => e.stopPropagation() }, main, arrow);
  return wrap;
}
function statusBtn(type, item, x, after) {
  if (x.status === 'repeat') return statusPill(x.status, x);
  const { k, s } = statusOf(type, item.id, x), nx = nextStatus(s);
  return splitBtn({ name: k === 'todo' && x.status === 'ready' && s === stList().find(y => y.kind === 'todo') ? 'Ready' : s.name, cls: KIND_CLS[k], next: nx, cur: s.id,
    opts: stList().map(y => [y.id, y.name, y.kind === 'prior' ? 'counts as done, no study time' : '']), pick: sid => setStatus(type, item, sid, after) });
}
function editStatuses(msg, fn) { const before = snap(false, true); fn(); commit(); toast(msg, () => restore(before)); }
function deleteStatus(id) {
  const list = stList(), i = list.findIndex(y => y.id === id), s = list[i], same = list.filter(y => y.kind === s.kind);
  if (same.length < 2) { toast('Keep at least one "' + KIND_NAME[s.kind] + '" status.'); return; }
  const before = snap(false, true), fb = list.slice(0, i).reverse().find(y => y.kind === s.kind) || list.slice(i + 1).find(y => y.kind === s.kind);   // the status just before it, else the next one of its kind
  for (const t of ['videos', 'problems']) for (const key of Object.keys(data.flags[t])) { const f = data.flags[t][key]; if (f.st === id) { if (fb.kind === 'progress' || list.find(y => y.kind === fb.kind) !== fb) f.st = fb.id; else delete f.st; if (!Object.keys(f).length) delete data.flags[t][key]; } }
  data.settings.statuses = list.filter(y => y.id !== id); commit(); toast('Removed "' + s.name + '". Its items moved to "' + fb.name + '".', () => restore(before));
}
function setPriorVideos(vs, on) { for (const v of vs) flagQuiet('videos', v.id, { prior: on }); commit(); }
function flagQuiet(kind, id, patch) {
  const f = data.flags[kind][id] || (data.flags[kind][id] = {}); Object.assign(f, patch);
  for (const k of Object.keys(f)) if (f[k] === '' || f[k] === false || f[k] === 0 || f[k] == null) delete f[k];
  if (!Object.keys(f).length) delete data.flags[kind][id];
}

/* ---------- timer ---------- */
const elapsedMs = a => { const now = Date.now(); return now - a.startedAt - (a.breakMs || 0) - (a.pausedAt ? now - a.pausedAt : 0); };
const clock = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return String(Math.floor(s / 3600)).padStart(2, '0') + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
function startTimer() { if (!data.active) { data.active = { startedAt: Date.now(), breakMs: 0, pausedAt: 0, draft: null }; commit(); } openComposer(); }
function togglePause() { const a = data.active; if (!a) return; if (a.pausedAt) { a.breakMs += Date.now() - a.pausedAt; a.pausedAt = 0; } else a.pausedAt = Date.now(); commit(); }
function discardTimer() { if (confirm('Discard the running session? Nothing will be saved.')) { data.active = null; commit(); } }

/* ---------- composer: the "Log session" flow ---------- */
function todayStrip() {
  const d = D.days[today], L = data.sessions.filter(x => x.date === today);
  if (!d || !L.length) return null;
  return h('div', { class: 'banner', style: 'margin-bottom:12px' }, 'Today so far: ', h('b', null, hrs(d.hours)), ' · ' + d.vDone + ' video' + (d.vDone === 1 ? '' : 's') + ' · ' + d.pSolved + ' solved · ' + L.length + ' entr' + (L.length === 1 ? 'y' : 'ies'));
}
/* Initial form state for the log/edit dialog: from a session being edited, the running timer's draft, or the caller's preselection. */
function composerState(init, ed, act, dr) {
  return {
    date: ed ? ed.date : (init.date || K.ymd(new Date())),
    mode: ed ? (ed.start ? 'times' : ed.minutes ? 'minutes' : 'times') : act ? 'timer' : 'times',
    start: ed ? ed.start : '', end: ed ? ed.end : '', breakMin: ed ? ed.breakMin : 0, minutes: ed ? ed.minutes : 0,
    vids: new Map((ed ? ed.videos : dr ? dr.videos || [] : init.videos || []).map(e => [e.id, { status: e.status, pct: e.pct, sid: e.sid }])),
    probs: new Map((ed ? ed.problems : dr ? dr.problems || [] : init.problems || []).map(e => [String(e.id), { result: e.result, minutes: e.minutes }])),
    focus: ed ? ed.focus : dr ? dr.focus : 0, note: ed ? ed.note : dr ? dr.note : '', tab: init.tab || 'videos', q: '', sec: 'all', topic: 'all', drawer: false, err: '',
    cid: init.cid || (() => { const f = (init.videos && init.videos[0] && course.vById[init.videos[0].id]) || (init.problems && init.problems[0] && pObj(init.problems[0].id)); const ids = activeCourses().map(c => c.id); return f ? f.cid : ids.includes(data.settings.lastCourse) ? data.settings.lastCourse : ids[0] || 'namaste'; })()
  };
}
const MAX_SESSION_MIN = 720, DAY_MIN = 1440;   // a single session is at most 12 h; a day has 1440 min
function composerMinutes(st, act) {
  if (st.mode === 'timer') return Math.round(elapsedMs(act) / 60000);
  if (st.mode === 'minutes') return Math.max(0, +st.minutes || 0);
  return st.start && st.end ? K.sessMin({ start: st.start, end: st.end, breakMin: st.breakMin }) : 0;
}
/* "3 videos (2h course → 1h real) · 2 problems" for the footer */
function composerSummary(st) {
  let c = 0, r = 0, nd = 0; for (const [id, v] of st.vids) { const x = course.vById[id]; if (!x || !x.len || v.status === 'other') continue; const f = v.status === 'done' ? 1 - (D.V[id] && D.V[id].status === 'progress' ? D.V[id].pct : 0) : v.pct; c += x.len / 60 * f; r += lenMin(x) * f; nd++; }
  const parts = []; if (st.vids.size) parts.push(st.vids.size + ' video' + (st.vids.size > 1 ? 's' : '') + (nd ? ' (' + K.fmtMin(c) + ' of video)' : '')); if (st.probs.size) parts.push(st.probs.size + ' problem' + (st.probs.size > 1 ? 's' : ''));
  return parts.join(' · ');
}
/* Empty string when the date and times are acceptable, else a message for the user. */
function composerTimeError(st, todayYmd) {
  if (st.mode !== 'timer' && st.date > K.ymd(new Date())) return 'That date is in the future.';
  if (st.mode !== 'times' || !st.start || !st.end) return '';
  const raw = K.toMin(st.end) - K.toMin(st.start);
  if (raw === 0) return 'Start and end are the same time.';
  if (raw < 0 && raw + DAY_MIN > MAX_SESSION_MIN) return 'End time is before the start time. (A session past midnight is fine, but it can be at most 12 hours.)';
  if (st.date === todayYmd && raw > 0) { const n = new Date(); if (K.toMin(st.end) > n.getHours() * 60 + n.getMinutes() + 1) return 'End time is in the future.'; }
  return '';
}
function openComposer(init = {}) {
  if (!COURSES.length) { toast('Add a course first (Courses tab), then log your study.'); return; }
  const ed = init.session || null, act = !ed ? data.active : null, dr = act && act.draft;
  const st = composerState(init, ed, act, dr);
  if (act && (init.videos || init.problems)) { (init.videos || []).forEach(e => st.vids.set(e.id, { status: e.status, pct: e.pct })); (init.problems || []).forEach(e => st.probs.set(String(e.id), { result: e.result, minutes: e.minutes })); if (init.tab) st.tab = init.tab; }
  const persistDraft = () => { if (act) { act.draft = { videos: [...st.vids].map(([id, v]) => ({ id, ...v })), problems: [...st.probs].map(([id, v]) => ({ id, ...v })), focus: st.focus, note: st.note }; save(); } };
  const minutesNow = () => composerMinutes(st, act);
  const selTotals = () => composerSummary(st);
  const hasItems = () => st.vids.size + st.probs.size > 0;
  const hm = mm => { mm = ((mm % 1440) + 1440) % 1440; return String(Math.floor(mm / 60)).padStart(2, '0') + ':' + String(mm % 60).padStart(2, '0'); };
  const setDuration = n => {
    if (st.start) st.end = hm(K.toMin(st.start) + n);
    else if (st.end) st.start = hm(K.toMin(st.end) - n);
    else { const nw = new Date(), e = nw.getHours() * 60 + nw.getMinutes(); st.end = hm(e); st.start = hm(e - n); }
    m.redraw();
  };
  const timeErr = () => composerTimeError(st, today);
  const canSave = () => !timeErr() && (st.mode === 'timer' || minutesNow() > 0 || hasItems());
  const add = (kind, id) => {
    if (kind === 'v') st.vids.set(id, { status: 'done', pct: 1 });
    else { const p = D.P[id]; st.probs.set(String(id), { result: p && p.status === 'solved' ? 'revised' : 'solved', minutes: 0 });
      const po = pObj(id), c = po && cOf(po); if (c && c.aligned && po.video && !st.vids.has(po.video) && D.V[po.video] && D.V[po.video].status !== 'done') st.vids.set(po.video, { status: 'done', pct: 1 }); }
    persistDraft(); m.redraw();
  };
  function doSave() {
    data.settings.lastCourse = st.cid;
    const ws = { id: ed ? ed.id : uid(), date: st.date, start: '', end: '', breakMin: 0, minutes: 0, focus: st.focus, note: st.note.trim(), created: ed ? ed.created : Date.now(), quick: false };
    if (st.mode === 'timer' && elapsedMs(act) / 60000 > MAX_SESSION_MIN) { const nw = new Date(); st.mode = 'times'; st.date = K.ymd(new Date(act.startedAt)); st.start = K.hhmm(new Date(act.startedAt)); st.end = K.hhmm(nw); st.breakMin = 0; st.err = 'This timer ran for over 12 hours (left running?). Set the real start and end times, then save.'; return m.redraw(); }
    if (st.mode === 'timer') { const n = new Date(); ws.start = K.hhmm(new Date(act.startedAt)); ws.end = K.hhmm(n); ws.breakMin = Math.round(((act.breakMs || 0) + (act.pausedAt ? Date.now() - act.pausedAt : 0)) / 60000); ws.date = K.ymd(new Date(act.startedAt)); }
    else if (st.mode === 'times') { if (timeErr()) { st.err = timeErr(); return m.redraw(); } if ((st.start && !st.end) || (!st.start && st.end)) { st.err = 'Enter both a start and an end time, or switch to "Just minutes".'; return m.redraw(); } ws.start = st.start; ws.end = st.end; ws.breakMin = +st.breakMin || 0; }
    else ws.minutes = Math.max(0, +st.minutes || 0);
    ws.quick = !(ws.start || ws.minutes || ws.note || ws.focus);
    const later = [...st.vids].filter(([id, v]) => v.status === 'other');   // not started / done before / skipped: applied after saving
    ws.videos = [...st.vids].filter(([id, v]) => v.status !== 'other').map(([id, v]) => ({ id, status: v.status, pct: v.status === 'done' ? 1 : v.pct }));
    ws.problems = [...st.probs].map(([id, v]) => ({ id, result: v.result, minutes: +v.minutes || 0 }));
    ws.type = ws.videos.length && ws.problems.length ? 'Mixed' : ws.problems.length ? 'Problems' : ws.videos.length ? 'Videos' : 'Study';
    if (!ws.quick && !ws.start && !ws.minutes) { st.err = 'Add some time or an item first.'; return m.redraw(); }
    const before = snap(true);
    const nothing = ws.quick && !ws.videos.length && !ws.problems.length && later.length;   // only status changes: no empty session
    if (nothing) { if (ed) data.sessions = data.sessions.filter(s => s.id !== ed.id); } else if (ed) data.sessions = data.sessions.map(s => s.id === ed.id ? ws : s); else data.sessions.push(ws);
    if (act) data.active = null;
    commit(); m.close();
    later.forEach(([id, v]) => { const it = course.vById[id]; if (it && v.sid) setStatus('videos', it, v.sid); });
    toast(ed ? 'Session updated' : `Saved · ${K.fmtMin(K.sessMin(ws))}${D.streak.cur ? ' · 🔥 ' + D.streak.cur + '-day streak' : ''}`, () => restore(before));
  }
  const m = modal(ed ? 'Edit session' : 'Log session', api => {
    const m = api; // the outer m is not assigned yet during the first build
    const mins = minutesNow();
    const timeBlock = st.mode === 'timer'
      ? h('div', { class: 'hero' + (act.pausedAt ? ' paused' : '') },
        h('div', { class: 'hl' }, act.pausedAt ? '⏸ Paused' : '● Recording'), h('div', { class: 'clock tick' }, clock(elapsedMs(act))),
        h('div', { class: 'hs' }, 'Started ' + K.hhmm(new Date(act.startedAt)) + (act.breakMs || act.pausedAt ? ' · breaks excluded' : '')),
        h('button', { class: 'btn big' + (act.pausedAt ? ' pri' : ''), onclick: () => { togglePause(); m.redraw(); } }, act.pausedAt ? '▶ Resume' : '⏸ Take a break'))
      : st.mode === 'times'
        ? h('div', { class: 'three' },
          h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Start'), h('input', { type: 'time', value: st.start, onchange: e => { st.start = e.target.value; m.redraw(); } })),
          h('div', { class: 'fld' }, h('label', { class: 'f' }, 'End'), h('input', { type: 'time', value: st.end, onchange: e => { st.end = e.target.value; m.redraw(); } })),
          h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Break (min)'), h('input', { type: 'number', min: 0, max: 600, value: st.breakMin || '', placeholder: '0', onchange: e => { st.breakMin = clamp(+e.target.value || 0, 0, 600); m.redraw(); } })))
        : h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Minutes studied'), h('input', { type: 'number', min: 0, max: 1440, value: st.minutes || '', placeholder: 'e.g. 90', onchange: e => { st.minutes = clamp(+e.target.value || 0, 0, 1440); m.redraw(); } }));
    const modeSeg = h('div', { class: 'seg' }, (act ? [['timer', 'Timer']] : []).concat([['times', 'Start / end'], ['minutes', 'Just minutes']]).map(([k, t]) =>
      h('button', { type: 'button', class: st.mode === k ? 'on' : '', onclick: () => { st.mode = k; m.redraw(); } }, t)));
    const picks = new Map();
    for (const [id, v] of st.vids) picks.set('v:' + id, h('div', { class: 'pick' },
      h('div', { class: 'head' }, h('b', null, vTitle(id)), entryBtn(v, id, () => { persistDraft(); m.redraw(); }),
        h('button', { class: 'x', 'aria-label': 'Remove', onclick: () => { st.vids.delete(id); persistDraft(); m.redraw(); } }, '×')),
      v.status === 'progress' && h('div', { class: 'gap', style: 'margin-top:8px' }, h('span', { class: 'tiny muted' }, 'Watched'), h('input', { type: 'range', min: 5, max: 95, step: 5, value: Math.round(v.pct * 100), oninput: e => { v.pct = e.target.value / 100; e.target.nextSibling.textContent = e.target.value + '%'; }, onchange: persistDraft }), h('b', { class: 'tiny' }, Math.round(v.pct * 100) + '%'))));
    for (const [id, v] of st.probs) { const p = pObj(id); picks.set('p:' + id, h('div', { class: 'pick' },
      h('div', { class: 'head' }, h('b', null, p ? p.name : '#' + id),
        splitBtn({ name: RESULT_TXT[v.result] || 'Solved', cls: v.result === 'attempted' ? 'progress' : 'done', next: v.result === 'attempted' ? { id: 'solved', name: RESULT_TXT.solved } : null, cur: v.result,
          opts: Object.entries(RESULT_TXT), pick: k => { v.result = k; persistDraft(); m.redraw(); } }),
        h('input', { type: 'number', min: 0, max: 1000, placeholder: 'min', style: 'width:70px', value: v.minutes || '', onchange: e => { v.minutes = clamp(+e.target.value || 0, 0, 1000); persistDraft(); } }),
        h('button', { class: 'x', 'aria-label': 'Remove', onclick: () => { st.probs.delete(id); persistDraft(); m.redraw(); } }, '×')))); }
    /* suggestions */
    const q = st.q.trim().toLowerCase(), sug = [], CC = course.byId[st.cid] || COURSES[0], S = D.per[CC.id];
    if (multi()) sug.push(h('div', { class: 'chips', style: 'margin-bottom:8px' }, activeCourses().map(c => h('button', { type: 'button', class: 'chip cc' + (c.id === st.cid ? ' on' : ''), style: `--cc:${c.color}`, onclick: () => { st.cid = c.id; st.sec = 'all'; st.topic = 'all'; st.q = ''; if (!c.videos.length && st.tab === 'videos') st.tab = 'problems'; else if (!c.problems.length && !data.custom.some(x => x.course === c.id) && st.tab === 'problems') st.tab = 'videos'; m.redraw(); } }, h('i', { class: 'cdot' }), c.name))));
    const row = (title, sub, status, toggle, added, sb) => h('div', { class: 'row click' + (added ? ' added' : ''), onclick: toggle },
      h('div', { class: 't' }, h('b', null, title), h('small', null, sub)), sb || pill(status, STATUS_TXT[status]),
      h('span', { class: 'btn sm' + (added ? ' pri' : '') }, added ? '✓ Added' : '+ Add'));
    /* Expandable tiles: one open at a time, scrolled into view when opened. key '' = all collapsed, 'all' = the suggested tile. */
    const revealTile = () => requestAnimationFrame(() => { const t = api.el.querySelector('.acc.open'); if (t) t.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
    const tile = (key, title, meta, pctDone, done, content, cur, set, sub) => h('div', { class: 'acc' + (cur === key ? ' open' : '') + (done ? ' done' : '') },
      h('button', { type: 'button', class: 'thead', 'aria-expanded': cur === key ? 'true' : 'false', onclick: () => set(cur === key ? '' : key) },
        h('span', { class: 'tt' }, h('b', null, (done ? '✓ ' : '') + title), sub && h('small', null, sub)), h('span', { class: 'tm' }, meta),
        pctDone != null && h('span', { class: 'tbar', 'aria-hidden': 'true' }, h('i', { style: 'width:' + pctDone + '%' })), h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')),
      cur === key && h('div', { class: 'tbody' }, content()));
    /* open items first, then a "Completed" group */
    const groups = (list, doneFn, mk) => { const open = list.filter(x => !doneFn(x)), dn = list.filter(doneFn), out = open.map(mk);
      if (dn.length) { out.push(h('h3', { style: 'margin:10px 0 4px' }, 'Completed (' + dn.length + ')')); dn.forEach(x => out.push(mk(x))); } return out; };
    const unitTiles = (units, cur, set, itemsOf) => { const ordered = units.filter(u => u.total).sort((a, b) => (a.done >= a.total) - (b.done >= b.total));
      return ordered.map(u => tile(u.key, u.name, u.done + '/' + u.total, Math.round(u.done / u.total * 100), u.done >= u.total, () => itemsOf(u.key), cur, set, u.group)); };
    if (st.tab === 'videos' && !CC.videos.length) sug.push(h('div', { class: 'empty' }, CC.name + ' has no videos. Use the Problems tab.'));
    else if (st.tab === 'problems' && !S.probs.length) sug.push(h('div', { class: 'empty' }, CC.name + ' has no problems. Use the Videos tab.'));
    else if (st.tab === 'videos') {
      const set = k => { st.sec = k; st.q = ''; m.redraw(); revealTile(); };
      const vrow = v => { const x = D.V[v.id], added = st.vids.has(v.id);
        return row(v.title, '#' + v.rid + ' · ' + secName(v) + ' · ' + (v.len ? K.fmtMin(v.len / 60) : hasLen(CC) ? 'length unknown' : 'video') + (x.status === 'progress' ? ' · ' + pc(x.pct) + '% watched' : '') + (x.status === 'done' ? ' · done ' + nice(x.done) : ''), x.status,
          () => added ? (st.vids.delete(v.id), persistDraft(), m.redraw()) : add('v', v.id), added, statusBtn('videos', v, x, () => m.redraw())); };
      if (q) { const L = CC.videos.filter(v => !v.dupOf && v.title.toLowerCase().includes(q)).slice(0, 40); L.forEach(v => sug.push(vrow(v))); if (!L.length) sug.push(h('div', { class: 'empty' }, 'No video matches.')); }
      else {
        const R = K.resumeList(CC, D).slice(0, 5), N = K.nextList(CC, D, data, 8);
        sug.push(tile('all', '★ Suggested', R.length + N.length ? (R.length ? R.length + ' to resume · ' : '') + N.length + ' up next' : 'all done', null, false, () => [
          R.length > 0 && h('h3', { style: 'margin:6px 0' }, 'Resume'), R.map(vrow), N.length > 0 && h('h3', { style: 'margin:6px 0' }, 'Up next'), N.map(vrow),
          !R.length && !N.length && h('div', { class: 'empty' }, 'All videos done 🎉')], st.sec, set));
        unitTiles(S.sec.map((X, i) => ({ key: String(i), name: X.name, group: X.group, done: X.done, total: X.total })), st.sec, set,
          key => groups(CC.videos.filter(v => String(v.sec) === key && !v.dupOf), v => D.V[v.id].status === 'done' || D.V[v.id].status === 'skipped', vrow)).forEach(t => sug.push(t));
      }
    } else {
      const set = k => { st.topic = k; st.q = ''; m.redraw(); revealTile(); };
      const prow = p => { const x = D.P[p.id], added = st.probs.has(String(p.id));
        return row(p.name, topicName(p) + ' · ' + p.level + (x.status === 'solved' && x.due && x.due <= today ? ' · revision due' : ''), x.status,
          () => added ? (st.probs.delete(String(p.id)), persistDraft(), m.redraw()) : add('p', p.id), added, statusBtn('problems', p, x, () => m.redraw())); };
      if (q) { const L = S.probs.filter(p => matchP(p, q)).slice(0, 40); L.forEach(p => sug.push(prow(p))); if (!L.length) sug.push(h('div', { class: 'empty' }, 'No problem matches.')); }
      else {
        const Q = nextProblems(CC, 8), Dd = K.dueList(D, today, CC.id).slice(0, 4), have = new Set(Q.concat(Dd).map(p => p.id));
        const N2 = Q.length + Dd.length < 6 ? S.probs.filter(p => !have.has(p.id) && D.P[p.id].status === 'new').slice(0, 8) : [];
        sug.push(tile('all', '★ Suggested', Q.length + Dd.length + N2.length ? Q.length + ' queued' + (Dd.length ? ' · ' + Dd.length + ' revisions due' : '') : 'all solved', null, false, () => [
          Q.length > 0 && h('h3', { style: 'margin:6px 0' }, 'In your queue'), Q.map(prow), Dd.length > 0 && h('h3', { style: 'margin:6px 0' }, 'Revisions due'), Dd.map(prow),
          N2.length > 0 && h('h3', { style: 'margin:6px 0' }, 'Start here (course order)'), N2.map(prow),
          Q.length + Dd.length + N2.length === 0 && h('div', { class: 'empty' }, 'All problems solved 🎉')], st.topic, set));
        unitTiles(S.topics.map((t, i) => ({ key: String(i), name: t.name, group: (CC.sections[i] || {}).group, done: t.solved, total: t.total })), st.topic, set,
          key => groups(S.probs.filter(p => String(p.custom ? CC.topics.length : p.topic) === key), p => D.P[p.id].status === 'solved' || D.P[p.id].status === 'skipped', prow)).forEach(t => sug.push(t));
      }
    }
    /* compact selection bar (bottom) + slide-over drawer with the full list */
    if (st.drawer && !picks.size) st.drawer = false;
    const nV = st.vids.size, nP = st.probs.size;
    const selbar = picks.size ? h('button', { type: 'button', class: 'selbar', onclick: () => { st.drawer = true; st.drawerFresh = true; m.redraw(); } },
      h('span', { class: 'cnt' }, picks.size), h('span', { class: 'tx' }, selTotals()), h('span', { class: 'go' }, 'Review ›')) : null;
    const drawer = st.drawer ? h('div', { class: 'drawer' + (st.drawerFresh ? ' anim' : '') },
      h('div', { class: 'dh' }, h('h2', null, 'This session (' + picks.size + ')'), h('span', { class: 'sp' }),
        h('button', { class: 'btn sm bad', onclick: () => { st.vids.clear(); st.probs.clear(); st.drawer = false; persistDraft(); m.redraw(); } }, 'Clear all'), h('button', { class: 'btn sm pri', onclick: () => { st.drawer = false; m.redraw(); } }, 'Done')),
      h('div', { class: 'dbody' }, [...picks.values()])) : null;
    st.drawerFresh = false;
    const body = h('div', { class: 'body' },
      st.mode !== 'timer' && h('div', { class: 'two', style: 'margin-bottom:6px' }, h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Date'), h('input', { type: 'date', value: st.date, max: today, disabled: st.mode === 'timer', onchange: e => { if (e.target.value) { st.date = e.target.value; m.redraw(); } } })),
        h('div', { class: 'fld' }, h('label', { class: 'f' }, 'How do you want to record time?'), modeSeg)),
      !ed && todayStrip(),
      timeBlock,
      st.mode === 'times' && h('div', { class: 'chips', style: 'margin:-2px 0 10px;align-items:center' }, h('span', { class: 'tiny muted' }, 'Duration:'), [[30, '30 min'], [60, '1 h'], [90, '1.5 h'], [120, '2 h']].map(([n, t]) => h('button', { type: 'button', class: 'chip' + (st.start && st.end && mins === n ? ' on' : ''), onclick: () => setDuration(n) }, t)), h('span', { class: 'tiny muted' }, st.start ? 'sets the end time from your start' : 'or leave times empty to just tick items off')),
      timeErr() ? h('div', { class: 'banner bad', style: 'margin:-2px 0 10px' }, '⚠ ' + timeErr()) : st.mode !== 'timer' && mins > 0 && h('div', { class: 'tiny muted', style: 'margin:-4px 0 10px' }, 'Total ' + K.fmtMin(mins)),
      h('div', { class: 'gap', style: 'margin:14px 0 8px' }, h('div', { class: 'seg' }, [['videos', 'Videos'], ['problems', 'Problems']].map(([k, t]) => h('button', { type: 'button', class: st.tab === k ? 'on' : '', onclick: () => { st.tab = k; st.q = ''; m.redraw(); } }, t))),
        h('input', { type: 'text', placeholder: st.tab === 'videos' ? 'Search all videos…' : 'Search all problems…', value: st.q, style: 'flex:1;min-width:140px', oninput: e => { st.q = e.target.value; if (e.isComposing) return; const pos = e.target.selectionStart; m.redraw(); const i = m.el.querySelector('input[type=text]'); i.focus(); i.setSelectionRange(pos, pos); } })),
      h('div', { class: 'list' }, sug),
      h('div', { class: 'two', style: 'margin-top:16px' },
        h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Focus (optional)'), stars(st.focus, n => { st.focus = n; persistDraft(); m.redraw(); })),
        h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Note (optional)'), h('input', { type: 'text', maxlength: 300, value: st.note, oninput: e => { st.note = e.target.value; persistDraft(); }, onchange: persistDraft }))),
      st.err && h('div', { class: 'banner bad' }, st.err));
    const foot = h('footer', null,
      ed && h('button', { class: 'btn bad', onclick: () => { { const before = snap(); data.sessions = data.sessions.filter(s => s.id !== ed.id); commit(); m.close(); toast('Session deleted', () => restore(before)); } } }, 'Delete'),
      act && h('button', { class: 'btn bad', onclick: () => { m.close(); discardTimer(); } }, 'Discard'),
      h('span', { class: 'sp' }),
      h('button', { class: 'btn', onclick: m.close }, act ? 'Keep running' : 'Cancel'),
      h('button', { class: 'btn pri', disabled: !canSave(), onclick: doSave }, act ? 'End & save' : 'Save session'));
    const sub = !ed && !act && h('button', { class: 'btn sm', onclick: () => { data.active = { startedAt: Date.now(), breakMs: 0, pausedAt: 0, draft: { videos: [...st.vids].map(([id, v]) => ({ id, ...v })), problems: [...st.probs].map(([id, v]) => ({ id, ...v })), focus: st.focus, note: st.note } }; commit(true); m.close(); openComposer(); } }, '▶ Start timer instead');
    return [h('header', null, h('h2', null, ed ? 'Edit session' : act ? 'Session in progress' : 'Log session'), sub, h('button', { class: 'x', 'aria-label': 'Close', onclick: m.close }, '×')), body, selbar, foot, drawer];
  }, { wide: true, sticky: !!(act || ed), dirty: () => !ed && !act && !!(st.vids.size || st.probs.size || st.note || st.minutes || st.start || st.end) });
}

/* ---------- item detail dialogs ---------- */
function openVideo(id) {
  const v = course.vById[id], C = cOf(v);
  modal(v.title, api => {
    const x = D.V[id], f = data.flags.videos[id] || {};
    const related = D.probs.filter(p => p.video === id);
    return [h('header', null, h('h2', null, v.title), h('button', { class: 'x', 'aria-label': 'Close', onclick: api.close }, '×')),
      h('div', { class: 'body' },
        h('div', { class: 'gap', style: 'margin-bottom:12px' }, statusBtn('videos', v, x, api.redraw), h('span', { class: 'muted' }, (multi() ? C.name + ' · ' : '') + secName(v))),
        x.status === 'repeat' && h('div', { class: 'banner' }, 'This lecture repeats #' + course.vById[v.dupOf].rid + ' (' + secName(course.vById[v.dupOf]) + '). It is counted once, there.'),
        v.url && h('div', { class: 'gap', style: 'margin-bottom:12px' }, h('a', { class: 'btn', href: watchUrl(v), target: '_blank', rel: 'noopener noreferrer' }, D.V[v.id].status === 'progress' && v.len ? '▶ Resume on YouTube ↗' : '▶ Watch on YouTube ↗')),
        hasLen(C) && h('div', { class: 'kv' }, 'Length', h('b', null, v.len ? K.fmtMin(v.len / 60) : 'unknown')),
        h('div', { class: 'kv' }, 'Progress', h('b', null, x.prior ? 'Watched before using the tracker' : x.status === 'done' ? 'Done on ' + niceY(x.done) : x.pct ? pc(x.pct) + '%' + (x.last ? ' · last ' + nice(x.last) : '') : '–')),
        x.status !== 'repeat' && h('div', { class: 'gap', style: 'margin:14px 0' },
          x.status !== 'done' && x.status !== 'skipped' && h('button', { class: 'btn pri', onclick: () => { api.close(); quickLog('Marked done', { videos: [{ id, status: 'done', pct: 1 }] }); } }, '✓ Mark done today'),
          h('button', { class: 'btn', onclick: () => { api.close(); openComposer({ videos: [{ id, status: x.status === 'done' ? 'done' : 'progress', pct: x.pct && x.pct < 1 ? x.pct : 0.5 }] }); } }, 'Log in a session…'),
          x.status !== 'new' && x.status !== 'skipped' && h('button', { class: 'btn bad', onclick: () => { api.close(); purge('videos', id); } }, 'Reset progress')),
        x.status !== 'repeat' && h('div', { style: 'margin-top:8px' },
          h('div', { class: 'fld' }, h('label', { class: 'f' }, 'How well did you understand it?'), stars(f.conf || 0, n => { flag('videos', id, { conf: n }); api.redraw(); }))),
        x.status !== 'repeat' && h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Note'), h('textarea', { maxlength: 500, onchange: e => flag('videos', id, { note: e.target.value.trim() }) }, f.note || '')),
        x.status !== 'repeat' && h('label', { class: 'gap', style: 'margin-bottom:6px' }, h('input', { type: 'checkbox', checked: !!f.prior, onchange: e => { setPriorVideos([v], e.target.checked); api.redraw(); } }), 'I already watched this before (counts as done, adds no study time or streak)'),
        x.status !== 'repeat' && h('label', { class: 'gap' }, h('input', { type: 'checkbox', checked: !!f.skip, onchange: e => { flag('videos', id, { skip: e.target.checked }); api.redraw(); } }), 'Skip this video (leaves all totals and estimates)'),
        related.length > 0 && h('div', { style: 'margin-top:14px' }, h('h3', { style: 'margin-bottom:6px' }, 'Practice for this lecture'), related.map(p => h('div', { class: 'row click', onclick: () => { api.close(); openProblem(p.id); } }, h('div', { class: 't' }, h('b', null, p.name), h('small', null, p.level)), pill(D.P[p.id].status, STATUS_TXT[D.P[p.id].status])))))];
  });
}
function openProblem(id) {
  modal('Problem', api => {
    const p = pObj(id), q = D.P[p.id], f = data.flags.problems[p.id] || {}, v = p.video ? course.vById[p.video] : null;
    return [h('header', null, h('h2', null, p.name), h('button', { class: 'x', 'aria-label': 'Close', onclick: api.close }, '×')),
      h('div', { class: 'body' },
        h('div', { class: 'gap', style: 'margin-bottom:12px' }, statusBtn('problems', p, q, api.redraw), pill(p.level, p.level), h('span', { class: 'muted' }, (multi() ? cOf(p).name + ' · ' : '') + topicName(p))),
        (p.code || p.num || (p.tags && p.tags.length) || p.pro) && h('div', { class: 'tiny muted', style: 'margin-bottom:10px' }, [p.code, p.num ? 'LeetCode #' + p.num : '', p.pro ? 'Premium' : '', (p.tags || []).join(', ')].filter(Boolean).join(' · ')),
        p.companies && h('div', { class: 'tiny muted', style: 'margin-bottom:10px' }, 'Asked at: ' + p.companies),
        h('div', { class: 'gap', style: 'margin-bottom:12px' },
          p.links && p.links.length ? p.links.map(l => siteLink(l.u, l.l, true)) : p.link && h('a', { class: 'btn', href: p.link, target: '_blank', rel: 'noopener noreferrer' }, 'Open problem ↗'),
          p.editorial && h('a', { class: 'btn', href: p.editorial, target: '_blank', rel: 'noopener noreferrer' }, 'Editorial ↗'),
          v && h('button', { class: 'btn lnk', onclick: () => { api.close(); openVideo(v.id); } }, v.url ? [siteIcon('youtube'), 'Video'] : '▶ Lecture')),
        h('div', { class: 'kv' }, 'Attempts', h('b', null, q.attempts)), h('div', { class: 'kv' }, 'Time spent', h('b', null, q.minutes ? K.fmtMin(q.minutes) : '–')),
        h('div', { class: 'kv' }, 'Solved', h('b', null, q.prior ? 'Before using the tracker' : q.solved ? niceY(q.solved) + ({ hints: ' (with hints)', solution: ' (saw solution)' }[q.result] || '') : '–')),
        q.solved && !q.prior && h('div', { class: 'kv' }, 'Revised ' + q.revised + '×', h('b', null, q.due <= today ? 'Due now' : 'Next ' + nice(q.due))),
        h('div', { class: 'gap', style: 'margin:14px 0' },
          q.status !== 'solved' && q.status !== 'skipped' && h('button', { class: 'btn pri', onclick: () => { api.close(); quickLog('Marked solved', solveItems(p)); } }, '✓ Solved today'),
          q.status === 'solved' && h('button', { class: 'btn pri', onclick: () => { api.close(); quickLog('Revision logged', { problems: [{ id: String(p.id), result: 'revised', minutes: 0 }] }); } }, '↻ Revised today'),
          h('button', { class: 'btn', onclick: () => { api.close(); openComposer({ tab: 'problems', problems: [{ id: String(p.id), result: q.status === 'solved' ? 'revised' : 'attempted', minutes: 0 }] }); } }, 'Log in a session…'),
          (q.attempts || q.revised || q.solved) && h('button', { class: 'btn bad', onclick: () => { api.close(); purge('problems', p.id); } }, 'Reset progress'),
          p.custom && h('button', { class: 'btn bad', onclick: () => { { const before = snap(); data.custom = data.custom.filter(c => c.id !== p.id); delete data.flags.problems[p.id]; data.sessions.forEach(s => { s.problems = s.problems.filter(e => String(e.id) !== String(p.id)); }); data.sessions = data.sessions.filter(s => !(s.quick && !s.videos.length && !s.problems.length)); api.close(); commit(); toast('Problem deleted', () => restore(before)); } } }, 'Delete problem')),
        h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Confidence'), stars(f.conf || 0, n => { flag('problems', p.id, { conf: n }); api.redraw(); })),
        h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Note'), h('textarea', { maxlength: 500, onchange: e => flag('problems', p.id, { note: e.target.value.trim() }) }, f.note || '')),
        h('label', { class: 'gap', style: 'margin-bottom:6px' }, h('input', { type: 'checkbox', checked: !!f.prior, onchange: e => { setPrior([p], e.target.checked); api.redraw(); } }), 'I already solved this before (counts as done, adds no study time or streak)'),
        h('label', { class: 'gap' }, h('input', { type: 'checkbox', checked: !!f.skip, onchange: e => { flag('problems', p.id, { skip: e.target.checked }); api.redraw(); } }), 'Skip this problem'))];
  });
}
function openCustom(cid) {
  const o = { name: '', course: cid && course.byId[cid] ? cid : activeCourses()[0].id, level: 'Medium', link: '' };
  modal('Add your own problem', api => [h('header', null, h('h2', null, 'Add your own problem'), h('button', { class: 'x', onclick: api.close }, '×')),
    h('div', { class: 'body' },
      multi() && h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Add to course'), h('select', { onchange: e => { o.course = e.target.value; } }, activeCourses().map(c => h('option', { value: c.id, selected: c.id === o.course }, c.name)))),
      h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Name'), h('input', { type: 'text', maxlength: 120, autofocus: true, oninput: e => { o.name = e.target.value; } })),
      h('div', { class: 'two' }, h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Level'), h('select', { onchange: e => { o.level = e.target.value; } }, ['Easy', 'Medium', 'Hard'].map(l => h('option', { value: l, selected: l === o.level }, l)))),
        h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Link (optional)'), h('input', { type: 'text', placeholder: 'https://…', oninput: e => { o.link = e.target.value.trim(); } })))),
    h('footer', null, h('span', { class: 'sp' }), h('button', { class: 'btn', onclick: api.close }, 'Cancel'), h('button', { class: 'btn pri', onclick: () => {
      if (!o.name.trim()) return;
      if (o.link && !/^https?:\/\//i.test(o.link)) { alert('The link must start with http:// or https://'); return; }
      const n = data.custom.reduce((a, c) => Math.max(a, +c.id.slice(1) || 0), 0) + 1;
      data.custom.push({ id: 'c' + n, course: o.course, topic: course.byId[o.course].topics.length, name: o.name.trim(), level: o.level, link: o.link }); api.close(); commit(); toast('Problem added');
    } }, 'Add'))]);
}

/* ---------- views ---------- */
function bigBtns() {
  return h('div', { class: 'gap' }, data.active ? h('button', { class: 'btn pri big', onclick: () => openComposer() }, h('span', { class: 'tick', 'data-pre': '⏱ ' }, '⏱ ' + clock(elapsedMs(data.active))), ' · Open session')
    : [h('button', { class: 'btn pri big', onclick: () => openComposer() }, '＋ Log session'), h('button', { class: 'btn big', onclick: startTimer }, '▶ Start timer')]);
}
function sessionRow(s) {
  const m = K.sessMin(s), parts = [];
  if (s.videos.length) parts.push(s.videos.length + ' video' + (s.videos.length > 1 ? 's' : ''));
  if (s.problems.length) parts.push(s.problems.length + ' problem' + (s.problems.length > 1 ? 's' : ''));
  const first = s.videos[0] ? vTitle(s.videos[0].id) : s.problems[0] && pObj(s.problems[0].id) ? pObj(s.problems[0].id).name : '';
  const cs = [...new Set(s.videos.map(e => course.vById[e.id]).concat(s.problems.map(e => pObj(e.id))).filter(Boolean).map(x => x.cid))].map(id => course.byId[id]).filter(Boolean);
  return h('div', { class: 'row click', onclick: () => openComposer({ session: s }) },
    multi() && cs.map(ctag),
    h('div', { class: 't' }, h('b', null, (s.start ? s.start + (s.end ? '–' + s.end : '') : s.quick ? 'Quick log' : 'Session') + (m ? ' · ' + K.fmtMin(m) : '')), h('small', null, (parts.join(' · ') || 'Time only') + (first ? ' · ' + first : '') + (s.note ? ' · ' + s.note : ''))),
    s.focus ? h('span', { class: 'tiny', style: 'color:var(--warn)' }, '★'.repeat(s.focus)) : null);
}
function tile(cls, label, val, of, pct, sub) {
  return h('div', { class: 'tile ' + cls }, h('div', { class: 'tl' }, label), h('div', { class: 'tv' }, val, of != null && h('small', null, ' / ' + of)), h('div', { class: 'bar' }, h('i', { style: `width:${clamp(pct, 0, 100)}%` })), sub && h('div', { class: 'ts' }, sub));
}
const verdictFor = c => {
  const X = D.per[c.id], eta = X.eta, target = (data.meta[c.id] || {}).target;
  return eta === 'done' ? 'Complete 🎉' : !eta ? 'Log something to see your pace' : !target ? 'Finish about ' + niceY(eta) : eta <= target ? 'Ahead of target by ' + K.diff(target, eta) + ' days' : 'Behind target by ' + K.diff(eta, target) + ' days';
};
const countsLine = c => { const T = D.per[c.id].T; return [T.vTotal ? T.vDone + '/' + T.vTotal + ' videos' : '', T.pTotal ? T.pSolved + '/' + T.pTotal + ' solved' : '', T.vPrior + T.pPrior ? T.vPrior + T.pPrior + ' done before' : ''].filter(Boolean).join(' · '); };
/* the single most useful next thing in a course */
function nextUp(c) {
  const vid = v => ({ title: v.title, sub: secName(v), tick: () => quickLog('Marked done', { videos: [{ id: v.id, status: 'done', pct: 1 }] }), open: () => openVideo(v.id) });
  const prob = p => ({ title: p.name, sub: topicName(p), tick: () => quickLog('Marked solved', solveItems(p)), open: () => openProblem(p.id) });
  const r = K.resumeList(c, D)[0]; if (r && !c.aligned) return vid(r);
  if (!c.aligned) { const v = K.nextList(c, D, data, 1)[0]; if (v) return vid(v); }
  const p = nextProblems(c, 1)[0]; return p ? prob(p) : null;
}
function courseCard(c, big) {
  const X = D.per[c.id], T = X.T, nx = nextUp(c);
  return h('div', { class: 'card ccard', style: `--cc:${c.color}` },
    h('div', { class: 'ch' }, ring(pc(X.pct), pc(X.pct) + '%', c.color), h('div', { style: 'flex:1;min-width:0' }, h('b', null, c.name), h('div', { class: 'tiny muted' }, countsLine(c)), h('div', { class: 'tiny muted verdict' }, verdictFor(c)))),
    X.pct > 0 && big && h('div', { class: 'bar' }, h('i', { style: `width:${pc(X.pct)}%;--c:${c.color}` })),
    nx ? h('div', { class: 'nx' }, h('button', { class: 'chk', 'aria-label': 'Mark done: ' + nx.title, onclick: nx.tick }, '✓'), h('div', { class: 't', onclick: nx.open }, h('small', null, 'Next up'), h('b', null, nx.title))) : h('div', { class: 'tiny muted' }, X.pct >= 1 ? 'Course complete 🎉' : 'Nothing queued right now'),
    h('div', { class: 'gap cact' }, h('a', { class: 'btn sm', href: '#course/' + c.id }, 'Open'), big && h('button', { class: 'btn sm ghost', onclick: () => openComposer({ cid: c.id }) }, '＋ Log')));
}
function viewToday() {
  const T = D.T, s = D.streak, st = data.settings, wk = D.week, L = levelInfo(), act = activeCourses(), many = act.length > 1;
  const due = K.dueList(D, today).filter(p => act.some(c => c.id === p.cid));
  const todays = data.sessions.filter(x => x.date === today).sort((a, b) => a.created - b.created);
  const td = D.days[today] ? D.days[today].hours : 0, goal = st.dailyHours, gp = goal ? pc(clamp(td / goal, 0, 1)) : 0;
  const nudge = data.sessions.length > 0 && K.diff(today, D.start) >= 7 && (!data.backupNudge || K.diff(today, data.backupNudge) > 14);
  const days7 = [0, 1, 2, 3, 4, 5, 6].map(i => { const d = K.addDays(wk.start, i), x = D.days[d]; return h('span', { class: (x && x.active ? 'on ' : '') + (D.isRest(d) && !(x && x.active) ? 'rest ' : '') + (d === today ? 'today' : '') }, 'MTWTFSS'[i]); });
  const nextBadge = badgeList().filter(b => !b.got).sort((a, b) => b.cur / b.goal - a.cur / a.goal)[0];
  const item = (c, title, sub, onTick, onOpen, right) => h('div', { class: 'it' }, h('button', { class: 'chk', 'aria-label': 'Mark done: ' + title, onclick: onTick }, '✓'), h('div', { class: 't', onclick: onOpen }, h('b', null, title), h('small', null, many ? [ctag(c), ' ' + sub] : sub)), right);
  const plan = [];
  for (const c of act) {
    if (!c.aligned) {
      K.resumeList(c, D).slice(0, 2).forEach(v => plan.push(item(c, v.title, 'Resume · ' + pc(D.V[v.id].pct) + '% watched · ' + secName(v), () => quickLog('Marked done', { videos: [{ id: v.id, status: 'done', pct: 1 }] }), () => openVideo(v.id), h('div', { class: 'bar', style: 'width:54px' }, h('i', { style: `width:${pc(D.V[v.id].pct)}%` })))));
      K.nextList(c, D, data, many ? 2 : 3).forEach(v => plan.push(item(c, v.title, secName(v) + (v.len ? ' · ' + K.fmtMin(lenMin(v)) : ''), () => quickLog('Marked done', { videos: [{ id: v.id, status: 'done', pct: 1 }] }), () => openVideo(v.id))));
    }
    nextProblems(c, many ? 2 : 3).forEach(p => plan.push(item(c, p.name, topicName(p), () => quickLog('Marked solved', solveItems(p)), () => openProblem(p.id), pill(p.level, p.level))));
  }
  due.slice(0, 3).forEach(p => plan.push(item(cOf(p), p.name, 'Revision due ' + nice(D.P[p.id].due), () => quickLog('Revision logged', { problems: [{ id: String(p.id), result: 'revised', minutes: 0 }] }), () => openProblem(p.id), pill('progress', 'Revise'))));
  return h('div', null,
    h('div', { class: 'top hello' }, h('div', null, h('div', { class: 'when' }, niceY(today)), h('h1', null, greeting() + (st.name ? ', ' + st.name : ''))), h('span', { class: 'sp' }), bigBtns()),
    conflict && h('div', { class: 'banner bad' }, 'This data was changed in another tab or window, so saving is paused to protect it.', h('span', { class: 'sp' }), h('button', { class: 'btn sm', onclick: () => location.reload() }, 'Reload (discard this tab)'), h('button', { class: 'btn sm pri', onclick: () => { data.rev = conflictRev; conflict = false; forceNext = true; flush(); render(); } }, 'Keep this tab\'s version')),
    mode !== 'server' && h('div', { class: 'banner warn' }, 'The tracker server is not running, so progress is saved in this browser only. Start it with start.command or start.bat to save to a file on your PC.'),
    data.active && h('div', { class: 'banner warn' }, '⏱ Session running ', h('b', { class: 'tick' }, clock(elapsedMs(data.active))), data.active.pausedAt ? ' (paused)' : '', h('span', { class: 'sp' }), h('button', { class: 'btn sm', onclick: togglePause }, data.active.pausedAt ? '▶ Resume' : '⏸ Pause'), h('button', { class: 'btn sm', onclick: () => openComposer() }, 'Open / finish')),
    nudge && h('div', { class: 'banner' }, '💾 Keep a copy of your progress somewhere safe.', h('span', { class: 'sp' }), h('span', { class: 'gap' }, h('button', { class: 'btn sm', onclick: exportData }, 'Export a copy'), h('button', { class: 'btn sm ghost', onclick: () => { data.backupNudge = today; commit(); } }, 'Later'))),
    h('div', { class: 'grid g-goal' },
      h('div', { class: 'card goal' },
        h('div', { class: 'ring', style: `--p:${gp};--c:var(--accent)` }, h('i', null, hrs(td))),
        h('div', { class: 'info' }, h('div', { class: 'gbig' }, goal ? 'Daily goal · ' + goal + 'h' : 'Today'), h('div', { class: 'muted', style: 'font-size:13px' }, motive()), h('div', { class: 'week' }, days7)),
        h('div', { class: 'flame' }, h('b', null, '🔥 ' + s.cur), h('small', null, 'day streak'), h('div', { class: 'tiny muted' }, 'best ' + s.longest))),
      h('div', { class: 'card' }, h('h3', null, 'Level'), h('div', { class: 'lvl' }, 'Lv ' + L.n + ' · ' + L.name), h('div', { class: 'xp' }, h('div', { class: 'bar' }, h('i', { style: `width:${pc(L.pct)}%` })), h('div', { class: 'tiny muted', style: 'margin-top:6px' }, L.next ? L.toNext + ' XP to ' + L.next : 'Top level reached')))),
    h('div', { class: 'sec-title' }, 'Your courses', h('a', { href: '#courses', class: 'tiny' }, 'Manage')),
    h('div', { class: 'grid g-courses' }, act.map(c => courseCard(c))),
    h('div', { class: 'grid g3', style: 'margin-top:14px' },
      tile('green', 'VIDEOS', T.vDone, T.vTotal, T.vTotal ? T.vDone / T.vTotal * 100 : 0, T.vProg + ' in progress' + (T.realLeft > 0 ? ' · ' + hrs(T.realLeft / 60) + ' left' : '')),
      tile('blue', 'SOLVED', T.pSolved, T.pTotal, T.pTotal ? T.pSolved / T.pTotal * 100 : 0, T.pQueue + ' in your queue'),
      tile('amber', 'THIS WEEK', hrs(wk.hours), st.weeklyHours + 'h', st.weeklyHours ? wk.hours / st.weeklyHours * 100 : 0, wk.videos + ' videos · ' + wk.problems + ' problems · ' + wk.active + '/7 days')),
    h('div', { class: 'grid g-plan', style: 'margin-top:14px' },
      h('div', { class: 'card plan' }, h('h3', null, "Today's plan", h('button', { class: 'btn sm', onclick: () => openComposer() }, '＋ Log')), plan.length ? plan : h('div', { class: 'empty' }, 'All caught up 🎉')),
      h('div', { style: 'display:flex;flex-direction:column;gap:14px;min-width:0' },
        nextBadge && h('div', { class: 'card' }, h('h3', null, 'Next achievement', h('a', { href: '#stats', class: 'tiny' }, 'All')), h('div', { class: 'gap', style: 'gap:12px' }, h('div', { style: 'font-size:34px' }, nextBadge.e), h('div', { style: 'flex:1' }, h('b', null, nextBadge.name), h('div', { class: 'tiny muted' }, nextBadge.desc + ' · ' + nextBadge.cur + '/' + nextBadge.goal), h('div', { class: 'bar', style: 'margin-top:6px' }, h('i', { style: `width:${pc(nextBadge.cur / nextBadge.goal)}%` }))))),
        h('div', { class: 'card' }, h('h3', null, 'Pace'), act.map(c => h('div', { class: 'kv' }, many ? ctag(c) : c.name, h('b', null, verdictFor(c)))), !act.length && h('div', { class: 'empty' }, 'No active courses')))),
    h('div', { class: 'card', style: 'margin-top:14px' }, h('h3', null, "Today's sessions"), todays.length ? h('div', { class: 'list' }, todays.map(sessionRow)) : h('div', { class: 'empty' }, 'Nothing logged yet today.')));
}

function viewNoCourses() {
  return h('div', { class: 'empty', style: 'margin-top:40px' }, h('h2', null, 'No courses yet'), h('p', { class: 'muted' }, 'Add a course to start tracking. You can bring back the built-in ones in Settings.'),
    h('div', { class: 'gap', style: 'justify-content:center' }, h('button', { class: 'btn pri', onclick: openAddCourse }, '＋ Add a course'), h('a', { class: 'btn', href: '#settings' }, 'Settings')));
}
function viewCourses() {
  const act = activeCourses(), arch = COURSES.filter(c => (data.meta[c.id] || {}).archived);
  return h('div', null, h('div', { class: 'top' }, h('h1', null, 'Courses'), h('span', { class: 'sp' }), h('button', { class: 'btn pri', onclick: openAddCourse }, '＋ Add course')),
    h('div', { class: 'tiny muted', style: 'margin-bottom:12px' }, 'Study as many courses side by side as you like. Every session you log can mix them, and your streak and hours count across all of them.'),
    h('div', { class: 'grid g-courses' }, act.map(c => courseCard(c, true)), h('button', { class: 'card addc', onclick: openAddCourse }, h('span', null, '＋'), h('b', null, 'Add a course'), h('small', null, 'Striver A2Z, or any list or JSON'))),
    arch.length > 0 && [h('div', { class: 'sec-title' }, 'Archived'), h('div', { class: 'card list' }, arch.map(c => h('div', { class: 'row' }, ctag(c), h('div', { class: 't' }, h('b', null, c.name), h('small', null, countsLine(c))), h('button', { class: 'btn sm', onclick: () => { data.meta[c.id].archived = false; commit(); } }, 'Restore'))))]);
}
/* progress of one section (videos) or, for sheet-style courses, one topic (problems) */
const secProg = (c, i) => { if (c.aligned) { const t = D.per[c.id].topics[i]; return { done: t.solved, total: t.total, unit: 'solved' }; } const S = D.per[c.id].sec[i]; return { done: S.done, total: S.total, unit: 'videos' }; };
const openSecs = new Set();   // expanded topic tiles, kept while the app is open
function viewCourseDetail(cid, sub) {
  const c = course.byId[cid]; if (!c) return h('div', { class: 'empty' }, 'Course not found. ', h('a', { href: '#courses' }, 'Back to courses'));
  if (sub !== undefined && sub !== '') return viewSection(c, +sub);
  const X = D.per[c.id], T = X.T, hasP = c.problems.length > 0 || data.custom.some(x => x.course === c.id), hasV = c.videos.length > 0;
  const tab = courseTab[c.id] || (c.aligned || !hasV ? 'topics' : 'lessons');
  const list = h('div'); let q = courseQ;
  const draw = () => { draw0(); const cu = D.probs.filter(p => p.custom && p.cid === c.id); if (c.aligned && tab !== 'problems' && !q && cu.length) list.append(h('div', { class: 'sec-title', style: 'margin-top:14px' }, 'My own problems'), h('div', { class: 'card list' }, cu.map(sheetRow))); };
  const draw0 = () => {
    if (tab === 'problems') { setKids(list, practiceBody(c.id)); return; }
    if (q) { const L = c.videos.filter(v => v.title.toLowerCase().includes(q)).slice(0, 60), P = c.aligned ? c.problems.filter(p => matchP(p, q)).slice(0, 60) : [];
      setKids(list, h('div', { class: 'card list' }, c.aligned ? P.map(sheetRow) : L.map(videoRow), !(c.aligned ? P : L).length && h('div', { class: 'empty' }, 'No match'))); return; }
    const card = (S, i, cur) => { const pr = secProg(c, i), done = pr.total > 0 && pr.done >= pr.total, key = c.id + ':' + i, isOpen = openSecs.has(key) && pr.total > 0;
      const toggle = () => { openSecs.has(key) ? openSecs.delete(key) : openSecs.add(key); draw(); };
      const L = !isOpen ? null : c.aligned ? c.problems.filter(p => p.topic === i).concat(D.probs.filter(p => p.custom && p.cid === c.id && p.topic === i)) : c.videos.filter(v => v.sec === i);
      return h('div', { class: 'card sec' + (cur ? ' cur' : '') + (isOpen ? ' open' : '') },
        h('div', { class: 'shead', tabindex: 0, role: 'button', 'aria-expanded': isOpen ? 'true' : 'false', onclick: toggle, onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } } },
          ring(pr.total ? pc(pr.done / pr.total) : 0, pr.total ? pc(pr.done / pr.total) + '%' : '–', done ? 'var(--ok)' : c.color),
          h('div', { style: 'flex:1;min-width:0' }, h('b', null, S.name), h('div', { class: 'tiny muted' }, pr.total ? pr.done + '/' + pr.total + ' ' + pr.unit + (!c.aligned && D.per[c.id].sec[i].realLeft > 0 ? ' · ' + hrs(D.per[c.id].sec[i].realLeft / 60) + ' left' : '') : 'Repeats of earlier lectures')),
          pr.total > 0 && h('i', { class: 'dd-chev' + (isOpen ? ' up' : '') })),
        isOpen && h('div', { class: 'sbody' }, h('div', { class: 'gap', style: 'padding:2px 0 8px' }, priorButton(c, c.aligned ? L : null, c.aligned ? null : L), h('span', { class: 'sp' }), h('a', { class: 'btn sm ghost', href: '#course/' + c.id + '/' + i }, 'Open as page ↗')),
          h('div', { class: 'list' }, L.map(c.aligned ? sheetRow : videoRow)))); };
    const ix = X.sec.map((S, i) => i).filter(i => secProg(c, i).total), isDone = i => { const p = secProg(c, i); return p.done >= p.total; };
    if (X.sec.some(S => S.group)) {
      const open0 = ix.find(i => !isDone(i)), groups = []; ix.forEach(i => { const g = X.sec[i].group || 'Other'; let G = groups.find(x => x.g === g); if (!G) groups.push(G = { g, ix: [] }); G.ix.push(i); });
      setKids(list, groups.map(G => [h('div', { class: 'sec-title', style: 'margin-top:14px' }, G.g, h('span', { class: 'tiny muted' }, G.ix.filter(isDone).length + '/' + G.ix.length)), h('div', { class: 'grid g-auto' }, G.ix.map(i => card(X.sec[i], i, i === open0)))]));
    } else {
      const open = ix.filter(i => !isDone(i)), fin = ix.filter(isDone);
      setKids(list, h('div', { class: 'sec-title', style: 'margin-top:0' }, 'In progress and up next'), h('div', { class: 'grid g-auto' }, open.map((i, n) => card(X.sec[i], i, n === 0))), fin.length ? [h('div', { class: 'sec-title' }, 'Completed (' + fin.length + ')'), h('div', { class: 'grid g-auto' }, fin.map(i => card(X.sec[i], i, false)))] : null);
    }
  };
  draw();
  const tabs = [[c.aligned ? 'topics' : 'lessons', c.aligned ? 'Topics' : 'Lessons', hasV || c.aligned], ['problems', c.aligned ? 'All problems' : 'Problems', hasP]].filter(x => x[2]);
  return h('div', { class: 'cdetail', style: `--cc:${c.color}` }, h('div', { class: 'top' }, h('a', { class: 'btn', href: '#courses' }, '← Courses'), h('h1', null, h('i', { class: 'cdot' }), c.name), h('span', { class: 'sp' }),
      tab !== 'problems' && h('input', { type: 'text', placeholder: c.aligned ? 'Search problems…' : 'Search videos…', style: 'max-width:240px', value: courseQ, oninput: e => { q = e.target.value.trim().toLowerCase(); courseQ = e.target.value; draw(); } })),
    h('div', { class: 'card gap', style: 'margin-bottom:14px;gap:16px' }, ring(pc(X.pct), pc(X.pct) + '%', c.color),
      h('div', { style: 'flex:1;min-width:0' }, h('b', null, countsLine(c) || 'Empty course'), h('div', { class: 'tiny muted' }, (hasLen(c) ? hrs(T.secCovered / 3600) + ' of ' + hrs(T.secTotal / 3600) + ' of video · ' + hrs(T.realLeft / 60) + ' left · ' : '') + verdictFor(c)))),
    tabs.length > 1 && h('div', { class: 'seg', style: 'margin-bottom:14px' }, tabs.map(([k, t]) => h('button', { class: tab === k ? 'on' : '', onclick: () => { courseTab[c.id] = k; render(); } }, t))), list);
}
function sheetRow(p) {
  const q = D.P[p.id], v = p.video ? course.vById[p.video] : null, ok = q.status === 'solved', vs = v ? D.V[v.id].status : null;
  return h('div', { class: 'row sheet' + (ok ? ' ok' : '') },
    h('button', { class: 'chk' + (ok ? ' on' : ''), 'aria-label': ok ? 'Solved. Open details' : 'Mark solved: ' + p.name, onclick: () => { if (ok) openProblem(p.id); else quickLog('Marked solved', solveItems(p)); } }, '✓'),
    h('div', { class: 't', onclick: () => openProblem(p.id) }, h('b', null, p.name), h('small', null, [codeTag(p), pill(p.level, p.level), statusBtn('problems', p, q), v && !q.prior ? ' ▶ ' + (vs === 'done' ? 'watched' : 'not watched') : '', q.status === 'attempted' ? ' · attempted' : '', ok && q.due && q.due <= today ? ' · revision due' : ''])),
    h('div', { class: 'links' }, v && v.url && siteLink(atTime(v.url, p.t), 'Video'), (p.links || []).map(l => siteLink(l.u, l.l))));
}
function videoRow(v) {
  const x = D.V[v.id], c = cOf(v), withLen = hasLen(c);
  return h('div', { class: 'row click', onclick: () => openVideo(v.id) }, h('span', { class: 'muted tiny', style: 'width:28px' }, v.rid),
    h('div', { class: 't' }, h('b', null, v.title), h('small', null, [multi() && !withLen ? '' : '', v.dupOf ? 'Repeat of #' + course.vById[v.dupOf].rid : (withLen ? K.fmtMin(lenMin(v)) : secName(v)) + (x.status === 'progress' ? ' · ' + pc(x.pct) + '% watched' : x.status === 'done' ? ' · done ' + nice(x.done) : '')])),
    statusBtn('videos', v, x),
    v.url && siteLink(watchUrl(v), 'Video'),
    x.status !== 'done' && x.status !== 'repeat' && x.status !== 'skipped' ? h('button', { class: 'btn sm', onclick: e => { e.stopPropagation(); quickLog('Marked done', { videos: [{ id: v.id, status: 'done', pct: 1 }] }); } }, '✓') : null);
}
/* bulk "done before" for one section: only touches items not already finished here; a second press undoes it */
function priorButton(c, probs, vids) {
  const todo = probs ? probs.filter(p => !D.P[p.id].prior && D.P[p.id].status !== 'solved' && D.P[p.id].status !== 'skipped') : vids.filter(v => !D.V[v.id].prior && D.V[v.id].status !== 'done' && D.V[v.id].status !== 'skipped' && D.V[v.id].status !== 'repeat');
  const had = probs ? probs.filter(p => D.P[p.id].prior) : vids.filter(v => D.V[v.id].prior);
  const run = (items, on, msg) => { const before = snap(); probs ? setPrior(items, on) : setPriorVideos(items, on); toast(msg, () => restore(before)); };
  if (todo.length) return h('button', { class: 'btn sm', title: 'Counts as finished, adds no study time or streak', onclick: () => run(todo, true, todo.length + ' marked as done before') }, '✓ I already know these (' + todo.length + ')');
  return had.length ? h('button', { class: 'btn sm', onclick: () => run(had, false, 'Done-before marks removed') }, 'Undo done before (' + had.length + ')') : null;
}
function viewSection(c, i) {
  const X = D.per[c.id], S = X.sec[i]; if (!S) return h('div', { class: 'empty' }, 'Section not found');
  const back = h('a', { class: 'btn', href: '#course/' + c.id }, '← ' + c.name);
  if (c.aligned) {
    const L = c.problems.filter(p => p.topic === i).concat(D.probs.filter(p => p.custom && p.cid === c.id && p.topic === i)), t = X.topics[i];
    return h('div', { class: 'cdetail', style: `--cc:${c.color}` }, h('div', { class: 'top' }, back, h('h1', null, S.name), h('span', { class: 'sp' }), priorButton(c, L, null)),
      h('div', { class: 'card', style: 'margin-bottom:14px' }, S.group && h('div', { class: 'tiny muted' }, S.group), h('div', { class: 'bar' }, h('i', { style: `width:${t.total ? pc(t.solved / t.total) : 0}%;--c:${c.color}` })), h('div', { class: 'tiny muted', style: 'margin-top:6px' }, `${t.solved}/${t.total} solved`)),
      h('div', { class: 'card list' }, L.map(sheetRow), !L.length && h('div', { class: 'empty' }, 'Nothing here')));
  }
  const vs = c.videos.filter(v => v.sec === i).filter(v => secFilter === 'all' || D.V[v.id].status === secFilter);
  return h('div', { class: 'cdetail', style: `--cc:${c.color}` }, h('div', { class: 'top' }, back, h('h1', null, S.name), h('span', { class: 'sp' }), priorButton(c, null, c.videos.filter(v => v.sec === i)),
    h('div', { class: 'chips' }, [['all', 'All'], ['progress', 'In progress'], ['new', 'Not started'], ['done', 'Done']].map(([k, t]) => h('button', { class: 'chip' + (secFilter === k ? ' on' : ''), onclick: () => { secFilter = k; render(); } }, t)))),
    h('div', { class: 'card', style: 'margin-bottom:14px' }, h('div', { class: 'bar' }, h('i', { style: `width:${S.total ? pc(S.done / S.total) : 0}%;--c:${c.color}` })), h('div', { class: 'tiny muted', style: 'margin-top:6px' }, `${S.done}/${S.total} done` + (hasLen(c) ? ` · ${hrs(S.covered / 3600)} of ${hrs(S.secTotal / 3600)} of video · ${hrs(S.realLeft / 60)} left` : ''))),
    h('div', { class: 'card list' }, vs.map(videoRow), !vs.length && h('div', { class: 'empty' }, 'Nothing here')));
}

/* the filterable problem list, used by the Practice tab and each course's Problems tab */
function practiceBody(fixed) {
  const f = pf; if (fixed) f.course = fixed;
  const list = h('div', { class: 'card list' }), cs = () => f.course === 'all' ? null : course.byId[f.course];
  const draw = () => {
    const C = cs(), L = D.probs.filter(p => (!C || p.cid === C.id) && (!C || f.topic === 'all' || String(p.custom ? C.topics.length : p.topic) === f.topic) && (f.level === 'all' || p.level === f.level) && (f.status === 'all' || D.P[p.id].status === f.status) && (!f.q || matchP(p, f.q)));
    setKids(list, ...L.slice(0, 400).map(p => { const q = D.P[p.id]; return h('div', { class: 'row click', onclick: () => openProblem(p.id) },
      !C && multi() && ctag(cOf(p)),
      h('div', { class: 't' }, h('b', null, p.name), h('small', null, [codeTag(p), topicName(p) + (q.status === 'solved' && q.due && q.due <= today ? ' · revision due' : '')])), pill(p.level, p.level), statusBtn('problems', p, q),
      p.link ? h('a', { class: 'btn sm', href: p.link, target: '_blank', rel: 'noopener noreferrer', onclick: e => e.stopPropagation() }, 'Open ↗') : null); }), L.length > 400 ? h('div', { class: 'empty' }, 'Showing the first 400. Narrow the filters.') : null, L.length ? null : h('div', { class: 'empty' }, 'No problems match these filters'));
  };
  const sel = (key, opts) => dd(opts, f[key], v => { f[key] = v; if (key === 'course') { f.topic = 'all'; render(); return; } draw(); }, key);
  draw(); const C = cs();
  return h('div', null, h('div', { class: 'gap', style: 'margin-bottom:12px' }, h('input', { type: 'text', placeholder: 'Search problems…', value: f.q, style: 'max-width:220px', oninput: e => { f.q = e.target.value.trim().toLowerCase(); draw(); } }),
    !fixed && multi() && sel('course', [['all', 'All courses']].concat(activeCourses().map(c => [c.id, c.name]))),
    C && sel('topic', [['all', 'All topics']].concat(C.topics.map((t, i) => [String(i), t])).concat(data.custom.some(x => x.course === C.id) ? [[String(C.topics.length), 'Other (my own)']] : [])),
    sel('level', [['all', 'Any level'], ['Easy', 'Easy'], ['Medium', 'Medium'], ['Hard', 'Hard']]), sel('status', [['all', 'Any status'], ['ready', 'Ready'], ['attempted', 'Attempted'], ['solved', 'Solved'], ['new', 'Not started'], ['skipped', 'Skipped']]),
    h('span', { class: 'sp' }), h('button', { class: 'btn sm', onclick: () => openCustom(C && C.id) }, '＋ My own problem')), list);
}
function viewPractice(cid) {
  if (cid && course.byId[cid]) pf.course = cid; else if (pf.course !== 'all' && !activeCourses().some(c => c.id === pf.course)) pf.course = 'all';
  return h('div', null, h('div', { class: 'top' }, h('h1', null, 'Practice'), h('span', { class: 'sp' }), h('span', { class: 'tiny muted' }, D.T.pSolved + ' of ' + D.T.pTotal + ' solved')), practiceBody());
}

/* ---- activity heatmap: month labels, auto-scroll to today, rich hover, click for day summary ---- */
function heatWrap(cells, w0) {
  const months = h('div', { class: 'hmonths' });
  let last = -1;
  for (let w = 0; w < 53; w++) { const d = K.parse(K.addDays(w0, w * 7)), mo = d.getMonth(); if (mo !== last && d.getDate() <= 7) { last = mo; months.append(h('span', { style: `grid-column:${w + 1}` }, d.toLocaleString('en', { month: 'short' }))); } }
  const grid = h('div', { class: 'heat' }, cells);
  const wrap = h('div', { class: 'heatscroll' }, h('div', { class: 'heatin' }, months, grid));
  requestAnimationFrame(() => { wrap.scrollLeft = wrap.scrollWidth; }); // newest week (today) in view
  grid.addEventListener('mousemove', e => { const c = e.target.closest('i[data-date]'); if (c && !c.classList.contains('off')) showTip(c, e); else hideTip(); });
  grid.addEventListener('mouseleave', hideTip);
  grid.addEventListener('click', e => { const c = e.target.closest('i[data-date]'); if (c && !c.classList.contains('off')) { hideTip(); openDay(c.dataset.date); } });
  return wrap;
}
function heatLegend() {
  const sw = (cls, t) => h('span', { class: 'lg' }, h('i', { class: cls }), t);
  return h('div', { class: 'legend' }, sw('', 'No activity'), sw('l1', 'under 1h'), sw('l2', '1–2h'), sw('l3', '2–3h'), sw('l4', '3h+'), sw('rest', 'Rest day'), sw('today', 'Today'));
}
function dayInfo(date) {
  const L = data.sessions.filter(x => x.date === date).sort((a, b) => (a.start || '') < (b.start || '') ? -1 : a.created - b.created);
  const vids = [], probs = [];
  L.forEach(s => { s.videos.forEach(v => vids.push(v)); s.problems.forEach(p => probs.push(p)); });
  return { L, vids, probs, d: D.days[date] };
}
function hideTip() { const t = document.getElementById('tip'); if (t) t.remove(); }
function showTip(cell, e) {
  const date = cell.dataset.date, I = dayInfo(date), hours = I.d && I.d.hours;
  let t = document.getElementById('tip'); if (!t) { t = h('div', { id: 'tip', class: 'tip' }); document.body.append(t); }
  const lines = [h('b', null, niceY(date))];
  if (!I.L.length && !hours) lines.push(h('div', { class: 'muted' }, D.isRest(date) ? 'Rest day' : 'Nothing logged'));
  else {
    lines.push(h('div', null, hrs(hours || 0) + ' · ' + I.L.filter(x => !x.quick).length + ' session' + (I.L.filter(x => !x.quick).length === 1 ? '' : 's')));
    const vd = I.vids.filter(v => v.status === 'done');
    if (vd.length) lines.push(h('div', null, '🎬 ' + vd.length + ' video' + (vd.length > 1 ? 's' : '') + ' done: ' + vd.slice(0, 3).map(v => vTitle(v.id)).join(', ') + (vd.length > 3 ? ' +' + (vd.length - 3) : '')));
    const vp = I.vids.length - vd.length; if (vp) lines.push(h('div', null, '◐ ' + vp + ' in progress'));
    const ps = I.probs.filter(p => p.result !== 'attempted');
    if (ps.length) lines.push(h('div', null, '🧩 ' + ps.length + ' problem' + (ps.length > 1 ? 's' : '') + ': ' + ps.slice(0, 3).map(p => (pObj(p.id) || { name: '#' + p.id }).name).join(', ') + (ps.length > 3 ? ' +' + (ps.length - 3) : '')));
    lines.push(h('div', { class: 'muted tiny' }, 'Click for details'));
  }
  setKids(t, ...lines);
  const w = t.offsetWidth, hh = t.offsetHeight;
  t.style.left = clamp(e.clientX + 14, 8, innerWidth - w - 8) + 'px'; t.style.top = (e.clientY - hh - 14 < 8 ? e.clientY + 18 : e.clientY - hh - 14) + 'px';
}
function openDay(date) {
  modal(niceY(date), api => {
    const I = dayInfo(date), d = I.d, rest = D.isRest(date);
    const dn = I.vids.filter(v => v.status === 'done'), pr = I.vids.filter(v => v.status !== 'done');
    const prev = K.addDays(date, -1), next = K.addDays(date, 1);
    return [h('header', null, h('button', { class: 'btn sm', onclick: () => { api.close(); openDay(prev); } }, '‹'), h('h2', { style: 'text-align:center' }, niceY(date)), h('button', { class: 'btn sm', disabled: next > today, onclick: () => { api.close(); openDay(next); } }, '›'), h('button', { class: 'x', 'aria-label': 'Close', onclick: api.close }, '×')),
      h('div', { class: 'body' },
        h('div', { class: 'grid g3', style: 'margin-bottom:14px;grid-template-columns:repeat(3,1fr)' },
          h('div', { class: 'card stat' }, h('div', null, h('div', { class: 'l' }, 'Time'), h('div', { class: 'v' }, hrs(d ? d.hours : 0)))),
          h('div', { class: 'card stat' }, h('div', null, h('div', { class: 'l' }, 'Videos done'), h('div', { class: 'v' }, dn.length))),
          h('div', { class: 'card stat' }, h('div', null, h('div', { class: 'l' }, 'Problems'), h('div', { class: 'v' }, I.probs.filter(p => p.result !== 'attempted').length)))),
        rest && h('div', { class: 'banner' }, '😴 Rest day – the streak was paused, not broken.'),
        !I.L.length && h('div', { class: 'empty' }, 'Nothing logged this day.'),
        I.L.map(s => { const m = K.sessMin(s);
          return h('div', { class: 'pick', style: 'background:var(--panel)' },
            h('div', { class: 'head' }, h('b', null, (s.start ? s.start + (s.end ? '–' + s.end : '') : s.quick ? 'Quick log' : 'Session') + (m ? ' · ' + K.fmtMin(m) : '')), s.focus ? h('span', { style: 'color:var(--warn)' }, '★'.repeat(s.focus)) : null,
              h('button', { class: 'btn sm', onclick: () => { api.close(); openComposer({ session: s }); } }, 'Edit')),
            s.videos.map(v => h('div', { class: 'tiny', style: 'margin-top:4px' }, (v.status === 'done' ? '✓ ' : '◐ ') + vTitle(v.id) + (v.status === 'progress' ? ' (' + pc(v.pct) + '%)' : ''))),
            s.problems.map(p => h('div', { class: 'tiny', style: 'margin-top:4px' }, '🧩 ' + (pObj(p.id) || { name: '#' + p.id }).name + ' – ' + ({ solved: 'solved', hints: 'needed hints', solution: 'saw solution', attempted: 'attempted', revised: 'revised' }[p.result]) + (p.minutes ? ' · ' + p.minutes + 'm' : ''))),
            s.note && h('div', { class: 'tiny muted', style: 'margin-top:6px' }, '“' + s.note + '”')); })),
      h('footer', null, h('span', { class: 'sp' }), h('button', { class: 'btn', onclick: api.close }, 'Close'), h('button', { class: 'btn pri', onclick: () => { if (data.active) { alert('A timer is running. Finish or discard it first, then log for another day.'); return; } api.close(); openComposer({ date }); } }, '＋ Log for this day'))];
  });
}
function viewStats() {
  const T = D.T, st = data.settings, cells = [], w0 = K.addDays(K.monday(today), -52 * 7);
  for (let w = 0; w < 53; w++) for (let d = 0; d < 7; d++) {
    const date = K.addDays(w0, w * 7 + d), x = D.days[date], c = h('i', { 'data-date': date });
    if (date > today) c.className = 'off'; else if (x && x.active) c.className = x.hours >= 3 ? 'l4' : x.hours >= 2 ? 'l3' : x.hours >= 1 ? 'l2' : 'l1'; else if (D.isRest(date)) c.className = 'rest';
    if (date === today) c.classList.add('today'); cells.push(c);
  }
  const bars = (L, max, tf) => h('div', null, h('div', { class: 'bars' }, L.map(x => h('div', { class: x.hours ? '' : 'z', title: tf(x), onclick: () => { if (L === d30) openDay(x.date); }, style: `height:${Math.max(2, x.hours / max * 100)}%` }))), h('div', { class: 'axis' }, h('span', null, nice(L[0].date)), h('span', null, nice(L[L.length - 1].date))));
  const d30 = K.daysList(D, today, 30), w12 = K.weeksList(D, today, 12);
  const mx = a => Math.max(1, ...a.map(x => x.hours));
  const sc = course.byId[statsCourse] && !(data.meta[statsCourse] || {}).archived ? course.byId[statsCourse] : activeCourses()[0] || COURSES[0], SX = D.per[sc.id];
  const lvRow = (k, c) => h('div', { class: 'kv' }, k, h('b', null, D.lv[k].solved + ' / ' + D.lv[k].total));
  const avg = T.activeDays ? T.hours / T.activeDays : 0;
  return h('div', { class: 'col' }, h('div', { class: 'top' }, h('h1', null, 'Stats')),
    h('div', { class: 'card', style: 'margin-top:14px;order:9' }, h('h3', null, 'Achievements', h('span', { class: 'tiny muted', style: 'text-transform:none;letter-spacing:0;font-weight:500' }, badgeList().filter(b => b.got).length + ' of ' + badgeList().length + ' unlocked')),
      h('div', { class: 'badges' }, badgeList().map(b => h('div', { class: 'badge ' + (b.got ? 'got' : 'lock') }, h('div', { class: 'e' }, b.e), h('b', null, b.name), h('small', null, b.desc), !b.got && h('div', { class: 'bar' }, h('i', { style: `width:${pc(b.cur / b.goal)}%` })), !b.got && h('small', null, b.cur + ' / ' + b.goal))))),
    h('div', { class: 'card' }, h('h3', null, 'Activity – last year', h('span', { class: 'tiny muted', style: 'text-transform:none;letter-spacing:0;font-weight:500' }, 'Hover for a preview · click a day for its summary')),
      heatWrap(cells, w0), heatLegend()),
    h('div', { class: 'grid g2', style: 'margin-top:14px' },
      h('div', { class: 'card' }, h('h3', null, 'Hours per day – last 30 days'), bars(d30, mx(d30), x => nice(x.date) + ': ' + hrs(x.hours))),
      h('div', { class: 'card' }, h('h3', null, 'Hours per week – last 12 weeks (target ' + st.weeklyHours + 'h)'), bars(w12, Math.max(mx(w12), st.weeklyHours), x => 'Week of ' + nice(x.date) + ': ' + hrs(x.hours)))),
    h('div', { class: 'grid g3', style: 'margin-top:14px' },
      h('div', { class: 'card' }, h('h3', null, 'Totals'), h('div', { class: 'kv' }, 'Hours studied', h('b', null, hrs(T.hours))), h('div', { class: 'kv' }, 'Active days', h('b', null, T.activeDays)), h('div', { class: 'kv' }, 'Avg per active day', h('b', null, hrs(avg))), h('div', { class: 'kv' }, 'Sessions', h('b', null, data.sessions.filter(s => !s.quick).length)), h('div', { class: 'kv' }, 'Longest streak', h('b', null, D.streak.longest + (D.streak.longest === 1 ? ' day' : ' days')))),
      h('div', { class: 'card' }, h('h3', null, 'Pace'), h('div', { class: 'kv' }, 'Started', h('b', null, niceY(D.start))), T.secTotal > 0 && h('div', { class: 'kv' }, 'Video time watched', h('b', null, hrs(T.realDone / 60))), T.secTotal > 0 && h('div', { class: 'kv' }, 'Video time left', h('b', null, hrs(T.realLeft / 60))), activeCourses().map(c => h('div', { class: 'kv' }, c.name, h('b', null, D.per[c.id].eta === 'done' ? 'Done' : D.per[c.id].eta ? niceY(D.per[c.id].eta) : '–')))),
      h('div', { class: 'card' }, h('h3', null, 'By difficulty'), ['Easy', 'Medium', 'Hard'].map(lvRow), h('div', { class: 'kv' }, 'Avg time per solved', h('b', null, (() => { let m = 0, n = 0; Object.values(D.per).forEach(x => x.topics.forEach(t => { m += t.min; n += t.nmin; })); return n ? K.fmtMin(m / n) : '–'; })())))),
    multi() && h('div', { class: 'chips', style: 'margin-top:14px' }, h('span', { class: 'tiny muted' }, 'Progress by course:'), activeCourses().map(c => h('button', { class: 'chip cc' + (c.id === sc.id ? ' on' : ''), style: `--cc:${c.color}`, onclick: () => { statsCourse = c.id; render(); } }, h('i', { class: 'cdot' }), c.name))),
    h('div', { class: 'grid g2', style: 'margin-top:14px' },
      h('div', { class: 'card' }, h('h3', null, sc.aligned ? 'Topics' : 'Videos by section'), (sc.aligned ? SX.sec.map((S, i) => ({ name: S.name, done: SX.topics[i].solved, total: SX.topics[i].total })) : SX.sec).filter(S => S.total).map(S => h('div', { style: 'margin-bottom:9px' }, h('div', { class: 'tiny', style: 'display:flex;justify-content:space-between' }, S.name, h('span', { class: 'muted' }, S.done + '/' + S.total)), h('div', { class: 'bar' }, h('i', { style: `width:${pc(S.done / S.total)}%` }))))),
      h('div', { class: 'card' }, h('h3', null, 'Problems by topic'), SX.topics.filter(t => t.total).map(t => h('div', { style: 'margin-bottom:9px' }, h('div', { class: 'tiny', style: 'display:flex;justify-content:space-between' }, t.name, h('span', { class: 'muted' }, t.solved + '/' + t.total)), h('div', { class: 'bar' }, h('i', { style: `width:${pc(t.solved / t.total)}%;--c:var(--fire)` })))))));
}

let histQ = '', histCourse = 'all';
const sessionCourses = s => new Set(s.videos.map(e => course.vById[e.id]).concat(s.problems.map(e => pObj(e.id))).filter(Boolean).map(x => x.cid));
function viewHistory() {
  const q = histQ.trim().toLowerCase();
  if (histCourse !== 'all' && !course.byId[histCourse]) histCourse = 'all';
  const shown = data.sessions.filter(s => (histCourse === 'all' || sessionCourses(s).has(histCourse)) &&
    (!q || (s.note || '').toLowerCase().includes(q) || s.videos.some(e => vTitle(e.id).toLowerCase().includes(q)) || s.problems.some(e => ((pObj(e.id) || {}).name || '').toLowerCase().includes(q))));
  const by = {}; shown.forEach(s => (by[s.date] = by[s.date] || []).push(s));
  const dates = Object.keys(by).sort().reverse(), mins = histCourse === 'all' && !q ? dates.reduce((a, d) => a + (D.days[d] ? D.days[d].hours * 60 : 0), 0) : shown.reduce((a, s) => a + K.sessMin(s), 0);   // unfiltered: same hours as the day totals, which also count quick logs
  const filters = data.sessions.length > 0 && h('div', { class: 'gap', style: 'margin-bottom:12px;flex-wrap:wrap' },
    h('input', { type: 'search', placeholder: 'Search notes, videos, problems…', 'aria-label': 'Search history', value: histQ, style: 'flex:1;min-width:180px', oninput: e => { histQ = e.target.value; clearTimeout(viewHistory.t); viewHistory.t = setTimeout(() => { const at = e.target.selectionStart; render(); const i = document.querySelector('[aria-label="Search history"]'); if (i) { i.focus(); i.setSelectionRange(at, at); } }, 250); } }),
    multi() && h('div', { class: 'chips' }, [['all', 'All courses']].concat(activeCourses().map(c => [c.id, c.name])).map(([k, t]) => h('button', { type: 'button', class: 'chip' + (histCourse === k ? ' on' : ''), onclick: () => { histCourse = k; render(); } }, t))));
  return h('div', null, h('div', { class: 'top' }, h('h1', null, 'History'), h('span', { class: 'sp' }), h('button', { class: 'btn', onclick: () => openComposer() }, '＋ Log session')),
    filters, shown.length > 0 && h('div', { class: 'tiny muted', style: 'margin-bottom:10px' }, shown.length + ' session' + (shown.length === 1 ? '' : 's') + ' · ' + hrs(mins / 60) + ' · ' + dates.length + ' day' + (dates.length === 1 ? '' : 's')),
    dates.length ? dates.map(d => h('div', { class: 'card', style: 'margin-bottom:12px' }, h('h3', null, niceY(d), h('span', null, D.days[d] ? hrs(D.days[d].hours) : '')), h('div', { class: 'list' }, by[d].sort((a, b) => a.created - b.created).map(sessionRow)))) : h('div', { class: 'card empty' }, data.sessions.length ? 'Nothing matches that filter.' : 'No sessions yet. Tap "Log session" to add your first.'));
}

function exportData() {
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), a = h('a', { href: URL.createObjectURL(blob), download: 'dsa-tracker-' + today + '.json' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  data.backupNudge = today; commit(true); toast('Exported to your Downloads folder');
}
function importData(file) {
  const r = new FileReader();
  r.onload = () => {
    try {
      const raw = JSON.parse(r.result); if (!raw || raw.version !== 1 || !Array.isArray(raw.sessions)) throw new Error('not a tracker file');
      const nd = K.normalize(raw);
      if (!confirm(`Replace ALL current progress with this file (${nd.sessions.length} sessions)? A backup of the current data is kept first.`)) return;
      const before = snap(false, true);
      const doIt = () => { const rev = data.rev; data = nd; data.rev = rev; commit(); toast('Imported ' + nd.sessions.length + ' sessions', () => restore(before)); };
      if (mode === 'server') fetch('/api/backup', { method: 'POST' }).then(b => { if (!b.ok && b.status !== 404) throw new Error('backup failed'); doIt(); }).catch(() => alert('Import cancelled: the safety backup could not be made, so nothing was changed.')); else doIt();
    } catch (e) { alert('That file could not be imported: ' + e.message); }
  };
  r.readAsText(file);
}
async function viewSettings() {
  const st = data.settings, box = h('div');
  const num = (k, lbl, o) => h('div', { class: 'fld' }, h('label', { class: 'f' }, lbl), h('input', Object.assign({ type: 'number', value: st[k] }, o, { onchange: e => { const v = +e.target.value; if (isFinite(v)) { st[k] = clamp(v, +o.min, +o.max); commit(); } } })));
  const txt = (k, lbl, type) => h('div', { class: 'fld' }, h('label', { class: 'f' }, lbl), h('input', { type: type || 'text', value: st[k], maxlength: 40, onchange: e => { st[k] = e.target.value; commit(); } }));
  let info = infoCache; if (mode === 'server') { try { info = infoCache = await (await fetch('/api/info')).json(); } catch (e) { } }
  const rest = () => h('div', { class: 'chips', style: 'margin-top:8px' }, st.restDays.slice().sort().map(d => h('button', { class: 'chip on', onclick: () => { st.restDays = st.restDays.filter(x => x !== d); commit(); } }, nice(d) + ' ×')));
  const courseRow = c => { const m = data.meta[c.id] || (data.meta[c.id] = { target: '', archived: false, focus: 'auto' }), X = D.per[c.id];
    return h('div', { class: 'crow', style: `--cc:${c.color}` }, h('div', { class: 'gap' }, h('i', { class: 'cdot' }), h('b', null, c.name), h('span', { class: 'tiny muted' }, countsLine(c)), h('span', { class: 'sp' }),
        h('button', { class: 'btn sm', onclick: () => { m.archived = !m.archived; commit(); } }, m.archived ? 'Restore' : 'Archive'),
        h('button', { class: 'btn sm bad', onclick: () => { { const before = snap(false, true); data.courses = data.courses.filter(x => x.id !== c.id); if (BUILTIN.some(d => d.id === c.id) && !data.removed.includes(c.id)) data.removed.push(c.id); else delete data.meta[c.id]; if (data.settings.lastCourse === c.id) data.settings.lastCourse = (COURSES.find(x => x.id !== c.id) || {}).id || 'namaste'; commit(); toast('Course removed', () => restore(before)); } } }, 'Remove')),
      h('div', { class: 'two' }, h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Target finish date'), h('input', { type: 'date', value: m.target, onchange: e => { m.target = e.target.value; commit(); } })),
        c.aligned ? h('div') : h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Up next follows'), h('select', { onchange: e => { m.focus = e.target.value; commit(); } }, [h('option', { value: 'auto' }, 'Course order')].concat(c.sections.map(x => h('option', { value: String(x.id), selected: String(m.focus) === String(x.id) }, x.name)))))));
  };
  box.append(h('div', { class: 'top' }, h('h1', null, 'Settings')),
    h('div', { class: 'card', style: 'margin-bottom:14px' }, h('h3', null, 'Courses', h('button', { class: 'btn sm pri', onclick: openAddCourse }, '＋ Add course')), COURSES.map(courseRow), BUILTIN.filter(d => data.removed.includes(d.id) && !COURSES.some(c => c.id === d.id)).map(d => h('div', { class: 'crow' }, h('div', { class: 'gap' }, h('b', null, d.name), h('span', { class: 'tiny muted' }, 'built-in, removed'), h('span', { class: 'sp' }), h('button', { class: 'btn sm', onclick: () => { data.removed = data.removed.filter(x => x !== d.id); commit(); } }, 'Restore'))))),
    h('div', { class: 'grid g2' },
      h('div', { class: 'card' }, h('h3', null, 'You'), txt('name', 'Your name (optional)'), txt('startDate', 'Streak start date (blank = first entry)', 'date'),
        h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Theme'), h('select', { onchange: e => { st.theme = e.target.value; commit(); } }, [['auto', 'Match system'], ['light', 'Light'], ['dark', 'Dark']].map(([v, t]) => h('option', { value: v, selected: st.theme === v }, t))))),
      h('div', { class: 'card' }, h('h3', null, 'Goals'), h('div', { class: 'two' }, num('revisionDays', 'Revision interval (days)', { min: 1, max: 60 })),
        h('div', { class: 'two' }, num('dailyHours', 'Daily target (hours)', { min: 0, max: 16, step: 0.5 }), num('weeklyHours', 'Weekly target (hours)', { min: 0, max: 100, step: 1 })),
        h('div', { class: 'tiny muted' }, 'Time estimates use the video length. Watch at any speed you like.')),
      h('div', { class: 'card' }, h('h3', null, 'Statuses', h('button', { class: 'btn sm', onclick: () => { if (st.statuses.length >= 16) { toast('Up to 16 statuses.'); return; } let id; do id = 's' + Math.random().toString(36).slice(2, 6); while (st.statuses.some(y => y.id === id)); editStatuses('Status added', () => st.statuses.push({ id, name: 'New status', kind: 'progress' })); } }, '＋ Add')),
        h('div', { class: 'tiny muted', style: 'margin-bottom:10px' }, 'The status menu on every video and problem. The type says how it counts. Deleting a status moves its items to the one before it.'),
        st.statuses.map((s, i) => h('div', { class: 'strow' }, h('input', { type: 'text', maxlength: 24, value: s.name, 'aria-label': 'Status name', onchange: e => { const n = e.target.value.trim(); if (n && n !== s.name) editStatuses('Renamed', () => { s.name = n; }); } }),
          dd(K.KINDS.map(k => [k, KIND_NAME[k]]), s.kind, k => { if (st.statuses.filter(y => y.kind === s.kind).length < 2) { toast('Keep at least one "' + KIND_NAME[s.kind] + '" status.'); render(); return; } editStatuses('Type changed', () => { s.kind = k; }); }, 'Type'),
          h('button', { class: 'btn sm ghost', 'aria-label': 'Move up', disabled: i === 0, onclick: () => editStatuses('Moved', () => { [st.statuses[i - 1], st.statuses[i]] = [st.statuses[i], st.statuses[i - 1]]; }) }, '↑'),
          h('button', { class: 'btn sm ghost', 'aria-label': 'Move down', disabled: i === st.statuses.length - 1, onclick: () => editStatuses('Moved', () => { [st.statuses[i + 1], st.statuses[i]] = [st.statuses[i], st.statuses[i + 1]]; }) }, '↓'),
          h('button', { class: 'btn sm bad', 'aria-label': 'Delete status', onclick: () => deleteStatus(s.id) }, '×')))),
      h('div', { class: 'card' }, h('h3', null, 'Days off (streak pauses, never breaks)'), h('div', { class: 'two' }, h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Weekly day off'), h('select', { onchange: e => { st.dayOff = e.target.value; commit(); } }, ['None', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => h('option', { value: d, selected: st.dayOff === d }, d)))),
        h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Add a rest / holiday date'), h('input', { type: 'date', onchange: e => { if (e.target.value && !st.restDays.includes(e.target.value)) { st.restDays.push(e.target.value); commit(); } } }))), rest()),
      h('div', { class: 'card' }, h('h3', null, 'Your data'),
        mode === 'server' && info ? h('div', { class: 'paths' }, h('span', null, 'Data file'), h('code', null, info.dataFile), h('span', null, 'Backups'), h('code', null, info.backupDir + (info.backups.length ? '  (' + info.backups.length + '+ kept)' : ''))) : h('div', { class: 'tiny muted', style: 'margin-bottom:10px' }, 'Server not running: data lives in this browser only. Export regularly.'),
        h('div', { class: 'gap', style: 'margin-top:12px' }, h('button', { class: 'btn', onclick: exportData }, '⬇ Export'),
          h('label', { class: 'btn' }, '⬆ Import', h('input', { type: 'file', accept: '.json,application/json', style: 'display:none', onchange: e => { if (e.target.files[0]) importData(e.target.files[0]); } })),
          mode === 'server' && h('button', { class: 'btn', onclick: async () => { const r = await fetch('/api/backup', { method: 'POST' }); toast(r.ok ? 'Backup saved' : 'Nothing to back up yet'); } }, 'Backup now')),
        h('div', { class: 'danger' }, h('div', { class: 'tiny muted', style: 'font-weight:650;margin-bottom:8px' }, 'Reset'),
          h('div', { class: 'drow' }, h('div', null, h('b', null, 'Reset settings'), h('div', { class: 'tiny muted' }, 'Goals, statuses, days off and theme go back to defaults. Progress and courses are kept.')),
            h('button', { class: 'btn', onclick: () => { const before = snap(false, true); data.settings = Object.assign(K.defaults().settings, { lastCourse: data.settings.lastCourse }); commit(); toast('Settings reset to defaults', () => restore(before)); } }, 'Reset settings')),
          h('div', { class: 'drow' }, h('div', null, h('b', null, 'Reset progress'), h('div', { class: 'tiny muted' }, 'Erases every session and mark. A backup copy is kept on disk.')),
            h('button', { class: 'btn bad', onclick: () => { if (prompt('This erases ALL progress (a backup copy is kept on disk). Type RESET to confirm.') === 'RESET') { const before = snap(false, true); const keep = data.settings, kc = data.courses, km = data.meta; (mode === 'server' ? fetch('/api/backup', { method: 'POST' }) : Promise.resolve()).finally(() => { const rev = data.rev; data = K.defaults(); data.settings = keep; data.courses = kc; data.meta = km; data.rev = rev; commit(); toast('Progress erased', () => restore(before)); }); } } }, 'Reset progress'))))));
  return box;
}

/* ---------- add a course: from a file (native or Striver A2Z format) or from a pasted list ---------- */
function openAddCourse() {
  const o = { tab: 'file', def: null, err: '', file: '', name: '', text: '', kind: 'problems', lname: '' };
  const taken = () => COURSES.map(c => c.id);
  const LIST_EX = '# Arrays\nTwo Sum\nBest time to buy and sell stock\n# Strings\nValid anagram';
  const FILE_EX = JSON.stringify({ name: 'My course', aligned: true, sections: [{ name: 'Arrays' }], topics: ['Arrays'], videos: [{ id: 1, sec: 0, title: 'Two Sum explained', len: 600, url: 'https://youtu.be/abc123' }], problems: [{ id: 1, topic: 0, name: 'Two Sum', level: 'Easy', link: 'https://leetcode.com/problems/two-sum/', video: 1 }] }, null, 2);
  const parseList = (text, kind, name) => {
    const secs = [], vids = [], probs = []; let cur = -1;
    for (const line of text.split('\n').map(x => x.trim()).filter(Boolean)) {
      if (line.startsWith('#')) { secs.push({ name: line.replace(/^#+\s*/, '') || 'Section' }); cur = secs.length - 1; continue; }
      if (cur < 0) { secs.push({ name: 'Items' }); cur = 0; }
      const t = line.replace(/^(?:[-*•]\s+|\d+[.)]\s+)/, '') || line, id = vids.length + probs.length + 1;
      if (kind === 'videos') vids.push({ id, sec: cur, title: t }); else probs.push({ id, topic: cur, name: t, level: 'Medium' });
    }
    return K.importCourse({ name, aligned: kind === 'problems', sections: secs, topics: secs.map(x => x.name), videos: vids, problems: probs }, taken(), name);
  };
  const fromList = () => parseList(o.text, o.kind, o.lname);
  /* "what you write" next to "what you get", like a code preview */
  const tree = def => h('div', { class: 'ex-tree' }, def.sections.slice(0, 6).map((sec, i) => { const items = def.aligned ? def.problems.filter(p => p.topic === i) : def.videos.filter(v => v.sec === i); return h('div', null, h('b', null, sec.name), h('span', { class: 'muted' }, ' · ' + items.length), items.slice(0, 4).map(it => h('div', { class: 'ex-item' }, h('span', { class: 'ex-dot' }), it.name || it.title, it.level ? pill(it.level, it.level) : null))); }));
  const example = () => {
    let src, out;
    try { if (o.tab === 'list') { src = o.text.trim() || LIST_EX; out = tree(parseList(src, o.kind, 'Preview')); } else { src = FILE_EX; out = tree(K.importCourse(JSON.parse(FILE_EX), [], 'Preview')); } } catch (e) { src = o.text; out = h('div', { class: 'muted' }, e.message); }
    return h('div', { class: 'ex' }, h('div', null, h('div', { class: 'tiny muted ex-h' }, o.tab === 'list' ? (o.text.trim() ? 'Your list' : 'Example list') : 'Example file (.json)'), h('pre', { class: 'code' }, src)), h('div', null, h('div', { class: 'tiny muted ex-h' }, 'How it will look'), out));
  };
  const load = file => { o.file = file.name; const r = new FileReader(); r.onload = () => { try { o.def = K.importCourse(JSON.parse(r.result), taken(), file.name.replace(/\.json$/i, '')); o.name = o.def.name; o.err = ''; } catch (e) { o.def = null; o.err = e.message; } m.redraw(); }; r.readAsText(file); };
  const loadReady = async r => {
    try { const res = await fetch(r.url); if (!res.ok) throw new Error('not found'); o.def = K.importCourse(await res.json(), taken(), r.name); o.name = o.def.name; o.file = r.name + ' (ready-made)'; o.err = ''; }
    catch (e) { o.def = null; o.err = 'Could not load the ready-made course: ' + e.message; }
    m.redraw();
  };
  const preview = def => {
    const secs = def.sections.filter(s => s.name), hrsTotal = def.videos.reduce((a, v) => a + (v.len || 0), 0) / 3600;
    return h('div', { class: 'tiny muted' }, def.sections.length + ' sections · ' + def.videos.length + ' videos · ' + def.problems.length + ' problems' + (hrsTotal ? ' · ' + hrsTotal.toFixed(1) + ' h of video' : '') + (def.aligned ? ' · sheet style (one tick = watched + solved)' : ''),
      h('div', { style: 'margin-top:8px' }, 'Starts with: ' + secs.slice(0, 4).map(s => s.name).join(' · ') + (secs.length > 4 ? ' · …' : '')),
      def.problems.length > 0 && h('div', { style: 'margin-top:4px' }, 'First problems: ' + def.problems.slice(0, 3).map(p => p.name).join(', ') + ' …'));
  };
  const m = modal('Add a course', api => {
    const def = o.tab === 'file' ? o.def : null;
    return [h('header', null, h('h2', null, 'Add a course'), h('button', { class: 'x', 'aria-label': 'Close', onclick: api.close }, '×')),
      h('div', { class: 'body' },
        h('div', { class: 'seg', style: 'margin-bottom:14px' }, [['file', 'From a file'], ['list', 'From a list']].map(([k, t]) => h('button', { class: o.tab === k ? 'on' : '', onclick: () => { o.tab = k; o.err = ''; api.redraw(); } }, t))),
        o.tab === 'file' ? [
          h('div', { class: 'tiny muted', style: 'margin-bottom:10px' }, "Choose the course JSON: Striver's A2Z sheet (a2z.json) or this tracker's own format (see README)."),
          READY.map(r => { const have = taken().includes(r.id); return h('div', { class: 'card', style: 'margin-bottom:10px' }, h('div', { class: 'gap' }, h('div', { class: 't', style: 'flex:1' }, h('b', null, r.name), h('div', { class: 'tiny muted' }, r.blurb)), h('button', { class: 'btn sm', disabled: have, onclick: () => loadReady(r) }, have ? 'Added' : 'Preview'))); }),
          h('label', { class: 'drop' }, o.file || 'Choose a .json file…', h('input', { type: 'file', accept: '.json,application/json', style: 'display:none', onchange: e => { if (e.target.files[0]) load(e.target.files[0]); } })),
          def && h('div', { class: 'card', style: 'margin-top:12px' }, h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Course name'), h('input', { type: 'text', maxlength: 60, value: o.name, oninput: e => { o.name = e.target.value; } })),
            preview(def))
        ] : [
          h('div', { class: 'tiny muted', style: 'margin-bottom:10px' }, 'One item per line. A line starting with # begins a new section.'),
          h('div', { class: 'two' }, h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Course name'), h('input', { type: 'text', maxlength: 60, value: o.lname, oninput: e => { o.lname = e.target.value; } })),
            h('div', { class: 'fld' }, h('label', { class: 'f' }, 'Items are'), dd([['problems', 'Problems to solve'], ['videos', 'Lessons to watch']], o.kind, v => { o.kind = v; if (o.ex) api.redraw(); }, 'Items are'))),
          h('div', { class: 'fld' }, h('label', { class: 'f' }, 'List'), h('textarea', { rows: 9, placeholder: '# Arrays\nTwo Sum\nBest time to buy and sell stock\n# Strings\nValid anagram', oninput: e => { o.text = e.target.value; }, onchange: () => { if (o.ex) api.redraw(); } }, o.text))],
        h('div', { class: 'gap', style: 'margin-top:12px' }, h('button', { type: 'button', class: 'btn sm', 'aria-expanded': String(!!o.ex), onclick: () => { o.ex = !o.ex; api.redraw(); } }, o.ex ? 'Hide preview' : o.tab === 'list' ? 'Preview' : 'Preview example format'), o.ex && o.tab === 'list' && !o.text.trim() && h('button', { type: 'button', class: 'btn sm', onclick: () => { o.text = LIST_EX; api.redraw(); } }, 'Use this example')),
        o.ex && example(),
        o.err && h('div', { class: 'banner bad', style: 'margin-top:12px' }, o.err)),
      h('footer', null, h('span', { class: 'sp' }), h('button', { class: 'btn', onclick: api.close }, 'Cancel'), h('button', { class: 'btn pri', disabled: o.tab === 'file' && !o.def, onclick: () => {
        try { if (data.courses.length >= K.MAX_COURSES) throw new Error('You can track up to ' + K.MAX_COURSES + ' added courses. Archive or remove one first.');
          const d = o.tab === 'file' ? Object.assign({}, o.def, { name: o.name.trim() || o.def.name }) : fromList();
          const before = snap(false, true); data.courses.push(d); data.meta[d.id] = { target: '', archived: false, focus: 'auto' }; data.settings.lastCourse = d.id;
          api.close(); commit(); location.hash = 'course/' + d.id; toast('Added ' + d.name, () => restore(before));
        } catch (e) { o.err = e.message; api.redraw(); } } }, 'Add course'))];
  });
}

/* ---------- shell ---------- */
const NAV = [['today', 'today', 'Today'], ['courses', 'course', 'Courses'], ['practice', 'code', 'Practice'], ['stats', 'stats', 'Stats'], ['history', 'clock', 'History'], ['settings', 'sliders', 'Settings']];
const ICONS = { today: [['path', 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z']], course: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', 'M10 8.5v7l6-3.5z']], code: [['path', 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16']], stats: [['path', 'M5 20V11M12 20V4M19 20v-6']], clock: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', 'M12 7v5l3 2']], sun: [['circle', { cx: 12, cy: 12, r: 4 }], ['path', 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4']], moon: [['path', 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z']], sliders: [['path', 'M4 7h9M17 7h3M4 17h3M11 17h9'], ['circle', { cx: 15, cy: 7, r: 2 }], ['circle', { cx: 9, cy: 17, r: 2 }]] };
function icon(k) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'ic'); svg.setAttribute('aria-hidden', 'true');
  for (const [tag, a] of ICONS[k]) { const e = document.createElementNS(NS, tag); if (typeof a === 'string') e.setAttribute('d', a); else for (const n in a) e.setAttribute(n, a[n]); svg.append(e); }
  return svg;
}
function themeBtn() {
  const dark = document.documentElement.dataset.theme === 'dark';
  return h('button', { class: 'themebtn', title: dark ? 'Switch to light theme' : 'Switch to dark theme', 'aria-label': dark ? 'Switch to light theme' : 'Switch to dark theme', onclick: () => { data.settings.theme = dark ? 'light' : 'dark'; commit(); } }, icon(dark ? 'sun' : 'moon'));
}
let renderSeq = 0;
async function render() {
  if (menuClose) menuClose();
  const mySeq = ++renderSeq;
  document.title = (D.streak.cur ? '🔥' + D.streak.cur + ' · ' : '') + 'DSA Tracker';
  let parts = (location.hash.slice(1) || 'today').split('/');
  if (parts[0] === 'course' && /^\d+$/.test(parts[1] || '')) parts = ['course', 'namaste', parts[1]];   // old bookmarks: #course/3
  if (parts[0] === 'course' && !parts[1]) parts = ['courses'];
  route = parts[0]; const navKey = route === 'course' ? 'courses' : route;
  if (!NAV.some(n => n[0] === navKey)) route = 'today';
  const nav = (cls, mk) => NAV.map(([k, ic, t]) => mk(k, ic, t));
  const view = !COURSES.length && ['today', 'practice', 'stats'].includes(route) ? viewNoCourses() : route === 'today' ? viewToday() : route === 'courses' ? viewCourses() : route === 'course' ? viewCourseDetail(parts[1], parts[2]) : route === 'practice' ? viewPractice(parts[1]) : route === 'stats' ? viewStats() : route === 'history' ? viewHistory() : viewSettings();
  const content = view instanceof Promise ? await view : view;
  if (mySeq !== renderSeq) return;
  const saveEl = h('div', { id: 'savestat' });
  setKids(root, h('div', { class: 'app' },
    h('aside', { class: 'side' }, h('div', { class: 'brand' }, 'DSA ', h('span', null, 'Tracker')),
      nav('', (k, ic, t) => h('button', { class: 'nav' + (navKey === k ? ' on' : ''), 'aria-current': navKey === k ? 'page' : null, onclick: () => { location.hash = k; } }, icon(ic), h('span', null, t))), h('div', { class: 'grow' }), saveEl),
    h('main', null, content),
    themeBtn(),
    data.active && h('button', { class: 'fab-timer', onclick: () => openComposer(), 'aria-label': 'Open the running session' }, h('span', { class: 'tick', 'data-pre': '⏱ ' }, '⏱ ' + clock(elapsedMs(data.active))), data.active.pausedAt ? ' · paused' : ' · Open session'),
    h('nav', { class: 'tabs' }, nav('', (k, ic, t) => h('button', { class: navKey === k ? 'on' : '', 'aria-label': t, 'aria-current': navKey === k ? 'page' : null, onclick: () => { location.hash = k; } }, icon(ic), h('span', null, t))))));
  paintSave(saveEl); labelFields(root);
}
window.addEventListener('hashchange', () => { if (D) render(); window.scrollTo(0, 0); });
document.addEventListener('keydown', e => {
  if (e.key === 'n' && !e.metaKey && !e.ctrlKey && !e.altKey && !document.querySelector('.scrim') && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); openComposer(); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && D && K.ymd(new Date()) !== today) commit(); });
setInterval(() => {
  if (D && K.ymd(new Date()) !== today && !document.querySelector('.scrim')) commit();
  const a = data && data.active; if (!a) return;
  const t = clock(elapsedMs(a)); document.querySelectorAll('.tick').forEach(e => { e.textContent = (e.dataset.pre || '') + t; });
}, 1000);

async function boot() {
  try {
    const nm = await (await fetch('/course.json')).json(); nm.id = 'namaste'; nm.name = 'Namaste DSA'; BUILTIN = [nm];
    for (const r of READY) { try { const a = await fetch(r.url); if (a.ok) BUILTIN.push(K.importCourse(await a.json(), [], '')); } catch (e) { /* optional: the tracker still works with Namaste alone */ } }
  } catch (e) { root.append(h('div', { class: 'card', style: 'margin:40px auto;max-width:520px' }, h('h2', null, 'Could not load the course data'), h('p', null, 'Open this page through the tracker server: run start.command (Mac) or start.bat (Windows), then visit http://localhost:8765'))); return; }
  try {
    const r = await fetch('/api/data');
    if (r.ok) { const j = await r.json(); if (j && j.empty) { data = K.defaults(); const old = localStorage.getItem('dsa-tracker'); if (old) { try { data = K.normalize(JSON.parse(old)); data.rev = 0; } catch (e) { } } } else data = K.normalize(j); } else if (r.status === 404) { data = K.defaults(); const old = localStorage.getItem('dsa-tracker'); if (old) { try { data = K.normalize(JSON.parse(old)); data.rev = 0; } catch (e) { } } } else if (r.status >= 500) { root.append(h('div', { class: 'card', style: 'margin:40px auto;max-width:520px' }, h('h2', null, 'Your data file could not be read'), h('p', null, (await r.json().catch(() => ({}))).error || 'Server error'), h('p', { class: 'muted' }, 'Nothing was changed. Fix or restore the file (see the backups folder next to it), then reload.'))); return; } else throw new Error(r.status);
  } catch (e) { mode = 'local'; try { data = K.normalize(JSON.parse(localStorage.getItem('dsa-tracker') || 'null')); } catch (x) { data = K.defaults(); } }
  today = K.ymd(new Date()); syncCourses(); D = K.derive(COURSES, data, today); applyTheme();
  seenBadges = badgeList().filter(b => b.got).map(b => b.id); seenLevel = levelInfo().n;
  if (mode === 'server' && !data.rev) save();
  render();
}
boot();
