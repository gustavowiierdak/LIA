#!/bin/zsh

set -u

export PATH="/Users/${USER}/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"

runtime_env_path="${LIA_RUNTIME_ENV_PATH:-/Users/${USER}/.lia/runtime.env}"
set -a
source "${runtime_env_path}"
set +a

script_dir="${0:A:h}"
cd "${script_dir:h}" || exit 1
exec npm run dev
