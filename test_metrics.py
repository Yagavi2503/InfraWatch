import unittest
from telemetry import sample


class Metrics(unittest.TestCase):
    def test_sample(self):
        row = sample()
        for field in ('cpu', 'memory', 'disk'):
            self.assertTrue(0 <= row[field] <= 100)
        self.assertGreaterEqual(row['network'], 0)
