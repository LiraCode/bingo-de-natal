"""Gera as cartelas do bingo (PDF em A4, 4 por folha) e o registro lido pelo sorteio.

  uv run bingo.py                 -> cartelas novas (as anteriores vão para output/anteriores/)
  uv run bingo.py --reimprimir    -> refaz só o PDF, com as mesmas cartelas de output/cartelas.json
  uv run bingo.py --quantidade 20 --modo numeros    -> sem perguntas (é o que o painel do jogo usa)
"""
import argparse
import json
import os
import random
import shutil
import sys
import time
from datetime import datetime

from PIL import Image, ImageDraw, ImageFont

try:
    import segno  # gera o QR code de cada cartela
except ImportError:
    segno = None
    print("Aviso: biblioteca 'segno' não instalada; cartelas sairão sem QR code (rode com: uv run bingo.py).")

BASE = os.path.dirname(os.path.abspath(__file__))
os.chdir(BASE)  # caminhos relativos funcionam de qualquer pasta

REGISTRO = "output/cartelas.json"
PDF = "output/bingo_cartelas.pdf"
NOMES = "output/nomes.json"
PALAVRAS = "assets/dbCha.txt"
FUNDO = "assets/cartelas-a4.png"

# ---------------------------------------------------------------- sorteio dos números

def distribuir(total, segundos=3.0):
    """Monta as cartelas já equilibradas entre si.

    Cada número entra em quase a mesma quantidade de cartelas; depois, trocas entre pares separam as
    cartelas parecidas, que tendem a completar na mesma bola. Isso reduz (não elimina) os empates.
    """
    cartelas = [[None] * 5 for _ in range(total)]
    for c in range(5):
        faixa = range(c * 15 + 1, c * 15 + 16)
        usos = dict.fromkeys(faixa, 0)
        for cartela in cartelas:
            # o centro é livre: a coluna do meio só tem 4 números que valem
            escolhidos = sorted(faixa, key=lambda n: (usos[n], random.random()))[:4 if c == 2 else 5]
            for n in escolhidos:
                usos[n] += 1
            cartela[c] = set(escolhidos)
    valores = [set().union(*cartela) for cartela in cartelas]

    def parecida(a, b):
        return len(a & b) ** 4

    fim = time.monotonic() + (segundos if total > 1 else 0)
    while time.monotonic() < fim:
        c = random.randrange(5)
        i, j = random.sample(range(total), 2)
        so_i, so_j = list(cartelas[i][c] - cartelas[j][c]), list(cartelas[j][c] - cartelas[i][c])
        if not so_i:
            continue
        x, y = random.choice(so_i), random.choice(so_j)
        novo_i, novo_j = valores[i] - {x} | {y}, valores[j] - {y} | {x}
        diferenca = sum(parecida(novo_i, o) - parecida(valores[i], o) + parecida(novo_j, o) - parecida(valores[j], o)
                        for k, o in enumerate(valores) if k != i and k != j)
        if diferenca <= 0:
            valores[i], valores[j] = novo_i, novo_j
            cartelas[i][c] = cartelas[i][c] - {x} | {y}
            cartelas[j][c] = cartelas[j][c] - {y} | {x}

    if len(set(map(frozenset, valores))) < total:   # só por garantia: nunca duas cartelas iguais
        return distribuir(total, segundos)
    prontas = []
    for cartela in cartelas:
        colunas = [random.sample(sorted(numeros), len(numeros)) for numeros in cartela]
        # valor escondido atrás do espaço livre: não é impresso nem conta
        colunas[2].insert(2, random.choice([n for n in range(31, 46) if n not in cartela[2]]))
        prontas.append(colunas)
    return prontas

def cartela_avulsa(existentes):
    """Uma cartela a mais (jogador no celular), a menos parecida possível com as que já existem."""
    def valores(colunas):
        return {v for c, col in enumerate(colunas) for r, v in enumerate(col) if not (c == 2 and r == 2)}
    outras = [valores(e) for e in existentes]
    candidatas = [[random.sample(range(c * 15 + 1, c * 15 + 16), 5) for c in range(5)] for _ in range(200)]
    return min(candidatas, key=lambda k: sum(len(valores(k) & o) ** 4 for o in outras))

def carregar_palavras():
    with open(PALAVRAS, encoding="utf-8") as f:
        return {i: linha.strip() for i, linha in enumerate(f, 1)}

# ---------------------------------------------------------------- desenho

LARGURA, ALTURA = 2480, 3508          # A4 a 300 pontos por polegada
CARD_L, CARD_A = 1240, 1754
CORES = ["#1f5fc4", "#c2283a", "#7a35b8", "#12854a", "#c98a00"]   # as mesmas das bolas, por coluna
PAINEL = (24, 484, 1216, 1732)
CASA, VAO, TOPO = 214, 14, 508

_NUMERO = ["web/fontes/archivo-black-latin-400-normal.woff2"]
_TEXTO = ["web/fontes/lilita-one-latin-400-normal.woff2"]
_RESERVA = [
    "arialbd.ttf",
    "/usr/share/fonts/liberation-sans-fonts/LiberationSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/liberation/LiberationSans-Bold.ttf",
    "DejaVuSans-Bold.ttf",
]
_fontes = {}

def fonte(lista, tamanho):
    chave = (lista[0], tamanho)
    if chave not in _fontes:
        for caminho in lista + _RESERVA:
            try:
                _fontes[chave] = ImageFont.truetype(caminho, tamanho)
                break
            except OSError:
                continue
        else:
            _fontes[chave] = ImageFont.load_default(tamanho)
    return _fontes[chave]

def ajustar_texto(texto, largura, altura, maior=62, menor=24):
    """Maior letra em que o texto cabe sem partir palavra; usa até 3 linhas."""
    palavras = texto.split()
    opcoes = [[texto]]
    for i in range(1, len(palavras)):
        opcoes.append([" ".join(palavras[:i]), " ".join(palavras[i:])])
        opcoes += [[" ".join(palavras[:i]), " ".join(palavras[i:j]), " ".join(palavras[j:])] for j in range(i + 1, len(palavras))]
    for tamanho in range(maior, menor, -1):
        f = fonte(_TEXTO, tamanho)
        for linhas in opcoes:
            if len(linhas) * tamanho * 1.08 <= altura and all(f.getlength(l) <= largura for l in linhas):
                return linhas, f, tamanho
    return opcoes[-1], fonte(_TEXTO, menor), menor

def codigo_qr(card_id, card, modo):
    """Texto do QR: BNG1:<id>:<n|p>:<25 valores coluna a coluna, 0 = espaço livre>."""
    valores = [0 if (c == 2 and r == 2) else v for c, col in enumerate(card) for r, v in enumerate(col)]
    return f"BNG1:{card_id}:{'p' if modo == 'palavras' else 'n'}:" + ",".join(map(str, valores))

def desenhar_qr(img, texto, x, y, lado):
    if segno is None:
        return
    matriz = list(segno.make(texto, error="m", micro=False).matrix_iter(scale=1, border=2))
    n = len(matriz)
    ponto = lado // n                  # quadradinhos de tamanho inteiro: impressão nítida
    qr = Image.new("L", (n, n), 255)
    qr.putdata([0 if v else 255 for linha in matriz for v in linha])
    qr = qr.resize((ponto * n, ponto * n), Image.NEAREST)
    folga = (lado - ponto * n) // 2
    ImageDraw.Draw(img).rounded_rectangle((x, y, x + lado, y + lado), radius=18, fill="white")
    img.paste(qr.convert("RGB"), (x + folga, y + folga))

def base_cartela():
    """Fundo comum: enfeites e título da arte original, com a grade redesenhada por cima."""
    try:
        arte = Image.open(FUNDO).convert("RGB")
    except FileNotFoundError:
        sys.exit(f"Erro: a imagem de fundo '{FUNDO}' não foi encontrada.")
    img = arte.crop((0, 0, CARD_L, CARD_A))
    bola = arte.crop((548, 975, 688, 1144))          # enfeite do espaço livre
    px = bola.load()                                 # fundo cinza-claro do recorte vira branco
    for x in range(bola.width):
        for y in range(bola.height):
            if min(px[x, y]) > 225:
                px[x, y] = (255, 255, 255)
    img.paste(arte.crop((0, 440, 30, 470)).resize((CARD_L, CARD_A - 1600)), (0, 1600))   # some com o ano antigo da arte
    d = ImageDraw.Draw(img)
    d.rounded_rectangle(PAINEL, radius=34, fill="#3a050d", outline="#e3a93a", width=6)
    for c in range(5):
        for r in range(5):
            x, y = posicao(c, r)
            d.rounded_rectangle((x, y, x + CASA, y + CASA), radius=22, fill="white", outline=CORES[c], width=9)
    x, y = posicao(2, 2)
    img.paste(bola, (x + (CASA - bola.width) // 2, y + (CASA - bola.height) // 2))
    d.text((620, 1690), f"NATAL {datetime.now().year}", font=fonte(_TEXTO, 34), fill="#e3a93a", anchor="mm")
    return img

def posicao(c, r):
    inicio = (CARD_L - 5 * CASA - 4 * VAO) // 2
    return inicio + c * (CASA + VAO), TOPO + r * (CASA + VAO)

def desenhar_cartela(base, card_id, card, modo, palavras):
    img = base.copy()
    d = ImageDraw.Draw(img)
    for c, col in enumerate(card):
        for r, v in enumerate(col):
            if c == 2 and r == 2:
                continue
            x, y = posicao(c, r)
            meio = (x + CASA / 2, y + CASA / 2)
            if modo == "numeros":
                d.text(meio, str(v), font=fonte(_NUMERO, 122), fill="#161616", anchor="mm")
                continue
            linhas, f, tam = ajustar_texto(palavras.get(v, str(v)), CASA - 24, CASA - 40)
            passo = tam * 1.08
            for i, linha in enumerate(linhas):
                d.text((meio[0], meio[1] + (i - (len(linhas) - 1) / 2) * passo), linha, font=f, fill="#161616", anchor="mm")
    desenhar_qr(img, codigo_qr(card_id, card, modo), 944, 196, 270)
    # número da cartela à esquerda do título, longe da grade
    d.rounded_rectangle((36, 236, 226, 426), radius=30, fill="#ffc83a", outline="#7a4a00", width=6)
    d.text((131, 274), "CARTELA", font=fonte(_TEXTO, 36), fill="#4a1500", anchor="mm")
    n = f"{card_id:02d}"
    d.text((131, 354), n, font=fonte(_NUMERO, 100 if len(n) < 3 else 72), fill="#4a1500", anchor="mm")
    return img

def gerar_pdf(cartelas, modo):
    palavras = carregar_palavras() if modo == "palavras" else {}
    base = base_cartela()
    folhas = []
    for inicio in range(0, len(cartelas), 4):
        folha = Image.new("RGB", (LARGURA, ALTURA), "white")
        for i, c in enumerate(cartelas[inicio:inicio + 4]):
            folha.paste(desenhar_cartela(base, c["id"], c["colunas"], modo, palavras), ((i % 2) * CARD_L, (i // 2) * CARD_A))
        d = ImageDraw.Draw(folha)      # linhas para recortar
        for p in range(0, ALTURA, 40):
            d.line((CARD_L, p, CARD_L, p + 20), fill="white", width=4)
        for p in range(0, LARGURA, 40):
            d.line((p, CARD_A, p + 20, CARD_A), fill="white", width=4)
        folhas.append(folha)
        print(f"\rDesenhando folha {len(folhas)} de {(len(cartelas) + 3) // 4}", end="", flush=True)
    print()
    novo = PDF + ".tmp"                # só troca o PDF antigo quando o novo está completo
    folhas[0].save(novo, format="PDF", save_all=True, append_images=folhas[1:], resolution=300, quality=92)
    os.replace(novo, PDF)
    print(f"PDF pronto: {PDF} ({len(folhas)} folha(s) A4)")

# ---------------------------------------------------------------- arquivos

def guardar_anteriores():
    """Move uma cópia do que já existe para output/anteriores/<data>, para nunca perder cartelas impressas."""
    existentes = [a for a in (REGISTRO, NOMES, PDF) if os.path.exists(a)]
    if not existentes:
        return
    pasta = os.path.join("output", "anteriores", datetime.now().strftime("%Y-%m-%d_%Hh%Mm%S"))
    os.makedirs(pasta, exist_ok=True)
    for a in existentes:
        shutil.copy2(a, pasta)
    print(f"As cartelas anteriores foram guardadas em: {pasta}")

def salvar_registro(cartelas, modo):
    dados = {
        "versao": 1,
        "modo": modo,
        "gerado_em": datetime.now().isoformat(timespec="seconds"),
        "cartelas": cartelas,
    }
    with open(REGISTRO + ".tmp", "w", encoding="utf-8") as f:
        json.dump(dados, f, ensure_ascii=False, indent=1)
    os.replace(REGISTRO + ".tmp", REGISTRO)

MAXIMO = 200

def perguntar_quantidade():
    while True:
        resposta = input("Quantas cartelas você deseja gerar? ").strip()
        if resposta.isdigit() and 1 <= int(resposta) <= MAXIMO:
            return int(resposta)
        print(f"Digite um número de 1 a {MAXIMO}.")

def main():
    p = argparse.ArgumentParser(description="Gera as cartelas do bingo em PDF.")
    p.add_argument("--reimprimir", action="store_true", help="refaz o PDF com as mesmas cartelas")
    p.add_argument("--quantidade", type=int, help=f"de 0 a {MAXIMO} (0 = todos jogam pelo celular); sem isto, o programa pergunta")
    p.add_argument("--modo", choices=["numeros", "palavras"], default="palavras")
    op = p.parse_args()
    if op.quantidade is not None and not 0 <= op.quantidade <= MAXIMO:
        p.error(f"a quantidade vai de 0 a {MAXIMO}")
    os.makedirs("output", exist_ok=True)
    if op.reimprimir:
        try:
            with open(REGISTRO, encoding="utf-8") as f:
                dados = json.load(f)
        except FileNotFoundError:
            sys.exit("Ainda não há cartelas para reimprimir. Rode sem --reimprimir para gerar.")
        de_papel = [c for c in dados["cartelas"] if not c.get("celular")]
        if not de_papel:
            sys.exit("Todas as cartelas atuais são de celular: não há o que imprimir.")
        gerar_pdf(de_papel, dados["modo"])
        print("São as mesmas cartelas: os números e os nomes cadastrados continuam valendo.")
        return
    if op.quantidade is not None:
        gerar_novas(op.quantidade, op.modo)
        return
    if os.path.exists(REGISTRO):
        print("Atenção: já existem cartelas. Com novas, as impressas antes deixam de valer no sorteio.")
        print("Para imprimir as mesmas de novo: uv run bingo.py --reimprimir   (Ctrl+C cancela)\n")
    try:
        total = perguntar_quantidade()
        modo = "numeros" if input("Cartelas de (1) números ou (2) palavras? [2] ").strip() == "1" else "palavras"
    except (KeyboardInterrupt, EOFError):
        sys.exit("\nCancelado. Nada foi alterado.")
    gerar_novas(total, modo)

def gerar_novas(total, modo):
    print("Sorteando os números das cartelas...")
    cartelas = [{"id": i, "colunas": colunas} for i, colunas in enumerate(distribuir(total), 1)]
    guardar_anteriores()
    if cartelas:
        gerar_pdf(cartelas, modo)
    salvar_registro(cartelas, modo)
    print(f"{total} cartela(s) pronta(s). O sorteio já vai usar estas.")

if __name__ == "__main__":
    main()
