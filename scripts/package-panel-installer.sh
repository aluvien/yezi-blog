#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
python3 - "${1:?pass the output .zip path}" <<'PY'
from pathlib import Path
import sys
from zipfile import ZipFile, ZIP_DEFLATED

output = Path(sys.argv[1])
output.parent.mkdir(parents=True, exist_ok=True)
source = Path('scripts/install/panel-plugin')
with ZipFile(output, 'w', ZIP_DEFLATED) as archive:
    for name in ('info.json', 'install.sh', 'index.html', 'yezi_native_main.py', 'https-wait.json'):
        archive.write(source / name, 'yezi_native/' + name)
    archive.write('scripts/install.sh', 'yezi_native/bootstrap.sh')
PY
