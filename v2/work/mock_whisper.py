#!/usr/bin/env python3
"""Deterministic mock for whisper_transcribe.py (v2.10 tests only).

Ignores its argument and prints one fixed Persian sentence — an ablagh
command — so the voice-intake end-to-end path is deterministic:
audio upload -> transcript -> command assistant (ablagh.create preview).
Never shipped in the delivery zip.
"""
import sys

print("ابلاغ حسین همدانی به منطقه ۱ با نقش کارشناس فناوری اطلاعات")
sys.exit(0)
