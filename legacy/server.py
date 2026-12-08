#!/usr/bin/env python3
"""Local server for the Torah learning environment.

Serves the static app, exposes /api/videos (scans downloaded_videos/) and
/api/catalog (parses manitou_all_links.md), and streams local video files
with HTTP Range support so seeking works on large mp4s.
"""

import json
import mimetypes
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT = Path(__file__).resolve().parent
APP_DIR = ROOT / "app"
VIDEOS_DIR = ROOT / "downloaded_videos"
CATALOG_MD = ROOT / "manitou_all_links.md"
PORT = 8765

SECTION_ICONS = {
    "שיעורי אודיו": "audio",
    "ביוגרפיה": "video",
    "ספרים": "book",
    "פרשיות השבוע": "scroll",
    "מאמרים": "article",
}


def guess_section_icon(title):
    for key, icon in SECTION_ICONS.items():
        if key in title:
            return icon
    return "collection"


def clean_heading(raw):
    # Strip emoji / leading symbols and trailing counts like "(29)"
    text = re.sub(r"^[^\wא-ת]+", "", raw).strip()
    text = re.sub(r"\s*\(\d+\)\s*$", "", text).strip()
    return text


def parse_catalog():
    if not CATALOG_MD.exists():
        return []
    sections = []
    current_section = None
    current_series = None

    line_re = re.compile(r"^-\s*(.+?):\s*(https?://\S+)\s*$")

    for raw_line in CATALOG_MD.read_text(encoding="utf-8").splitlines():
        line = raw_line.rstrip()
        if line.startswith("## "):
            current_section = {
                "title": clean_heading(line[3:]),
                "icon": guess_section_icon(line[3:]),
                "series": [],
            }
            sections.append(current_section)
            current_series = None
        elif line.startswith("### "):
            if current_section is None:
                continue
            current_series = {
                "title": clean_heading(line[4:]),
                "lessons": [],
            }
            current_section["series"].append(current_series)
        else:
            m = line_re.match(line)
            if m and current_section is not None:
                if current_series is None:
                    # Loose lessons directly under a section (no ### subheading)
                    current_series = {"title": current_section["title"], "lessons": []}
                    current_section["series"].append(current_series)
                current_series["lessons"].append({"title": m.group(1).strip(), "url": m.group(2).strip()})

    # Drop empty sections
    return [s for s in sections if s["series"]]


NUM_RE = re.compile(r"(\d+)")


def humanize_filename(stem):
    text = stem.replace("_", " ").replace("-", " ")
    text = re.sub(r"\s+", " ", text).strip()
    return text


def parse_videos():
    if not VIDEOS_DIR.exists():
        return []
    items = []
    for f in sorted(VIDEOS_DIR.glob("*.mp4")):
        stem = f.stem
        nums = NUM_RE.findall(stem)
        episode = int(nums[-1]) if nums else None
        series = re.sub(r"[_\s]*page[_\s]*\d+\s*$", "", stem, flags=re.IGNORECASE)
        series = humanize_filename(series) or "Videos"
        items.append({
            "id": f.name,
            "title": humanize_filename(stem),
            "series": series,
            "episode": episode,
            "url": f"/videos/{f.name}",
            "size": f.stat().st_size,
        })
    items.sort(key=lambda v: (v["series"], v["episode"] if v["episode"] is not None else 0))
    return items


class Handler(BaseHTTPRequestHandler):
    server_version = "TorahLearning/1.0"

    def log_message(self, fmt, *args):
        pass  # keep the terminal quiet

    def send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, path, content_type=None):
        if not path.exists() or not path.is_file():
            self.send_error(404, "Not found")
            return
        content_type = content_type or mimetypes.guess_type(str(path))[0] or "application/octet-stream"
        data = path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def send_video(self, path):
        if not path.exists() or not path.is_file():
            self.send_error(404, "Not found")
            return
        file_size = path.stat().st_size
        range_header = self.headers.get("Range")
        content_type = mimetypes.guess_type(str(path))[0] or "video/mp4"

        if range_header:
            m = re.match(r"bytes=(\d*)-(\d*)", range_header)
            start_s, end_s = m.groups() if m else ("", "")
            start = int(start_s) if start_s else 0
            end = int(end_s) if end_s else file_size - 1
            end = min(end, file_size - 1)
            length = end - start + 1

            self.send_response(206)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(length))
            self.end_headers()

            with path.open("rb") as f:
                f.seek(start)
                remaining = length
                chunk_size = 1024 * 256
                while remaining > 0:
                    chunk = f.read(min(chunk_size, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
        else:
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(file_size))
            self.send_header("Accept-Ranges", "bytes")
            self.end_headers()
            with path.open("rb") as f:
                while True:
                    chunk = f.read(1024 * 256)
                    if not chunk:
                        break
                    self.wfile.write(chunk)

    def do_GET(self):
        parsed = urlparse(self.path)
        route = unquote(parsed.path)

        if route == "/" or route == "":
            self.send_file(APP_DIR / "index.html", "text/html; charset=utf-8")
        elif route == "/api/videos":
            self.send_json(parse_videos())
        elif route == "/api/catalog":
            self.send_json(parse_catalog())
        elif route.startswith("/videos/"):
            name = route[len("/videos/"):]
            if "/" in name or ".." in name:
                self.send_error(400, "Bad request")
                return
            self.send_video(VIDEOS_DIR / name)
        elif route.startswith("/app/"):
            rel = route[len("/app/"):]
            if ".." in rel:
                self.send_error(400, "Bad request")
                return
            self.send_file(APP_DIR / rel)
        else:
            self.send_error(404, "Not found")


def main():
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"Torah learning environment running at http://127.0.0.1:{PORT}")
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping.")
        server.shutdown()


if __name__ == "__main__":
    main()
