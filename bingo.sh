#!/usr/bin/env bash
# Sorteio de Bingo (versão web animada) no Linux.
# Sobe um servidor local e abre o navegador em tela cheia; fechar o navegador encerra tudo.
#   ./bingo.sh           -> versão web (recomendada)
#   ./bingo.sh --python  -> versão antiga em pygame
# Usa o uv (https://docs.astral.sh/uv/), que cuida do Python e das dependências.
cd "$(dirname "$0")" || exit 1

# aberto pelo gerenciador de arquivos ou por um atalho, o PATH pode vir sem a pasta do uv
export PATH="$PATH:${XDG_BIN_HOME:-$HOME/.local/bin}:$HOME/.cargo/bin"

if ! command -v uv >/dev/null; then
    echo "O uv não está instalado. Veja: https://docs.astral.sh/uv/getting-started/installation/"
    exit 1
fi

if [ "$1" = "--python" ]; then
    shift
    exec uv run --group pygame legacy/Sorteio.py "$@"
fi

PORTA=8765
# o ?v= muda a cada abertura para o navegador nunca reaproveitar uma página antiga
URL="http://127.0.0.1:$PORTA/web/index.html?v=$(date +%s)"
uv run servidor.py "$PORTA" >/dev/null 2>&1 &
SERVIDOR=$!
trap 'kill $SERVIDOR 2>/dev/null' EXIT
# espera o servidor responder (na primeira vez o uv pode precisar baixar o Python e as dependências)
until (exec 3<>"/dev/tcp/127.0.0.1/$PORTA") 2>/dev/null; do
    kill -0 $SERVIDOR 2>/dev/null || { echo "O servidor não iniciou (porta $PORTA)."; exit 1; }
    sleep 0.1
done

echo "Página de nomes, no celular: http://bingo.local:$PORTA/nomes   senha: $(cat output/senha.txt)"

PERFIL="$HOME/.cache/bingo-navegador"
for NAVEGADOR in brave-browser google-chrome chromium; do
    command -v $NAVEGADOR >/dev/null || continue
    $NAVEGADOR --user-data-dir="$PERFIL" --no-first-run \
        --autoplay-policy=no-user-gesture-required --start-fullscreen --app="$URL" &
    sleep 2
    aberto() { pgrep -f -- "--user-data-dir=$PERFIL" >/dev/null; }
    while aberto && kill -0 $SERVIDOR 2>/dev/null; do sleep 0.5; done
    # servidor terminou sem erro = botão ENCERRAR: fecha a janela do jogo se ela ainda não fechou
    if ! kill -0 $SERVIDOR 2>/dev/null && wait $SERVIDOR; then
        sleep 1
        pkill -f -- "--user-data-dir=$PERFIL"
    fi
    while aberto; do sleep 0.5; done
    exit 0
done

if command -v firefox >/dev/null; then
    firefox --new-instance --profile "$(mktemp -d)" --kiosk "$URL"
else
    echo "Abra no navegador: $URL  (Ctrl+C para encerrar)"
    wait $SERVIDOR
fi
