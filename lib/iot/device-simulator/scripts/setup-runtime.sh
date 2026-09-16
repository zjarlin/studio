#!/usr/bin/env bash
set -euo pipefail

simulator_module_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
simulator_runtime_dir="${1:-$simulator_module_dir/build/runtime}"

if command -v uv >/dev/null 2>&1; then
  uv venv --python "${SIMULATOR_PYTHON_VERSION:-3.13}" "$simulator_runtime_dir"
  uv pip install --python "$simulator_runtime_dir/bin/python" -r "$simulator_module_dir/requirements.txt"
else
  python3 -m venv "$simulator_runtime_dir"
  "$simulator_runtime_dir/bin/python" -m pip install -r "$simulator_module_dir/requirements.txt"
fi

printf '\nexport IOT_SIMULATOR_PYTHON=%q\n' "$simulator_runtime_dir/bin/python"
