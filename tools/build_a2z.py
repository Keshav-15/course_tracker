"""Build courses/strivers-a2z.json from the A2Z sheet JSON plus the YouTube playlist list.

usage: build_a2z.py sheet.json playlist.json
  sheet.json    Striver's A2Z sheet: steps > sub_steps > topics
  playlist.json [{"v": videoId, "t": title, "d": "m:ss" or "h:mm:ss"}, ...]

Each sub-step becomes a section; each topic a problem. A topic's YouTube link is matched to a playlist
video by id (shared lectures become one video); its `&t=` offset is kept on the problem as `t` seconds.
Playlist videos no problem links to go into an "Other lectures" section.
"""
import json
import re
import sys
from pathlib import Path

LEVELS = ["Easy", "Medium", "Hard"]
OUT = Path(__file__).resolve().parent.parent / "courses" / "strivers-a2z.json"
LINK_KINDS = [("LC", "lc_link"), ("CN", "cs_link"), ("GFG", "gfg_link"), ("TUF", "plus_link"), ("BLOG", "post_link")]


def seconds(duration):
    """'1:02:03' -> 3723"""
    return sum(int(x) * 60 ** i for i, x in enumerate(reversed(duration.split(":"))))


def video_id(url):
    m = re.search(r"v=([\w-]{11})", url or "")
    return m.group(1) if m else None


def http_only(url):
    return url if url and url.startswith("http") else ""


def build(sheet, playlist):
    by_id = {p["v"]: p for p in playlist}
    sections, videos, problems, vmap = [], [], [], {}

    def add_video(vid, sec, fallback_title):
        p = by_id.get(vid)
        videos.append({"id": len(videos) + 1, "sec": sec, "title": p["t"] if p else fallback_title,
                       "len": seconds(p["d"]) if p else None, "url": "https://www.youtube.com/watch?v=" + vid})
        vmap[vid] = len(videos)

    for step in sheet:
        for sub in step["sub_steps"]:
            si = len(sections)
            sections.append({"name": (sub.get("sub_step_title") or "Untitled").strip()[:70],
                             "group": ("Step %s: %s" % (step["step_no"], step["step_title"]))[:80]})
            for t in sub["topics"]:
                vid = video_id(t.get("yt_link"))
                if vid and vid not in vmap:
                    add_video(vid, si, t["question_title"])
                stamp = re.search(r"[?&]t=(\d+)", t.get("yt_link") or "")
                links = [{"l": label, "u": http_only(t.get(key))} for label, key in LINK_KINDS if http_only(t.get(key))]
                diff = t.get("difficulty")
                problems.append({"id": len(problems) + 1, "topic": si, "name": t["question_title"],
                                 "level": LEVELS[1 if diff is None else diff], "links": links,
                                 "link": links[0]["u"] if links else "", "video": vmap.get(vid),
                                 "t": int(stamp[1]) if stamp and vid else 0})
    extra = [p for p in playlist if p["v"] not in vmap]
    if extra:
        sections.append({"name": "Other lectures", "group": "Extra"})
        for p in extra:
            add_video(p["v"], len(sections) - 1, p["t"])
    return {"id": "strivers-a2z", "name": "Striver's A2Z DSA", "aligned": True, "sections": sections,
            "topics": [s["name"] for s in sections], "videos": videos, "problems": problems}, len(extra)


def main(argv):
    if len(argv) != 3:
        sys.exit(__doc__)
    sheet = json.loads(Path(argv[1]).read_text(encoding="utf-8"))
    playlist = json.loads(Path(argv[2]).read_text(encoding="utf-8"))
    course, extra = build(sheet, playlist)
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(course, ensure_ascii=False), encoding="utf-8")
    timed = [v["len"] for v in course["videos"] if v["len"]]
    print(f"{len(course['sections'])} sections, {len(course['problems'])} problems, {len(course['videos'])} videos; "
          f"{len(timed)} with length = {sum(timed) / 3600:.1f} h; {extra} in Other lectures; "
          f"{sum(1 for p in course['problems'] if not p['video'])} problems without video")


if __name__ == "__main__":
    main(sys.argv)
