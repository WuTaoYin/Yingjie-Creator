"""Filesystem locations shared by source and frozen preview builds."""
from __future__ import annotations

import os
from pathlib import Path
import sys


def resource_root() -> Path:
    configured = os.environ.get("CREATOR_APP_ROOT")
    if configured:
        return Path(configured).expanduser().resolve()
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS")).resolve()
    return Path(__file__).resolve().parents[2]


def creator_data_dir() -> Path:
    configured = os.environ.get("CREATOR_DATA_DIR")
    if configured:
        return Path(configured).expanduser().resolve()
    if os.name == "nt":
        parent = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local")
        return parent / "YingjieCreatorOSS"
    return Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share") / "yingjie-creator"
