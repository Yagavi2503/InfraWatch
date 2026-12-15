"""Create a portable outage replay. No live readings are included."""
import json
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
    html = (ROOT / "index.html").read_text()
    html = html.replace('href="/styles.css"', 'href="styles.css"').replace('src="/dashboard.js"', 'src="dashboard.js"')
    html = html.replace('href="/docs">API docs', 'href="https://github.com/Yagavi2503/InfraWatch">GitHub')
    html = html.replace('LOCAL HOST', 'SIMULATED INCIDENTS').replace('Connecting to the collector…', 'Loading replay…')
    html = html.replace('<select id="source"', '<select hidden id="source"').replace('<option value="live">Live host</option>', '')
    html = html[:html.index('<option value="60">')] + html[html.index('</select>',html.index('<option value="60">')):]
    html = html.replace('<button id="pause">Pause</button>', '<button id="pause" hidden>Pause</button><button id="reset">Jump to end</button>')
    html = html.replace('Times use your browser’s time zone.', 'Times use the simulation clock.').replace('Single host &nbsp; · &nbsp; 3 s cadence &nbsp; · &nbsp; 24 h rolling history','Synthetic trace &nbsp; · &nbsp; 3 s cadence &nbsp; · &nbsp; 15 minute replay')
    (dest / 'index.html').write_text(html)
    css = (ROOT / 'styles.css').read_text().replace('15px/1.5','16px/1.5').replace('font-size: 11px;', 'font-size: 13px;')
    (dest / 'styles.css').write_text(css)
    js = (ROOT / 'dashboard.js').read_text().replace('toLocaleTimeString([], { hour12: false })', "toISOString().slice(11,19)")
    js = js[:js.index('async function refresh()')] + 'const trace = ' + json.dumps(fixture(), separators=(',', ':')) + ';\n' + (ROOT / 'replay.js').read_text() + js[js.index("$('cursor').oninput"):]
    js = js.replace('Inspecting a snapshot · Live collection continues.', 'Inspecting a sample · Select Play to continue the replay.')
    js = js[:js.index("$('pause').onclick")] + js[js.index("$('source').onchange"):]
    js = js[:js.index('if (new URLSearchParams(location.search)')] + """$('simulation').hidden = false;
$('reset').onclick = () => { stopReplay(); seek(900); };
refresh();
"""
    (dest / 'dashboard.js').write_text(js)


if __name__ == '__main__':
    build(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist")
