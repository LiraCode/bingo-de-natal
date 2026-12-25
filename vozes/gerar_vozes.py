"""Gera em assets/audio/ as falas do bingo com o Chatterbox. Use pelo ./vozes/gerar_vozes.sh.

Pode interromper e rodar de novo: o que já existe é pulado. Depois de cadastrar
jogadores, rode outra vez para gerar só os nomes novos.
"""
import argparse
import json
import os
import re
import sys
import time
import unicodedata
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
REFS = Path(os.environ.get("CHATTERBOX_REFS", Path.home() / "chatterbox" / "refs"))
UNID = ("zero um dois três quatro cinco seis sete oito nove dez onze doze treze catorze quinze "
        "dezesseis dezessete dezoito dezenove").split()
DEZ = " , ,vinte,trinta,quarenta,cinquenta,sessenta,setenta,oitenta,noventa".split(",")
CEM = ",cento,duzentos,trezentos,quatrocentos,quinhentos,seiscentos,setecentos,oitocentos,novecentos".split(",")


def extenso(n):
    if n < 20:
        return UNID[n]
    if n < 100:
        return DEZ[n // 10] + (f" e {UNID[n % 10]}" if n % 10 else "")
    if n == 100:
        return "cem"
    return CEM[n // 100] + (f" e {extenso(n % 100)}" if n % 100 else "")


def nome_audio(t):  # igual ao nomeAudio() do web/bingo.js
    t = "".join(c for c in unicodedata.normalize("NFKD", t) if not "\u0300" <= c <= "\u036f")
    return re.sub(r"[^a-z0-9]", "_", t.lower()).strip("_")


def ler_json(nome):
    try:
        return json.loads((BASE / "output" / nome).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}


def lista_de_falas():
    falas = {"linha": "Linha! Fez a linha! Parabéns!", "bingo": "Bingo! Temos bingo! Parabéns!", "cartela": "Cartela"}
    for nome in ler_json("nomes.json").get("nomes", {}).values():
        if nome_audio(nome):
            falas[f"nome_{nome_audio(nome)}"] = f"{nome}!"
    for n in range(1, 76):
        falas[f"num_{n:02d}"] = f"{extenso(n).capitalize()}!"
    for p in (BASE / "assets" / "dbCha.txt").read_text(encoding="utf-8").splitlines():
        if p.strip():
            falas[nome_audio(p.strip())] = f"{p.strip()[0].upper()}{p.strip()[1:]}!"
    ids = [c["id"] for c in ler_json("cartelas.json").get("cartelas", [])]
    for n in (i for i in ids if i > 75):  # até 75 o jogo junta "cartela" + o áudio do número
        falas[f"cartela_{n:02d}"] = f"Cartela {extenso(n)}!"
    return falas


# comemoração: para escolher de ouvido entre várias versões, use ./vozes/comemoracao.sh
FESTA = {"linha", "bingo"}
JEITO_FESTA = {"exaggeration": 0.8, "cfg_weight": 0.3}
JEITO_NORMAL = {"exaggeration": 0.5, "cfg_weight": 0.5}


def aparar(wav, sr):
    """Tira o silêncio das pontas e iguala o volume; None se saiu mudo."""
    import torch
    w = wav.detach().cpu().float().reshape(1, -1)
    pico = w.abs().max().item()
    if pico < 0.01:
        return None
    forte = (w[0].abs() > pico * 0.02).nonzero()
    ini = max(0, forte[0].item() - int(sr * 0.03))
    fim = min(w.shape[1], forte[-1].item() + int(sr * 0.12))
    w = w[:, ini:fim] * (0.9 / pico)
    n = min(int(sr * 0.02), w.shape[1])
    w[:, -n:] *= torch.linspace(1, 0, n)
    return w


def main():
    ap = argparse.ArgumentParser(description="Gera as falas do bingo com o Chatterbox")
    ap.add_argument("--voz", help="roberta ou fabio (padrão: a última usada, ou roberta)")
    ap.add_argument("--teste", action="store_true", help="gera só 4 falas para ouvir")
    ap.add_argument("--refazer", nargs="+", default=[], metavar="FALA", help="refaz falas pelo nome, ex.: num_47 bingo")
    ap.add_argument("--cpu", action="store_true", help="sem placa de vídeo (bem mais lento)")
    ap.add_argument("--saida", type=Path, default=BASE / "assets" / "audio", help=argparse.SUPPRESS)
    a = ap.parse_args()

    marca = a.saida / "voz.txt"
    anterior = marca.read_text().strip() if marca.exists() else ""
    a.voz = a.voz or anterior or "roberta"
    ref = REFS / f"{a.voz}-ref.wav"
    if not ref.is_file():
        sys.exit(f"Não achei a voz '{a.voz}' em {REFS}")
    falas = lista_de_falas()
    if errados := [n for n in a.refazer if n not in falas]:
        sys.exit(f"Fala desconhecida: {', '.join(errados)}")
    if a.teste:
        # em pasta separada, para não mexer nas falas que o jogo usa
        falas = {k: falas[k] for k in ("num_47", "bingo", "linha", "cartela")}
        a.saida, a.refazer = a.saida / "teste", list(falas)

    import torch
    import torchaudio as ta
    if not a.cpu and not torch.cuda.is_available():
        sys.exit("A placa de vídeo não está acessível daqui. Rode num terminal normal\n"
                 "(ou use --cpu, bem mais lento).")

    a.saida.mkdir(parents=True, exist_ok=True)
    if not a.teste and anterior and anterior != a.voz:
        print(f"Trocando a voz para {a.voz}: as falas anteriores serão refeitas.")
        for k in lista_de_falas():
            (a.saida / f"{k}.wav").unlink(missing_ok=True)
            (a.saida / f"{k}_curta.wav").unlink(missing_ok=True)
        for f in a.saida.glob("nome_*.wav"):
            f.unlink()
    if not a.teste:
        marca.write_text(a.voz)
    fila = [(k, t) for k, t in falas.items() if k in a.refazer or (not a.refazer and not (a.saida / f"{k}.wav").exists())]
    if not fila:
        print("Todas as falas já existem.")
        return

    from chatterbox.mtl_tts import ChatterboxMultilingualTTS
    print(f"Carregando o Chatterbox... ({len(fila)} falas para gerar)", flush=True)
    modelo = ChatterboxMultilingualTTS.from_pretrained(device="cpu" if a.cpu else "cuda", t3_model="v3")
    modelo.prepare_conditionals(str(ref))  # lê a voz uma vez só

    inicio, falhas = time.time(), []
    for i, (nome, texto) in enumerate(fila, 1):
        limite, melhor = 1.6 + 0.13 * len(texto), None  # fala longa demais = o modelo inventou coisa
        jeito = JEITO_FESTA if nome in FESTA else JEITO_NORMAL
        for _ in range(4):
            w = aparar(modelo.generate(texto, language_id="pt", **jeito), modelo.sr)
            if w is None or w.shape[1] < modelo.sr * 0.2:
                continue
            if melhor is None or w.shape[1] < melhor.shape[1]:
                melhor = w
            if w.shape[1] / modelo.sr <= limite:
                break
        if melhor is None:
            falhas.append(nome)
            continue
        if melhor.shape[1] / modelo.sr > limite:
            falhas.append(nome)
        tmp = a.saida / f".{nome}.tmp.wav"
        ta.save(str(tmp), melhor, modelo.sr)
        tmp.replace(a.saida / f"{nome}.wav")
        (a.saida / f"{nome}_curta.wav").unlink(missing_ok=True)  # era um pedaço da fala antiga
        resta = (time.time() - inicio) / i * (len(fila) - i)
        print(f"[{i}/{len(fila)}] {texto}  ({melhor.shape[1] / modelo.sr:.1f}s) · faltam ~{resta / 60:.0f} min", flush=True)
    print(f"\nPronto. Áudios em {a.saida}")
    if falhas and not a.teste:
        print("Ouça estas, podem ter saído estranhas. Para refazer:\n  ./vozes/gerar_vozes.sh --refazer " + " ".join(falhas))


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nInterrompido. Rode de novo para continuar de onde parou.")
