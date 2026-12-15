import csv
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from analytics import summarize, timeline
from server import create_app


class ApiTests(unittest.TestCase):
    def setUp(self):
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        app = create_app(Path(tmp) / "live.sqlite", collect_live=False)
        self.client = self.enterContext(TestClient(app))

    def test_demo_isolated_from_live(self):
        data = self.client.get("/api/window?source=demo").json()
        self.assertEqual(data["count"], 301)
        self.assertEqual([(i["metric"], i["state"]) for i in data["incidents"]],
                         [("cpu", "open"), ("memory", "resolved")])
        self.assertEqual(data["summary"]["cpu"]["peak"], 99)
        self.assertTrue(self.client.get("/api/window").json()["stale"])
        self.assertEqual(self.client.get("/metrics").status_code, 503)

    def test_raw_export(self):
        response = self.client.get("/api/export.csv?source=demo&minutes=1")
        rows = list(csv.DictReader(response.text.splitlines()))
        self.assertEqual(len(rows), 21)
        self.assertEqual(int(rows[-1]["ts"]) - int(rows[0]["ts"]), 60)

    def test_validation(self):
        for query in ("minutes=0", "minutes=1441", "source=other", "metric=invalid"):
            self.assertEqual(self.client.get("/api/window?" + query).status_code, 422)
        self.assertEqual(self.client.get("/server.py").status_code, 404)

    def test_full_resolution_percentile_and_spike(self):
        rows = [dict(ts=i, cpu=i, memory=0, disk=0, network=0) for i in range(100)]
        self.assertEqual(summarize(rows)["cpu"]["p95"], 94)
        rows[12]["cpu"] = 100
        rows[-1]["ts"] = 200
        result = timeline(rows, "cpu", 86400)
        self.assertIn((12, 100), result)
        self.assertIn(None, result)

    def test_replay_never_leaks_future_state(self):
        def replay(second):
            return self.client.get(f"/api/window?source=demo&elapsed={second}").json()

        self.assertEqual(replay(228)["incidents"], [])
        incident, = replay(231)["incidents"]
        self.assertIsNone(incident["ended"])
        self.assertEqual(replay(330)["incidents"][0]["state"], "resolved")
        self.assertEqual(len(replay(825)["incidents"]), 1)
        self.assertEqual(len(replay(828)["incidents"]), 2)
        self.assertEqual(replay(0)["count"], 1)

    def test_assets_and_series(self):
        for asset in ("/", "/styles.css", "/dashboard.js"):
            self.assertEqual(self.client.get(asset).status_code, 200)
        response = self.client.get("/api/window?source=demo&metric=disk").json()
        self.assertEqual(list(response["series"]), ["disk"])

    def test_memory_view_scopes_plot_incidents_and_export(self):
        query = "?source=demo&metric=memory"
        view = self.client.get("/api/window" + query).json()
        self.assertEqual(set(view["series"]), {"memory"})
        self.assertEqual([e["metric"] for e in view["incidents"]], ["memory"])
        reply = self.client.get("/api/export.csv" + query)
        self.assertEqual(reply.text.splitlines()[0], "ts,memory")
        self.assertEqual(len(reply.text.splitlines()), 302)

    def test_collector_metadata_excludes_host_identifiers(self):
        from unittest.mock import patch
        with patch.dict("os.environ", INFRAWATCH_LABEL=" My laptop "), patch("platform.system", return_value="Darwin"):
            response = self.client.get("/api/collector")
            self.assertEqual(response.json(), dict(label="My laptop", system="macOS",
                                                   interval_seconds=3, enabled=False))

    def test_portable_demo_is_marked_before_trace_loads(self):
        from build_demo import build
        with tempfile.TemporaryDirectory() as tmp:
            build(Path(tmp))
            self.assertIn('data-build="demo"', (Path(tmp) / "index.html").read_text())
            self.assertIn('data-build="local"', self.client.get("/").text)
