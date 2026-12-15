# InfraWatch

**What’s slowing you down?** Start with a symptom, inspect one resource and check whether the problem lasted. InfraWatch collects local host readings every three seconds and keeps a rolling day of history in SQLite.

[Quick start](#quick-start) · [Replay guide](#replay-guide) · [Architecture](#architecture) · [API](#api) · [Verification](#verification)

![InfraWatch homepage with six ways to investigate a slowdown](docs/home.jpg)

## Which device am I seeing?

| View | Source |
|---|---|
| Hosted website | A real five-second browser timer check and a local installer. Only Replay simulates an outage. |
| Live collector | The machine running `python server.py`. If you run it on your Mac, the charts describe that Mac. |
| Demo or Replay inside the local app | Synthetic data. The separate background collector still runs until you stop the server. |

The collector reads aggregate OS counters through psutil. It samples CPU activity and combined network bytes over about 250 ms every three seconds, and reads RAM and root volume usage. Disk percentage measures occupied space. It cannot identify a large file. Network totals do not reveal message contents. InfraWatch does not inventory apps, documents, browser history or passwords.

The source panel shows the collector operating system and a label you can set. No hostname, serial number or device ID is required. A label is descriptive and does not pair a browser to a device.

## Pick a problem

| What happened? | Open | What to check |
|---|---|---|
| My laptop slows down whenever I build code. | CPU | Did the load stay high throughout the build or spike just once? |
| Tabs reload while I switch between my editor and a video call. | Memory | Compare RAM use during the call and after closing an unused app. |
| An update failed while unpacking. | Disk | Check root drive usage. Confirm free space against the installer’s requirements. |
| A call freezes when cloud backup starts. | Network | Compare traffic before and during the backup. Throughput alone cannot diagnose latency. |
| My computer feels fine again. What changed? | Incident history | Inspect the start, duration, peak and recovery state. |
| Would a single 99% CPU spike trigger an alert? | Outage replay | Jump to 08:15 and compare with 13:48. |

## Example investigation

Imagine tabs keep reloading during an online meeting. Open **Memory**. In the simulation, memory peaks at 96% and recovers after 1 minute 45 seconds. Select **Inspect** to locate the first high reading. Export the memory CSV to check the timeline against your notes.

On a live host, repeat the task with fewer tabs and compare the result. The chart tells you when memory was under pressure. Use the operating system’s process monitor to investigate which application was involved.

![Memory-only view with a resolved period of high usage](docs/memory.jpg)

## Quick start

On a Mac with Python 3.11+, download InfraWatch.zip from the hosted page, unzip it and run `bash start.sh` in the extracted folder. Open http://127.0.0.1:8765/#memory and compare readings before and after closing unused tabs. Stop with Ctrl+C.

The hosted check measures the largest extra wait between 50 ms timer ticks in one foreground tab. Switching tabs cancels it. It cannot identify a process or diagnose system load.

### Manual installation

Use Python 3.11 or 3.12 on Linux or macOS. From the repository root run

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
INFRAWATCH_LABEL="My MacBook" python server.py
```

The label is optional. Use a different nickname for each installation. Open the [live dashboard](http://127.0.0.1:8765/) or [outage replay](http://127.0.0.1:8765/?source=demo#replay). The collector continues when the tab closes. Stop the process with Ctrl+C.

## Deploy the interactive replay

After installing the dependencies above, run `python build_demo.py`. Open `dist/index.html` or upload the contents of dist to static hosting. Keep index.html, styles.css, dashboard.js trace.js and InfraWatch.zip together. This build bundles 301 synthetic samples and their incident history. It runs entirely in the browser without exposing host readings. Use **Play 15×**, **Jump to end** or the timeline slider. Exported timestamps use a synthetic clock starting at noon UTC.

The live collector still requires the local Python server. Keep that endpoint private.

## Replay guide

Open **Replay**, leave the window at 15 minutes and press **Play 15×**. A full pass takes about one minute. Drag the upper slider to jump directly to a moment. Use the lower slider to inspect the plotted readings, or select an incident to pin the chart near its start.

| Elapsed | Observation | Decision |
|---|---|---|
| 03:45 | Memory crosses 85% | Wait for confirmation |
| 03:51 | Third high reading | Open an incident dated back to 03:45 |
| 05:30 | Second reading below 75% | Resolve memory pressure |
| 08:15 | CPU briefly reaches 99% | Keep the peak visible without opening an incident |
| 13:48 | Third high CPU reading | Open CPU incident |
| 15:00 | CPU remains elevated | Leave the incident open |

**Investigation exercise.** Select Network near the end. Throughput rises before the CPU episode. The temporal overlap suggests a lead to investigate. The trace alone cannot establish causation. Download the raw CSV to compare the two signals.

![Synthetic CPU spike and sustained memory and CPU events](docs/replay.svg)

## Architecture

```mermaid
flowchart TD
  A[psutil sampler] --> B[Incident rules]
  B --> C[(SQLite WAL)]
  C --> D[FastAPI window queries]
  E[Synthetic trace] --> F[Isolated replay store]
  F --> D
  D --> G[SVG dashboard]
  D --> H[CSV export]
```

| Decision | Reason and trade-off |
|---|---|
| Single background sampler | Additional viewers read the same host history. Run only one worker per database. |
| Separate trigger and recovery thresholds | Three readings at or above 85% open an incident. Two below 75% close it. This reduces flapping near the threshold. |
| Gap-aware state transitions | A gap longer than 12 seconds marks the prior incident interrupted when collection resumes. Until then the dashboard flags stale data. |
| Bucket minima and maxima | Charts keep short extremes and mark missing intervals. Nearest-rank P95 and CSV use every reading in the window. |
| Prefix replay | Moving back in time rebuilds only the observed portion of the demo. Future peaks and resolutions stay hidden. |

**Sampling.** CPU and combined network I/O are observed over about 250 ms every three seconds. Network includes loopback and virtual interfaces. Memory and root disk are point measurements. Activity between samples may be missed. Network has no incident threshold.

**Storage.** Live data defaults to `~/.infrawatch/live.sqlite`. Override with `INFRAWATCH_DB` before launch. New writes prune samples and closed incidents older than 24 hours. Open incidents remain until recovery or interruption. Demo data is temporary and separate. The live collector still runs in demo view.

## API

[Interactive schema](http://127.0.0.1:8765/docs) is available while the process runs.

| Request | Result |
|---|---|
| `GET /metrics` | Latest four measurements, or HTTP 503 if stale |
| `GET /api/window?minutes=60&metric=cpu` | CPU plot, CPU summary and CPU incidents overlapping the hour |
| `GET /api/window?source=demo&elapsed=231` | Replay at first memory incident confirmation |
| `GET /api/export.csv?source=demo&minutes=15` | Raw samples ordered by Unix timestamp in seconds |

Add `metric=memory` to a CSV request to return timestamps and memory alone. Window size is 1–1440 minutes. Replay elapsed time is 0–900 seconds. Network values are KiB/s. Other readings are percentages. CSV exports are evaluated at request time, so a paused live display can differ from a fresh export.

## Verification

```sh
python -m pip install -r requirements-dev.txt
python -m unittest -v
python demo_chart.py
```

For the optional browser checks, keep the server running in another terminal.

```sh
python -m pip install playwright
python -m playwright install chromium
python browser_check.py
```

The test suite covers state transitions, SQLite rollback, retention, stale data, API validation, CSV completeness, spike preservation and replay isolation. The browser script exercises two viewport sizes. See the [verification workflow](.github/workflows/verify.yml).

## Operating limits

InfraWatch is a single-host diagnostic tool. It binds to loopback and has no user authentication, encryption at rest, remote alert delivery or fleet management. Keep it local and treat exported telemetry as private. If the live view stays stale, check the terminal for collection failures, confirm the database directory is writable and verify that only one collector is running.
