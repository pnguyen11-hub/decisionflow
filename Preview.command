#!/usr/bin/env python3
"""Run DecisionFlow and its research Worker privately on this computer."""
import argparse
import errno
import hmac
import json
import os
import secrets
import subprocess
import sys
import webbrowser
from functools import partial
from http.cookies import SimpleCookie, CookieError
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PROJECT = Path(__file__).resolve().parent
ROOT = PROJECT / "public"
sys.path.insert(0, str(PROJECT / "scripts"))
from private_setup import load_config, node_runtime, confirm_ai_allowance


class Preview(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".wasm": "application/wasm",
    }

    def log_message(self, *args):
        pass  # The one-use browser launch URL must stay out of HTTP logs.

    def list_directory(self, path):
        self.send_error(404)
        return None

    def reply(self, status, data, mime="application/json"):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def fail(self, status, message):
        self.reply(status, json.dumps({"error": message}).encode())

    def correct_host(self):
        return self.headers.get_all("Host") == [self.server.host_header]

    def cookie_name(self):
        return "df_replay_session" if getattr(self.server, "recovered", None) else "df_private_session"

    def authenticated(self):
        try:
            cookie = SimpleCookie(self.headers.get("Cookie", "")).get(
                self.cookie_name()
            )
            return (
                cookie is not None
                and cookie.value.isascii()
                and hmac.compare_digest(cookie.value, self.server.session)
            )
        except (CookieError, ValueError):
            return False

    def do_GET(self):
        if not self.correct_host():
            return self.fail(403, "Open the private preview from its launcher.")
        path = self.path.split("?", 1)[0]
        if path.startswith("/start/"):
            token = path[7:]
            with self.server.start_lock:
                if (
                    not token.isascii()
                    or not self.server.start_token
                    or not hmac.compare_digest(token, self.server.start_token)
                ):
                    return self.fail(
                        403,
                        "This launch link has expired. Use the browser opened by Preview.command.",
                    )
                self.server.start_token = ""
            self.send_response(303)
            self.send_header(
                "Set-Cookie",
                self.cookie_name() + "="
                + self.server.session
                + "; HttpOnly; SameSite=Strict; Path=/",
            )
            start = "recovered" if getattr(self.server, "recovered", None) else "new"
            self.send_header("Location", "/?preview=local#" + start)
            self.end_headers()
            return
        if path == "/api/recovered":
            if not self.authenticated():
                return self.fail(403, "Open the private preview from its launcher.")
            replay = getattr(self.server, "recovered", None)
            if not replay:
                return self.fail(404, "No recovered report was selected.")
            return self.reply(200, replay)
        if path in ("/", "/index.html"):
            state = (
                "locked"
                if not self.authenticated()
                else ("recovered" if getattr(self.server, "recovered", None) else
                      "connected" if self.server.config else "setup")
            )
            doc = (
                (ROOT / "index.html")
                .read_bytes()
                .replace(
                    b"<head>",
                    b'<head>' + (b'<meta name="df-operator" content="yes">' if self.server.diagnostics else b'') + b'<meta name="df-private" content="' + state.encode() + b'">',
                    1,
                )
            )
            return self.reply(200, doc, "text/html; charset=utf-8")
        if path.startswith("/api/"):
            return self.fail(405, "Use the comparison form to start research.")
        return super().do_GET()

    def do_HEAD(self):
        if not self.correct_host() or self.path.startswith("/start/"):
            return self.fail(403, "Unavailable.")
        return super().do_HEAD()

    def do_POST(self):
        if self.path != "/api/research":
            return self.fail(404, "Route unavailable.")
        if (
            not self.correct_host()
            or self.headers.get_all("Origin") != ["http://" + self.server.host_header]
            or not self.authenticated()
        ):
            return self.fail(
                403, "Open the private browser session from Preview.command."
            )
        if getattr(self.server, "recovered", None):
            return self.fail(403, "This preview only opens cached evidence.")
        if not self.server.config:
            return self.fail(
                503,
                "Connect your provider accounts in the Preview.command window to start web research.",
            )
        if self.headers.get_content_type() != "application/json":
            return self.fail(415, "Use the comparison form to start research.")
        lengths = self.headers.get_all("Content-Length", [])
        if (
            self.headers.get("Transfer-Encoding")
            or len(lengths) != 1
            or not lengths[0].isascii()
            or not lengths[0].isdigit()
            or len(lengths[0]) > 4
            or not 1 <= int(lengths[0]) <= 4096
        ):
            return self.fail(413, "The request is too large or empty.")
        if not self.server.research_slot.acquire(blocking=False):
            return self.fail(
                429, "Another comparison is running. Wait until it finishes."
            )
        child = None
        try:
            body = self.rfile.read(int(lengths[0]))
            child = subprocess.Popen(
                [self.server.node, str(PROJECT / "scripts/private-research.js")],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                env=self.server.config,
                cwd=PROJECT,
            )
            child.stdin.write(body)
            child.stdin.close()
            first = child.stdout.readline(1024)
            if not first:
                return self.fail(
                    503,
                    "The private research service could not start. Reopen Preview.command.",
                )
            header = json.loads(first)
            self.send_response(header["status"])
            self.send_header("Content-Type", header["type"])
            self.end_headers()
            for line in child.stdout:
                self.wfile.write(line)
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass
        finally:
            if child:
                if child.poll() is None:
                    child.terminate()
                child.wait()
                if child.stdout:
                    child.stdout.close()
                if child.stdin and not child.stdin.closed:
                    child.stdin.close()
            self.server.research_slot.release()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        for line in (ROOT / "_headers").read_text().splitlines():
            if line.startswith("  "):
                name, value = line.strip().split(": ", 1)
                self.send_header(name, value)
        super().end_headers()


def main():
    import threading

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--no-open", action="store_true")
    parser.add_argument(
        "--setup", action="store_true", help="Reconnect provider accounts on this Mac."
    )
    parser.add_argument("--diagnostics", action="store_true", help="Show operator-only research details locally.")
    parser.add_argument("--port", type=int, default=4173)
    parser.add_argument("--recovered", type=Path, help="Open a local replay JSON with providers disabled.")
    parser.add_argument("--settings", type=Path, help="Local settings JSON for the recovered report (budget and numeric limits only).")
    parser.add_argument("--goals", default="", help="Restore missing goals for a recovered report.")
    args = parser.parse_args()
    recovered = None
    if args.recovered:
        if args.recovered.stat().st_size > 2_000_000:
            parser.error("This report exceeds the 2 MB limit.")
        try:
            report = json.loads(args.recovered.read_text(encoding="utf-8"))
        except (ValueError, UnicodeError):
            parser.error("Choose the recovered DecisionFlow JSON report.")
        if not isinstance(report, dict) or report.get("version") != 1 or not isinstance(report.get("sources"), list):
            parser.error("Choose the recovered DecisionFlow JSON report.")
        if not report.get("context"):
            report["context"] = args.goals[:600]
        # Controlled evaluations wrote settings separately in their own folder.
        # Only load the local budget/limits, never account data or arbitrary settings.
        settings_path = args.settings or args.recovered.with_name("evaluation-settings.json")
        if not report.get("decisionLimits") and settings_path.is_file():
            try:
                if settings_path.stat().st_size > 100_000:
                    raise ValueError("Settings file too large")
                settings = json.loads(settings_path.read_text(encoding="utf-8"))
                if isinstance(settings, dict):
                    report["decisionLimits"] = {k: settings[k] for k in ("budget", "limits") if k in settings}
            except (OSError, ValueError, UnicodeError):
                parser.error("The recovered report settings could not be read.")
        recovered = json.dumps(report).encode()
    node = None if recovered else node_runtime()
    config = None if recovered else load_config(args.setup)
    if config:
        snapshot = confirm_ai_allowance()
        config = {**config, **snapshot}
        audit = PROJECT.parent / "recovered-research/ai-allowance/legacy-ai-audit.json"
        if audit.is_file():
            config["DECISIONFLOW_AI_LEGACY_AUDIT"] = str(audit)
        if not snapshot:
            print("No current account confirmation: cached reports remain available; live AI is blocked.")
        else:
            print("Account reading is valid for 15 minutes. Reopen the launcher to refresh it.")
    handler = partial(Preview, directory=ROOT)
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    except OSError as error:
        if error.errno == errno.EADDRINUSE and recovered:
            server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        elif error.errno != errno.EADDRINUSE or args.port != 4173:
            raise
        else:
            server = ThreadingHTTPServer(("127.0.0.1", 4174), handler)
            print("The old preview is using port 4173. This private session is on port 4174.")
    with server:
        server.recovered = recovered
        server.diagnostics = args.diagnostics
        server.config = {}
        if config:
            os.umask(0o077)
            state = Path.home() / ".decisionflow-private"
            state.mkdir(mode=0o700, exist_ok=True)
            server.config = {
                **config,
                "DECISIONFLOW_USAGE_DB": str(state / "usage.sqlite"),
            }
        server.node = node
        server.session = secrets.token_urlsafe(32)
        server.start_token = secrets.token_urlsafe(32)
        server.start_lock = threading.Lock()
        server.research_slot = threading.BoundedSemaphore(1)
        server.host_header = f"127.0.0.1:{server.server_port}"
        address = "http://" + server.host_header + "/start/" + server.start_token
        print(
            "Private DecisionFlow is ready. Keep this window open. Press Control-C to close.",
            flush=True,
        )
        if args.no_open or not webbrowser.open(address):
            print("One-use local sign-in link: " + address, flush=True)
        server.serve_forever()


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        pass
    except (RuntimeError, OSError) as error:
        print("Private preview could not start:", error, file=sys.stderr)
        raise SystemExit(1)
