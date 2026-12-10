"""Load private preview credentials exclusively in the local launcher."""

import ctypes
import getpass
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

SERVICE = b"com.decisionflow.private-research.v1"
ACCOUNT = b"providers"
FIELDS = (
    "TAVILY_API_KEY",
    "CLOUDFLARE_ACCOUNT_ID",
    "CLOUDFLARE_AI_TOKEN",
    "DECISIONFLOW_FREE_ONLY",
)
GUIDE = (
    "Use the free Tavily dashboard key and your Cloudflare Workers AI REST API token. "
    "Tavily: https://app.tavily.com/\nCloudflare: https://dash.cloudflare.com/ — open Workers AI > Use REST API."
)


def node_runtime():
    paths = [
        shutil.which("node"),
        Path.home()
        / ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node",
        "/Applications/ChatGPT.app/Contents/Resources/cua_node/bin/node",
        "/opt/homebrew/bin/node",
        "/usr/local/bin/node",
    ]
    for path in filter(None, paths):
        if not os.path.isfile(path):
            continue
        check = subprocess.run(
            [
                path,
                "--input-type=module",
                "-e",
                "import 'node:sqlite'; if (!globalThis.fetch) process.exit(1)",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if check.returncode == 0:
            return str(path)
    raise RuntimeError("Install Node.js 22.13 or later to run private research.")


def read_keychain():
    if sys.platform != "darwin":
        return {}
    result = subprocess.run(
        [
            "/usr/bin/security",
            "find-generic-password",
            "-s",
            SERVICE.decode(),
            "-a",
            ACCOUNT.decode(),
            "-w",
        ],
        capture_output=True,
    )
    if result.returncode:
        return {}
    try:
        return json.loads(result.stdout)
    except (ValueError, UnicodeError):
        return {}


def save_keychain(config):
    # Native API keeps the payload out of process arguments, shell history and files.
    sec = ctypes.CDLL("/System/Library/Frameworks/Security.framework/Security")
    cf = ctypes.CDLL(
        "/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation"
    )
    item = ctypes.c_void_p()
    payload = json.dumps(config).encode()
    find = sec.SecKeychainFindGenericPassword
    status = find(
        None,
        len(SERVICE),
        SERVICE,
        len(ACCOUNT),
        ACCOUNT,
        None,
        None,
        ctypes.byref(item),
    )
    if status == 0:
        try:
            status = sec.SecKeychainItemModifyAttributesAndData(
                item, None, len(payload), payload
            )
        finally:
            cf.CFRelease(item)
    elif status == -25300:
        status = sec.SecKeychainAddGenericPassword(
            None,
            len(SERVICE),
            SERVICE,
            len(ACCOUNT),
            ACCOUNT,
            len(payload),
            payload,
            None,
        )
    return status == 0


def configured(config):
    return (
        all(config.get(k) for k in FIELDS)
        and config["DECISIONFLOW_FREE_ONLY"] == "1"
        and re.fullmatch(r"[a-fA-F0-9]{32}", config["CLOUDFLARE_ACCOUNT_ID"])
        is not None
    )


def load_config(reset=False):
    config = {k: os.environ[k] for k in FIELDS if os.environ.get(k)}
    if not reset and configured(config):
        return config
    if not reset:
        saved = read_keychain()
        if isinstance(saved, dict):
            config = {**{k: v for k, v in saved.items() if k in FIELDS}, **config}
        if configured(config):
            return config
    if not sys.stdin.isatty():
        return {}
    print("\nConnect private web research on this computer.\n" + GUIDE, flush=True)
    print(
        "Nothing entered here goes into the website or GitHub. Press Enter to skip setup and explore the sample."
    )
    if input(
        "Are Workers Free and Tavily Free active, with Tavily pay-as-you-go off? [y/N] "
    ).strip().lower() not in ("y", "yes"):
        return {}
    config["DECISIONFLOW_FREE_ONLY"] = "1"
    for name, label in [
        ("TAVILY_API_KEY", "Tavily API key"),
        ("CLOUDFLARE_ACCOUNT_ID", "Cloudflare account ID"),
        ("CLOUDFLARE_AI_TOKEN", "Workers AI API token"),
    ]:
        if reset or not config.get(name):
            value = getpass.getpass(label + " (hidden): ").strip()
            if not value:
                return {}
            config[name] = value
    if not configured(config):
        raise RuntimeError(
            "Check the 32-character Cloudflare account ID, then reopen the launcher."
        )
    if sys.platform == "darwin" and input(
        "Remember this connection in your Mac Keychain? [Y/n] "
    ).lower() not in ("n", "no"):
        if not save_keychain(config):
            print(
                "Keychain is unavailable. This connection will last for this session."
            )
    return config


def confirm_ai_allowance(minimum_neurons=0):
    """A fresh dashboard reading, not a provider API call or stored credential."""
    from datetime import datetime, timezone
    if not sys.stdin.isatty():
        return {}
    print("\nWorkers AI allowance: use the WHOLE account's current UTC-day dashboard balance, including usage outside DecisionFlow.")
    print("Confirm Workers Free is active and pause other AI workloads while this private session runs.")
    print("DecisionFlow leaves at least 2,000 free Neurons unused and conservatively combines this reading with its local ledger.")
    if input("Confirmed Workers Free and no other concurrent AI workloads? [y/N] ").strip().lower() not in ("y", "yes"):
        return {}
    try:
        used = float(input("Current account-wide Neurons USED today (0–10000): "))
    except ValueError:
        return {}
    if not 0 <= used <= 10000 or 8000 - used < minimum_neurons:
        print("Insufficient confirmed headroom. Live AI will remain disabled.")
        return {}
    snapshot = {"used": used, "checkedAt": datetime.now(timezone.utc).isoformat(),
                "freePlan": True, "exclusive": True}
    return {"DECISIONFLOW_AI_ACCOUNT_SNAPSHOT": json.dumps(snapshot, separators=(",", ":"))}
