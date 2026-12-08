# Legacy — הגרסה הישנה

Everything here is the **old, superseded version** of the project, kept only for reference. Nothing in the live app uses these files, and this whole folder is safe to delete.

| File | What it was | Replaced by |
|---|---|---|
| `app/` | v1 web client — a single static page (vanilla JS) | `apps/client/` (Vite) |
| `server.py` | v1 server — python `http.server` serving `app/` + the video API | `apps/server/` (Node/Express) |
| `download_videos.sh` | Pre-UI download workflow: paste links into a text file, run the script | The paste-a-link box in the app ("וידאו שהורדו" view) |
| `links_to_download.txt` | The input file for `download_videos.sh` | — |
| `links_only.txt` | A scraped list of old YouTube links | — |
