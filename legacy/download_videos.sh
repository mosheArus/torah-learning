#!/bin/bash

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
LINKS_FILE="$SCRIPT_DIR/links_to_download.txt"
DOWNLOAD_DIR="$SCRIPT_DIR/downloaded_videos"

if ! command -v yt-dlp &>/dev/null; then
    echo "yt-dlp not found. Installing via brew..."
    if command -v brew &>/dev/null; then
        brew install yt-dlp
    else
        echo "Homebrew not found. Installing yt-dlp via pip..."
        pip3 install yt-dlp
    fi
fi

if ! command -v ffmpeg &>/dev/null; then
    echo "Warning: ffmpeg not found. Video/audio merging may not work."
    echo "Install with: brew install ffmpeg"
fi

if [ ! -f "$LINKS_FILE" ]; then
    echo "Error: $LINKS_FILE not found."
    exit 1
fi

mkdir -p "$DOWNLOAD_DIR"

LINK_COUNT=$(grep -v '^\s*#' "$LINKS_FILE" | grep -v '^\s*$' | wc -l | tr -d ' ')
if [ "$LINK_COUNT" -eq 0 ]; then
    echo "No links found in $LINKS_FILE"
    echo "Add YouTube URLs (one per line) and run again."
    exit 0
fi

echo "Found $LINK_COUNT link(s) to download"
echo "Saving to: $DOWNLOAD_DIR"
echo "----------------------------------------"

COUNT=0
FAILED=0

while IFS= read -r line; do
    line="$(echo "$line" | xargs)"
    [[ -z "$line" || "$line" == \#* ]] && continue

    COUNT=$((COUNT + 1))
    echo ""
    echo "[$COUNT/$LINK_COUNT] Downloading: $line"

    yt-dlp \
        -f "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/best" \
        --merge-output-format mp4 \
        -o "$DOWNLOAD_DIR/%(title)s.%(ext)s" \
        --no-overwrites \
        --restrict-filenames \
        --progress \
        "$line"

    if [ $? -ne 0 ]; then
        echo "FAILED: $line"
        FAILED=$((FAILED + 1))
    fi
done < "$LINKS_FILE"

echo ""
echo "========================================"
echo "Done! Downloaded: $((COUNT - FAILED))/$COUNT"
[ "$FAILED" -gt 0 ] && echo "Failed: $FAILED"
echo "Files saved to: $DOWNLOAD_DIR"
