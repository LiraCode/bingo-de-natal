#!/usr/bin/env bash
# Gera as falas do bingo com o Chatterbox. Rode num terminal normal, para usar a GPU.
#   ./vozes/gerar_vozes.sh                 voz da roberta
#   ./vozes/gerar_vozes.sh --voz fabio     outra voz (refaz tudo)
#   ./vozes/gerar_vozes.sh --teste         só 4 falas, para ouvir antes
cd "$(dirname "$(readlink -f "$0")")" || exit 1
PY="${CHATTERBOX_PY:-$HOME/chatterbox/.venv/bin/python}"
[ -x "$PY" ] || { echo "Não achei o Python do Chatterbox em $PY"; exit 1; }
exec "$PY" gerar_vozes.py "$@"
