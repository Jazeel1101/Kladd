#!/bin/sh
# Builds the redaction sidecar into .build/python: a standalone CPython (python-build-standalone,
# through uv) with Presidio, spaCy's small English and Norwegian models and Pillow installed in it,
# which electron-builder ships as Resources/redact. Skips the work when requirements.txt is unchanged.
set -eu
cd "$(dirname "$0")"
out=.build/python
stamp=.build/requirements.txt
if [ -x "$out/bin/python3" ] && cmp -s requirements.txt "$stamp"; then exit 0; fi
command -v uv >/dev/null || { echo "build:redact needs uv: https://docs.astral.sh/uv/" >&2; exit 1; }
rm -rf .build
mkdir -p .build/install
uv python install 3.13 --install-dir .build/install --no-bin
# The versioned folder, not the cpython-3.13-* link to it.
mv .build/install/cpython-3.13.*-* "$out"
rm -rf .build/install
uv pip install --python "$out/bin/python3" --break-system-packages --no-cache -r requirements.txt
cp requirements.txt "$stamp"
