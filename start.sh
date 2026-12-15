#!/bin/bash
set -eu
cd "$(dirname "$0")"
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3,11) else "Install Python 3.11 or newer first.")'
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
echo "Open http://127.0.0.1:8765/ when the server starts. Press Ctrl+C to stop."
exec .venv/bin/python server.py
