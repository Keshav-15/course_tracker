/* Build courses/neetcode-150.json and courses/blind-75.json.
 * Ids are kept stable: a problem already in the existing output file keeps its id (matched by LeetCode slug), new problems get the next free id,
 * and a problem's video id equals its id. Saved progress therefore survives a rebuild even if the source table changes order.
 *   node tools/build_neetcode.js neetcode150.js [leetcode150.har]
 * neetcode150.js  NeetCode's site chunk that holds the problem table (problem, pattern, LeetCode slug, YouTube id, ...)
 * leetcode150.har optional: a saved LeetCode "favoriteQuestionList" response; adds topic tags and the LeetCode number.
 * Only titles, slugs and tags are read from the HAR; nothing else in it is touched. */
const fs = require('fs'), path = require('path');
const [, , jsFile, harFile] = process.argv;
if (!jsFile) { console.error('usage: node tools/build_neetcode.js neetcode150.js [leetcode150.har]'); process.exit(1); }

/* the table is a JS array literal inside the chunk: cut it out by bracket matching and evaluate that text only */
function readTable(file) {
  const s = fs.readFileSync(file, 'utf8'), start = s.indexOf('problem: "Concatenation of Array"');
  if (start < 0) throw new Error('problem table not found in ' + file);
  let i = s.lastIndexOf('[', start), depth = 0, j = i;
  for (; j < s.length; j++) { if (s[j] === '[') depth++; else if (s[j] === ']' && !--depth) break; }
  /* the chunk is minified JS (!0 / !1): evaluate just the array literal in an empty sandbox with a time limit, never in this process */
  return JSON.parse(JSON.stringify(require('vm').runInNewContext('(' + s.slice(i, j + 1) + ')', Object.create(null), { timeout: 2000 })));
}
/* LeetCode tags by slug, from every graphql response in the HAR that has a questions list */
function readTags(file) {
  const out = {}; if (!file) return out;
  for (const e of JSON.parse(fs.readFileSync(file, 'utf8')).log.entries) {
    let t = e.response.content.text; if (!t || !(e.request.url || '').includes('/graphql')) continue;
    if (e.response.content.encoding === 'base64') t = Buffer.from(t, 'base64').toString();
    let j; try { j = JSON.parse(t); } catch (x) { continue; }
    const qs = j && j.data && j.data.favoriteQuestionList && j.data.favoriteQuestionList.questions;
    for (const q of qs || []) out[q.titleSlug] = { num: q.questionFrontendId, tags: (q.topicTags || []).map(x => x.name), pro: !!q.paidOnly };
  }
  return out;
}

const LC = 'https://leetcode.com/problems/', NC = 'https://neetcode.io/problems/', GH = 'https://github.com/neetcode-gh/leetcode/blob/main/python/';
const ORDER = ['Arrays & Hashing', 'Two Pointers', 'Sliding Window', 'Stack', 'Binary Search', 'Linked List', 'Trees', 'Heap / Priority Queue', 'Backtracking', 'Tries', 'Graphs', 'Advanced Graphs', '1-D Dynamic Programming', '2-D Dynamic Programming', 'Greedy', 'Intervals', 'Math & Geometry', 'Bit Manipulation'];
const LEVEL = { Easy: 0, Medium: 1, Hard: 2 };
const outDir = path.join(__dirname, '..', 'courses');
const table = readTable(jsFile), tags = readTags(harFile);

function build(id, name, flag) {
  let old = {}, next = 1;   // slug -> id from the existing output
  try { for (const p of JSON.parse(fs.readFileSync(path.join(outDir, id + '.json'), 'utf8')).problems) { old[p.link] = p.id; next = Math.max(next, p.id + 1); } } catch (e) { /* first build */ }
  const list = table.filter(p => p[flag]), sections = [], videos = [], problems = [];
  for (const pat of ORDER) {
    const inPat = list.filter(p => p.pattern === pat).map((p, i) => [p, i]).sort((a, b) => LEVEL[a[0].difficulty] - LEVEL[b[0].difficulty] || a[1] - b[1]).map(x => x[0]);   // easy to hard, table order otherwise
    if (!inPat.length) continue;
    const si = sections.length; sections.push({ name: pat, group: '' });
    for (const p of inPat) {
      const slug = p.link.replace(/\/$/, ''), meta = tags[slug] || {}, num = meta.num || (p.code || '').slice(0, 4).replace(/^0+/, '');
      const links = [{ l: 'LC', u: LC + slug + '/' }];
      if (p.ncLink) links.push({ l: 'NC', u: NC + p.ncLink.replace(/\/$/, '') });
      if (p.code) links.push({ l: 'CODE', u: GH + p.code + '.py' });
      const pid = old[links[0].u] || next++;
      let vi = null;
      if (p.video) { videos.push({ id: pid, sec: si, title: p.problem, len: null, url: 'https://www.youtube.com/watch?v=' + p.video }); vi = pid; }
      problems.push({ id: pid, topic: si, name: p.problem, level: p.difficulty, links, link: links[0].u, video: vi, t: 0, num, tags: meta.tags || [], pro: !!(p.pro || meta.pro) });
    }
  }
  return { id, name, aligned: true, sections, topics: sections.map(s => s.name), videos, problems };
}
for (const [id, name, flag] of [['neetcode-150', 'NeetCode 150', 'neetcode150'], ['blind-75', 'Blind 75', 'blind75']]) {
  const c = build(id, name, flag); fs.writeFileSync(path.join(outDir, id + '.json'), JSON.stringify(c));
  console.log(name + ': ' + c.sections.length + ' sections, ' + c.problems.length + ' problems, ' + c.videos.length + ' videos, ' + c.problems.filter(p => p.tags.length).length + ' with LeetCode tags, ' + c.problems.filter(p => p.pro).length + ' premium');
}
