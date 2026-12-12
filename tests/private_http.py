"""Exercise the local HTTP handler and actual Worker subprocess without paid calls."""

import json
from datetime import datetime, timezone
from pathlib import Path
import runpy
import socket
import tempfile
import threading
import uuid
import unittest
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
app = runpy.run_path(str(ROOT / "Preview.command"))
Preview = app["Preview"]


class PrivateHTTP(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.server = SimpleNamespace(
            diagnostics=False,
            host_header="127.0.0.1:4173",
            session="qa-session",
            start_token="qa-start",
            start_lock=threading.Lock(),
            research_slot=threading.BoundedSemaphore(1),
            node=app["node_runtime"](),
            config={
                "TAVILY_API_KEY": "fixture",
                "CLOUDFLARE_ACCOUNT_ID": "1" * 32,
                "CLOUDFLARE_AI_TOKEN": "fixture",
                "DECISIONFLOW_FREE_ONLY": "1",
                "DECISIONFLOW_AI_ACCOUNT_SNAPSHOT": json.dumps({"used":0,"freePlan":True,"exclusive":True,
                    "checkedAt":datetime.now(timezone.utc).isoformat()}),
                "DECISIONFLOW_USAGE_DB": str(Path(self.tmp.name) / "usage.sqlite"),
                "NODE_OPTIONS": "--import="
                + (ROOT / "tests/private-provider-fixture.mjs").as_uri(),
            },
        )

    def request(self, method, path, headers=None, body=b""):
        fields = {"Host": self.server.host_header, **(headers or {})}
        header = (
            method
            + " "
            + path
            + " HTTP/1.0\r\n"
            + "".join(k + ": " + v + "\r\n" for k, v in fields.items())
            + "\r\n"
        ).encode()
        client, server = socket.socketpair()
        try:
            client.sendall(header + body)
            Preview(server, ("127.0.0.1", 1), self.server, directory=ROOT / "public")
            server.close()
            data = b""
            while chunk := client.recv(65536):
                data += chunk
        finally:
            client.close()
            server.close()
        top, content = data.split(b"\r\n\r\n", 1)
        return int(top.split(b" ")[1]), top, content

    def post(self, changes=None, body=None):
        data = (
            body
            if body is not None
            else json.dumps(
                {"action":"research","requestId":str(uuid.uuid4()),"options": [{"name": "iPhone 15"}, {"name": "iPhone 16"}]}
            ).encode()
        )
        headers = {
            "Origin": "http://" + self.server.host_header,
            "Content-Type": "application/json",
            "Content-Length": str(len(data)),
            "Cookie": "df_private_session=qa-session",
            **(changes or {}),
        }
        return self.request("POST", "/api/research", headers, data)

    def test_recovered_preview_requires_its_session_and_blocks_research(self):
        self.server.recovered = b'{"version":1}'
        headers = {"Cookie": "df_replay_session=qa-session"}
        self.assertEqual(self.request("GET", "/api/recovered")[0], 403)
        self.assertEqual(self.request("GET", "/api/recovered", {"Cookie":"df_private_session=qa-session"})[0], 403)
        self.assertEqual(self.request("GET", "/api/recovered", {**headers,"Host":"other.example"})[0], 403)
        status, response_headers, data = self.request("GET", "/api/recovered", headers)
        self.assertEqual((status,data), (200,self.server.recovered))
        self.assertIn(b"Cache-Control: no-store",response_headers)
        self.assertEqual(self.post(headers)[0],403)
        self.assertIn(b"#recovered",self.request("GET","/start/qa-start")[1])

    def test_browser_launch(self):
        status, headers, _ = self.request("GET", "/start/qa-start")
        self.assertEqual(status, 303)
        self.assertIn(b"HttpOnly; SameSite=Strict", headers)
        self.assertEqual(self.request("GET", "/start/qa-start")[0], 403)
        self.assertIn(b'content="locked"', self.request("GET", "/")[2])
        self.assertIn(
            b'content="connected"',
            self.request("GET", "/", {"Cookie": "df_private_session=qa-session"})[2],
        )

    def test_research(self):
        status, headers, body = self.post()
        self.assertEqual(status, 200)
        self.assertIn(b"application/x-ndjson", headers)
        events = list(map(json.loads, body.splitlines()))
        r = events[-1]["report"]
        self.assertEqual(r["profile"], "phone")
        self.assertEqual(r["rows"]["playback"]["o2"]["value"], 22)
        self.assertEqual(r["highlights"], ["s1", "s2"])
        self.assertEqual(r["rows"]["streamed"]["o1"]["value"], 16)
        self.assertNotIn("ssd", r["rows"])
        self.assertNotIn(b"qa-session", body)
        self.assertNotIn(b"fixture", body)

    def test_access_and_budget(self):
        for changes in [
            {"Origin": "https://elsewhere.com"},
            {"Host": "elsewhere.com"},
            {"Cookie": ""},
        ]:
            self.assertEqual(self.post(changes)[0], 403)
        self.assertEqual(self.post({"Content-Length": "4097"})[0], 413)
        self.assertEqual(self.post({"Content-Type": "text/plain"})[0], 415)
        def different_run(i):
            return self.post(body=json.dumps({"action":"research","requestId":str(uuid.uuid4()),
                "options":[{"name":f"Elm Apartment {i}"},{"name":f"Oak Apartment {i}"}]}).encode())
        for i in range(6):
            self.assertEqual(different_run(i)[0], 200)
        status, _, body = different_run(7)
        self.assertEqual(status, 429)
        self.assertEqual(json.loads(body)["blockedBy"], ["window"])

    def test_allowance_is_private_and_does_not_start_research(self):
        check = b'{"action":"allowance"}'
        for change in [{"Cookie": ""}, {"Host": "example.com"}, {"Origin": "https://example.com"}]:
            self.assertEqual(self.post(change, check)[0], 403)
        for _ in range(2):
            status, _, body = self.post(body=check)
            self.assertEqual(status, 200)
            info = json.loads(body)["allowance"]
            self.assertEqual(info["day"]["remaining"], 120)
            self.assertEqual(info["window"]["remaining"], 6)
            self.assertNotIn("tavily", info)
        self.assertFalse((Path(self.tmp.name) / "last-run.json").exists())

    def test_missing_connection(self):
        self.server.config = {}
        status, _, content = self.post()
        self.assertEqual(status, 503)
        self.assertIn(b"Connect", content)
        self.assertNotIn(b"source text", content)


if __name__ == "__main__":
    unittest.main()
