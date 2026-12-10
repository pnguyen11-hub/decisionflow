#!/bin/bash
set -eu
project="$(cd "$(dirname "$0")" && pwd)"
report="$project/../recovered-research/iphone-replay.json"
exec python3 "$project/Preview.command" --recovered "$report" --port 4186 --goals "Everyday personal use. Price-to-performance matters."
