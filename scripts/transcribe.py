#!/usr/bin/env python3
"""Transcribe a video to Hebrew subtitles (VTT + JSON) using faster-whisper.

Emits newline-delimited JSON progress events on stdout so a caller (the Node
server) can track progress without parsing stderr library logs:
  {"type": "progress", "end": <seconds>, "duration": <seconds>}
  {"type": "done", "count": <segments>, "duration": <seconds>}
  {"type": "warning", "message": "..."}
  {"type": "error", "message": "..."}

Which model and device to use is decided by the server (see hardware.js) and
passed in; MODEL_NAME is only the fallback for a hand-run command line.
"""

import argparse
import json
import sys
from pathlib import Path

MODEL_NAME = "ivrit-ai/whisper-large-v3-turbo-ct2"

# Windows pipes default to a legacy code page, which cannot print Hebrew.
sys.stdout.reconfigure(encoding="utf-8")


def emit(event):
    print(json.dumps(event, ensure_ascii=False), flush=True)


def format_timestamp(t):
    h = int(t // 3600)
    m = int((t % 3600) // 60)
    s = t % 60
    return f"{h:02d}:{m:02d}:{s:06.3f}"


def write_vtt(path, segments):
    lines = ["WEBVTT", ""]
    for i, seg in enumerate(segments, start=1):
        lines.append(str(i))
        lines.append(f"{format_timestamp(seg['start'])} --> {format_timestamp(seg['end'])}")
        lines.append(seg["text"])
        lines.append("")
    path.write_text("\n".join(lines), encoding="utf-8")


def write_json(path, segments, duration):
    path.write_text(
        json.dumps({"duration": duration, "segments": segments}, ensure_ascii=False, indent=0),
        encoding="utf-8",
    )


def load_model(name, device, compute_type):
    """A CUDA load can fail on a machine that looked capable (driver mismatch, a
    busy GPU, a CPU-only CTranslate2 build). Falling back to the CPU is far better
    than failing the job — the transcription just takes longer."""
    from faster_whisper import WhisperModel

    try:
        return WhisperModel(name, device=device, compute_type=compute_type)
    except Exception as e:
        if device != "cuda":
            raise
        emit({"type": "warning", "message": "cuda failed, falling back to cpu int8"})
        emit({"type": "warning", "message": f"cuda error: {e}"})
        return WhisperModel(name, device="cpu", compute_type="int8")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--video", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--stem", required=True, help="Base filename (no extension) for output files")
    parser.add_argument("--language", default="he")
    parser.add_argument("--model", default=MODEL_NAME)
    parser.add_argument("--device", default="cpu")
    parser.add_argument("--compute-type", default="int8")
    args = parser.parse_args()

    video_path = Path(args.video)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    try:
        from faster_whisper import WhisperModel
    except Exception as e:
        emit({"type": "error", "message": f"failed to import faster_whisper: {e}"})
        sys.exit(1)

    try:
        model = load_model(args.model, args.device, args.compute_type)
        seg_iter, info = model.transcribe(
            str(video_path),
            language=args.language,
            vad_filter=True,
        )

        segments = []
        for seg in seg_iter:
            text = seg.text.strip()
            if not text:
                continue
            segments.append({"start": seg.start, "end": seg.end, "text": text})
            emit({"type": "progress", "end": seg.end, "duration": info.duration})

        write_vtt(out_dir / f"{args.stem}.vtt", segments)
        write_json(out_dir / f"{args.stem}.json", segments, info.duration)

        emit({"type": "done", "count": len(segments), "duration": info.duration})
    except Exception as e:
        emit({"type": "error", "message": str(e)})
        sys.exit(1)


if __name__ == "__main__":
    main()
