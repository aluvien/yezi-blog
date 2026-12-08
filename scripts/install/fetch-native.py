#!/usr/bin/env python3
"""Stage a native runtime for the existing deployment worker."""
import argparse
import os
from pathlib import Path
import subprocess
import sys

from install import InstallError, install_native_artifact


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('staging', type=Path)
    parser.add_argument('commit')
    parser.add_argument('node', type=Path)
    args = parser.parse_args()
    try:
        if not args.staging.is_dir() or any((args.staging / name).exists() for name in ('.next', 'node_modules')):
            raise InstallError('原生部署工作目录必须尚未生成构建产物')
        install_native_artifact(args.staging, 'native-' + args.commit, args.node.resolve().parent.parent, os.environ)
    except (InstallError, OSError, ValueError, subprocess.TimeoutExpired) as error:
        print(f'无法准备 GitHub 原生发布包：{error}', file=sys.stderr)
        sys.exit(1)
