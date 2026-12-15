# InfraWatch

A local dashboard for checking whether CPU, memory or disk pressure coincides with a burst of network activity.

## Run on Linux or macOS

Use Python 3.10+ in a virtual environment. From this directory run

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m unittest -v
python server.py
```

Open http://127.0.0.1:8765 and choose a metric. Pause the chart to inspect a spike. Adjust the threshold to flag high CPU, memory or root disk usage. Stop with Ctrl+C.

## Measurement model

Each GET /metrics samples CPU and combined interface traffic over roughly 250 ms. The browser waits two seconds between requests and keeps up to 60 samples in memory. Network rate includes loopback and virtual interfaces. The chart omits activity between samples. Reloading clears history.

The server binds to loopback. Keep it local. Alerts appear in the page only. This is a diagnostic tool for a single workstation.
