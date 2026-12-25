# Bingo de Natal

[![Python 3.14+](https://img.shields.io/badge/Python-3.14%2B-3776AB?logo=python&logoColor=white)](https://www.python.org)
[![uv](https://img.shields.io/badge/uv-pronto-DE5FE9?logo=uv&logoColor=white)](https://docs.astral.sh/uv/)
[![PixiJS 8](https://img.shields.io/badge/PixiJS-8-E72264)](https://pixijs.com)
[![GSAP 3](https://img.shields.io/badge/GSAP-3-0AE448?logo=gsap&logoColor=white)](https://gsap.com)
[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-2ea44f)](LICENSE)
![Linux e Windows](https://img.shields.io/badge/Linux%20%7C%20Windows-1f6feb)
![Celular por QR code](https://img.shields.io/badge/celular-QR%20code-c0392b)

Sorteio de bingo animado para passar na TV: globo com bolas, suspense na última bola, festa na linha e no bingo.
As cartelas saem em PDF com QR code, e quem quiser joga pelo celular no mesmo Wi-Fi.

![Tela inicial](docs/menu.gif)

## Telas

| Sorteio | Suspense: falta uma bola |
|:---:|:---:|
| ![Bola sendo sorteada no globo](docs/sorteio.gif) | ![Bola abrindo devagar](docs/suspense.gif) |
| **Linha** | **Bingo** |
| ![Comemoração da linha](docs/linha.gif) | ![Comemoração do bingo](docs/bingo.gif) |

## Como rodar

Instale o [uv](https://docs.astral.sh/uv/getting-started/installation/), que baixa sozinho o Python e as dependências, e abra o jogo na pasta do projeto:

- **Linux:** `./bingo.sh` (abre em tela cheia no Brave, Chrome, Chromium ou Firefox)
- **Windows:** `bingo.bat`

Dois modos: **números** (1 a 75) ou **palavras**, com a lista de `assets/dbCha.txt` (uma por linha).

| Tecla | O que faz |
|---|---|
| 1 / 2 / 3 | Na tela inicial: números, palavras, cartelas |
| Espaço ou Enter | Sorteia |
| A | Sorteio automático |
| L | Troca a regra: linha ou cartela cheia |
| V | Conecta celular e confere cartela |
| F | Tela cheia |
| Esc | Volta ao menu |

## Cartelas

As cartelas são geradas pelo próprio jogo:

1. Na tela inicial, clique em **CARTELAS** (tecla 3).
2. Escolha quantas quer em papel (de 0 a 200) e se são de **números** ou **palavras**.
3. Clique em **Criar cartelas** e depois em **Abrir o PDF para imprimir**. Saem 4 por folha A4, cada uma com seu QR code.

![Gerando cartelas pelo jogo](docs/cartelas.gif)

O botão **Imprimir estas cartelas** refaz o PDF das cartelas em uso, sem mudar números nem nomes.
Ao criar novas, as anteriores deixam de valer, e uma cópia fica em `output/anteriores/`.

## Jogar pelo celular

<img src="docs/celular.gif" alt="Cartela no celular sendo marcada até fazer a linha" width="300">

Leia o QR da tela inicial (ou aperte V no jogo) com o celular, no mesmo Wi-Fi. Cada pessoa escolhe: **no celular** (lê o QR da sua cartela de papel, e ela aparece na tela, marcada sozinha) ou **com cartela de papel** (lê o QR impresso para pôr o nome e conferir).
Sem câmera, digite `bingo.local:8765` no navegador do celular e o código que aparece na tela. O nome vale em qualquer rede; se o aparelho não o reconhecer, use o endereço numérico mostrado embaixo.

Com 0 cartelas de papel, cada celular ganha uma cartela na hora, sem QR.

Só concorrem as cartelas com nome; as que sobraram não contam. Se ninguém tiver cadastrado nome, todas valem.

## Cuidar dos nomes

<img src="docs/nomes.gif" alt="Colocando nomes nas cartelas pelo celular" width="300">

Quem organiza abre `bingo.local:8765/nomes` no celular (mesmo Wi-Fi), entra com a senha e põe, troca ou tira o nome de qualquer cartela, até durante o sorteio.
A senha é criada sozinha em `output/senha.txt` e aparece no terminal ao abrir o jogo. Para trocar, edite esse arquivo; quem estava dentro precisa entrar de novo. Para sortear outra, apague o arquivo.

## Vozes

As falas ficam em `assets/audio/`. Sem o arquivo de uma fala, o jogo usa a voz do navegador.
Para gerar outras com o [Chatterbox](https://github.com/resemble-ai/chatterbox) instalado em `~/chatterbox` (ou indique o Python dele em `CHATTERBOX_PY`) e os áudios de referência em `~/chatterbox/refs` (ou `CHATTERBOX_REFS`):

- `./vozes/gerar_vozes.sh`: gera o que falta, inclusive o nome de cada jogador cadastrado.
- `./vozes/comemoracao.sh`: escolhe de ouvido o "Linha!" e o "Bingo!", ou grava os seus.

## Segurança

Só o navegador deste PC controla o sorteio, as cartelas e o encerramento. Os celulares só cadastram a cartela de que têm o QR, só mexem no nome que eles mesmos puseram e, depois da primeira bola, não mudam mais nada (o PC pode, na tecla V, e quem tem a senha da página de nomes também). Errar a senha 5 vezes bloqueia o aparelho por um minuto.

## Pastas

| Caminho | Conteúdo |
|---|---|
| `servidor.py` | Servidor local: jogo, celulares e página de nomes |
| `bingo.py` | Gera as cartelas em PDF; quem chama é o botão CARTELAS |
| `web/` | Jogo e páginas do celular (PixiJS e GSAP) |
| `assets/` | Fundo das cartelas, lista de palavras e falas |
| `vozes/` | Geração das falas |
| `docs/` | GIFs deste README |
| `output/` | Criada ao usar: cartelas, nomes e senha. Não vai para o Git |

## Música, abertura e créditos

As músicas que vêm no jogo são arranjos feitos para ele, de canções em domínio público:

- **Tela inicial e bingo:** "Jingle Bells", de James Lord Pierpont (1857).
- **Linha:** "We Wish You a Merry Christmas", tradicional inglesa.

Para usar outras, ponha em `assets/audio/` um arquivo `trilha_inicio`, `trilha_linha` ou `trilha_bingo` (`.mp3`, `.m4a`, `.ogg` ou `.wav`).
Para ter um vídeo de abertura, ponha `assets/intro.webm`; qualquer tecla ou clique pula.
O Git ignora esses arquivos, para que mídia protegida por direitos autorais não seja publicada.

Bibliotecas e fontes incluídas: [PixiJS](https://pixijs.com) (MIT), [GSAP](https://gsap.com/standard-license) (licença própria, gratuita),
[jsQR](https://github.com/cozmo/jsQR) (Apache 2.0, texto em `web/vendor/`), Archivo Black e Lilita One (licenças em `web/fontes/`).

## Licença

[MIT](LICENSE): use, modifique e distribua de graça, até comercialmente, desde que mantenha o aviso de direitos autorais com o crédito a **LiraCode**.
Bibliotecas, fontes e mídia de terceiros seguem as próprias licenças.
