"""Sorteio de Bingo animado (Linux e Windows).

Teclas:  ESPAÇO = sortear   |   ESC = sair   |   F11 = alternar tela cheia
Uso:     uv run --group pygame legacy/Sorteio.py [--arquivo assets/dbCha.txt] [--sem-voz] [--janela]
"""
import argparse
import math
import os
import random
import shutil
import subprocess
import sys
import threading
from pathlib import Path

import pygame

BASE = Path(__file__).resolve().parents[1]
LARGURA, ALTURA = 1920, 1080

# Cores
BRANCO = (255, 255, 255)
PRETO = (0, 0, 0)
DOURADO = (255, 205, 60)
CORES_COLUNA = {  # B I N G O
    "B": (40, 110, 230),
    "I": (220, 50, 60),
    "N": (150, 70, 200),
    "G": (30, 170, 80),
    "O": (245, 170, 20),
}
PALETA = list(CORES_COLUNA.values()) + [(230, 80, 150), (20, 170, 190)]
CONFETE = [(255, 60, 60), (255, 205, 60), (60, 200, 90), (70, 150, 255), (255, 255, 255), (230, 90, 200)]


# --------------------------------------------------------------------------- utilidades
def carregar_dicionario(caminho):
    with open(caminho, "r", encoding="utf-8") as arquivo:
        linhas = [l.strip() for l in arquivo if l.strip()]
    return {i + 1: linha for i, linha in enumerate(linhas)}


_fontes = {}


def fonte(tamanho, negrito=True):
    chave = (tamanho, negrito)
    if chave not in _fontes:
        _fontes[chave] = pygame.font.SysFont("arial,liberationsans,dejavusans,freesans", tamanho, bold=negrito)
    return _fontes[chave]


def quebrar_texto(texto, fnt, largura_max):
    linhas, atual = [], ""
    for palavra in texto.split():
        teste = f"{atual} {palavra}".strip()
        if fnt.size(teste)[0] <= largura_max or not atual:
            atual = teste
        else:
            linhas.append(atual)
            atual = palavra
    if atual:
        linhas.append(atual)
    return linhas


def texto_ajustado(texto, largura_max, altura_max, tam_max, tam_min=14):
    """Escolhe o maior tamanho de fonte em que o texto (com quebra) cabe na caixa."""
    for tam in range(tam_max, tam_min - 1, -2):
        fnt = fonte(tam)
        linhas = quebrar_texto(texto, fnt, largura_max)
        alt = len(linhas) * fnt.get_linesize()
        if alt <= altura_max and all(fnt.size(l)[0] <= largura_max for l in linhas):
            return fnt, linhas
    fnt = fonte(tam_min)
    return fnt, quebrar_texto(texto, fnt, largura_max)


def blit_linhas(destino, fnt, linhas, centro, cor, sombra=True):
    alt_linha = fnt.get_linesize()
    y = centro[1] - alt_linha * len(linhas) / 2
    for linha in linhas:
        if sombra:
            s = fnt.render(linha, True, PRETO)
            s.set_alpha(150)
            destino.blit(s, s.get_rect(midtop=(centro[0] + 3, y + 3)))
        superficie = fnt.render(linha, True, cor)
        destino.blit(superficie, superficie.get_rect(midtop=(centro[0], y)))
        y += alt_linha


def ease_out_back(t, s=1.4):
    t -= 1
    return t * t * ((s + 1) * t + s) + 1


def ease_in_out(t):
    return 0.5 - 0.5 * math.cos(math.pi * max(0.0, min(1.0, t)))


def clarear(cor, f):
    return tuple(min(255, int(c + (255 - c) * f)) for c in cor)


def escurecer(cor, f):
    return tuple(int(c * (1 - f)) for c in cor)


_cache_bolas = {}


def sprite_bola(cor, raio):
    """Bola de bingo brilhante (cor, círculo branco central, reflexo)."""
    raio = max(2, int(raio))
    chave = (cor, raio)
    if chave in _cache_bolas:
        return _cache_bolas[chave]
    d = raio * 2 + 4
    s = pygame.Surface((d, d), pygame.SRCALPHA)
    c = (d // 2, d // 2)
    # gradiente radial simples
    passos = max(6, raio // 3)
    for i in range(passos):
        f = i / passos
        r = int(raio * (1 - f * 0.85))
        cor_i = clarear(escurecer(cor, 0.35), f * 0.9) if f > 0 else escurecer(cor, 0.35)
        off = int(raio * 0.25 * f)
        pygame.draw.circle(s, cor_i, (c[0] - off, c[1] - off), r)
    pygame.draw.circle(s, cor, c, int(raio * 0.92), max(1, raio // 12))
    pygame.draw.circle(s, (250, 250, 250), c, int(raio * 0.6))
    pygame.draw.circle(s, escurecer(cor, 0.2), c, int(raio * 0.6), max(1, raio // 25))
    # reflexo
    brilho = pygame.Surface((d, d), pygame.SRCALPHA)
    pygame.draw.ellipse(brilho, (255, 255, 255, 110),
                        (c[0] - raio * 0.7, c[1] - raio * 0.85, raio * 0.9, raio * 0.5))
    s.blit(brilho, (0, 0))
    if len(_cache_bolas) > 400:
        _cache_bolas.clear()
    _cache_bolas[chave] = s
    return s


# --------------------------------------------------------------------------- voz
PASTA_AUDIO = BASE / "assets" / "audio"
_UNIDADES = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez",
             "onze", "doze", "treze", "catorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"]
_DEZENAS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"]


def numero_por_extenso(n):
    if n < 20:
        return _UNIDADES[n]
    d, u = divmod(n, 10)
    return _DEZENAS[d] + ("" if u == 0 else " e " + _UNIDADES[u])


def nome_audio(texto):
    """Nome do arquivo .wav para um texto: 'Luz do mundo' -> 'luz_do_mundo'."""
    import unicodedata
    t = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode().lower()
    return "".join(c if c.isalnum() else "_" for c in t).strip("_")


class Voz:
    """Toca os áudios gerados pela IA (Chatterbox) em assets/audio/<nome>.wav.
    Se o arquivo não existir, fala com espeak-ng / pyttsx3."""

    def __init__(self, ativa=True):
        self._falando_tts = False
        self.canal = None
        self.cmd = None
        self.pyttsx3 = None
        self.ativa = ativa
        if not ativa:
            return
        try:
            if not pygame.mixer.get_init():
                pygame.mixer.init()
        except pygame.error as e:
            print("Aviso: sem saída de áudio:", e)
        for exe in ("espeak-ng", "espeak"):
            if shutil.which(exe):
                self.cmd = [exe, "-v", "pt-br", "-s", "150", "-a", "200"]
                break
        if self.cmd is None:
            try:
                import pyttsx3
                self.pyttsx3 = pyttsx3
            except ImportError:
                pass

    @property
    def falando(self):
        return self._falando_tts or (self.canal is not None and self.canal.get_busy())

    def falar(self, texto, arquivo=None):
        """texto: o que dizer; arquivo: nome do .wav (sem extensão) em assets/audio."""
        if not self.ativa:
            return
        wav = PASTA_AUDIO / f"{arquivo or nome_audio(texto)}.wav"
        if wav.exists() and pygame.mixer.get_init():
            try:
                self.canal = pygame.mixer.Sound(str(wav)).play()
                return
            except pygame.error as e:
                print("Erro ao tocar", wav.name, e)
        if self.cmd or self.pyttsx3:
            threading.Thread(target=self._falar_tts, args=(texto,), daemon=True).start()

    def _falar_tts(self, texto):
        self._falando_tts = True
        try:
            if self.cmd:
                subprocess.run(self.cmd + [texto], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            else:
                engine = self.pyttsx3.init()
                engine.setProperty("rate", 150)
                for v in engine.getProperty("voices"):
                    if "portug" in (v.id + str(v.name)).lower():
                        engine.setProperty("voice", v.id)
                        break
                engine.say(texto)
                engine.runAndWait()
        except Exception as e:  # nunca derrubar o sorteio por causa da voz
            print("Erro na voz:", e)
        finally:
            self._falando_tts = False


# --------------------------------------------------------------------------- fundo
class Fundo:
    """Vídeo em loop (OpenCV) ou, na falta dele, um gradiente com neve."""

    def __init__(self, caminho):
        self.cap = None
        self.frame = None
        self.acum = 0.0
        try:
            import cv2
            self.cv2 = cv2
            cap = cv2.VideoCapture(str(caminho))
            if cap.isOpened():
                self.cap = cap
                self.intervalo = 1.0 / (cap.get(cv2.CAP_PROP_FPS) or 30)
                self._ler()
        except ImportError:
            print("Aviso: opencv não instalado; usando fundo animado sem vídeo.")
        if self.cap is None:
            self.gradiente = pygame.Surface((LARGURA, ALTURA))
            for y in range(ALTURA):
                f = y / ALTURA
                pygame.draw.line(self.gradiente, (int(120 - 80 * f), int(10 + 20 * f), int(25 + 30 * f)),
                                 (0, y), (LARGURA, y))
            self.neve = [[random.uniform(0, LARGURA), random.uniform(0, ALTURA), random.uniform(1, 4)]
                         for _ in range(220)]

    def _ler(self):
        ok, img = self.cap.read()
        if not ok:
            self.cap.set(self.cv2.CAP_PROP_POS_FRAMES, 0)
            ok, img = self.cap.read()
            if not ok:
                return
        if img.shape[1] != LARGURA or img.shape[0] != ALTURA:
            img = self.cv2.resize(img, (LARGURA, ALTURA))
        self.frame = pygame.image.frombuffer(img.tobytes(), (LARGURA, ALTURA), "BGR")

    def atualizar(self, dt):
        if self.cap is not None:
            self.acum += dt
            pulos = 0
            while self.acum >= self.intervalo and pulos < 3:
                self.acum -= self.intervalo
                pulos += 1
                self._ler()
            self.acum = min(self.acum, self.intervalo)
        else:
            for floco in self.neve:
                floco[1] += floco[2] * 40 * dt
                floco[0] += math.sin(floco[1] / 60) * 0.4
                if floco[1] > ALTURA:
                    floco[0], floco[1] = random.uniform(0, LARGURA), -5

    def desenhar(self, tela):
        if self.cap is not None and self.frame is not None:
            tela.blit(self.frame, (0, 0))
        else:
            tela.blit(self.gradiente, (0, 0))
            for x, y, r in self.neve:
                pygame.draw.circle(tela, (255, 255, 255), (int(x), int(y)), int(r))


# --------------------------------------------------------------------------- globo
class Globo:
    """Globo de bingo com bolas que quicam e giram."""

    def __init__(self, centro, raio, cores):
        self.cx, self.cy = centro
        self.R = raio
        self.r = 24
        self.rot = 0.0
        self.vel_rot = 0.4
        self.giro = 0.0  # 0..1 intensidade do giro
        self.bolas = []
        for cor in cores:
            ang = random.uniform(0, math.tau)
            dist = random.uniform(0, self.R - self.r - 5)
            self.bolas.append({"p": [math.cos(ang) * dist, math.sin(ang) * dist],
                               "v": [0.0, 0.0], "cor": cor})
        # boca de saída (embaixo, à direita)
        ang = math.radians(50)
        self.saida = (self.cx + math.cos(ang) * self.R, self.cy + math.sin(ang) * self.R)

    def remover_bola(self):
        if self.bolas:
            # tira a bola mais próxima da saída
            sx, sy = self.saida[0] - self.cx, self.saida[1] - self.cy
            b = min(self.bolas, key=lambda b: (b["p"][0] - sx) ** 2 + (b["p"][1] - sy) ** 2)
            self.bolas.remove(b)
            return b["cor"]
        return None

    def atualizar(self, dt):
        dt = min(dt, 1 / 30)
        self.vel_rot = 0.4 + 9.0 * self.giro
        self.rot += self.vel_rot * dt
        lim = self.R - self.r - 6
        sub = 3
        h = dt / sub
        for _ in range(sub):
            for b in self.bolas:
                p, v = b["p"], b["v"]
                d = math.hypot(*p) or 1.0
                # gravidade
                v[1] += 1500 * (1 - 0.7 * self.giro) * h
                if self.giro > 0:
                    # redemoinho tangencial + chacoalhada
                    tx, ty = -p[1] / d, p[0] / d
                    forca = 5200 * self.giro * (0.4 + d / self.R)
                    v[0] += tx * forca * h + random.uniform(-1, 1) * 2600 * self.giro * h
                    v[1] += ty * forca * h + random.uniform(-1, 1) * 2600 * self.giro * h
                v[0] *= 1 - 0.9 * h
                v[1] *= 1 - 0.9 * h
                p[0] += v[0] * h
                p[1] += v[1] * h
                d = math.hypot(*p)
                if d > lim:
                    nx, ny = p[0] / d, p[1] / d
                    p[0], p[1] = nx * lim, ny * lim
                    vn = v[0] * nx + v[1] * ny
                    if vn > 0:
                        rest = 0.55 + 0.35 * self.giro
                        v[0] -= (1 + rest) * vn * nx
                        v[1] -= (1 + rest) * vn * ny
                        # atrito na parede
                        v[0] *= 0.97
                        v[1] *= 0.97
            # colisões entre bolas
            n = len(self.bolas)
            dmin = self.r * 2
            for i in range(n):
                a = self.bolas[i]
                for j in range(i + 1, n):
                    b = self.bolas[j]
                    dx = b["p"][0] - a["p"][0]
                    dy = b["p"][1] - a["p"][1]
                    d2 = dx * dx + dy * dy
                    if 0 < d2 < dmin * dmin:
                        d = math.sqrt(d2)
                        nx, ny = dx / d, dy / d
                        sobre = (dmin - d) / 2
                        a["p"][0] -= nx * sobre
                        a["p"][1] -= ny * sobre
                        b["p"][0] += nx * sobre
                        b["p"][1] += ny * sobre
                        rv = (b["v"][0] - a["v"][0]) * nx + (b["v"][1] - a["v"][1]) * ny
                        if rv < 0:
                            imp = -rv * 0.9
                            a["v"][0] -= imp * nx
                            a["v"][1] -= imp * ny
                            b["v"][0] += imp * nx
                            b["v"][1] += imp * ny

    def desenhar(self, tela):
        cx, cy, R = self.cx, self.cy, self.R
        # suporte
        pygame.draw.polygon(tela, (110, 70, 30), [(cx - 170, cy + R + 150), (cx + 170, cy + R + 150),
                                                   (cx + 110, cy + R + 95), (cx - 110, cy + R + 95)])
        pygame.draw.polygon(tela, (70, 40, 15), [(cx - 170, cy + R + 150), (cx + 170, cy + R + 150),
                                                  (cx + 170, cy + R + 165), (cx - 170, cy + R + 165)])
        pygame.draw.rect(tela, (190, 150, 60), (cx - 14, cy + R - 10, 28, 110), border_radius=6)
        # eixo lateral + manivela girando
        pygame.draw.line(tela, (200, 160, 70), (cx - R - 30, cy), (cx + R + 30, cy), 10)
        ang = self.rot * 1.2
        mx, my = cx + R + 30, cy
        px, py = mx + math.cos(ang) * 55, my + math.sin(ang) * 55
        pygame.draw.line(tela, (200, 160, 70), (mx, my), (px, py), 10)
        pygame.draw.circle(tela, (160, 30, 30), (int(px), int(py)), 16)
        pygame.draw.circle(tela, (200, 160, 70), (int(mx), int(my)), 14)

        # vidro (fundo)
        vidro = pygame.Surface((R * 2 + 20, R * 2 + 20), pygame.SRCALPHA)
        pygame.draw.circle(vidro, (180, 220, 255, 55), (R + 10, R + 10), R)
        tela.blit(vidro, (cx - R - 10, cy - R - 10))
        # meridianos de trás
        self._meridianos(tela, frente=False)
        # bolas
        for b in sorted(self.bolas, key=lambda b: b["p"][1]):
            spr = sprite_bola(b["cor"], self.r)
            tela.blit(spr, spr.get_rect(center=(cx + b["p"][0], cy + b["p"][1])))
        # meridianos da frente e aro
        self._meridianos(tela, frente=True)
        pygame.draw.ellipse(tela, (230, 190, 90), (cx - R, cy - R * 0.18, R * 2, R * 0.36), 3)
        pygame.draw.circle(tela, (230, 190, 90), (cx, cy), R, 7)
        pygame.draw.circle(tela, (255, 235, 160), (cx, cy), R - 5, 2)
        # reflexo do vidro
        brilho = pygame.Surface((R * 2, R * 2), pygame.SRCALPHA)
        pygame.draw.ellipse(brilho, (255, 255, 255, 50), (R * 0.35, R * 0.18, R * 0.7, R * 0.4))
        tela.blit(brilho, (cx - R, cy - R))
        # boca de saída
        sx, sy = self.saida
        pygame.draw.circle(tela, (90, 60, 20), (int(sx), int(sy)), 34)
        pygame.draw.circle(tela, (230, 190, 90), (int(sx), int(sy)), 34, 6)
        pygame.draw.circle(tela, (30, 20, 5), (int(sx), int(sy)), 22)

    def _meridianos(self, tela, frente):
        cx, cy, R = self.cx, self.cy, self.R
        n = 6
        for i in range(n):
            th = self.rot + i * math.pi / n
            # metade de trás quando sin(th) < 0
            lado_frente = math.sin(th) >= 0
            if lado_frente != frente:
                continue
            w = abs(math.cos(th)) * R
            cor = (240, 200, 100) if frente else (140, 110, 60)
            if w < 3:
                pygame.draw.line(tela, cor, (cx, cy - R), (cx, cy + R), 3)
            else:
                pygame.draw.ellipse(tela, cor, (cx - w, cy - R, w * 2, R * 2), 3 if frente else 2)


# --------------------------------------------------------------------------- confete
class Confete:
    def __init__(self):
        self.p = []

    def explodir(self, x, y, n=160):
        for _ in range(n):
            ang = random.uniform(0, math.tau)
            vel = random.uniform(250, 900)
            self.p.append({"x": x, "y": y, "vx": math.cos(ang) * vel, "vy": math.sin(ang) * vel - 300,
                           "vida": random.uniform(1.2, 2.4), "t": 0.0, "cor": random.choice(CONFETE),
                           "tam": random.uniform(6, 13), "rot": random.uniform(0, 6), "vr": random.uniform(-10, 10)})

    def atualizar(self, dt):
        for c in self.p:
            c["t"] += dt
            c["vy"] += 900 * dt
            c["vx"] *= 1 - 1.5 * dt
            c["vy"] *= 1 - 1.0 * dt
            c["x"] += c["vx"] * dt
            c["y"] += c["vy"] * dt
            c["rot"] += c["vr"] * dt
        self.p = [c for c in self.p if c["t"] < c["vida"]]

    def desenhar(self, tela):
        for c in self.p:
            w = c["tam"] * abs(math.cos(c["rot"])) + 2
            h = c["tam"] * 0.6
            alpha = 1 - c["t"] / c["vida"]
            cor = tuple(int(v * (0.4 + 0.6 * alpha)) for v in c["cor"])
            pygame.draw.rect(tela, cor, (c["x"] - w / 2, c["y"] - h / 2, w, h))


# --------------------------------------------------------------------------- botão
class Botao:
    def __init__(self, texto, rect, cor, tam=56):
        self.texto, self.rect, self.cor, self.tam = texto, pygame.Rect(rect), cor, tam
        self.ativo = True

    def desenhar(self, tela, mouse):
        hover = self.ativo and self.rect.collidepoint(mouse)
        cor = clarear(self.cor, 0.25) if hover else self.cor
        if not self.ativo:
            cor = (90, 90, 90)
        sombra = self.rect.move(0, 6)
        pygame.draw.rect(tela, escurecer(cor, 0.5), sombra, border_radius=22)
        pygame.draw.rect(tela, cor, self.rect, border_radius=22)
        pygame.draw.rect(tela, clarear(cor, 0.5), self.rect, 3, border_radius=22)
        s = fonte(self.tam).render(self.texto, True, BRANCO)
        tela.blit(s, s.get_rect(center=self.rect.center))

    def clicado(self, evento):
        return (self.ativo and evento.type == pygame.MOUSEBUTTONDOWN and evento.button == 1
                and self.rect.collidepoint(evento.pos))


_cache_rotulos = {}


def rotulo_bola(texto, letra, raio, cor):
    chave = (texto, letra, raio, cor)
    if chave in _cache_rotulos:
        return _cache_rotulos[chave]
    d = raio * 2
    s = pygame.Surface((d, d), pygame.SRCALPHA)
    interno = raio * 0.6
    if letra:
        fl = fonte(max(8, int(raio * 0.3)))
        t = fl.render(letra, True, escurecer(cor, 0.15))
        s.blit(t, t.get_rect(center=(raio, raio - interno * 0.58)))
        tam = int(raio * (0.62 if len(texto) < 3 else 0.5))
        fn = fonte(max(8, tam))
        t = fn.render(texto, True, (25, 25, 25))
        s.blit(t, t.get_rect(center=(raio, raio + interno * 0.16)))
    else:
        tam = int(raio * (0.66 if len(texto) < 3 else 0.52))
        fn = fonte(max(8, tam))
        t = fn.render(texto, True, (25, 25, 25))
        s.blit(t, t.get_rect(center=(raio, raio)))
    if len(_cache_rotulos) > 800:
        _cache_rotulos.clear()
    _cache_rotulos[chave] = s
    return s


def desenhar_bola(tela, cor, centro, raio, texto=None, letra=None, angulo=0.0, alpha=255):
    raio = max(2, int(raio))
    spr = sprite_bola(cor, raio)
    if alpha < 255:
        spr = spr.copy()
        spr.set_alpha(alpha)
    tela.blit(spr, spr.get_rect(center=(int(centro[0]), int(centro[1]))))
    if texto is None or raio < 10:
        return
    lab = rotulo_bola(texto, letra, raio, cor)
    ang = angulo % 360
    if ang > 0.5:
        lab = pygame.transform.rotate(lab, ang)
    if alpha < 255:
        lab = lab.copy()
        lab.set_alpha(alpha)
    tela.blit(lab, lab.get_rect(center=(int(centro[0]), int(centro[1]))))


def bezier(p, t):
    """Bezier cúbica: p = 4 pontos."""
    u = 1 - t
    return (u ** 3 * p[0][0] + 3 * u * u * t * p[1][0] + 3 * u * t * t * p[2][0] + t ** 3 * p[3][0],
            u ** 3 * p[0][1] + 3 * u * u * t * p[1][1] + 3 * u * t * t * p[2][1] + t ** 3 * p[3][1])


# --------------------------------------------------------------------------- aplicação
class Sorteio:
    """Fluxo de cada bola (estilo video-bingo):
    globo gira -> bola sobe pelo cano -> aparece girando no visor -> cai no tubo
    -> quando o tubo enche, a bola mais antiga sai por baixo e rola até a bandeja."""

    TEMPO_GIRO = 2.0
    TEMPO_SUBIDA = 0.75
    TEMPO_REVELA = 1.0
    PAUSA_VISOR = 0.35

    # geometria
    VISOR = (900, 185)
    R_VISOR = 140
    R_TUBO = 28
    TUBO_X = 900
    TUBO_TOPO = 372
    TUBO_BASE = 884
    BANDEJA_Y = (944, 1000)
    BANDEJA_X0 = 70
    BANDEJA_PASSO = 46
    R_BANDEJA = 22

    def __init__(self, tela, voz, arquivo_palavras):
        self.tela = tela
        self.voz = voz
        self.arquivo = arquivo_palavras
        self.fundo = Fundo(BASE / "assets" / "Natal.mp4")
        self.confete = Confete()
        self.estado = "menu"
        self.executando = True
        self.t = 0.0
        self.bt_numeros = Botao("Bingo Números (75)", (LARGURA // 2 - 620, ALTURA // 2, 580, 110), (0, 150, 60))
        self.bt_palavras = Botao("Bingo Palavras", (LARGURA // 2 + 40, ALTURA // 2, 580, 110), (190, 30, 40))
        self.bt_sair = Botao("X", (LARGURA - 80, 10, 70, 70), (150, 20, 20), 44)
        self.cap_tubo = int((self.TUBO_BASE - self.TUBO_TOPO) // (self.R_TUBO * 2 + 2))
        self.por_linha = int((LARGURA - 2 * self.BANDEJA_X0) // self.BANDEJA_PASSO)
        logo = BASE / "assets" / "logo.png"
        self.logo = None
        if logo.exists():
            img = pygame.image.load(str(logo)).convert_alpha()
            esc = 220 / img.get_height()
            self.logo = pygame.transform.smoothscale(img, (int(img.get_width() * esc), 220))

    # ---------------------------------------------------------------- configuração do jogo
    def iniciar(self, numeros):
        self.is_numeros = numeros
        if numeros:
            self.itens = {i: str(i) for i in range(1, 76)}
        else:
            self.itens = carregar_dicionario(self.arquivo)
        self.sorteados = []
        self.atual = None
        cores = [self.cor_item(k) for k in self.itens]
        random.shuffle(cores)
        self.globo = Globo((330, 430), 215, cores[:40])
        self.globo.r = 22
        self.globo.saida = (self.globo.cx, self.globo.cy - self.globo.R)
        gx, gy = self.globo.saida
        vx, vy = self.VISOR
        self.cano = [(gx, gy), (gx, gy - 190), (vx - 330, vy - 150), (vx - self.R_VISOR + 10, vy)]
        self.tubo = []       # bolas no tubo, índice 0 = embaixo
        self.bandeja = []    # bolas paradas na bandeja
        self.moveis = []     # bolas saindo do tubo
        self.bt_sortear = Botao("SORTEAR", (330 - 200, 810, 400, 92), (0, 150, 60), 58)
        self.estado = "parado"
        self.t_estado = 0.0
        self.t_palavra = 0.0

    def letra(self, n):
        return "BINGO"[(n - 1) // 15]

    def cor_item(self, chave):
        if self.is_numeros:
            return CORES_COLUNA[self.letra(chave)]
        return PALETA[(chave - 1) % len(PALETA)]

    def rotulo(self, chave):
        return f"{self.letra(chave)} {chave}" if self.is_numeros else self.itens[chave]

    def texto_bola(self, chave):
        """(texto, letra) impressos na bola."""
        if self.is_numeros:
            return str(chave), self.letra(chave)
        return str(self.sorteados.index(chave) + 1) if chave in self.sorteados else "?", None

    def pode_sortear(self):
        return (self.estado == "parado" and not self.voz.falando
                and len(self.sorteados) < len(self.itens))

    def sortear(self):
        if not self.pode_sortear():
            return
        disponiveis = [k for k in self.itens if k not in self.sorteados]
        self.proximo = random.choice(disponiveis)
        self.estado = "girando"
        self.t_estado = 0.0

    # ---------------------------------------------------------------- laço
    def eventos(self):
        for ev in pygame.event.get():
            if ev.type == pygame.QUIT:
                self.executando = False
            elif ev.type == pygame.KEYDOWN:
                if ev.key == pygame.K_ESCAPE:
                    self.executando = False
                elif ev.key == pygame.K_F11:
                    pygame.display.toggle_fullscreen()
                elif self.estado == "menu":
                    if ev.key in (pygame.K_1, pygame.K_KP1):
                        self.iniciar(True)
                    elif ev.key in (pygame.K_2, pygame.K_KP2):
                        self.iniciar(False)
                elif ev.key in (pygame.K_SPACE, pygame.K_RETURN):
                    self.sortear()
            if self.bt_sair.clicado(ev):
                self.executando = False
            elif self.estado == "menu":
                if self.bt_numeros.clicado(ev):
                    self.iniciar(True)
                elif self.bt_palavras.clicado(ev):
                    self.iniciar(False)
            elif self.bt_sortear.clicado(ev):
                self.sortear()

    def y_slot(self, i):
        return self.TUBO_BASE - self.R_TUBO - i * (self.R_TUBO * 2 + 2)

    def slot_bandeja(self, i):
        linha, col = divmod(i, self.por_linha)
        return (self.BANDEJA_X0 + self.R_BANDEJA + col * self.BANDEJA_PASSO,
                self.BANDEJA_Y[min(linha, len(self.BANDEJA_Y) - 1)])

    def soltar_no_tubo(self, chave):
        if len(self.tubo) >= self.cap_tubo:
            velha = self.tubo.pop(0)
            m = {"chave": velha["chave"], "x": float(self.TUBO_X), "y": velha["y"], "vy": 0.0,
                 "ang": 0.0, "fase": "cai"}
            if self.is_numeros:
                m["slot"] = len(self.bandeja) + sum(1 for o in self.moveis if "slot" in o)
                m["alvo"] = self.slot_bandeja(m["slot"])
            self.moveis.append(m)
        self.tubo.append({"chave": chave, "y": float(self.VISOR[1] + self.R_VISOR - 10), "vy": 250.0})

    def atualizar(self, dt):
        self.t += dt
        self.fundo.atualizar(dt)
        self.confete.atualizar(dt)
        if self.estado == "menu":
            return
        dt = min(dt, 1 / 20)
        self.t_estado += dt
        self.t_palavra += dt
        if self.estado == "girando":
            f = self.t_estado / self.TEMPO_GIRO
            self.globo.giro = min(1.0, self.t_estado / 0.35) * (1 - ease_in_out((f - 0.7) / 0.3))
            if self.t_estado >= self.TEMPO_GIRO:
                self.globo.giro = 0.0
                self.globo.remover_bola()
                restantes = len(self.itens) - len(self.sorteados) - 1
                if len(self.globo.bolas) < min(40, restantes):
                    self.globo.bolas.append({"p": [0.0, self.globo.R * 0.4], "v": [0.0, 0.0],
                                             "cor": self.cor_item(random.choice(list(self.itens)))})
                self.estado, self.t_estado = "subindo", 0.0
        elif self.estado == "subindo":
            if self.t_estado >= self.TEMPO_SUBIDA:
                self.atual = self.proximo
                self.sorteados.append(self.atual)
                self.estado, self.t_estado = "revelando", 0.0
                self.t_palavra = 0.0
        elif self.estado == "revelando":
            if self.t_estado >= self.TEMPO_REVELA * 0.8 and not getattr(self, "_estourou", False):
                self._estourou = True
                self.confete.explodir(*self.VISOR, n=140)
                if self.is_numeros:
                    n = self.atual
                    self.voz.falar(f"{self.letra(n)}, {numero_por_extenso(n)}!", f"num_{n:02d}")
                else:
                    self.voz.falar(self.itens[self.atual])
            if self.t_estado >= self.TEMPO_REVELA + self.PAUSA_VISOR:
                self._estourou = False
                self.soltar_no_tubo(self.atual)
                self.estado, self.t_estado = "caindo", 0.0
        elif self.estado == "caindo":
            topo = self.tubo[-1] if self.tubo else None
            if topo is None or (abs(topo["vy"]) < 1 and abs(topo["y"] - self.y_slot(len(self.tubo) - 1)) < 1) \
                    or self.t_estado > 2.0:
                self.estado, self.t_estado = "parado", 0.0

        # física das bolas no tubo (gravidade + quique)
        for i, b in enumerate(self.tubo):
            alvo = self.y_slot(i)
            if b["y"] < alvo or b["vy"] != 0:
                b["vy"] += 2600 * dt
                b["y"] += b["vy"] * dt
                if b["y"] >= alvo:
                    b["y"] = alvo
                    b["vy"] = -b["vy"] * 0.38 if b["vy"] > 160 else 0.0

        # bolas que saíram do tubo
        for m in self.moveis:
            if m["fase"] == "cai":
                m["vy"] += 2600 * dt
                m["y"] += m["vy"] * dt
                if "alvo" in m:
                    ay = m["alvo"][1]
                    if m["y"] >= ay:
                        m["y"] = ay
                        if m["vy"] > 200:
                            m["vy"] = -m["vy"] * 0.3
                        else:
                            m["vy"] = 0.0
                            m["fase"] = "rola"
                elif m["y"] > ALTURA + 60:
                    m["fase"] = "fim"
            elif m["fase"] == "rola":
                ax = m["alvo"][0]
                dx = ax - m["x"]
                passo = math.copysign(min(abs(dx), max(140, abs(dx) * 4) * dt), dx)
                m["x"] += passo
                m["ang"] -= math.degrees(passo / self.R_BANDEJA)
                if abs(ax - m["x"]) < 0.5:
                    m["x"] = ax
                    m["fase"] = "fim"
                    self.bandeja.append(m)
        self.moveis = [m for m in self.moveis if m["fase"] != "fim"]
        self.bandeja.sort(key=lambda m: m["slot"])

        self.globo.atualizar(dt)
        self.bt_sortear.ativo = self.pode_sortear()

    # ---------------------------------------------------------------- desenho
    def painel(self, rect, alpha=150):
        s = pygame.Surface(rect.size, pygame.SRCALPHA)
        pygame.draw.rect(s, (0, 0, 0, alpha), s.get_rect(), border_radius=26)
        pygame.draw.rect(s, (255, 215, 120, 120), s.get_rect(), 3, border_radius=26)
        self.tela.blit(s, rect.topleft)

    def desenhar_menu(self, mouse):
        if self.logo:
            self.tela.blit(self.logo, self.logo.get_rect(midtop=(LARGURA // 2, 70)))
        blit_linhas(self.tela, fonte(90), ["Escolha o modo:"], (LARGURA // 2, ALTURA // 2 - 110), BRANCO)
        self.bt_numeros.desenhar(self.tela, mouse)
        self.bt_palavras.desenhar(self.tela, mouse)
        dica = fonte(32, False).render("Teclas 1 / 2 também escolhem   ·   ESC sai", True, BRANCO)
        self.tela.blit(dica, dica.get_rect(center=(LARGURA // 2, ALTURA // 2 + 200)))
        for i in range(10):
            ang = self.t * 0.6 + i * math.tau / 10
            x = LARGURA // 2 + math.cos(ang) * 820
            y = ALTURA // 2 + 330 + math.sin(ang) * 90
            n = i * 7 + 3
            desenhar_bola(self.tela, CORES_COLUNA["BINGO"[(n - 1) // 15]], (x, y), 26 + 8 * (math.sin(ang) + 1),
                          str(n), "BINGO"[(n - 1) // 15], math.degrees(-ang))

    def desenhar_cano(self):
        pts = [bezier(self.cano, i / 40) for i in range(41)]
        pygame.draw.lines(self.tela, (120, 90, 30), False, pts, 56)
        vidro = pygame.Surface((LARGURA, 400), pygame.SRCALPHA)
        pygame.draw.lines(vidro, (190, 225, 255, 70), False, pts, 46)
        pygame.draw.lines(vidro, (255, 255, 255, 60), False, [(x - 8, y - 8) for x, y in pts], 6)
        self.tela.blit(vidro, (0, 0))
        for p in pts[::5]:
            pygame.draw.circle(self.tela, (230, 190, 90), (int(p[0]), int(p[1])), 4)

    def desenhar_visor(self):
        vx, vy = self.VISOR
        R = self.R_VISOR
        animando = self.estado in ("girando", "subindo", "revelando")
        # brilho
        aura = pygame.Surface((R * 4, R * 4), pygame.SRCALPHA)
        intens = 1.0 if animando else 0.5
        for i in range(10):
            pygame.draw.circle(aura, (255, 120, 20, int(10 * intens)), (R * 2, R * 2), R + 18 + i * 9)
        self.tela.blit(aura, (vx - R * 2, vy - R * 2))
        # anel e janela
        pygame.draw.circle(self.tela, (120, 60, 10), (vx, vy), R + 28)
        pygame.draw.circle(self.tela, (230, 180, 70), (vx, vy), R + 28, 6)
        pygame.draw.circle(self.tela, (255, 230, 150), (vx, vy), R + 4, 4)
        for i in range(R, 0, -6):
            f = i / R
            pygame.draw.circle(self.tela, (int(60 * f), int(10 * f), int(20 * f)), (vx, vy), i)
        # lâmpadas que correm em volta
        n = 28
        vel = 22 if animando else 5
        passo = int(self.t * vel)
        for i in range(n):
            a = i * math.tau / n - math.pi / 2
            p = (vx + math.cos(a) * (R + 16), vy + math.sin(a) * (R + 16))
            aceso = (i + passo) % 4 == 0 if animando else (i + passo) % 2 == 0
            cor = (255, 245, 170) if aceso else (120, 80, 30)
            if aceso:
                pygame.draw.circle(self.tela, (255, 200, 60), p, 9)
            pygame.draw.circle(self.tela, cor, p, 6)
        # bola no visor
        if self.estado == "revelando":
            f = min(1.0, self.t_estado / self.TEMPO_REVELA)
            e = max(0.0, ease_out_back(f, 1.8))
            raio = 24 + (R - 14 - 24) * e
            ang = 720 * (1 - ease_in_out(f))  # a bola rola até parar
            x = vx - (R - 30) * (1 - ease_in_out(min(1, f * 1.6)))
            texto, letra = self.texto_bola(self.atual)
            desenhar_bola(self.tela, self.cor_item(self.atual), (x, vy), raio, texto, letra, ang)
        elif self.atual is not None:
            pulso = 1 + 0.03 * math.sin(self.t * 4)
            texto, letra = self.texto_bola(self.atual)
            desenhar_bola(self.tela, self.cor_item(self.atual), (vx, vy), (R - 14) * pulso, texto, letra)
        else:
            blit_linhas(self.tela, fonte(46), ["ESPAÇO", "sorteia"], (vx, vy), BRANCO)
        # reflexo do vidro
        brilho = pygame.Surface((R * 2, R * 2), pygame.SRCALPHA)
        pygame.draw.ellipse(brilho, (255, 255, 255, 45), (R * 0.3, R * 0.12, R * 0.9, R * 0.45))
        self.tela.blit(brilho, (vx - R, vy - R))

    def desenhar_tubo(self):
        x, r = self.TUBO_X, self.R_TUBO
        rect = pygame.Rect(x - r - 8, self.TUBO_TOPO - 12, (r + 8) * 2, self.TUBO_BASE - self.TUBO_TOPO + 20)
        vidro = pygame.Surface(rect.size, pygame.SRCALPHA)
        pygame.draw.rect(vidro, (180, 220, 255, 60), vidro.get_rect(), border_radius=r)
        self.tela.blit(vidro, rect.topleft)
        for b in self.tubo:
            texto, letra = self.texto_bola(b["chave"])
            desenhar_bola(self.tela, self.cor_item(b["chave"]), (x, b["y"]), r, texto, letra)
        pygame.draw.rect(self.tela, (230, 190, 90), rect, 5, border_radius=r)
        pygame.draw.line(self.tela, (255, 255, 255), (rect.x + 10, rect.y + 30), (rect.x + 10, rect.bottom - 30), 3)
        # boca superior e saída inferior
        pygame.draw.rect(self.tela, (230, 190, 90), (x - r - 18, self.TUBO_TOPO - 22, (r + 18) * 2, 14),
                         border_radius=6)
        pygame.draw.rect(self.tela, (230, 190, 90), (x - r - 18, self.TUBO_BASE + 6, (r + 18) * 2, 14),
                         border_radius=6)

    def desenhar_bandeja(self):
        if not self.is_numeros:
            return
        larg = self.por_linha * self.BANDEJA_PASSO + 30
        rect = pygame.Rect(self.BANDEJA_X0 - 15, self.BANDEJA_Y[0] - 32, larg,
                           self.BANDEJA_Y[-1] - self.BANDEJA_Y[0] + 64)
        self.painel(rect, 170)
        for y in self.BANDEJA_Y:  # trilhos
            pygame.draw.line(self.tela, (150, 120, 50), (rect.x + 12, y + self.R_BANDEJA + 2),
                             (rect.right - 12, y + self.R_BANDEJA + 2), 3)
        for m in self.bandeja:
            texto, letra = self.texto_bola(m["chave"])
            desenhar_bola(self.tela, self.cor_item(m["chave"]), (m["x"], m["y"]), self.R_BANDEJA, texto, letra)

    def desenhar_moveis(self):
        for m in self.moveis:
            texto, letra = self.texto_bola(m["chave"])
            raio = self.R_TUBO if m["fase"] == "cai" and "alvo" not in m else \
                self.R_BANDEJA + (self.R_TUBO - self.R_BANDEJA) * max(0.0, min(1.0, (self.BANDEJA_Y[0] - m["y"]) / 60))
            desenhar_bola(self.tela, self.cor_item(m["chave"]), (m["x"], m["y"]), raio, texto, letra, m["ang"])

    def desenhar_jogo(self, mouse):
        self.desenhar_cano()
        self.globo.desenhar(self.tela)
        self.bt_sortear.desenhar(self.tela, mouse)
        self.desenhar_tubo()
        self.desenhar_bandeja()
        self.desenhar_moveis()
        # bola subindo pelo cano
        if self.estado == "subindo":
            f = ease_in_out(self.t_estado / self.TEMPO_SUBIDA)
            p = bezier(self.cano, f)
            desenhar_bola(self.tela, self.cor_item(self.proximo), p, 22)
        self.desenhar_visor()
        self.desenhar_lateral()

        centro = (1505, 845) if self.is_numeros else (330, 965)
        cont = fonte(34).render(f"Sorteados: {len(self.sorteados)} / {len(self.itens)}", True, BRANCO)
        caixa = cont.get_rect(center=centro).inflate(36, 16)
        self.painel(caixa, 190)
        self.tela.blit(cont, cont.get_rect(center=caixa.center))
        dica = fonte(22, False).render("ESPAÇO sortear  ·  F11 tela cheia  ·  ESC sair", True, BRANCO)
        self.tela.blit(dica, dica.get_rect(midtop=(centro[0], caixa.bottom + 8)))

    def desenhar_lateral(self):
        if self.is_numeros:
            rect = pygame.Rect(1110, 140, 790, 470)
            self.painel(rect)
            cel, esp = 42, 4
            x0, y0 = rect.x + 20, rect.y + 24
            for li, letra in enumerate("BINGO"):
                y = y0 + li * 88
                cor = CORES_COLUNA[letra]
                desenhar_bola(self.tela, cor, (x0 + 28, y + cel // 2 + 10), 28, letra, None)
                for c in range(15):
                    n = li * 15 + c + 1
                    r = pygame.Rect(x0 + 70 + c * (cel + esp), y + 10, cel, cel)
                    marcado = n in self.sorteados and not (self.estado in ("revelando",) and n == self.atual
                                                           and self.t_estado < self.TEMPO_REVELA * 0.8)
                    if marcado:
                        pygame.draw.rect(self.tela, cor, r, border_radius=10)
                        if n == self.atual:
                            k = 3 + int(3 * (1 + math.sin(self.t * 6)))
                            pygame.draw.rect(self.tela, DOURADO, r.inflate(k, k), 3, border_radius=12)
                        s = fonte(24).render(str(n), True, BRANCO)
                    else:
                        pygame.draw.rect(self.tela, (255, 255, 255), r, 2, border_radius=10)
                        s = fonte(22, False).render(str(n), True, (150, 150, 150))
                    self.tela.blit(s, s.get_rect(center=r.center))
            # destaque grande da última bola
            if self.atual is not None and self.estado != "revelando" or \
                    (self.estado == "revelando" and self.t_estado >= self.TEMPO_REVELA * 0.8):
                f = min(1.0, self.t_palavra / 0.5)
                tam = int(50 + 60 * max(0.0, ease_out_back(f)))
                blit_linhas(self.tela, fonte(tam), [self.rotulo(self.atual)], (rect.centerx, 730),
                            self.cor_texto(self.atual))
        else:
            topo = pygame.Rect(1110, 140, 790, 250)
            self.painel(topo)
            if self.atual is not None and (self.estado != "revelando" or self.t_estado >= self.TEMPO_REVELA * 0.8):
                f = min(1.0, max(0.0, self.t_palavra - self.TEMPO_REVELA * 0.8) / 0.5)
                tam = int(40 + 70 * max(0.0, ease_out_back(f)))
                fnt, linhas = texto_ajustado(self.itens[self.atual], 740, 220, max(tam, 20))
                blit_linhas(self.tela, fnt, linhas, topo.center, DOURADO)
            else:
                blit_linhas(self.tela, fonte(40, False), ["A palavra sorteada", "aparece aqui"], topo.center,
                            (210, 210, 210))
            self.desenhar_lista_palavras(pygame.Rect(1110, 410, 790, 620))

    def cor_texto(self, chave):
        return clarear(self.cor_item(chave), 0.35)

    def desenhar_lista_palavras(self, rect):
        self.painel(rect)
        mostrar = [k for k in self.sorteados
                   if not (self.estado == "revelando" and k == self.atual and self.t_estado < self.TEMPO_REVELA * 0.8)]
        if not mostrar:
            s = fonte(30, False).render("As palavras sorteadas aparecerão aqui", True, (200, 200, 200))
            self.tela.blit(s, s.get_rect(center=rect.center))
            return
        pos, fnt = [], fonte(14)
        for tam in range(34, 13, -2):
            fnt = fonte(tam)
            pos, ok = [], True
            x, y = rect.x + 18, rect.y + 18
            alt = fnt.get_linesize() + 10
            for i, k in enumerate(mostrar):
                txt = f"{i + 1}. {self.itens[k]}"
                w = fnt.size(txt)[0] + 24
                if x + w > rect.right - 18:
                    x, y = rect.x + 18, y + alt
                if y + alt > rect.bottom - 10:
                    ok = False
                    break
                pos.append((k, txt, pygame.Rect(x, y, w, alt - 8)))
                x += w + 8
            if ok:
                break
        for k, txt, r in pos:
            pygame.draw.rect(self.tela, self.cor_item(k), r, border_radius=12)
            if k == self.atual:
                pygame.draw.rect(self.tela, DOURADO, r.inflate(6, 6), 3, border_radius=14)
            s = fnt.render(txt, True, BRANCO)
            self.tela.blit(s, s.get_rect(center=r.center))

    def desenhar(self):
        mouse = pygame.mouse.get_pos()
        self.fundo.desenhar(self.tela)
        if self.estado == "menu":
            self.desenhar_menu(mouse)
        else:
            self.desenhar_jogo(mouse)
            if len(self.sorteados) == len(self.itens) and self.estado == "parado" and self.t_estado > 1.5:
                centro = (1505, 650) if self.is_numeros else (1505, 960)
                fnt = fonte(64)
                caixa = pygame.Rect(0, 0, fnt.size("Sorteio completo!")[0] + 50, 90)
                caixa.center = centro
                self.painel(caixa, 210)
                blit_linhas(self.tela, fnt, ["Sorteio completo!"], centro, DOURADO)
        self.confete.desenhar(self.tela)
        self.bt_sair.desenhar(self.tela, mouse)

    def rodar(self):
        relogio = pygame.time.Clock()
        while self.executando:
            dt = relogio.tick(60) / 1000
            self.eventos()
            self.atualizar(dt)
            self.desenhar()
            pygame.display.flip()


def main():
    parser = argparse.ArgumentParser(description="Sorteio de Bingo animado")
    parser.add_argument("--arquivo", default=str(BASE / "assets" / "dbCha.txt"), help="lista de palavras (uma por linha)")
    parser.add_argument("--sem-voz", action="store_true", help="desativa a leitura em voz alta")
    parser.add_argument("--janela", action="store_true", help="abre em janela em vez de tela cheia")
    args = parser.parse_args()

    if sys.platform == "win32":
        try:
            import ctypes
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass

    pygame.init()
    flags = pygame.SCALED | (0 if args.janela else pygame.FULLSCREEN)
    tela = pygame.display.set_mode((LARGURA, ALTURA), flags)
    pygame.display.set_caption("Sorteio de Bingo")
    Sorteio(tela, Voz(not args.sem_voz), args.arquivo).rodar()
    pygame.quit()


if __name__ == "__main__":
    main()
