"""Compute summaries at full resolution and reduce just the plotted series."""
import math
import random

from telemetry import INTERVAL, MAX_GAP, METRICS


def demo_rows(end):
    """A repeatable 15-minute trace, with two sustained episodes and a short spike."""
    rng = random.Random(42)
    for i in range(301):
        cpu = 29 + 7 * math.sin(i / 9) + rng.uniform(-6, 6)
        memory = 54 + 4 * math.cos(i / 24) + rng.uniform(-1, 1)
        if 75 <= i <= 108:
            memory = 88 + rng.random() * 8
        if i == 165:
            cpu = 99
        if i >= 274:
            cpu = 91 + 4 * math.sin(i / 4) + rng.random() * 2
        yield end - (300 - i) * INTERVAL, dict(
            cpu=round(cpu, 1), memory=round(memory, 1), disk=62.1,
            network=round((680 if i >= 270 else 120) + 90 * rng.random(), 1))


def summarize(rows):
    if not rows:
        return {}
    result = {}
    for key in METRICS:
        values = sorted(p[key] for p in rows)
        result[key] = dict(current=rows[-1][key], peak=values[-1],
                           p95=values[math.ceil(len(values) * 0.95) - 1])
    return result


def timeline(rows, metric, seconds):
    """Keep both extremes per bucket. Never draw a line across missing samples."""
    width = max(1, math.ceil(seconds / 360))
    points, bucket = [], []

    def flush():
        if bucket:
            low, high = min(bucket, key=lambda p: p[1]), max(bucket, key=lambda p: p[1])
            points.extend(sorted({low, high}))
            bucket.clear()

    for row in rows:
        ts = row["ts"]
        if bucket:
            gap = ts - bucket[-1][0] > MAX_GAP
            if gap or ts // width != bucket[0][0] // width:
                flush()
            if gap:
                points.append(None)
        bucket.append((ts, row[metric]))
    flush()
    return points
