"""Regenerate the README figure from the exact synthetic telemetry used by the API."""
from pathlib import Path

from analytics import demo_rows

rows = list(demo_rows(900))
parts = ['''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 380" role="img">
<title>Fifteen-minute synthetic trace with sustained memory pressure, a brief CPU spike and a CPU incident</title>
<rect width="1000" height="380" rx="18" fill="#132e38"/>
<g font-family="system-ui,sans-serif" fill="#effaf8">
<text x="44" y="48" font-weight="bold" font-size="26">InfraWatch</text>
<text x="46" y="77" font-size="15" fill="#b6cdd1">Synthetic incident replay  /  301 readings  /  15 minutes</text>
<text x="765" y="48" font-size="16" fill="#6ce4bc">● CPU</text>
<text x="845" y="48" font-size="16" fill="#ffbc7b">● Memory</text>
<g font-size="13" fill="#c3dce0">''']
for value in [0, 25, 50, 75, 100]:
    y = 320 - value * 1.82
    parts.append(f'<text x="66" y="{y+4}" text-anchor="end">{value}%</text>')
    parts.append(f'<path d="M80 {y}H950" stroke="#34505b"/>')
for minute in range(0, 16, 3):
    x = 80 + minute * 58
    parts.append(f'<text x="{x}" y="350" text-anchor="middle">{minute:02}:00</text>')
parts.append('<path d="M80 165.3H950" stroke="#e89c89" stroke-dasharray="5 5"/>')
for key, color in [('cpu', '#6ce4bc'), ('memory', '#ffbc7b')]:
    points = ' '.join(f'{80+t*870/900:.1f},{320-r[key]*1.82:.1f}' for t, r in rows)
    parts.append(f'<polyline fill="none" stroke="{color}" stroke-width="2.2" points="{points}"/>')
for x, label in [(345, 'Memory  /  resolved'), (558, 'One spike  /  ignored'), (885, 'CPU  /  open')]:
    parts.append(f'<text x="{x}" y="115" text-anchor="middle">{label}</text>')
parts.append('</g></g></svg>')
Path(__file__).with_name('docs').joinpath('replay.svg').write_text('\n'.join(parts) + '\n')
