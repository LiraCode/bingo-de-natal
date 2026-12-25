"""Escolha de ouvido do "Bingo!" e do "Linha!". Use pelo ./vozes/comemoracao.sh.

A entonação pode vir da sua gravação (o Chatterbox troca só a voz) ou de várias versões geradas.
Nada em assets/audio/ muda até você escolher uma versão.
"""
import argparse
import os
import shutil
import signal
import subprocess
import sys
from pathlib import Path

from gerar_vozes import BASE, REFS, aparar

FRASES = {
    "bingo": ["Bingo! Temos bingo! Parabéns!", "É bingo! É bingo! Que maravilha!", "Bingo! Bateu a cartela cheia! Parabéns!"],
    "linha": ["Linha! Fez a linha! Parabéns!", "Olha a linha! Que maravilha!", "Linha! Saiu a primeira linha! Parabéns!"],
}
JEITOS = [(0.7, 0.3), (1.0, 0.3)]
TOCADOR = os.environ.get("TOCADOR", "pw-play")


def perguntar(texto):
    try:
        return input(texto).strip().lower()
    except EOFError:
        sys.exit("\nSaindo sem mudar mais nada.")


def gravar(fala, destino):
    perguntar(f"\nAperte ENTER e grite a comemoração de {fala.upper()}. ENTER de novo para parar. ")
    p = subprocess.Popen(["pw-record", "--rate", "48000", "--channels", "1", str(destino)])
    perguntar("● gravando... ")
    p.send_signal(signal.SIGINT)
    p.wait()


def pedacos(wav):
    """Divide a fala nas pausas: [(início, fim)] em segundos."""
    import librosa
    y, sr = librosa.load(str(wav), sr=None)
    partes = []
    for ini, fim in librosa.effects.split(y, top_db=30, frame_length=2048, hop_length=256):
        if partes and ini / sr - partes[-1][1] < 0.08:
            partes[-1][1] = fim / sr
        else:
            partes.append([ini / sr, fim / sr])
    return [(max(0, i - 0.04), f + 0.06) for i, f in partes if f - i > 0.25]


def escolher_repeticao(wav, fala):
    """Grava <fala>_curta.wav: o pedaço que o jogo repete enquanto a música toca."""
    curta = wav.with_name(f"{fala}_curta.wav")
    curta.unlink(missing_ok=True)  # era um pedaço da fala antiga
    partes = pedacos(wav)
    if len(partes) < 2:
        return
    print("\nQual pedaço o jogo repete durante a música?")
    teste = wav.parent / "opcoes" / f"{fala}_pedaco.wav"
    i = 0
    while True:
        ini, fim = partes[i]
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-ss", str(ini), "-to", str(fim), str(teste)], check=True)
        print(f"Pedaço {i + 1} de {len(partes)}")
        subprocess.run([TOCADOR, str(teste)])
        r = perguntar("ENTER próximo · r ouve de novo · s repete este · t repete a frase toda: ")
        if r == "s":
            shutil.move(teste, curta)
            return
        if r == "t":
            teste.unlink(missing_ok=True)
            return
        if r != "r":
            i = (i + 1) % len(partes)


def main():
    ap = argparse.ArgumentParser(description="Escolhe as falas de comemoração")
    ap.add_argument("--voz", help="roberta ou fabio (padrão: a que o jogo já usa)")
    ap.add_argument("--arquivo", nargs=2, metavar=("FALA", "AUDIO"), help="usa um áudio pronto, ex.: bingo grito.m4a")
    ap.add_argument("--cpu", action="store_true", help="sem placa de vídeo (bem mais lento)")
    ap.add_argument("--saida", type=Path, default=BASE / "assets" / "audio", help=argparse.SUPPRESS)
    a = ap.parse_args()

    marca = a.saida / "voz.txt"
    voz = a.voz or (marca.read_text().strip() if marca.exists() else "") or "roberta"
    ref = REFS / f"{voz}-ref.wav"
    if not ref.is_file():
        sys.exit(f"Não achei a voz '{voz}' em {REFS}")
    pasta = a.saida / "opcoes"
    pasta.mkdir(parents=True, exist_ok=True)

    gravacoes = {}  # fala -> wav com a sua entonação
    if a.arquivo:
        fala, origem = a.arquivo
        if fala not in FRASES:
            sys.exit(f"A fala tem que ser bingo ou linha, não '{fala}'.")
        if not Path(origem).is_file():
            sys.exit(f"Não achei o áudio {origem}\nGrave um áudio gritando e passe o caminho dele, ou rode só ./vozes/comemoracao.sh para gravar pelo microfone.")
        falas = [fala]
        gravacoes[fala] = pasta / f"{fala}_gravacao.wav"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", origem, "-ac", "1", "-ar", "48000", str(gravacoes[fala])], check=True)
    else:
        q = perguntar("Qual fala? [1] bingo e linha  [2] só bingo  [3] só linha: ")
        falas = {"2": ["bingo"], "3": ["linha"]}.get(q, ["bingo", "linha"])
        if perguntar("Entonação: [1] gravar a minha  [2] ouvir versões do Chatterbox: ") != "2":
            for fala in falas:
                gravacoes[fala] = pasta / f"{fala}_gravacao.wav"
                gravar(fala, gravacoes[fala])

    import torch
    import torchaudio as ta
    if not a.cpu and not torch.cuda.is_available():
        sys.exit("A placa de vídeo não está acessível daqui. Rode num terminal normal.")
    from chatterbox.mtl_tts import ChatterboxMultilingualTTS
    from chatterbox.vc import ChatterboxVC
    print("Carregando o Chatterbox...", flush=True)
    aparelho = "cpu" if a.cpu else "cuda"
    modelo = ChatterboxMultilingualTTS.from_pretrained(device=aparelho, t3_model="v3")
    modelo.prepare_conditionals(str(ref))
    conversor = ChatterboxVC(modelo.s3gen, aparelho)
    if gravacoes:
        conversor.set_target_voice(str(ref))

    for fala in falas:
        opcoes = []

        def guardar(wav, sr, descricao):
            w = aparar(wav, sr)
            if w is None:
                return
            arq = pasta / f"{fala}_{len(opcoes) + 1}.wav"
            ta.save(str(arq), w, sr)
            opcoes.append((arq, descricao))
            print(f"  {fala} {len(opcoes)} pronta", flush=True)

        if fala in gravacoes:
            for _ in range(2):
                guardar(conversor.generate(str(gravacoes[fala])), conversor.sr, f"sua entonação na voz de {voz}")
            import librosa
            y, sr = librosa.load(str(gravacoes[fala]), sr=None)
            guardar(torch.from_numpy(y), sr, "a sua própria voz")
        else:
            for frase in FRASES[fala]:
                for ex, cfg in JEITOS:
                    guardar(modelo.generate(frase, language_id="pt", exaggeration=ex, cfg_weight=cfg), modelo.sr, frase)
        if not opcoes:
            print(f"A gravação de {fala} saiu muda. Confira o microfone.")
            continue

        i = 0
        while True:
            arq, descricao = opcoes[i]
            print(f"\n{fala.upper()} {i + 1} de {len(opcoes)}: {descricao}")
            subprocess.run([TOCADOR, str(arq)])
            r = perguntar("ENTER próxima · r repete · s usa esta · n não troca: ")
            if r == "s":
                shutil.copyfile(arq, a.saida / f"{fala}.wav")
                print(f"O jogo vai usar esta em {fala.upper()}.")
                escolher_repeticao(a.saida / f"{fala}.wav", fala)
                break
            if r == "n":
                break
            if r != "r":
                i = (i + 1) % len(opcoes)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nInterrompido.")
