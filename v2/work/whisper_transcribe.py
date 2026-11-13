#!/usr/bin/env python3
"""Transcribe one audio file with faster-whisper (Persian, tiny model).

Usage: whisper_transcribe.py <audio-file>
Prints the transcript to stdout (nothing else). Exit non-zero on error.

First run downloads the tiny model (~75 MB) — run once on the laptop
before enabling voice intake. Requires: pip install faster-whisper.
Ships next to the server binary in the v2.10 delivery zip; the command
in AI settings is: python3 whisper_transcribe.py {file}
"""
import sys


def main():
    if len(sys.argv) != 2:
        print("usage: whisper_transcribe.py <audio-file>", file=sys.stderr)
        return 2
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        print("faster-whisper is not installed (pip install faster-whisper)",
              file=sys.stderr)
        return 3
    model = WhisperModel("tiny", device="auto", compute_type="int8")
    segments, _info = model.transcribe(sys.argv[1], language="fa")
    text = " ".join(s.text.strip() for s in segments).strip()
    print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
