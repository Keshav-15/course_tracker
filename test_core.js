// Run:  node test_core.js      (checks the core logic; no dependencies)
const C = require('./core.js'), fs = require('fs'), assert = require('assert');
const course = C.prepare(JSON.parse(fs.readFileSync(__dirname + '/course.json', 'utf8')));
const T = '2026-12-20';
const mk = (o) => Object.assign({ id: Math.random().toString(36).slice(2), date: T, start: '', end: '', breakMin: 0, minutes: 0, type: '', focus: 0, note: '', quick: false, created: Date.now(), videos: [], problems: [] }, o);
const run = (sessions, settings) => { const d = C.normalize({ sessions, settings }); return { d, D: C.derive(course, d, T) }; };
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// course data sanity
ok(course.videos.length === 280 && course.problems.length === 165, 'course size');
ok(course.videos.filter(v => v.dupOf).length === 19, '19 repeated lectures');

// session minutes incl. break and overnight
ok(C.sessMin({ start: '19:30', end: '21:00', breakMin: 15 }) === 75, 'break');
ok(C.sessMin({ start: '23:00', end: '01:00' }) === 120, 'overnight');
ok(C.sessMin({ minutes: 45 }) === 45, 'minutes only');

// nothing logged -> zeros, no crash
let r = run([]); ok(r.D.streak.cur === 0 && r.D.T.vDone === 0 && r.D.eta === null, 'empty');

// streak over 3 days, then a rest day (Sunday off) keeps it alive; 20 Dec 2026 is a Sunday
r = run([mk({ date: '2026-12-17', minutes: 30 }), mk({ date: '2026-12-18', minutes: 30 }), mk({ date: '2026-12-19', minutes: 30 })], { dayOff: 'Sun' });
ok(r.D.streak.cur === 3 && r.D.streak.restToday && !r.D.streak.atRisk, 'rest day keeps streak');
r = run([mk({ date: '2026-12-17', minutes: 30 }), mk({ date: '2026-12-18', minutes: 30 }), mk({ date: '2026-12-19', minutes: 30 })]);
ok(r.D.streak.cur === 3 && r.D.streak.atRisk, 'streak alive until today ends');
r = run([mk({ date: '2026-12-15', minutes: 30 }), mk({ date: '2026-12-16', minutes: 30 })]);
ok(r.D.streak.cur === 0 && r.D.streak.longest === 2, 'broken streak, longest kept');
r = run([mk({ date: '2026-12-19', minutes: 30 }), mk({ date: T, minutes: 10 })]);
ok(r.D.streak.cur === 2 && r.D.streak.activeToday, 'studied today');

// video states: done, partial, pause then finish, skip, repeat
const rep = course.videos.find(v => v.dupOf);
r = run([mk({ date: '2026-12-18', videos: [{ id: 2, status: 'done' }, { id: 3, status: 'progress', pct: 0.4 }, { id: rep.id, status: 'done' }] }),
         mk({ date: '2026-12-19', videos: [{ id: 3, status: 'progress', pct: 0.7 }] })]);
ok(r.D.V[2].status === 'done' && r.D.V[2].done === '2026-12-18', 'done');
ok(r.D.V[3].status === 'progress' && Math.abs(r.D.V[3].pct - 0.7) < 1e-9, 'partial keeps highest pct');
ok(r.D.V[rep.id].status === 'repeat' && r.D.T.vDone === 1, 'repeat ignored');
ok(r.D.T.vTotal === 261 - 0 || r.D.T.vTotal === 261, 'counted once: ' + r.D.T.vTotal);
const s2 = r.d.sessions.concat(mk({ date: T, videos: [{ id: 3, status: 'done' }] }));
r = run(s2); ok(r.D.V[3].status === 'done' && r.D.V[3].done === T, 'finish paused video');
r.d.flags.videos[4] = { skip: true }; const D2 = C.derive(course, r.d, T); ok(D2.V[4].status === 'skipped' && D2.T.vTotal === 260, 'skip leaves totals');

// deleting a session reverts everything (derived state)
r = run([mk({ id: 'a', date: T, videos: [{ id: 2, status: 'done' }] })]); ok(r.D.T.vDone === 1, 'before delete');
r.d.sessions = r.d.sessions.filter(s => s.id !== 'a'); ok(C.derive(course, r.d, T).T.vDone === 0, 'after delete');

// problems: hints -> 2 day revision, revised doubles, queue/ready, custom problem
const pv = course.problems.find(p => p.video);
r = run([mk({ date: '2026-12-18', videos: [{ id: pv.video, status: 'done' }] })]);
ok(r.D.P[pv.id].status === 'ready' && C.queueList(r.D).some(p => p.id === pv.id), 'ready once video done');
r = run([mk({ date: '2026-12-18', problems: [{ id: String(pv.id), result: 'hints', minutes: 25 }] })]);
ok(r.D.P[pv.id].status === 'solved' && r.D.P[pv.id].due === '2026-12-20' && C.dueList(r.D, T).length === 1, 'hints -> due in 2 days');
r = run([mk({ date: '2026-12-18', problems: [{ id: String(pv.id), result: 'solved', minutes: 20 }] }), mk({ date: '2026-12-25', problems: [{ id: String(pv.id), result: 'revised', minutes: 5 }] })], { revisionDays: 7 });
ok(r.D.P[pv.id].due === '2027-01-08', 'first revision 7d, after revising 14d: ' + r.D.P[pv.id].due);
r = run([mk({ problems: [{ id: String(pv.id), result: 'attempted', minutes: 10 }] })]); ok(r.D.P[pv.id].status === 'attempted' && r.D.T.pSolved === 0, 'attempted is not solved');
const raw = { custom: [{ id: 'c1', name: 'Mine', level: 'Easy' }], sessions: [mk({ problems: [{ id: 'c1', result: 'solved', minutes: 9 }] })] };
const dd = C.normalize(raw), DD = C.derive(course, dd, T); ok(DD.P.c1.status === 'solved' && DD.T.pTotal === 166 && DD.T.pSolved === 1, 'custom problem counts');

// hours: session minutes win, else estimate from videos + problem minutes
r = run([mk({ date: T, minutes: 60, videos: [{ id: 2, status: 'done' }] })]); ok(Math.abs(r.D.days[T].hours - 1) < 1e-9, 'session hours win');
r = run([mk({ date: T, videos: [{ id: 2, status: 'done' }] })]); ok(Math.abs(r.D.days[T].hours - course.vById[2].len / 60 / 60) < 1e-6, 'estimated hours from video length');

// pace / ETA
r = run([mk({ date: '2026-12-18', videos: [{ id: 2, status: 'done' }, { id: 3, status: 'done' }] })]); ok(/^\d{4}-\d{2}-\d{2}$/.test(r.D.eta), 'eta');

// hostile / broken input is cleaned up, never crashes
const bad = C.normalize({ settings: { speed: 99, restDays: ['x', '2026-01-01'] }, sessions: [null, { date: 'nope' }, { date: T, videos: [{ id: -1 }, { id: 5, status: 'weird', pct: 5 }], problems: [{ id: 1, result: 'zzz' }] }] });
ok(bad.settings.speed === undefined && bad.settings.restDays.length === 1 && bad.sessions.length === 1 && bad.sessions[0].videos.length === 1 && bad.sessions[0].videos[0].pct === 1 && bad.sessions[0].problems[0].result === 'solved', 'normalize');
ok(C.normalize(null).sessions.length === 0 && C.normalize('x').version === 1, 'normalize junk');
console.log('core tests passed:', n);

// review fixes: revised on an unsolved problem counts as solved; later clean solve replaces "saw solution" interval base
{
  const c = course, mk = ss => C.normalize({ version: 1, sessions: ss, settings: {} });
  const S = (id, date, probs) => ({ id, date, minutes: 10, created: 1, videos: [], problems: probs });
  let D = C.derive(c, mk([S('a', '2026-12-01', [{ id: '73', result: 'revised' }])]), '2026-12-10');
  assert.strictEqual(D.P[73].status, 'solved');
  D = C.derive(c, mk([S('a', '2026-12-01', [{ id: '73', result: 'solution' }]), S('b', '2026-12-05', [{ id: '73', result: 'solved' }])]), '2026-12-10');
  assert.strictEqual(D.P[73].due, '2026-12-08'); // 7-day base from the first solve date, not the 2-day "solution" base
  console.log('review-fix tests passed');
}

// ---- multiple courses ----
{
  const sample = JSON.parse(fs.readFileSync(__dirname + '/tests/a2z.sample.json', 'utf8'));
  const def = C.importCourse(sample, ['namaste'], 'x');
  ok(def.id === 'striver-s-a2z-dsa' || /^[a-z0-9-]+$/.test(def.id), 'course id slug ' + def.id);
  ok(def.sections.length === 3 && def.problems.length === 9 && def.videos.length === 6, 'a2z converted: ' + def.sections.length + '/' + def.problems.length + '/' + def.videos.length);
  ok(def.sections[1].name === 'Learn Basic Recursion and Hashing' && def.sections[2].group.startsWith('Step 2'), 'sections/groups');
  ok(def.problems[0].level === 'Easy' && def.problems[2].level === 'Hard' && def.problems[0].links.some(l => l.l === 'LC') && def.problems[1].links.every(l => l.l !== 'LC'), 'levels + links');
  ok(def.problems[0].video === 1 && def.problems[2].video === null, 'video link only when a YouTube link exists');
  let threw = false; try { C.importCourse({ nope: 1 }, [], ''); } catch (e) { threw = true; } ok(threw, 'junk file rejected');
  const a2z = C.prepare(def, 1), ns = C.prepare(JSON.parse(fs.readFileSync(__dirname + '/course.json', 'utf8')), 0);
  const all = [ns, a2z], M = C.merge(all);
  ok(a2z.videos[0].id === a2z.id + ':1' && ns.videos[0].id === 1, 'namespaced ids, namaste stays numeric');
  const d = C.normalize({ courses: [def], sessions: [mk({ date: '2026-12-18', videos: [{ id: 2, status: 'done' }, { id: a2z.videos[0].id, status: 'done' }, { id: 'bad id', status: 'done' }], problems: [{ id: a2z.problems[0].id, result: 'solved', minutes: 12 }] })] });
  ok(d.courses.length === 1 && d.sessions[0].videos.length === 2 && d.meta['namaste'] && d.meta[def.id], 'normalize keeps course + string ids, drops junk');
  const D = C.derive(all, d, T);
  ok(D.per.namaste.T.vDone === 1 && D.per[def.id].T.vDone === 1 && D.per[def.id].T.pSolved === 1 && D.T.vDone === 2 && D.T.pSolved === 1, 'per-course vs total counts');
  ok(D.per[def.id].unit === 'items' && /^\d{4}-/.test(D.per[def.id].eta), 'no video lengths -> item-based ETA');
  ok(D.per[def.id].T.pTotal === 9 && D.per.namaste.T.pTotal === 165, 'course sizes independent');
  ok(C.queueList(D, 0, def.id).every(p => p.cid === def.id) && M.vById[a2z.videos[1].id].cid === def.id, 'queue filter by course');
  d.custom.push({ id: 'c1', course: def.id, topic: 99, name: 'Mine', level: 'Easy', link: '' });
  const D2 = C.derive(all, C.normalize(d), T); ok(D2.per[def.id].T.pTotal === 10 && D2.per.namaste.T.pTotal === 165, 'custom problem belongs to its course');
  const legacy = C.normalize({ settings: { targetDate: '2027-02-01', focusSection: '3' }, sessions: [] });
  ok(legacy.meta.namaste.target === '2027-02-01' && legacy.meta.namaste.focus === '3', 'old settings migrate to the Namaste course');
  ok(C.cleanCourse({ id: 'namaste', videos: [{ id: 1 }] }) === null && C.cleanCourse({ id: 'x-y', videos: [{ id: 1, title: 'a', url: 'javascript:1' }] }).videos[0].url === '', 'builtin id reserved, bad urls dropped');
  console.log('multi-course tests passed');
}

/* ---- cleanup pass ---- */
{
  const assert = require('assert'), K = require('./core.js');
  assert.strictEqual(typeof K.attention, 'undefined');
  assert.strictEqual(K.MAX_COURSES, 12);
  const mk = i => ({ id: 'c' + (i + 10), name: 'C' + i, sections: [{ name: 's' }], topics: ['t'], videos: [{ id: 1, sec: 0, title: 'v' }], problems: [] });
  const d = K.normalize({ version: 1, sessions: [], settings: {}, courses: Array.from({ length: 15 }, (_, i) => mk(i)) });
  assert.strictEqual(d.courses.length, 12);
  const a2z = K.importCourse(require('./courses/strivers-a2z.json'), [], 'x');
  assert.ok(a2z.problems.some(p => p.t > 0), 'timestamps survive import');
  const f = K.normalize({ version: 1, sessions: [], settings: {}, flags: { videos: { 1: { skip: 1, conf: 9, speed: 99, junk: 'x', note: 'hi' }, 'bad id!': { skip: 1 } }, problems: { 'a:1': { conf: 3 }, 7: 'nope' } } }).flags;
  assert.deepStrictEqual(f.videos, { 1: { skip: true, note: 'hi' } });
  assert.deepStrictEqual(f.problems, { 'a:1': { conf: 3 } });
  assert.deepStrictEqual(K.normalize({ version: 1, sessions: [], settings: {}, removed: ['namaste', 'namaste', 'x', 5, 'Bad Id'] }).removed, ['namaste', 'x'].filter(x => x.length > 1));
  assert.deepStrictEqual(K.defaults().removed, []);
  const empty = K.derive([], K.defaults(), '2026-12-20');           // a user may delete every course
  assert.strictEqual(empty.T.vTotal, 0);
  /* "done before": finished for progress, invisible to time, streak and pace */
  const nc = K.importCourse(require('./courses/neetcode-150.json'), [], 'x'), pc = K.prepare(nc, 0);
  const d0 = K.defaults(); d0.settings.startDate = '2026-12-01';
  const p1 = pc.problems[0], v1 = pc.videos[0];
  d0.flags.problems[p1.id] = { prior: true }; d0.flags.videos[v1.id] = { prior: true };
  const Dp = K.derive([pc], d0, '2026-12-20');
  assert.strictEqual(Dp.P[p1.id].status, 'solved'); assert.strictEqual(Dp.V[v1.id].status, 'done');
  assert.strictEqual(Dp.per[pc.id].T.pSolved, 1); assert.strictEqual(Dp.per[pc.id].T.vDone, 1);
  assert.strictEqual(Dp.per[pc.id].T.pPrior, 1); assert.strictEqual(Dp.per[pc.id].T.vPrior, 1);
  assert.strictEqual(Dp.T.hours, 0); assert.strictEqual(Dp.streak.cur, 0); assert.strictEqual(Dp.per[pc.id].perDay, 0);   // no pace from old work
  assert.strictEqual(Dp.P[p1.id].due, null);
  assert.ok(pc.problems.every(p => p.links.some(l => l.l === 'LC')) && pc.problems.some(p => p.tags.length));
  assert.deepStrictEqual(K.normalize({ version: 1, sessions: [], settings: {}, flags: { problems: { 'a:1': { prior: 1, junk: 1 } } } }).flags.problems, { 'a:1': { prior: true } });
  /* workflow statuses: a custom "progress" status makes an untouched item count as in progress; every kind keeps a status */
  const ds = K.normalize({ settings: { statuses: [{ id: 'rev', name: 'Revising', kind: 'progress' }, { id: 'bad id', name: 'x', kind: 'todo' }, { id: 'q', name: 'q', kind: 'nope' }] } }).settings.statuses;
  assert.ok(ds.some(s => s.id === 'rev') && K.KINDS.every(k => ds.some(s => s.kind === k)) && !ds.some(s => s.id === 'bad id' || s.id === 'q'));
  const dw = K.defaults(); dw.settings.statuses.push({ id: 'rev', name: 'Revising', kind: 'progress' }); dw.flags.problems[p1.id] = { st: 'rev' }; dw.flags.videos[v1.id] = { st: 'rev' };
  const Dw = K.derive([pc], dw, '2026-12-20');
  assert.strictEqual(Dw.P[p1.id].status, 'attempted'); assert.strictEqual(Dw.V[v1.id].status, 'progress'); assert.strictEqual(Dw.T.hours, 0);
  dw.settings.statuses = dw.settings.statuses.filter(s => s.id !== 'rev');   // deleted status: item falls back to not started
  assert.strictEqual(K.derive([pc], dw, '2026-12-20').P[p1.id].status, 'new');
  /* review fixes: real work beats a done-before flag; a fully done-before course is done; prefixes never collide; odd ids are dropped */
  const dr = K.defaults(); dr.flags.problems[p1.id] = { prior: true }; dr.sessions.push({ id: 'z', date: '2026-12-20', start: '', end: '', minutes: 30, videos: [], problems: [{ id: String(p1.id), result: 'solved', minutes: 0 }], note: '', created: 1 });
  const Dr = K.derive([pc], K.normalize(dr), '2026-12-20'); assert.strictEqual(Dr.P[p1.id].prior, false); assert.strictEqual(Dr.days['2026-12-20'].pSolved, 1);
  const used = new Set(), a1 = K.prepare({ id: 'aaa', name: 'Data Structures', videos: [], problems: [], sections: [], topics: [] }, 0, used), a2 = K.prepare({ id: 'bbb', name: 'Dynamic Systems', videos: [], problems: [], sections: [], topics: [] }, 1, used);
  assert.notStrictEqual(a1.prefix, a2.prefix); assert.strictEqual(K.prefixOf('constructor', 'X'), 'X');
  const oddIds = K.importCourse({ name: 'nnn', videos: [{ id: 1.5, title: 'a' }, { id: 2, title: 'b' }], problems: [{ id: 1e9, name: 'x' }] }, [], 'nnn'); assert.deepStrictEqual(oddIds.videos.map(v => v.id), [1, 2]); assert.strictEqual(oddIds.problems.length, 0);
  assert.deepStrictEqual(K.normalize({ custom: [{ id: 'c1', name: 'a' }, { id: 'c1', name: 'b' }, { id: '5', name: 'c' }] }).custom.map(c => c.id), ['c1', 'c2', 'c3']);   // custom ids stay unique
  console.log('cleanup tests passed');
}
