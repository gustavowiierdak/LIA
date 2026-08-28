#!/bin/zsh

set -u

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

script_dir="${0:A:h}"
cd "${script_dir:h}" || exit 1
exec ngrok http 3001 --log=stdout
