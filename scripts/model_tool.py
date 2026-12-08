#!/usr/bin/env python3
"""Fetch a whisper model into the Hugging Face cache, ahead of any transcription.

Downloading inside a transcription job would make the first run look like it hung
for several minutes, so the settings screen pulls the weights on its own:

  python3 scripts/model_tool.py download <model id>

Emits newline-delimited JSON on stdout, like transcribe.py:
  {"type": "done", "path": "/…/models--org--name/snapshots/…"}
  {"type": "error", "message": "..."}
"""

import argparse
import json
import sys

# Windows pipes default to a legacy code page, which cannot print Hebrew.
sys.stdout.reconfigure(encoding="utf-8")


def emit(event):
    print(json.dumps(event, ensure_ascii=False), flush=True)


def download(model_id):
    # faster_whisper knows which files a CTranslate2 model actually needs; the raw
    # snapshot_download is the fallback for an older install that lacks the helper.
    try:
        from faster_whisper import download_model

        return download_model(model_id)
    except ImportError:
        from huggingface_hub import snapshot_download

        return snapshot_download(model_id)


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)
    dl = sub.add_parser("download")
    dl.add_argument("model")
    args = parser.parse_args()

    try:
        path = download(args.model)
    except Exception as e:
        emit({"type": "error", "message": str(e)})
        sys.exit(1)

    emit({"type": "done", "path": str(path)})


if __name__ == "__main__":
    main()
