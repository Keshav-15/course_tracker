"""Server tests (stdlib only): python3 test_server.py"""
import http.client, json, os, subprocess, sys, tempfile, time, unittest
from pathlib import Path

PORT = 8798
DOC = {"version": 1, "sessions": [], "settings": {}}


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.mkdtemp()
        cls.proc = subprocess.Popen([sys.executable, str(Path(__file__).with_name("server.py")), "--port", str(PORT)],
                                    env={**os.environ, "DSA_DATA_DIR": cls.dir}, stdout=subprocess.DEVNULL)
        for _ in range(50):
            try:
                cls.call("GET", "/")
                break
            except OSError:
                time.sleep(0.1)

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()

    @staticmethod
    def call(method, path, body=None, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=5)
        h = {"Content-Type": "application/json", **(headers or {})}
        c.request(method, path, body=json.dumps(body) if isinstance(body, (dict, list)) else body, headers=h)
        r = c.getresponse()
        raw = r.read()
        try:
            return r.status, json.loads(raw)
        except ValueError:
            return r.status, raw

    def test_flow(self):
        self.assertEqual(self.call("GET", "/api/data"), (200, {"empty": True}))
        self.assertEqual(self.call("PUT", "/api/data", DOC, {"X-Base-Rev": "0"})[0], 200)   # first save
        self.assertEqual(self.call("PUT", "/api/data", DOC, {"X-Base-Rev": "0"})[0], 409)   # stale rev
        st, j = self.call("PUT", "/api/data", {**DOC, "x": 1}, {"X-Base-Rev": "1"})
        self.assertEqual((st, j["rev"]), (200, 2))
        self.assertEqual(self.call("PUT", "/api/data", DOC, {"X-Base-Rev": "0", "X-Force": "1"})[0], 200)  # forced
        self.assertTrue(any(p.name.startswith("dsa-progress-overwritten-") for p in (Path(self.dir) / "backups").iterdir()))

    def test_validation(self):
        self.assertEqual(self.call("PUT", "/api/data", "{x")[0], 400)
        self.assertEqual(self.call("PUT", "/api/data", {"version": 2})[0], 400)
        self.assertEqual(self.call("PUT", "/api/data", "{}", {"Content-Type": "text/plain"})[0], 415)

    def test_security(self):
        self.assertEqual(self.call("GET", "/server.py")[0], 404)            # not whitelisted
        self.assertEqual(self.call("GET", "/../server.py")[0], 404)
        self.assertEqual(self.call("GET", "/api/data", headers={"Host": "evil.example"})[0], 403)
        self.assertEqual(self.call("PUT", "/api/data", DOC, {"Origin": "http://evil.example"})[0], 403)


if __name__ == "__main__":
    unittest.main()
