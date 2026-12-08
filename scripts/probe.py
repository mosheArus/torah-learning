#!/usr/bin/env python3
"""Report what the transcription engine can do here — ONE JSON line on stdout.

The Node server cannot ask CTranslate2 anything directly, so this is the only
honest source for "is there CUDA" and "which compute types were compiled in":

  {"python": "3.14.7", "faster_whisper": "1.2.1", "ctranslate2": "4.8.1",
   "cuda_devices": 0, "cpu_compute_types": [...], "cuda_compute_types": [...]}

A machine without the engine installed prints {"error": "..."} and exits 1 — the
server turns that into a Hebrew notice rather than a broken settings screen.
"""

import json
import platform
import sys

# Windows pipes default to a legacy code page, which cannot print Hebrew.
sys.stdout.reconfigure(encoding="utf-8")


def emit(event):
    print(json.dumps(event, ensure_ascii=False), flush=True)


def version_of(module, dist_name):
    v = getattr(module, "__version__", None)
    if v:
        return str(v)
    try:
        from importlib.metadata import version

        return version(dist_name)
    except Exception:
        return None


def main():
    try:
        import ctranslate2
        import faster_whisper
    except Exception as e:
        emit({"error": f"faster_whisper/ctranslate2 not installed: {e}"})
        sys.exit(1)

    try:
        cuda_devices = int(ctranslate2.get_cuda_device_count())
    except Exception:
        # No driver, no CUDA build — either way there is no GPU to use.
        cuda_devices = 0

    def compute_types(device):
        try:
            return sorted(ctranslate2.get_supported_compute_types(device))
        except Exception:
            return []

    emit(
        {
            "python": platform.python_version(),
            "faster_whisper": version_of(faster_whisper, "faster-whisper"),
            "ctranslate2": version_of(ctranslate2, "ctranslate2"),
            "cuda_devices": cuda_devices,
            "cpu_compute_types": compute_types("cpu"),
            "cuda_compute_types": compute_types("cuda") if cuda_devices > 0 else [],
        }
    )


if __name__ == "__main__":
    main()
