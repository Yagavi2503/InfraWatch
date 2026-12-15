"""InfraWatch local API. Run one worker per database."""
import asyncio
import csv
import io
import logging
import os
import platform
import tempfile
import time
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, StreamingResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

import telemetry
from analytics import demo_rows, summarize, timeline

ROOT = Path(__file__).resolve().parent
STATIC = {"index.html", "dashboard.js", "styles.css"}
LOG = logging.getLogger("infra.watch")


async def collect(store):
    while True:
        start = time.monotonic()
        try:
            reading = await asyncio.to_thread(telemetry.sample)
            await asyncio.to_thread(store.write, int(time.time()), reading)
        except Exception:
            LOG.exception("Collection failed. Retrying on the next sampling interval.")
        await asyncio.sleep(max(0.1, telemetry.INTERVAL - (time.monotonic() - start)))


def create_app(path=None, *, collect_live=True):
    @asynccontextmanager
    async def lifespan(app):
        location = path or os.getenv("INFRAWATCH_DB") or Path.home() / ".infrawatch/live.sqlite"
        app.state.live = telemetry.Store(location)
        with tempfile.TemporaryDirectory() as tmp:
            app.state.demo = telemetry.Store(Path(tmp) / "demo.sqlite")
            app.state.end = int(time.time())
            app.state.demo.ingest(demo_rows(app.state.end))
            task = asyncio.create_task(collect(app.state.live)) if collect_live else None
            try:
                yield
            finally:
                if task:
                    task.cancel()
                    with suppress(asyncio.CancelledError):
                        await task

    api = FastAPI(title="InfraWatch", version="2.0.0", lifespan=lifespan)
    api.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"])

    def read(source, minutes, elapsed):
        app_state = api.state
        end = app_state.end if source == "demo" else int(time.time())
        if source == "demo" and elapsed < 900:
            end -= 900 - elapsed
            # Rebuild the prefix so future peaks and resolutions never leak into replay.
            with tempfile.TemporaryDirectory() as tmp:
                replay = telemetry.Store(Path(tmp) / "prefix.sqlite")
                replay.ingest(row for row in demo_rows(app_state.end) if row[0] <= end)
                points, events = replay.window(end, minutes * 60)
                return end, points, events
        store = app_state.demo if source == "demo" else app_state.live
        points, events = store.window(end, minutes * 60)
        return end, points, events

    @api.get("/api/collector")
    def collector():
        """Identify the collector without revealing a hostname or hardware ID."""
        system = platform.system()
        return {
            "label": os.getenv("INFRAWATCH_LABEL", "").strip()[:60] or "Local collector",
            "system": "macOS" if system == "Darwin" else system,
            "interval_seconds": telemetry.INTERVAL,
            "enabled": collect_live,
        }

    @api.get("/api/window")
    def window(source: Literal["live", "demo"] = "live",
               metric: Literal["cpu", "memory", "disk", "network"] | None = None,
               elapsed: int = Query(900, ge=0, le=900),
               minutes: int = Query(15, ge=1, le=1440)):
        end, rows, events = read(source, minutes, elapsed)
        return dict(source=source, end=end, count=len(rows), metric=metric,
                    last=rows[-1]["ts"] if rows else None,
                    stale=not rows or end - rows[-1]["ts"] > telemetry.MAX_GAP,
                    trigger=telemetry.TRIGGER, recover=telemetry.RECOVER,
                    summary=({metric: summarize(rows)[metric]} if metric and rows else summarize(rows)), start=end - minutes * 60,
                    series={key: timeline(rows, key, minutes * 60)
                            for key in ([metric] if metric else telemetry.METRICS)},
                    incidents=[e for e in events if not metric or e["metric"] == metric])

    @api.get("/api/export.csv")
    def export(metric: Literal["cpu", "memory", "disk", "network"] | None = None,
               source: Literal["live", "demo"] = "live",
               elapsed: int = Query(900, ge=0, le=900),
               minutes: int = Query(15, ge=1, le=1440)):
        end, rows, _ = read(source, minutes, elapsed)

        def stream():
            buffer = io.StringIO()
            fields = ["ts", metric] if metric else ["ts", *telemetry.METRICS]
            writer = csv.DictWriter(buffer, fieldnames=fields, extrasaction="ignore")
            writer.writeheader()
            for i, row in enumerate(rows, 1):
                writer.writerow(row)
                if i % 500 == 0:
                    yield buffer.getvalue()
                    buffer.seek(0)
                    buffer.truncate()
            yield buffer.getvalue()

        filename = f"infrawatch-{source}-{end}.csv"
        return StreamingResponse(stream(), media_type="text/csv",
                                 headers={"Content-Disposition": f'attachment; filename="{filename}"'})

    @api.get("/metrics")
    def latest():
        """Compatibility endpoint for the original dashboard."""
        rows, _ = api.state.live.window(int(time.time()), telemetry.MAX_GAP)
        if not rows:
            raise HTTPException(503, "Waiting for a fresh reading")
        return {k: rows[-1][k] for k in telemetry.METRICS}

    @api.get("/", include_in_schema=False)
    @api.get("/{asset}", include_in_schema=False)
    def dashboard(asset: str = "index.html"):
        if asset not in STATIC:
            raise HTTPException(404)
        return FileResponse(ROOT / asset, headers={"Cache-Control": "no-store"})

    return api


app = create_app()

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8765)
