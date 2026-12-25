#!/usr/bin/env bash
# Escolhe de ouvido as falas de comemoração (bingo e linha). Rode num terminal normal, para usar a GPU e o microfone.
#   ./vozes/comemoracao.sh                              pergunta tudo
#   ./vozes/comemoracao.sh --arquivo bingo audio.m4a    usa um áudio gravado no celular
PASTA="$(dirname "$(readlink -f "$0")")"
export PYTHONWARNINGS=ignore
PY="${CHATTERBOX_PY:-$HOME/chatterbox/.venv/bin/python}"
[ -x "$PY" ] || { echo "Não achei o Python do Chatterbox em $PY"; exit 1; }
exec "$PY" "$PASTA/comemoracao.py" "$@"
