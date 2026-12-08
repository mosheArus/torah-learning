# בית מדרש — Personal Torah Learning Environment

A local web app for collecting, watching, and studying Torah lessons:

- 📥 **Download lessons** from YouTube or [מכון מניטו](https://manitou.org.il) by pasting a link — with a naming step so every file gets a readable Hebrew name, and multi-link pastes become a numbered series.
- 🎬 **Watch/listen** in a built-in player that remembers where you stopped, per lesson.
- 📝 **Transcribe to Hebrew** (faster-whisper, `ivrit-ai/whisper-large-v3-turbo`) — produces interactive, searchable, clickable transcripts + `.vtt` subtitles. Runs in the background; progress is visible from every view.
- **YouTube captions first** — new YouTube downloads try creator-provided Hebrew captions, then native automatic Hebrew captions, before downloading the video. Available captions become the same searchable, clickable transcript, without running Whisper. Automatic translations from other languages are excluded. If lookup fails or Hebrew captions are absent, the video still downloads and the player offers local transcription as usual.
- 📚 **Browse the מניטו catalog** (271 verified lessons) and track which ones you've watched on the site, including "I got to minute X" marks.
- 📅 **A study schedule (לוז)** — set up a *track*: a series, a pace (N lessons a week), and optionally a deadline. The app then tells you what to learn today, shows a month of Hebrew-dated calendar ahead, and warns you if the pace won't reach the deadline. Shabbat and yom tov are skipped, and they don't break your streak.
- 🔥 **Recorded-time streak and weekly completion quota** — time comes from player sessions; the quota counts completed media lessons, book-plan days, and canonical daily-learning entries. Free study meetings and understanding are separate measures.
- 🗑️ **Recycle bin** for deleted lessons (restore from the ניהול view).
- ✨ **הקול שלי** — a private path from linked lesson reflections and living questions to small real-life experiments and creation drafts, with wording history, weekly reflection and JSON export. It is intentionally unscored and works without AI.

Personal learning data, downloaded media, and transcripts are stored on the local server. Downloads, remote playback, Sefaria, and model downloads use the network; Quizlet and calendar exports are manual handoffs to external tools.

**Complete product overview:** open [the standalone Hebrew RTL HTML guide](docs/system-overview.html) in a browser. It covers all 28 feature workflows, their motivation, sources of truth, synchronization boundaries, and the fixes made during the review.

### Lesson names and identity

`apps/server/src/library.js` owns the local lesson registry. Every download
(single link, batch, YouTube or Manitou) finishes through
`registerDownloadedLesson()`. The extractor's exact title and source URL are
saved as `source_title` and `source_url`; `lesson.title` is the canonical display
name, with an explicitly entered title taking precedence. The browser may submit
before its title preview finishes: the completed download still supplies the
source metadata.

Download requests use `title` for the display name and optional `filenameTitle`
for storage/grouping. The older `displayTitle` field remains accepted.
`noteRenamed()` preserves the display name when packs rename files; an explicit
user rename updates it without losing the original source metadata. Playlists,
plans, notes and the player use the same registry title and stable `uid`.

The UI displays every nonempty title, including names containing “שיעור 14”.
The separate RTL number is the position in the current list, and “שיעור N” is
used only for an empty title. Older downloads without source metadata retain
their existing names; lost source titles cannot be inferred from numbering.

### Learning, reflection, and חזרה

The home page includes **המשך ללמוד**, choosing the most recently
paused local or catalog lesson. Without a paused lesson it offers today's next
scheduled lesson, an unfinished local lesson, or the library. A decorative book
illustration and **״עשה תורתך קבע״ — אבות א, טו** accompany the learning flow.

The player's **רגע של מחשבה** button pauses the shiur and offers three optional
reflection questions. The same form opens when a lesson finishes; save or skip
to continue a playlist. Answers become one ordinary notebook note and can be
edited or deleted there. A reflection made at the end covers the whole lesson;
one made during playback remembers that moment.

**זמן לחזרה**, on home and in the notebook, brings notes back after 24 hours.
Recall the idea before revealing the note, then choose whether you remembered
it. Successful reviews return after 3, 7, 14, then 30 days; a missed idea returns
after one day. Existing notes participate too. Up to five due notes are fetched
at once, with the total remaining count displayed. Missing lessons are excluded.

Series cards show full titles, available durations, and optional teacher, topic,
and level details. Use **+ רב, נושא ורמת לימוד** below a card to enter these
yourself. Details and review dates live in `data/torah.db`, so they survive a
browser change and are covered by the same database backup. Series details are
scoped to the local series name, catalog section and series name, or playlist ID.

Artwork provenance and the generation prompt: [study artwork](docs/study-artwork.md).

### Daily learning, quick study aids, and help

Home starts with **מה לומדים היום?**: six editable cards from the personal
180-minute curriculum, with completion, extra sessions, reversible checkmarks,
confirmed deletion, and an optional next position shared with the knowledge map. Cards can bind to
an existing lesson or text track: they then read and update canonical progress
in both directions, with no duplicate session counter. Map-bound cards inherit
the map item’s track. Free cards continue recording study sessions separately
from measured player time and self-reported understanding.
Text plans advance exact page/chapter ranges and allow additional portions on
the same day, with a capped final portion and an explicit whole-day undo.

**עזרי לימוד** in the sidebar accepts PDF, images, UTF-8 text/Markdown, interactive sandboxed HTML and DOCX
(up to 20 MB), plus editable quick text summaries. Search, pin, preview, download
and permanent deletion with confirmation are available; four pinned aids appear on Home. Uploaded
files live in `data/study-aids/`, so include that directory with the database backup.
The same screen includes persistent CRUD cards for favorite Torah/AI prompt templates,
with search and one-click copying for repeated workflows.
**עזרה** provides searchable onboarding and feature guides, Quizlet instructions
and the ongoing weekly learning workflow. See the [user guide](docs/user-guide.md).

### Personal knowledge map

**מפת הידע**, in the sidebar and on Home, connects the core library, concepts,
questions and sourced or personal relationships. The interactive graph has search,
filters and a keyboard-accessible list. Link an item to an existing text or lesson
track to display its live progress, independently of self-reported understanding.
Notebook notes can be copied into the map with their source and timestamp.

The map also includes a two-week activity view, optional oral recall reviews,
source-bearing flashcards and a reviewed-card-only Quizlet TSV export. Knowledge
lives in the existing SQLite database; JSON export is available from the map.
The starting library is initialized once, preserving subsequent edits and deletions.
See the [knowledge map guide](docs/knowledge-map.md) and the
[personal learning plan](docs/personal-learning-plan.md).

### Distribution planning

The [distribution strategy and pilot plan](docs/distribution-strategy.md) records
the desktop and mobile/tablet routes, offline learning experience, static
installation website, pilot signing requirements, operating costs, and open
decisions. It describes proposed work, not currently available installers.

---

## Setup on a new computer

### 1. Install the tools

| Tool | What it is for |
|---|---|
| Git | cloning the repository |
| Node 22.13 or newer | running the app |
| pnpm 9 | installing and running |
| yt-dlp | YouTube downloads |
| ffmpeg (includes ffprobe) | merging video and audio, reading lesson length |
| Python 3 | transcription only |

**macOS** ([Homebrew](https://brew.sh)):

```bash
brew install git node yt-dlp ffmpeg python
npm install -g pnpm@9
```

**Windows** (PowerShell, then open a new terminal):

```powershell
winget install Git.Git OpenJS.NodeJS.LTS yt-dlp.yt-dlp Gyan.FFmpeg Python.Python.3.13
npm install -g pnpm@9
```

### 2. Clone and install

```bash
git clone https://github.com/mosheArus/torah-learning.git
cd torah-learning
pnpm install
```

### 3. Set up transcription (optional)

macOS / Linux:

```bash
python3 -m venv .venv
.venv/bin/pip install -r scripts/requirements.txt
```

Windows:

```powershell
python -m venv .venv
.venv\Scripts\pip install -r scripts/requirements.txt
```

The first transcription downloads the Hebrew whisper model (~1.5 GB, one time).

`.npmrc` sets `use-node-version=24.20.0`, so pnpm fetches that Node once and runs
every script on it. Node 22.13 is the floor because the database uses the built-in
`node:sqlite`.

## Running it

```bash
pnpm start        # dev mode: server (8765) + client with hot reload → http://localhost:5174
```

or the built version, served directly by the server:

```bash
pnpm serve        # builds the client, then → http://127.0.0.1:8765
```

On macOS and Linux, `./start.sh` does the same as `pnpm start` and picks the Node version through nvm.

> Stopping `pnpm start` (Ctrl+C) also stops any download or transcription that is mid-run — the app will say so and let you restart them. Finished work is never lost.

## What is not in the repository

A clone starts with an empty library. These stay on the machine that created them:

| Folder | Contents |
|---|---|
| `downloaded_videos/` | the lesson files |
| `subtitles/` | transcripts |
| `data/` | the database (progress, notes, schedule) and uploaded study aids |
| `.trash/` | the recycle bin |
| `assets/` | decorative artwork; the app runs without it, with plainer cards and headers |

To move your library and progress to another computer, stop the app on both, then
copy `downloaded_videos/`, `subtitles/`, `data/` and `.trash/` into the cloned
folder (USB drive or private cloud storage). Add `assets/` to get the artwork too.
Git does not sync any of these, so progress made on one computer does not appear
on the other.

---

## Project structure

```
torah-learning/
├── apps/
│   ├── web/               # active React + TypeScript + Vite app
│   │   ├── src/           #   views, player, knowledge map, daily learning, aids
│   │   └── src/globals.css #  styling, light + dark theme
│   ├── design-system/     # isolated Storybook with mock data (pnpm storybook)
│   └── server/            # Express API on port 8765
│       └── src/
│           ├── index.js          # server launcher
│           ├── server.js         # routes + static serving
│           ├── download.js       # paste-a-link downloads (yt-dlp / manitou scrape)
│           ├── transcribeJobs.js # transcription queue (spawns scripts/transcribe.py)
│           ├── videos.js         # scans downloaded_videos/, groups into series
│           ├── catalog.js        # parses manitou_all_links.md
│           └── manage.js         # rename / delete / trash / restore
├── scripts/
│   ├── transcribe.py      # faster-whisper → .vtt + .json (run via .venv)
│   └── free-port.mjs      # clears a stale server on 8765 before start
│
├── downloaded_videos/     # 📂 your library (mp4/mp3); preserved titles live in SQLite
├── subtitles/             # 📂 transcripts: <lesson>.vtt + <lesson>.json
├── .trash/                # 📂 deleted lessons until the bin is emptied
├── data/                  # 📂 torah.db (SQLite), uploaded study-aids/, backups
├── manitou_all_links.md   # 📂 the מניטו catalog (data, parsed by the server)
│
├── legacy/                # old v1 (python server, shell downloader) — safe to delete
└── .venv/                 # python env for transcription
```

**Stop the server before copying the 📂 paths above for a complete data backup.** Browser preferences (graph layout, theme, location, and player settings) are separate. Knowledge JSON, Quizlet TSV, and calendar ICS are exports, not full backups.

`data/torah.db` holds progress, minute marks, recorded study time, tracks, schedule overrides, notes, knowledge, daily routines, book plans and study-aid metadata. Progress uses a stable lesson ID, so it survives a rename and a round trip through the recycle bin. Legacy browser progress is imported once and the browser copy is retained as a fallback; settings offer a separate action to clear that old backup. Catalog links and local downloads currently have separate lesson identities and histories.

The same database stores **הקול שלי** directions and their versions, personal entries, living questions, practical experiments, drafts and optional weekly reflections. Lesson connections use the stable lesson ID rather than duplicating lesson data. The local app currently has one server-owned user namespace; it does not yet provide multi-account authentication or send this material to an AI provider.

### How the pieces talk

```
client (5174/vite or 8765/dist)
   │  /api/videos, /api/catalog          → library + catalog listings
   │  /api/download (+ /resolve)         → paste-a-link downloads, name lookup
   │  /api/transcribe (+ /:id)           → transcription queue, progress, cancel
   │  /api/videos/:id, /api/trash…       → rename / delete / restore
   └─ /videos/*, /subtitles/*            → media streaming (Range) + captions
```

Downloads and transcriptions are **server-side job queues** (one at a time each). Navigating around the app, closing the tab, or refreshing never cancels them — the app reconnects and keeps showing progress.

Lesson lists show full video titles. New pack merges and named-series downloads
preserve descriptive titles separately from numbered filenames. Titles overwritten
by older merges cannot be reconstructed automatically; those lessons can be renamed.
Inside a pack or playlist, drag a lesson's handle or use its up/down buttons to
change its position. Order saves automatically. Pack ordering leaves filenames,
progress and subtitles in place; each playlist keeps its own independent order.

For YouTube, the download status shows the caption lookup and its result. The
player labels imported captions as creator-provided or automatic. Caption lookup
is bounded to 60 seconds and can be cancelled with the download. Captions are
published in `subtitles/` only after the video succeeds, using its final filename;
existing transcripts are preserved. This applies to new downloads, not videos
already in the library. **תמלל מחדש** remains available to replace imported
captions with a locally generated transcript. No local model starts automatically
when caption retrieval fails. Video links containing a playlist download just
that video; a playlist-only URL uses its first item, consistent with the naming
step. Other supported sites keep their existing download flow.

Implementation: `apps/server/src/youtubeCaptions.js` uses yt-dlp metadata to find
native Hebrew tracks, imports JSON3 or WebVTT, and writes the existing JSON/VTT
sidecars with source provenance. See [yt-dlp subtitle options](https://github.com/yt-dlp/yt-dlp#subtitle-options).

---

## The schedule (לוז)

A **track** (מסלול) is a goal made concrete: a series, a pace, and optionally a date to finish by. Everything else follows from it.

- **Today's queue** — each active track offers its next unlearned lesson, on the days its pace calls for.
- **The calendar** projects forward: Sunday gets *daf* 53, Monday 54, and so on, stepping over Shabbatot and chagim so the dates are real rather than nominal.
- **Deadline health** counts *study* days, not calendar days. A month containing Rosh Hashana, Yom Kippur and Sukkot is a lot shorter than 30 days, and the app says what pace would actually reach the target.
- **The streak** counts a day when the time actually spent crosses a threshold (15 minutes by default), so a long lesson spread over three evenings still keeps it alive. Shabbat and yom tov neither break nor extend it.
- **Export to any calendar** with the `.ics` button — no account, no sync, no permissions.

Time is measured as `min(wall time, media time ÷ playback rate)`. That one rule is the whole honesty guarantee: a laptop that slept credits nothing, dragging the scrub bar credits nothing, and listening at 1.5× credits the minutes you actually sat there.

## Tests

```bash
pnpm test        # server suite, then the web component tests
```

A regression suite (`tests/`, Node's built-in test runner). It answers one question: *does everything still work?*

- **`compile.test.js`** — every file parses, every server module links (a missing export is a link error, which is what a refactor usually leaves behind), and the client bundles.
- **`routes.test.js`** — boots the real server against a throwaway library and hits every route.
- **`library.test.js`** — the lesson registry: uid stability, adoption of a lesson renamed outside the app, retiring a lesson whose file vanished.
- **`client.test.js`** — the browser-side progress store: the one-time import, coalesced writes, rename, and the offline path.
- **`schedule.test.js`** — the Hebrew calendar (Chol HaMoed is *not* a rest day; Yom Kippur on a Monday is), the pace and deadline maths, the forward projection, the streak, and the `.ics` — including the folding rule Hebrew actually breaks, since a Hebrew character is two octets and the limit is 75 octets, not 75 characters.
- **`studyclock.test.js`** — the `min()` rule above, driven by an injected clock so the assertions are exact rather than timing-dependent.
- **`apps/web/src/**/*.test.tsx`** — React component tests (Vitest).

The library it runs against is a temp directory of few-byte stand-in files, so nothing touches `downloaded_videos/` or your real database. **Nothing is downloaded and nothing is transcribed** — those need yt-dlp, ffmpeg and a 1.5 GB model, take minutes, and are somebody else's code. What's tested is our wiring around them: bad input is rejected, an unknown job 404s, and no subprocess is spawned.

The suite is mutation-checked: deliberate regressions are introduced to confirm it actually fails. If you add a test here, break the code on purpose first — the fallback paths are good at hiding a broken primary path.

## Troubleshooting

| Symptom | Fix |
|---|---|
| YouTube downloads fail with HTTP 403 | Update yt-dlp: `brew upgrade yt-dlp` or `winget upgrade yt-dlp.yt-dlp` (an outdated version is almost always the cause) |
| `pnpm start` used to die with `EADDRINUSE` | Handled automatically now — the server clears a stale listener on port 8765 before starting |
| A מניטו page won't download | Some lessons sit behind a login on manitou.org.il; the naming step will tell you ("העמוד נעול מאחורי התחברות") |
| Transcription card says "השרת הופעל מחדש באמצע" | The server restarted mid-transcription (e.g. a file save in dev mode, or Ctrl+C). Just start that transcription again |
| Transcription errors about python/faster_whisper | Delete `.venv/` and repeat setup step 3 |
| Vite logs `http proxy error … ECONNREFUSED 127.0.0.1:8765` | The server isn't up — scroll up in the same terminal for why it exited. It is never a client problem |
| Server exits saying it needs a newer Node | `.npmrc` should prevent this. If you're running `node` directly rather than through pnpm, `nvm use` first |
| Progress looks empty after switching browsers | It isn't lost — it's in `data/torah.db`. Check the server is running; if the page can't reach it, the app says so and falls back to the local copy |

## Refreshing the מניטו catalog

`manitou_all_links.md` was last rebuilt on 2026-08-30 from the live sitemap at `https://manitou.org.il/mapat` (271 links, each verified). To refresh it: re-scrape `/mapat`, keep only URLs that return real content (a page whose `<title>` starts with `התחבר` is a login wall even though it returns HTTP 200), and group by URL path (`/arcive/mp3/` → audio, `/arcive/video|biography/` → video, `/arcive/sfarim/` → books, `/arcive/pash/` → parsha, `/arcive/mamarim/` → articles).
