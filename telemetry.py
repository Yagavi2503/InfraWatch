"""Single-writer telemetry store. All timestamps are Unix seconds."""
import math
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

import psutil

INTERVAL = 3
MAX_GAP = 12
RETENTION = 86400
TRIGGER = 85
RECOVER = 75
RESOURCES = ("cpu", "memory", "disk")
METRICS = (*RESOURCES, "network")


def sample():
    """Measure combined network throughput over the CPU observation interval."""
    def total():
        counters = psutil.net_io_counters()
        return counters.bytes_recv + counters.bytes_sent if counters else 0

    start, before = time.monotonic(), total()
    cpu = psutil.cpu_percent(interval=0.25)
    rate = max(0, total() - before) / (time.monotonic() - start)
    return dict(cpu=cpu, memory=psutil.virtual_memory().percent,
                disk=psutil.disk_usage("/").percent, network=round(rate / 1024, 1))


class Store:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connection() as db:
            db.executescript("""
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS samples (
                    ts INTEGER PRIMARY KEY,
                    cpu REAL NOT NULL, memory REAL NOT NULL,
                    disk REAL NOT NULL, network REAL NOT NULL
                );
                CREATE TABLE IF NOT EXISTS incidents (
                    id INTEGER PRIMARY KEY, metric TEXT NOT NULL,
                    started INTEGER NOT NULL, ended INTEGER,
                    peak REAL NOT NULL, state TEXT NOT NULL
                );
                CREATE UNIQUE INDEX IF NOT EXISTS one_open
                    ON incidents(metric) WHERE ended IS NULL;
            """)

    @contextmanager
    def connection(self):
        db = sqlite3.connect(self.path, timeout=5)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    def write(self, ts, values):
        self.ingest([(ts, values)])

    def ingest(self, rows):
        """Commit readings and incident transitions together, including replay batches."""
        with self.connection() as db:
            db.execute("BEGIN IMMEDIATE")
            for ts, values in rows:
                if any(not math.isfinite(values[k]) or values[k] < 0
                       or (k in RESOURCES and values[k] > 100) for k in METRICS):
                    raise ValueError("Metric outside its domain")
                prev = db.execute("SELECT MAX(ts) FROM samples").fetchone()[0]
                if prev is not None and ts <= prev:
                    raise ValueError("Timestamps must increase")
                if prev is not None and ts - prev > MAX_GAP:
                    db.execute("""UPDATE incidents SET ended=?, state='interrupted'
                                  WHERE ended IS NULL""", (prev,))
                db.execute("INSERT INTO samples VALUES (?, ?, ?, ?, ?)",
                           (ts, *(values[k] for k in METRICS)))
                recent = db.execute("SELECT * FROM samples ORDER BY ts DESC LIMIT 3").fetchall()
                for metric in RESOURCES:
                    self.transition(db, metric, recent)
                db.execute("DELETE FROM samples WHERE ts < ?", (ts - RETENTION,))
                db.execute("DELETE FROM incidents WHERE ended < ?", (ts - RETENTION,))

    @staticmethod
    def transition(db, metric, rows):
        current = rows[0]
        active = db.execute("SELECT id FROM incidents WHERE metric=? AND ended IS NULL",
                            (metric,)).fetchone()
        if active:
            db.execute("UPDATE incidents SET peak=max(peak, ?) WHERE id=?",
                       (current[metric], active["id"]))
            if len(rows) >= 2 and all(r[metric] < RECOVER for r in rows[:2]):
                db.execute("UPDATE incidents SET ended=?, state='resolved' WHERE id=?",
                           (current["ts"], active["id"]))
        elif (len(rows) == 3 and all(r[metric] >= TRIGGER for r in rows)
              and all(a["ts"] - b["ts"] <= MAX_GAP for a, b in zip(rows, rows[1:]))):
            db.execute("""INSERT INTO incidents(metric, started, peak, state)
                          VALUES (?, ?, ?, 'open')""",
                       (metric, rows[-1]["ts"], max(r[metric] for r in rows)))

    def window(self, end, seconds):
        start = end - seconds
        with self.connection() as db:
            db.execute("BEGIN")
            points = [dict(r) for r in db.execute(
                "SELECT * FROM samples WHERE ts BETWEEN ? AND ? ORDER BY ts", (start, end))]
            events = [dict(r) for r in db.execute("""
                SELECT * FROM incidents WHERE started<=? AND (ended IS NULL OR ended>=?)
                ORDER BY ended IS NULL DESC, started DESC, id DESC""", (end, start))]
        return points, events
