import tempfile
import unittest
from pathlib import Path

from telemetry import RETENTION, Store


class Transitions(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = Store(Path(tmp.name) / "test.sqlite")

    def feed(self, *values, start=0):
        self.db.ingest((start + i * 3, dict(cpu=v, memory=10, disk=5, network=0))
                       for i, v in enumerate(values))

    def test_short_spike(self):
        self.feed(90, 99, 80)
        self.assertEqual(self.db.window(6, 6)[1], [])

    def test_hysteresis_and_restart(self):
        self.feed(85, 88, 86, 99, 74, 75)
        self.assertEqual(Store(self.db.path).window(15, 15)[1][0]["state"], "open")
        self.feed(74, 70, start=18)
        event, = self.db.window(21, 6)[1]
        self.assertEqual((event["started"], event["ended"], event["peak"]), (0, 21, 99))
        self.assertEqual(event["state"], "resolved")

    def test_gap_breaks_streak(self):
        self.feed(90, 90)
        self.feed(90, start=30)
        self.assertEqual(self.db.window(30, 30)[1], [])

    def test_gap_is_not_recovery(self):
        self.feed(90, 90, 90)
        self.feed(0, start=90)
        self.assertEqual(self.db.window(90, 90)[1][0]["state"], "interrupted")

    def test_retention(self):
        self.feed(95, 95, 95, 0, 0)
        self.feed(1, start=RETENTION + 20)
        points, events = self.db.window(RETENTION + 20, RETENTION * 2)
        self.assertEqual((len(points), len(events)), (1, 0))

    def test_bad_batch_rolls_back(self):
        for invalid in (101, -1, float("nan")):
            with self.assertRaises(ValueError):
                self.feed(90, invalid)
        self.assertFalse(self.db.window(10, 10)[0])
