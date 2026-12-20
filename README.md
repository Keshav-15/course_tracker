# DSA Tracker (local)

Track the Namaste DSA course: sessions, hours, videos, LeetCode, streaks. Runs on your computer only.
No internet, no cloud, no accounts. Works in any browser.

## Start
- Mac: double-click `start.command` (first time: right-click → Open). Needs Python 3 (already on most Macs).
- Windows: double-click `start.bat` (needs Python from python.org).
- Or: `python3 server.py`, then open http://localhost:8765

Leave the terminal window open while you use it; close it (or Ctrl+C) to stop. Nothing starts by itself.

## Your data
`data/dsa-progress.json` — one file, written atomically on every change. Survives restarts, cookie clearing, other browsers.
`data/backups/` — first save each day keeps a copy (latest 20). Settings → Backup now / Export / Import.
Moving to cloud is your call: copy the `data` folder yourself.

## Sharing with colleagues
Send the whole `dsa-tracker` folder **without** the `data` folder. Each person runs their own copy.

## Use
- `＋ Log session`: pick the time (timer, start/end, or just minutes — or none), tick videos (Done / In progress + %) and LeetCode (solved / hints / solution / attempted / revised). Everything is optional. Key: `n`.
- Pause/resume: videos stay "in progress" until you finish them in a later session. The timer has Pause.
- Click any video/problem for skip, confidence, notes, reset.
- Days off (weekly or dates) pause the streak, never break it.
- Edit/delete any past session from History; everything recalculates. Undo toast after changes.
- 6 videos have no length in the source; the 19 repeated Hashing lectures count once.

## Tests
`node test_core.js` (logic) and `python3 test_server.py` (server)

## Courses (new)

The tracker now handles any number of courses side by side. Namaste DSA is built in. Add more with **Courses → Add course**:

- **From a file**: Striver's A2Z sheet (`a2z.json`, the file its roadmap page loads) or this tracker's own format below.
- **From a list**: paste one item per line; a line starting with `#` starts a new section.

One tick on a sheet-style course (A2Z) marks the problem solved and its YouTube video watched. Streak, hours and levels count across all courses; targets, "up next" and pace are per course (Settings → Courses). Removing a course keeps your logged progress; adding the same course again brings it back.

Own format (`id`s are numbers, unique within the course):

```json
{ "name": "My course",
  "sections": [{ "name": "Arrays", "group": "optional heading" }],
  "topics":   ["Arrays"],
  "videos":   [{ "id": 1, "sec": 0, "title": "Intro", "len": 600, "url": "https://youtu.be/…" }],
  "problems": [{ "id": 1, "topic": 0, "name": "Two Sum", "level": "Easy",
                 "links": [{ "l": "LC", "u": "https://leetcode.com/problems/two-sum/" }], "video": 1 }] }
```
Add `"aligned": true` when sections and topics are the same list (sheet style). `len` is seconds and optional.

Checkpoint of the single-course version: `../checkpoints/v1-namaste-only/`.

### Striver's A2Z (ready-made)
`courses/strivers-a2z.json` = the A2Z sheet joined to the YouTube playlist (real lengths). Import it: Courses → Add course → From a file.
Rebuild with `python3 tools/build_a2z.py sheet.json playlist.json`.

### Built-in courses
Namaste DSA, Striver's A2Z, NeetCode 150 and Blind 75 are added for everyone. Either can be removed (Settings → Courses → Remove) and brought back later (Settings → Restore). Your progress is kept either way.

### NeetCode 150 and Blind 75 (ready-made)
`courses/neetcode-150.json` and `courses/blind-75.json` are built by `tools/build_neetcode.js` from NeetCode's problem table (each problem has its LeetCode link, NeetCode link, solution code link and YouTube video). Rebuild: `node tools/build_neetcode.js neetcode150.js [leetcode150.har]`. Problem ids stay stable across rebuilds (matched by LeetCode slug), so saved progress is safe.

### Statuses, "done before" and problem codes
- Click the status label on any video or problem to change it (Settings → Statuses lets you add, rename, reorder and delete statuses; each has a type that decides how it counts). Deleting a status moves its items to the one before it.
- "Already done" / "I already know these" mark things you finished before using the tracker: they count as done but add no study time, streak, XP or pace.
- Every problem has a permanent code (`NC150-017`, `A2Z-045`): course prefix plus its number. Search by code in Practice.
- Link buttons show each site's logo (`icons/`).
- No playback speed is assumed: time estimates use the video length.
