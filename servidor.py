"""Servidor local do bingo: entrega o jogo ao PC e a tela de cartelas aos celulares do mesmo Wi-Fi.

O PC (127.0.0.1) acessa tudo. Os celulares só enxergam os arquivos de PUBLICOS e a API,
e só cadastram nomes com a chave que vai no QR code de conexão. Quem tem a senha
(output/senha.txt) cuida de todos os nomes pela página /nomes, de qualquer aparelho.
"""
import io
import json
import os
import secrets
import socket
import struct
import subprocess
import sys
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

import segno

BASE = Path(__file__).resolve().parent
CARTELAS = BASE / "output" / "cartelas.json"
NOMES = BASE / "output" / "nomes.json"
SENHA = BASE / "output" / "senha.txt"             # abre a página de nomes; pode ser trocada à mão
CHAVE = secrets.token_urlsafe(6)                    # vai no QR de conexão
CODIGO = f"{secrets.randbelow(10000):04d}"          # para quem digita o endereço em vez de ler o QR
NOME_REDE = "bingo.local"
MAX_CARTELAS = 200
PAGINA_CELULAR = "/web/celular.html"
PAGINA_NOMES = "/web/nomes.html"
PUBLICOS = {
    PAGINA_CELULAR,
    PAGINA_NOMES,
    "/web/cartelas.js",
    "/web/vendor/jsQR.js",
    "/web/fontes/archivo-black-latin-400-normal.woff2",
    "/web/fontes/lilita-one-latin-400-normal.woff2",
    "/output/cartelas.json",
    "/assets/dbCha.txt",
}

trava = threading.Lock()
errando = threading.Lock()
erros, erros_totais = {}, 0          # ip -> (quantos erros de código, quando)
erros_senha = {}                     # ip -> (quantos erros de senha, quando)
sessoes = {}                         # quem entrou na página de nomes: acesso -> (senha usada, quando)
uma_por_ip = {}                      # ip -> cartela de celular que ele já ganhou
gerando = threading.Lock()   # uma geração de cartelas por vez
jogo = {"modo": None, "regra": "linha", "sorteados": [], "linha": [], "fim": False}


def ler_json(caminho):
    try:
        return json.loads(caminho.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def ler_senha():
    """A senha da página de nomes. Se ainda não existe, cria uma."""
    try:
        if senha := SENHA.read_text(encoding="utf-8").strip():
            return senha
    except (OSError, ValueError):
        pass
    letras = "abcdefghjkmnpqrstuvwxyz23456789"      # sem as que se confundem (l, 1, o, 0, i)
    senha = "-".join("".join(secrets.choice(letras) for _ in range(4)) for _ in range(2))
    SENHA.parent.mkdir(exist_ok=True)
    SENHA.touch(mode=0o600)
    SENHA.write_text(senha + "\n", encoding="utf-8")
    return senha


def simples(senha):
    """No celular é fácil errar maiúscula, espaço e traço: não fazem diferença."""
    return "".join(c for c in senha.casefold() if c not in " -").encode()


def geracao():
    return ler_json(CARTELAS).get("gerado_em")


def gravar_json(caminho, dados):
    tmp = caminho.with_suffix(".tmp")
    tmp.write_text(json.dumps(dados, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(caminho)


def salvar_nomes(nomes, donos):
    gravar_json(NOMES, {"gerado_em": geracao(), "nomes": nomes, "donos": donos})


def ler_donos():
    """Qual aparelho cadastrou cada cartela (nunca é mostrado na rede)."""
    d = ler_json(NOMES)
    return d.get("donos", {}) if d.get("gerado_em") == geracao() else {}


def ler_nomes():
    """Nomes valem só para as cartelas atuais: ao gerar outras, a lista recomeça."""
    d = ler_json(NOMES)
    return d.get("nomes", {}) if d.get("gerado_em") == geracao() else {}


def ip_local():
    """IP deste PC no Wi-Fi (não envia nada, só consulta a rota)."""
    if os.environ.get("BINGO_IP"):
        return os.environ["BINGO_IP"]
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.0.2.1", 9))
            return s.getsockname()[0]
    except OSError:
        pass
    try:  # sem internet/rota padrão, ex.: PC como ponto de acesso
        ips = subprocess.run(["hostname", "-I"], capture_output=True, text=True).stdout.split()
        return next((i for i in ips if "." in i), None)
    except OSError:
        return None


def anunciar_nome():
    """Responde na rede por bingo.local (mDNS, como as impressoras fazem), com o IP que o PC tiver no momento."""
    grupo, porta = "224.0.0.251", 5353
    nome = b"".join(bytes([len(p)]) + p.encode() for p in NOME_REDE.split(".")) + b"\0"

    def resposta(ip, ident=0, pergunta=b"", direta=False):
        # na resposta direta (consulta comum) não vai o bit de "limpar cache"
        classe, validade = (1, 10) if direta else (0x8001, 120)
        a = nome + struct.pack(">HHIH", 1, classe, validade, 4) + socket.inet_aton(ip)
        # NSEC: avisa que só existe IPv4, para o celular não ficar esperando o IPv6
        so_ipv4 = nome + b"\0\1\x40"
        nsec = nome + struct.pack(">HHIH", 47, classe, validade, len(so_ipv4)) + so_ipv4
        return struct.pack(">6H", ident, 0x8400, 1 if pergunta else 0, 1, 0, 1) + pergunta + a + nsec

    def perguntou(dados):
        """A pergunta por bingo.local contida no pacote, se houver."""
        _, marcas, total = struct.unpack(">3H", dados[:6])
        if marcas & 0x8000:
            return None
        i = 12
        for _ in range(min(total, 20)):
            inicio, partes = i, []
            while dados[i]:
                if dados[i] >= 0xC0:       # nome comprimido: não é uma pergunta simples pelo nosso nome
                    i += 1
                    partes = [b"?"]
                    break
                partes.append(dados[i + 1:i + 1 + dados[i]])
                i += 1 + dados[i]
            i += 5
            tipo = struct.unpack(">H", dados[i - 4:i - 2])[0]
            if b".".join(partes).lower() == NOME_REDE.encode() and tipo in (1, 28, 255):
                return dados[inicio:i]
        return None

    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        if hasattr(socket, "SO_REUSEPORT"):
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
        s.bind(("", porta))
        s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 255)
        s.settimeout(3)
    except OSError:
        return                             # sem o nome, o QR code continua funcionando
    atual, conferido = None, 0.0
    while True:
        try:
            if time.monotonic() - conferido > 3:
                conferido, ip = time.monotonic(), ip_local()
                if ip != atual:            # entrou em outra rede: passa a anunciar o IP novo
                    atual = ip
                    if ip:
                        s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(ip))
                        try:
                            s.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, socket.inet_aton(grupo) + socket.inet_aton(ip))
                        except OSError:
                            pass           # já participava por esta placa
                        s.sendto(resposta(ip), (grupo, porta))
            dados, origem = s.recvfrom(9000)
            pergunta = perguntou(dados) if atual else None
            if pergunta and origem[1] != porta:
                s.sendto(resposta(atual, struct.unpack(">H", dados[:2])[0], pergunta, True), origem)
            elif pergunta:
                s.sendto(resposta(atual), (grupo, porta))
        except TimeoutError:
            pass
        except (IndexError, struct.error):
            pass                           # pacote malformado de outro aparelho
        except OSError:
            time.sleep(1)                  # rede caiu ou está trocando


class Pedido(SimpleHTTPRequestHandler):
    timeout = 20                           # conexão parada não prende o servidor

    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    @property
    def do_pc(self):
        """Só o navegador deste PC, aberto no endereço local.

        Conferir Host e Origin impede que um site qualquer, aberto neste mesmo PC, se passe pelo jogo.
        """
        locais = {f"{h}:{self.server.server_port}" for h in ("127.0.0.1", "localhost")}
        origem = self.headers.get("Origin")
        return (self.client_address[0] == "127.0.0.1" and self.headers.get("Host") in locais
                and (origem is None or origem in {f"http://{h}" for h in locais}))

    def responder(self, dados, codigo=200, tipo="application/json"):
        corpo = dados if isinstance(dados, bytes) else json.dumps(dados, ensure_ascii=False).encode()
        self.send_response(codigo)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(corpo)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(corpo)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        partes = urlsplit(self.path)
        caminho = unquote(partes.path)
        if caminho == "/api/estado":
            with trava:
                return self.responder({**jogo, "gerado_em": geracao(), "mudancas": ler_json(CARTELAS).get("mudancas", 0), "nomes": ler_nomes()})
        if caminho in ("/api/conexao", "/api/conexao.svg") and self.do_pc:
            ip = ip_local()
            url = f"http://{ip}:{self.server.server_port}/c?k={CHAVE}" if ip else None
            if caminho == "/api/conexao":
                return self.responder({"url": url, "nome": f"{NOME_REDE}:{self.server.server_port}", "codigo": CODIGO})
            if url:
                svg = io.BytesIO()
                segno.make(url, error="m", micro=False).save(svg, kind="svg", scale=10, border=3, light="#fff")
                return self.responder(svg.getvalue(), tipo="image/svg+xml")
        if caminho == "/c" or (caminho == "/" and not self.do_pc):
            k = parse_qs(partes.query).get("k", [""])[0]
            self.send_response(302)
            # a chave vai no fragmento, que o navegador não reenvia ao servidor
            self.send_header("Location", PAGINA_CELULAR + (f"#{k}" if k.replace("-", "").replace("_", "").isalnum() else ""))
            self.send_header("Content-Length", "0")
            return self.end_headers()
        if caminho in ("/nomes", "/nomes/"):
            self.send_response(302)
            self.send_header("Location", PAGINA_NOMES)
            self.send_header("Content-Length", "0")
            return self.end_headers()
        if caminho == "/output/cartelas.json" and not self.do_pc:
            # o celular só recebe os números das cartelas com dono; das outras, só quem lê o QR sabe
            dados, nomes = ler_json(CARTELAS), ler_nomes()
            if not dados:
                return self.responder({"erro": "sem cartelas"}, 404)
            return self.responder({**dados, "cartelas": [c if str(c["id"]) in nomes else {k: v for k, v in c.items() if k != "colunas"}
                                                          for c in dados["cartelas"]]})
        if caminho in PUBLICOS or (self.do_pc and not caminho.startswith("/api/")):
            return super().do_HEAD() if self.command == "HEAD" else super().do_GET()
        self.responder({"erro": "não encontrado"}, 404)

    def autorizado(self):
        """O PC, ou um celular com a chave do QR ou o código da tela. Quem erra demais fica bloqueado por um tempo."""
        global CODIGO, erros_totais
        if self.do_pc:
            return True
        ip, chave, agora = self.client_address[0], self.headers.get("X-Chave", "").encode(), time.monotonic()
        with errando:
            if secrets.compare_digest(chave, CHAVE.encode()):
                return True
            quantos, desde = erros.get(ip, (0, agora))
            if quantos >= 5 and agora - desde < 60:
                self.responder({"erro": "Muitas tentativas. Espere um minuto ou leia o QR da tela do PC."}, 429)
                return False
            if secrets.compare_digest(chave, CODIGO.encode()):
                erros.pop(ip, None)
                return True
            if chave:                      # sem chave é só o celular descobrindo que precisa do código
                erros[ip] = (quantos + 1 if quantos < 5 else 1, agora)
                erros_totais += 1
                if erros_totais % 30 == 0:  # alguém tentando adivinhar por vários aparelhos: o código muda
                    CODIGO = f"{secrets.randbelow(10000):04d}"
        self.responder({"erro": "chave"}, 403)
        return False

    def entrar_gerente(self, d):
        """Troca a senha por um acesso, que vale até o servidor fechar, a senha mudar ou passarem 12 horas."""
        ip, agora, senha = self.client_address[0], time.monotonic(), ler_senha()
        with errando:
            quantos, desde = erros_senha.get(ip, (0, agora))
            if quantos >= 5 and agora - desde < 60:
                return self.responder({"erro": "Muitas tentativas. Espere um minuto."}, 429)
            if not secrets.compare_digest(simples(str(d["senha"])), simples(senha)):
                erros_senha[ip] = (quantos + 1 if quantos < 5 else 1, agora)
                return self.responder({"erro": "Senha errada."}, 403)
            erros_senha.pop(ip, None)
            acesso = secrets.token_urlsafe(24)
            sessoes[acesso] = (senha, agora)
        self.responder({"ok": True, "acesso": acesso})

    def gerente(self):
        senha, desde = sessoes.get(self.headers.get("X-Acesso", ""), (None, 0))
        if senha is not None and senha == ler_senha() and time.monotonic() - desde < 12 * 3600:
            return True
        self.responder({"erro": "Entre de novo com a senha."}, 401)
        return False

    @staticmethod
    def tem_o_papel(cartela, colunas):
        """O QR impresso traz os números; quem só sabe o número da cartela não consegue informá-los."""
        try:
            return all(int(colunas[c][r]) == cartela["colunas"][c][r] for c in range(5) for r in range(5) if (c, r) != (2, 2))
        except (IndexError, KeyError, TypeError, ValueError):
            return False

    def por_nome(self, d, entrando=False, gerente=False):
        """Põe, troca ou tira o nome de uma cartela. O PC e quem tem a senha mexem em todas. Celular só mexe na que é dele, e nunca durante o sorteio."""
        cid, nome = str(int(d["id"])), " ".join(str(d["nome"]).split())[:24]
        if entrando and not nome:
            raise ValueError
        with trava:
            cartela = next((c for c in ler_json(CARTELAS).get("cartelas", []) if str(c["id"]) == cid), None)
            if not cartela:
                return self.responder({"erro": "Esta cartela não é deste jogo."}, 404)
            nomes, donos = ler_nomes(), ler_donos()
            atual, certo = nomes.get(cid), {"ok": True, "id": int(cid), "nome": nome, "gerado_em": geracao()}
            if gerente and (d["gerado_em"] != geracao() or str(d["antes"]) != (atual or "")):
                # a lista que está no aparelho dele ficou velha: não passa por cima do que mudou
                return self.responder({"erro": f"A cartela {int(cid):02d} mudou agora há pouco. Confira e tente de novo."}, 409)
            if not self.do_pc and not gerente:
                aparelho = str(d.get("aparelho", ""))
                if entrando and atual and atual.casefold() == nome.casefold():
                    return self.responder(certo)       # mesma pessoa em outro aparelho: só acompanha
                if jogo["sorteados"]:
                    return self.responder({"erro": "O sorteio já começou. Peça a quem cuida dos nomes."}, 409)
                if len(aparelho) < 16:
                    raise ValueError
                if atual and not secrets.compare_digest(donos.get(cid, "").encode(), aparelho.encode()):
                    return self.responder({"erro": f"A cartela {int(cid):02d} já está com {atual}. Para mudar, peça a quem cuida dos nomes."}, 409)
                if not atual and not self.tem_o_papel(cartela, d.get("colunas")):
                    return self.responder({"erro": "Leia o QR da cartela para pôr o nome."}, 409)
                donos[cid] = aparelho[:64]
            else:
                donos.pop(cid, None)
            if nome:
                nomes[cid] = nome
            else:
                nomes.pop(cid, None)
                donos.pop(cid, None)
            salvar_nomes(nomes, donos)
        self.responder(certo)

    def entrar(self, d):
        """Jogador no celular: usa a cartela de papel que ele leu. Só ganha uma nova se o jogo não tiver cartelas de papel."""
        if d.get("id") is not None:
            return self.por_nome(d, entrando=True)
        nome, aparelho, ip = " ".join(str(d["nome"]).split())[:24], str(d.get("aparelho", "")), self.client_address[0]
        if not nome or len(aparelho) < 16:
            raise ValueError
        with trava:
            dados = ler_json(CARTELAS)
            if not dados.get("gerado_em"):
                return self.responder({"erro": "As cartelas ainda não foram criadas no PC."}, 409)
            if any(not c.get("celular") for c in dados["cartelas"]):
                return self.responder({"erro": "Leia o QR da sua cartela para entrar."}, 409)
            if jogo["sorteados"]:
                return self.responder({"erro": "O sorteio já começou. Entre no próximo!"}, 409)
            if len(dados["cartelas"]) >= MAX_CARTELAS:
                return self.responder({"erro": "Não cabem mais cartelas neste jogo."}, 409)
            nomes, donos = ler_nomes(), ler_donos()
            minha = uma_por_ip.get(ip)
            if not self.do_pc and minha and minha[0] == dados["gerado_em"] and str(minha[1]) in nomes:
                return self.responder({"erro": f"Este celular já tem a cartela {minha[1]:02d}. É uma por aparelho."}, 409)
            from bingo import cartela_avulsa
            cid = max((c["id"] for c in dados["cartelas"]), default=0) + 1
            dados["cartelas"].append({"id": cid, "colunas": cartela_avulsa([c["colunas"] for c in dados["cartelas"]]), "celular": True})
            dados["mudancas"] = dados.get("mudancas", 0) + 1   # avisa as telas para reler as cartelas
            nomes[str(cid)], donos[str(cid)] = nome, aparelho[:64]
            uma_por_ip[ip] = (dados["gerado_em"], cid)
            gravar_json(CARTELAS, dados)
            salvar_nomes(nomes, donos)
        self.responder({"ok": True, "id": cid, "gerado_em": dados["gerado_em"]})

    def sair(self, d):
        cid = str(int(d["id"]))
        with trava:
            dados, nomes, donos = ler_json(CARTELAS), ler_nomes(), ler_donos()
            dono = donos.get(cid)
            if d["gerado_em"] != dados.get("gerado_em") or not dono or not secrets.compare_digest(dono.encode(), str(d.get("aparelho", "")).encode()):
                return self.responder({"ok": True})     # não é o dono: só deixa de acompanhar no próprio aparelho
            if jogo["sorteados"]:
                return self.responder({"erro": "O sorteio está em andamento. Saia quando ele terminar."}, 409)
            dados["cartelas"] = [c for c in dados["cartelas"] if not (str(c["id"]) == cid and c.get("celular"))]
            dados["mudancas"] = dados.get("mudancas", 0) + 1
            nomes.pop(cid, None)                        # a de papel continua existindo, mas fica livre
            donos.pop(cid)
            gravar_json(CARTELAS, dados)
            salvar_nomes(nomes, donos)
        self.responder({"ok": True})

    def gerar_cartelas(self, d):
        """Roda o bingo.py: cartelas novas, ou só o PDF das atuais."""
        if d["acao"] == "reimprimir":
            opcoes = ["--reimprimir"]
        elif d["acao"] == "novas" and type(d["quantidade"]) is int and 0 <= d["quantidade"] <= MAX_CARTELAS and d["modo"] in ("numeros", "palavras"):
            opcoes = ["--quantidade", str(d["quantidade"]), "--modo", d["modo"]]
        else:
            raise ValueError
        if jogo["modo"]:
            return self.responder({"erro": "Volte à tela inicial antes de mexer nas cartelas."}, 409)
        if not gerando.acquire(blocking=False):
            return self.responder({"erro": "As cartelas já estão sendo geradas. Aguarde."}, 409)
        try:
            r = subprocess.run([sys.executable, str(BASE / "bingo.py"), *opcoes], cwd=BASE, stdin=subprocess.DEVNULL, capture_output=True,
                               text=True, encoding="utf-8", errors="replace", env={**os.environ, "PYTHONIOENCODING": "utf-8"}, timeout=600)
        except (OSError, subprocess.TimeoutExpired) as e:
            return self.responder({"erro": f"Não consegui gerar as cartelas: {e}"}, 500)
        finally:
            gerando.release()
        if r.returncode:
            motivo = (r.stderr.strip().splitlines() or ["erro desconhecido"])[-1]
            return self.responder({"erro": f"Não consegui gerar as cartelas: {motivo}"}, 500)
        self.responder({"ok": True, "total": len(ler_json(CARTELAS).get("cartelas", []))})

    def do_POST(self):
        # exigir JSON impede que outro site aberto no navegador mande dados para cá
        if self.headers.get_content_type() != "application/json":
            return self.responder({"erro": "formato"}, 415)
        try:
            tam = int(self.headers.get("Content-Length", 0))
            if not 0 < tam <= 10_000:
                raise ValueError
            d = json.loads(self.rfile.read(tam))
            if self.path == "/api/estado":
                if not self.do_pc:
                    return self.responder({"erro": "só o PC do sorteio"}, 403)
                if d["modo"] not in (None, "numeros", "palavras") or d["regra"] not in ("cheia", "linha"):
                    raise ValueError
                novo = {"modo": d["modo"], "regra": d["regra"], "sorteados": [int(n) for n in d["sorteados"]],
                        "linha": [int(n) for n in d["linha"]],  # quem já ganhou a linha
                        "fim": d["fim"] is True}
                with trava:
                    jogo.update(novo)
                return self.responder({"ok": True})
            if self.path == "/api/cartelas":
                if not self.do_pc:
                    return self.responder({"erro": "só o PC do sorteio"}, 403)
                return self.gerar_cartelas(d)
            if self.path == "/api/encerrar":
                if not self.do_pc:
                    return self.responder({"erro": "só o PC do sorteio"}, 403)
                if d["apagar"] is True:
                    with trava:
                        CARTELAS.unlink(missing_ok=True)
                        NOMES.unlink(missing_ok=True)
                self.responder({"ok": True})
                threading.Thread(target=self.server.shutdown).start()
                return
            if self.path == "/api/conferir":   # o QR lido é mesmo de uma cartela deste jogo?
                c = next((c for c in ler_json(CARTELAS).get("cartelas", []) if c["id"] == int(d["id"])), None)
                return self.responder({"ok": bool(c) and self.tem_o_papel(c, d["colunas"])})
            if self.path == "/api/gerente/entrar":
                return self.entrar_gerente(d)
            if self.path == "/api/gerente/sair":
                sessoes.pop(self.headers.get("X-Acesso", ""), None)
                return self.responder({"ok": True})
            if self.path == "/api/gerente/nome":
                return self.por_nome(d, gerente=True) if self.gerente() else None
            if self.path in ("/api/entrar", "/api/sair"):
                if not self.autorizado():
                    return
                return self.entrar(d) if self.path == "/api/entrar" else self.sair(d)
            if self.path == "/api/nome":
                if not self.autorizado():
                    return
                return self.por_nome(d)
        except (ValueError, KeyError, TypeError):
            return self.responder({"erro": "dados inválidos"}, 400)
        self.responder({"erro": "não encontrado"}, 404)


def main():
    porta = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    ler_senha()
    servidor = ThreadingHTTPServer(("0.0.0.0", porta), partial(Pedido, directory=str(BASE)))
    threading.Thread(target=anunciar_nome, daemon=True).start()
    print(f"Jogo: http://127.0.0.1:{porta}/web/index.html")
    print(f"Nomes (celular): http://{NOME_REDE}:{porta}/nomes  senha: {ler_senha()}")
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
