#!/bin/zsh

set -u

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

script_dir="${0:A:h}"
cd "${script_dir:h}" || exit 1
# O frontend funciona como gateway público: serve cadastro/painel e encaminha
# /webhooks/* internamente para a API NestJS na porta 3001.
exec ngrok http 3000 --log=stdout
