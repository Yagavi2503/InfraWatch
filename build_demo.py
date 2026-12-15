"""Create a portable outage replay. No live readings are included."""
import json
from zipfile import ZipFile, ZIP_DEFLATED
import sys
import tempfile
from pathlib import Path
from analytics import demo_rows
from telemetry import Store

ROOT = Path(__file__).resolve().parent


def fixture():
    with tempfile.TemporaryDirectory() as folder:
        db = Store(Path(folder) / "simulation.sqlite")
        history = []
        for ts, reading in demo_rows(44100):
            db.write(ts, reading)
            _, events = db.window(ts, 900)
            history.append(dict(ts=ts, **reading, events=events))
        return history


def build(dest):
    dest.mkdir(parents=True, exist_ok=True)
    with ZipFile(dest / "InfraWatch.zip", "w", ZIP_DEFLATED) as bundle:
        for name in ("start.sh", "requirements.txt", "server.py", "analytics.py",
                     "telemetry.py", "dashboard.js", "styles.css", "index.html", "README.md"):
            bundle.write(ROOT / name, "InfraWatch/" + name)
    html = (ROOT / "index.html").read_text()
    html = html.replace('data-build="local"', 'data-build="demo"')
    html = html.replace("<!-- replay-data -->", '<script src="trace.js"></script>')
    (dest / "index.html").write_text(html)
    for asset in ("styles.css", "dashboard.js"):
        (dest / asset).write_bytes((ROOT / asset).read_bytes())
    trace = json.dumps(fixture(), separators=(",", ":"))
    (dest / "trace.js").write_text("window.replayTrace = " + trace + ";\n")


if __name__ == "__main__":
    build(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist")
