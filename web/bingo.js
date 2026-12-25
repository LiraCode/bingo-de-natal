/* Sorteio de Bingo — estilo video-bingo (PixiJS 8 + GSAP 3)
 *
 * Fluxo de cada bola:
 *   1. o soprador liga e as bolas que restam se misturam no globo; a câmera aproxima;
 *   2. uma bola é puxada e vem para a frente da tela, com os números girando e desacelerando;
 *   3. o número trava: clarão, raios, confete e anúncio;
 *   4. a bola mergulha no tubo, bate nas paredes, cai na pista e empurra as que já estão lá.
 *
 * Teclas: ESPAÇO/ENTER sorteia · A sorteio automático · F tela cheia · ESC menu
 */
(async () => {
  const W = 1920, H = 1080;
  const F_NUM = 'ArchivoBlack';   // números (estilo Arial Black dos video-bingos)
  const F_TIT = 'LilitaOne';      // títulos e botões
  const CORES = [0x2f6fe4, 0xe03140, 0x9a46d0, 0x1faa55, 0xf2a614]; // por faixa de 15
  const PALETA = [0x2f6fe4, 0xe03140, 0x9a46d0, 0x1faa55, 0xf2a614, 0xe2509a, 0x14aabe];
  const DOURADO = 0xffcd3c;
  const K = 2; // resolução das texturas desenhadas em canvas

  // ------------------------------------------------------------------ fontes
  try {
    const fs = [new FontFace(F_NUM, 'url(fontes/archivo-black-latin-400-normal.woff2)'),
                new FontFace(F_TIT, 'url(fontes/lilita-one-latin-400-normal.woff2)')];
    (await Promise.all(fs.map(f => f.load()))).forEach(f => document.fonts.add(f));
  } catch (e) { console.warn('fontes não carregaram', e); }

  // ------------------------------------------------------------------ app
  gsap.ticker.lagSmoothing(0); // segue o relógio real mesmo se os quadros atrasarem
  const app = new PIXI.Application();
  await app.init({ width: W, height: H, backgroundAlpha: 0, antialias: true,
                   resolution: Math.min(2, window.devicePixelRatio || 1), autoDensity: false });
  // sem GPU o Pixi usa canvas 2D, onde o modo aditivo "vaza" para os desenhos seguintes
  const ADD = app.renderer.name === 'canvas' ? 'normal' : 'add';
  const palco = document.getElementById('palco');
  palco.appendChild(app.canvas);
  function ajustar() {
    const k = Math.min(innerWidth / W, innerHeight / H);
    palco.style.width = W * k + 'px';
    palco.style.height = H * k + 'px';
  }
  addEventListener('resize', ajustar);
  ajustar();

  // ------------------------------------------------------------------ utilidades
  const rnd = (a, b) => a + Math.random() * (b - a);
  const faixa = n => Math.floor((n - 1) / 15);
  const UNID = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze',
    'treze', 'catorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
  const DEZ = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
  const CEM = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
  const extenso = n => n < 20 ? UNID[n]
    : n < 100 ? DEZ[Math.floor(n / 10)] + (n % 10 ? ' e ' + UNID[n % 10] : '')
    : n === 100 ? 'cem' : CEM[Math.floor(n / 100)] + (n % 100 ? ' e ' + extenso(n % 100) : '');
  const nomeAudio = t => t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]/g, '_').replace(/^_+|_+$/g, '');
  const hex = c => '#' + c.toString(16).padStart(6, '0');
  const clarear = (c, f) => {
    const r = c >> 16 & 255, g = c >> 8 & 255, b = c & 255;
    return (Math.round(r + (255 - r) * f) << 16) | (Math.round(g + (255 - g) * f) << 8) | Math.round(b + (255 - b) * f);
  };
  const escurecer = (c, f) => {
    const r = c >> 16 & 255, g = c >> 8 & 255, b = c & 255;
    return (Math.round(r * (1 - f)) << 16) | (Math.round(g * (1 - f)) << 8) | Math.round(b * (1 - f));
  };
  function canvasTex(w, h, desenha, res = 1) {
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(w * res); cv.height = Math.ceil(h * res);
    const g = cv.getContext('2d');
    g.scale(res, res);
    desenha(g, w, h);
    const src = new PIXI.CanvasSource({ resource: cv, resolution: res });
    return new PIXI.Texture({ source: src });
  }
  function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }

  // ------------------------------------------------------------------ texto "arte" (degradê + contorno grosso)
  const GRAD_OURO = ['#fffbe0', '#ffe14a', '#ffb000', '#ff7a00'];
  const cacheArte = new Map();
  function arte(str, tam, o = {}) {
    const fonte = o.fonte || F_NUM;
    const grad = o.grad || GRAD_OURO;
    const sw = o.sw ?? Math.max(3, tam * .13);
    const contorno = o.contorno || '#2a0700';
    const maxW = o.maxW || 0;
    const chave = [str, tam, fonte, grad.join(), sw, contorno, maxW, o.alinhar].join('|');
    if (cacheArte.has(chave)) return cacheArte.get(chave);
    if (!str.trim()) { const vazio = canvasTex(4, 4, () => {}); cacheArte.set(chave, vazio); return vazio; }
    const med = document.createElement('canvas').getContext('2d');
    // quebra de linha + redução até caber em maxW
    let t = tam, linhas = [str];
    const quebrar = () => {
      med.font = `${t}px "${fonte}"`;
      if (!maxW) return [str];
      const out = []; let atual = '';
      for (const p of str.split(/\s+/).filter(Boolean)) {
        const teste = atual ? atual + ' ' + p : p;
        if (med.measureText(teste).width + sw * 2 <= maxW || !atual) atual = teste; else { out.push(atual); atual = p; }
      }
      if (atual) out.push(atual);
      return out;
    };
    linhas = quebrar();
    while (maxW && t > 18 && (linhas.some(l => med.measureText(l).width + sw * 2 > maxW) || linhas.length > (o.maxLinhas || 3))) {
      t -= 4; linhas = quebrar();
    }
    med.font = `${t}px "${fonte}"`;
    const lw = Math.max(...linhas.map(l => med.measureText(l).width));
    const alt = t * 1.12;
    const w = Math.ceil(lw + sw * 2 + t * .2), h = Math.ceil(alt * linhas.length + sw * 2 + t * .25);
    const tex = canvasTex(w, h, (g) => {
      g.font = `${t}px "${fonte}"`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineJoin = 'round'; g.miterLimit = 2;
      linhas.forEach((l, i) => {
        const cy = sw + t * .12 + alt * (i + .5);
        const cx = w / 2;
        // sombra
        g.save(); g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = t * .08; g.shadowOffsetY = t * .06;
        g.lineWidth = sw * 2; g.strokeStyle = contorno; g.strokeText(l, cx, cy); g.restore();
        // contorno claro interno (realce)
        g.lineWidth = sw * .7; g.strokeStyle = o.realce || 'rgba(255,255,255,.35)'; g.strokeText(l, cx, cy);
        // preenchimento em degradê
        const gr = g.createLinearGradient(0, cy - t * .5, 0, cy + t * .5);
        grad.forEach((c, j) => gr.addColorStop(j / (grad.length - 1), c));
        g.fillStyle = gr; g.fillText(l, cx, cy);
        // brilho na metade de cima
        g.save(); g.globalCompositeOperation = 'source-atop';
        const gb = g.createLinearGradient(0, cy - t * .5, 0, cy);
        gb.addColorStop(0, 'rgba(255,255,255,.45)'); gb.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gb; g.fillRect(0, cy - t * .6, w, t * .6); g.restore();
      });
    }, K);
    cacheArte.set(chave, tex);
    if (cacheArte.size > 900) cacheArte.delete(cacheArte.keys().next().value);
    return tex;
  }
  class Arte extends PIXI.Sprite {
    constructor(str, tam, o) { super(arte(str, tam, o)); this.anchor.set(.5); this.o = o || {}; this.tam = tam; this.str = str; }
    set texto(s) { if (s !== this.str) { this.str = s; this.texture = arte(s, this.tam, this.o); } }
    get texto() { return this.str; }
    estilo(tam, o) { this.tam = tam; this.o = o || {}; this.texture = arte(this.str, tam, this.o); }
  }

  // ------------------------------------------------------------------ texturas de bola
  const R0 = 64;
  const texBola = {};
  function texturaBola(cor, res = K) {
    const ch = cor + '@' + res;
    if (texBola[ch]) return texBola[ch];
    const S = 128, c = S / 2, r = S / 2 - 2;
    texBola[ch] = canvasTex(S, S, (g) => {
      let gr = g.createRadialGradient(c - r * .35, c - r * .4, r * .1, c, c, r);
      gr.addColorStop(0, hex(clarear(cor, .55))); gr.addColorStop(.45, hex(cor)); gr.addColorStop(1, hex(escurecer(cor, .6)));
      g.fillStyle = gr; g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.fill();
      gr = g.createRadialGradient(c - r * .12, c - r * .15, r * .05, c, c, r * .62);
      gr.addColorStop(0, '#ffffff'); gr.addColorStop(.85, '#f3f3f3'); gr.addColorStop(1, '#cfcfcf');
      g.fillStyle = gr; g.beginPath(); g.arc(c, c, r * .62, 0, Math.PI * 2); g.fill();
      g.lineWidth = r * .05; g.strokeStyle = hex(escurecer(cor, .25));
      g.beginPath(); g.arc(c, c, r * .62, 0, Math.PI * 2); g.stroke();
      g.lineWidth = r * .04; g.strokeStyle = 'rgba(0,0,0,.5)';
      g.beginPath(); g.arc(c, c, r - r * .02, 0, Math.PI * 2); g.stroke();
    }, res);
    return texBola[ch];
  }
  const texBrilho = canvasTex(128, 128, (g) => {
    const gr = g.createRadialGradient(46, 34, 2, 46, 34, 36);
    gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(.5, 'rgba(255,255,255,.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.ellipse(46, 34, 36, 22, -0.6, 0, Math.PI * 2); g.fill();
    const g2 = g.createRadialGradient(86, 98, 1, 86, 98, 20);
    g2.addColorStop(0, 'rgba(255,255,255,.3)'); g2.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = g2; g.beginPath(); g.arc(86, 98, 20, 0, Math.PI * 2); g.fill();
  }, K);
  const texSuave = canvasTex(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  });
  const texSombra = canvasTex(64, 32, (g) => {
    const gr = g.createRadialGradient(32, 16, 0, 32, 16, 30);
    gr.addColorStop(0, 'rgba(0,0,0,.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.scale(1, .5); g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill();
  });
  const texRot = {};
  function texturaRotulo(t, res = K) {
    const ch = t + '@' + res;
    if (texRot[ch]) return texRot[ch];
    const S = 128, c = S / 2;
    texRot[ch] = canvasTex(S, S, (g) => {
      g.textAlign = 'center'; g.textBaseline = 'middle';
      const tam = t.length >= 3 ? 34 : t.length === 2 ? 46 : 52;
      g.font = `${tam}px "${F_NUM}"`;
      g.fillStyle = '#141414';
      g.fillText(t, c, c + 2);
    }, res);
    return texRot[ch];
  }

  // ------------------------------------------------------------------ bola
  class Bola extends PIXI.Container {
    constructor(cor, texto, raio, res = K) {
      super();
      this.res = res;
      this.sombra = new PIXI.Sprite(texSombra);
      this.sombra.anchor.set(.5); this.sombra.y = R0 * .95; this.sombra.width = R0 * 2; this.sombra.height = R0 * .5;
      this.base = new PIXI.Sprite(texturaBola(cor, res));
      this.base.anchor.set(.5); this.base.width = this.base.height = R0 * 2;
      this.rotulo = new PIXI.Container();
      this.lab = new PIXI.Sprite(PIXI.Texture.EMPTY);
      this.lab.anchor.set(.5); this.rotulo.addChild(this.lab);
      this.brilho = new PIXI.Sprite(texBrilho);
      this.brilho.anchor.set(.5); this.brilho.width = this.brilho.height = R0 * 2;
      this.addChild(this.sombra, this.base, this.rotulo, this.brilho);
      this.definir(cor, texto);
      this.raio = raio;
    }
    set raio(r) { this._r = r; this.scale.set(r / R0); }
    get raio() { return this._r; }
    set giro(a) { this.rotulo.rotation = a; }
    get giro() { return this.rotulo.rotation; }
    definir(cor, texto) {
      this.cor = cor;
      this.base.texture = texturaBola(cor, this.res);
      this.lab.visible = texto != null && String(texto) !== '';
      if (this.lab.visible) { this.lab.texture = texturaRotulo(String(texto), this.res); this.lab.width = this.lab.height = R0 * 2; }
    }
  }

  // ------------------------------------------------------------------ sons (WebAudio sintetizado)
  let actx = null;
  function audio() {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    return actx;
  }
  // efeitos do sorteio saem mais altos; na comemoração voltam ao normal, para não cobrir a voz e a música
  const VOL_EFEITOS = 2.5;
  let efeitos = null;
  function saidaEfeitos(a) {
    if (!efeitos) {
      const g = a.createGain(), lim = a.createDynamicsCompressor();   // segura os picos quando muitos sons se juntam
      lim.threshold.value = -8; lim.ratio.value = 8; lim.attack.value = .003; lim.release.value = .12;
      const teto = a.createGain(); teto.gain.value = .7;               // o limitador ainda sobe o volume; isto evita distorcer
      g.connect(lim).connect(teto).connect(a.destination);
      efeitos = g;
    }
    efeitos.gain.value = anuncio ? 1 : VOL_EFEITOS;
    return efeitos;
  }
  function bip(freq, dur = .05, tipo = 'square', vol = .08, glide = 0) {
    try {
      const a = audio(), o = a.createOscillator(), g = a.createGain();
      o.type = tipo; o.frequency.value = freq;
      if (glide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + glide), a.currentTime + dur);
      g.gain.setValueAtTime(vol, a.currentTime);
      g.gain.exponentialRampToValueAtTime(.0001, a.currentTime + dur);
      o.connect(g).connect(saidaEfeitos(a)); o.start(); o.stop(a.currentTime + dur + .02);
    } catch (e) { /* sem áudio */ }
  }
  const somTick = () => bip(rnd(900, 1300), .035, 'square', .05);
  const somRevela = () => { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => bip(f, .18, 'triangle', .12), i * 70)); };
  const somQuique = (v = 1) => bip(rnd(180, 240), .06, 'sine', .15 * v, -80);
  const somComporta = () => bip(320, .12, 'sawtooth', .05, -200);
  let ultimoRolar = 0;
  const somRolar = () => { const t = performance.now(); if (t - ultimoRolar > 70) { ultimoRolar = t; bip(rnd(90, 130), .04, 'triangle', .05); } };

  // ------------------------------------------------------------------ voz
  // 1º tenta o áudio gerado pela IA (assets/audio/<nome>.wav); senão usa a voz do navegador.
  let falandoAte = 0;
  function falar(texto, arquivo) {
    const el = new Audio(`../assets/audio/${arquivo || nomeAudio(texto)}.wav`);
    let reserva = false;
    const usarReserva = () => { if (!reserva) { reserva = true; falarNavegador(texto); } };
    el.onloadedmetadata = () => { falandoAte = performance.now() + el.duration * 1000; };
    el.onerror = usarReserva;
    el.play().catch(usarReserva);
  }
  function falarNavegador(texto, aoFim = () => {}) {
    if (!('speechSynthesis' in window)) { aoFim(); return; }
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = 'pt-BR'; u.rate = .95;
    const v = speechSynthesis.getVoices().find(v => v.lang && v.lang.toLowerCase().startsWith('pt'));
    if (v) u.voice = v;
    u.onend = u.onerror = aoFim;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }

  // ------------------------------------------------------------------ camadas
  const camJogo = new PIXI.Container();
  const camFx = new PIXI.Container();
  const camUi = new PIXI.Container();
  const camLat = new PIXI.Container();                 // painéis laterais (atrás do globo)
  const camTopo = new PIXI.Container();                // bola em primeiro plano
  const veu = new PIXI.Graphics().rect(0, 0, W, H).fill(0x050002);
  veu.alpha = 0;
  const camFesta = new PIXI.Container(), camAnuncio = new PIXI.Container();   // comemorações, acima de tudo
  camFesta.eventMode = 'none';
  app.stage.addChild(camLat, veu, camJogo, camFx, camTopo, camUi, camFesta, camAnuncio);

  // moldura estilo máquina (borda dourada dupla, fundo escuro com degradê)
  const cacheMoldura = new Map();
  function moldura(x, y, w, h, o = {}) {
    const chave = [w, h, o.fundo || ''].join('|');
    let tex = cacheMoldura.get(chave);
    if (!tex) {
      tex = canvasTex(w, h, (g) => {
        const gr = g.createLinearGradient(0, 0, 0, h);
        const f = o.fundo || ['#2a0610', '#12030a'];
        gr.addColorStop(0, f[0]); gr.addColorStop(1, f[1]);
        rr(g, 3, 3, w - 6, h - 6, 24); g.fillStyle = gr; g.fill();
        const go = g.createLinearGradient(0, 0, 0, h);
        go.addColorStop(0, '#fff1b0'); go.addColorStop(.3, '#e3a93a'); go.addColorStop(.7, '#9a5a12'); go.addColorStop(1, '#f2c45a');
        g.lineWidth = 7; g.strokeStyle = go; rr(g, 4, 4, w - 8, h - 8, 24); g.stroke();
        g.lineWidth = 2; g.strokeStyle = 'rgba(255,240,190,.45)'; rr(g, 13, 13, w - 26, h - 26, 17); g.stroke();
      }, 1);
      cacheMoldura.set(chave, tex);
    }
    const s = new PIXI.Sprite(tex); s.position.set(x, y);
    return s;
  }
  // faixa de título dourada (como as barras "Cartela / Aposta" das máquinas)
  function barra(label, cx, y, w, h = 58) {
    const c = new PIXI.Container();
    const tex = canvasTex(w, h, (g) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#fff3a8'); gr.addColorStop(.45, '#ffc21f'); gr.addColorStop(.55, '#f0a000'); gr.addColorStop(1, '#b86a00');
      rr(g, 1, 1, w - 2, h - 2, h / 2); g.fillStyle = gr; g.fill();
      g.lineWidth = 3; g.strokeStyle = '#5a2a00'; rr(g, 1.5, 1.5, w - 3, h - 3, h / 2); g.stroke();
      g.fillStyle = 'rgba(255,255,255,.35)'; rr(g, 10, 4, w - 20, h * .38, h / 3); g.fill();
      g.font = `${Math.round(h * .62)}px "${F_TIT}"`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#3a1500'; g.fillText(label, w / 2, h / 2 + 2);
    }, K);
    const s = new PIXI.Sprite(tex); s.anchor.set(.5, 0); s.position.set(cx, y);
    c.addChild(s);
    return c;
  }

  // ------------------------------------------------------------------ geometria
  const VX = 960, VY = 192, VR = 132;              // visor
  const TUBO_TOPO = VY + VR + 34, TUBO_BASE = 818, TUBO_L = 80;
  const ANEL_Y = TUBO_BASE + 30;
  // pista oval (estádio) — como no Big Bingo
  const R_PISTA = 22;                     // raio das bolas na pista
  const P_CX = 960, P_CY = 1003, P_R = 37, P_A = 846; // centro, raio da curva, meia-reta
  const P_YT = P_CY - P_R, P_YB = P_CY + P_R;
  const P_L = 4 * P_A + 2 * Math.PI * P_R;
  const P_PASSO = P_L / 76;
  function pontoPista(s) {
    s = ((s % P_L) + P_L) % P_L;
    if (s < P_A) return { x: P_CX + s, y: P_YT };
    s -= P_A;
    if (s < Math.PI * P_R) { const a = -Math.PI / 2 + s / P_R; return { x: P_CX + P_A + P_R * Math.cos(a), y: P_CY + P_R * Math.sin(a) }; }
    s -= Math.PI * P_R;
    if (s < 2 * P_A) return { x: P_CX + P_A - s, y: P_YB };
    s -= 2 * P_A;
    if (s < Math.PI * P_R) { const a = Math.PI / 2 + s / P_R; return { x: P_CX - P_A + P_R * Math.cos(a), y: P_CY + P_R * Math.sin(a) }; }
    s -= Math.PI * P_R;
    return { x: P_CX - P_A + s, y: P_YT };
  }
  // vaga k: enche a partir do centro da reta de baixo, alternando lados.
  // O caminho da entrada (topo, centro) até a vaga passa só por vagas ainda vazias.
  function vagaPista(k) {
    const u = Math.ceil(k / 2) * P_PASSO;
    return k % 2 === 1 ? (P_L / 2 - u) : -(P_L / 2 - u); // positivo = horário (pela direita)
  }

  // ------------------------------------------------------------------ fogo do visor
  const fogo = new PIXI.Container();
  const chamas = [];
  let intensidade = .35;
  function atualizarFogo(dt) {
    const alvo = intensidade * 3.2;
    const n = Math.floor(alvo) + (Math.random() < alvo % 1 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const s = new PIXI.Sprite(texSuave);
      s.anchor.set(.5); s.blendMode = ADD;
      const a = rnd(Math.PI * 1.02, Math.PI * 1.98);
      s.x = VX + Math.cos(a) * (VR + 22) + rnd(-6, 6);
      s.y = VY + Math.sin(a) * (VR + 22);
      s.vida = 0; s.max = rnd(.45, .9) * (0.8 + intensidade * .4);
      s.vx = Math.cos(a) * 25 + rnd(-15, 15); s.vy = -rnd(90, 210) * (0.7 + intensidade);
      s.tam = rnd(.5, 1.1) * (0.8 + intensidade * .4);
      fogo.addChild(s); chamas.push(s);
    }
    for (let i = chamas.length - 1; i >= 0; i--) {
      const s = chamas[i];
      s.vida += dt;
      const f = s.vida / s.max;
      if (f >= 1) { s.destroy(); chamas.splice(i, 1); continue; }
      s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= .97;
      s.scale.set(s.tam * (1 - f * .7));
      s.tint = f < .2 ? 0xffc040 : f < .5 ? 0xff6a10 : 0xb01808;
      s.alpha = (1 - f) * .55;
    }
  }

  // ------------------------------------------------------------------ visor
  const visor = new PIXI.Container();
  const aura = new PIXI.Sprite(texSuave);
  aura.anchor.set(.5); aura.position.set(VX, VY); aura.width = aura.height = VR * 4.2;
  aura.tint = 0xff7a10; aura.blendMode = ADD; aura.alpha = .45;
  const anelTex = canvasTex((VR + 44) * 2, (VR + 44) * 2, (g, w) => {
    const c = w / 2;
    const go = g.createLinearGradient(0, 0, 0, w);
    go.addColorStop(0, '#fff1b0'); go.addColorStop(.35, '#e3a93a'); go.addColorStop(.65, '#8a4a0a'); go.addColorStop(1, '#f2c45a');
    g.fillStyle = go; g.beginPath(); g.arc(c, c, VR + 40, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#3a1205'; g.beginPath(); g.arc(c, c, VR + 28, 0, Math.PI * 2); g.fill();
    const gj = g.createRadialGradient(c, c - VR * .3, VR * .1, c, c, VR + 6);
    gj.addColorStop(0, '#5a1018'); gj.addColorStop(1, '#14030a');
    g.fillStyle = gj; g.beginPath(); g.arc(c, c, VR + 6, 0, Math.PI * 2); g.fill();
    g.lineWidth = 6; g.strokeStyle = '#ffd877'; g.beginPath(); g.arc(c, c, VR + 6, 0, Math.PI * 2); g.stroke();
  }, K);
  const anel = new PIXI.Sprite(anelTex); anel.anchor.set(.5); anel.position.set(VX, VY);
  const lampadas = [];
  const NL = 30;
  for (let i = 0; i < NL; i++) {
    const a = i / NL * Math.PI * 2 - Math.PI / 2;
    const l = new PIXI.Sprite(texSuave);
    l.anchor.set(.5); l.blendMode = ADD;
    l.position.set(VX + Math.cos(a) * (VR + 34), VY + Math.sin(a) * (VR + 34));
    l.width = l.height = 26;
    lampadas.push(l);
  }
  const globo = new PIXI.Container(); globo.position.set(VX, VY);
  const vidroVisor = new PIXI.Sprite(texBrilho);
  vidroVisor.anchor.set(.5); vidroVisor.position.set(VX, VY); vidroVisor.width = vidroVisor.height = VR * 2; vidroVisor.alpha = .3;
  const dicaVisor = new Arte('APERTE ESPAÇO', 30, { fonte: F_TIT, sw: 4, maxW: VR * 1.7 });
  dicaVisor.position.set(VX, VY);
  visor.addChild(aura, anel, ...lampadas, globo, vidroVisor, dicaVisor);

  // física do globo: bolas dentro de um círculo, com gravidade, soprador e colisões
  const R_GLOBO = VR + 2, R_BG = 21, MAX_BG = 18;
  const bolasGlobo = [];
  let sopro = 0;                                       // 0 = parado, 1 = força total
  let ultimoToque = 0;
  function somToque(v) {
    const t = performance.now();
    if (t - ultimoToque < 45 || v < 160) return;
    ultimoToque = t;
    bip(rnd(1500, 2600), .022, 'triangle', Math.min(.05, v / 14000));
  }
  function encherGlobo() {
    // mostra só bolas que ainda não saíram; perto do fim o globo vai esvaziando
    const restam = Object.keys(itens).map(Number).filter(k => !sorteados.includes(k));
    const visiveis = new Set(bolasGlobo.map(b => b.chave));
    const fora = restam.filter(k => !visiveis.has(k)).sort(() => Math.random() - .5);
    while (bolasGlobo.length < Math.min(MAX_BG, restam.length) && fora.length) {
      const k = fora.pop();
      const b = new Bola(corDe(k), modo === 'numeros' ? String(k) : '', R_BG);
      b.sombra.visible = false;
      b.chave = k; b.x = rnd(-60, 60); b.y = rnd(-100, -40);
      b.vx = rnd(-80, 80); b.vy = 0; b.w = 0;
      globo.addChild(b); bolasGlobo.push(b);
    }
  }
  function esvaziarGlobo() {
    bolasGlobo.length = 0; sopro = 0;
    globo.removeChildren().forEach(c => c.destroy({ children: true }));
  }
  function tirarDoGlobo(b) {
    const i = bolasGlobo.indexOf(b);
    if (i >= 0) bolasGlobo.splice(i, 1);
    b.destroy({ children: true });
  }
  function passoGlobo(dt) {
    const SUB = 3, h = dt / SUB, lim = R_GLOBO - R_BG;
    for (let n = 0; n < SUB; n++) {
      for (const b of bolasGlobo) {
        if (b.presa) continue;
        b.vy += 1300 * h;
        if (sopro > 0) {
          // jato central que oscila de lado; quem sobe bate no teto e desce pelas bordas
          const eixo = Math.sin(tempo * 5) * 38;
          const jato = Math.max(0, 1 - Math.abs(b.x - eixo) / 62);
          b.vy -= 5200 * jato * sopro * h;
          b.vx += (-b.x * 14 + rnd(-9000, 9000)) * sopro * h;   // puxa de volta para o jato
          b.vy += rnd(-7000, 7000) * sopro * h;
        }
        const am = Math.exp(-(sopro > 0 ? 1.1 : 1.6) * h);
        b.vx *= am; b.vy *= am;
        const v = Math.hypot(b.vx, b.vy);
        if (v > 950) { b.vx *= 950 / v; b.vy *= 950 / v; }
        b.x += b.vx * h; b.y += b.vy * h;
        b.w += (b.vx / R_BG - b.w) * Math.min(1, 6 * h);
        b.giro += b.w * h;
      }
      for (let i = 0; i < bolasGlobo.length; i++) for (let j = i + 1; j < bolasGlobo.length; j++) {
        const a = bolasGlobo[i], b = bolasGlobo[j];
        if (a.presa || b.presa) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || .01;
        if (d >= R_BG * 2) continue;
        const nx = dx / d, ny = dy / d, ov = (R_BG * 2 - d) / 2;
        a.x -= nx * ov; a.y -= ny * ov; b.x += nx * ov; b.y += ny * ov;
        const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (vn < 0) {
          const imp = vn * (vn < -60 ? .9 : .5);       // colisão lenta quase não quica
          a.vx += imp * nx; a.vy += imp * ny; b.vx -= imp * nx; b.vy -= imp * ny;
          somToque(-vn);
        }
      }
      for (const b of bolasGlobo) {
        if (b.presa) continue;
        const d = Math.hypot(b.x, b.y);
        if (d <= lim) continue;
        const nx = b.x / d, ny = b.y / d;
        b.x = nx * lim; b.y = ny * lim;
        const vn = b.vx * nx + b.vy * ny;
        if (vn > 0) { const q = vn > 60 ? 1.65 : 1; b.vx -= q * vn * nx; b.vy -= q * vn * ny; somToque(vn); }
      }
    }
  }

  // câmera: aproxima o globo e escurece o resto
  const cam = { z: 0 };
  const ZOOM = .75, CAM_Y = 430;
  function aplicarCamera() {
    camJogo.pivot.set(VX, VY);
    camJogo.position.set(VX, VY + (CAM_Y - VY) * cam.z);
    camJogo.scale.set(1 + ZOOM * cam.z);
    veu.alpha = .72 * cam.z;
  }

  // bola em primeiro plano, com raios de luz atrás
  const HX = W / 2, HY = 440, HR = 290;
  const texRaios = canvasTex(512, 512, (g) => {
    g.translate(256, 256);
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2, l = i % 2 ? .07 : .12;
      const gr = g.createRadialGradient(0, 0, 60, 0, 0, 256);
      gr.addColorStop(0, 'rgba(255,255,255,.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 256, a - l, a + l); g.closePath(); g.fill();
    }
  });
  const raiosBola = new PIXI.Sprite(texRaios);
  raiosBola.anchor.set(.5); raiosBola.position.set(HX, HY); raiosBola.blendMode = ADD; raiosBola.alpha = 0;
  const haloBola = new PIXI.Sprite(texSuave);
  haloBola.anchor.set(.5); haloBola.blendMode = ADD; haloBola.alpha = 0;
  const heroi = new Bola(0x888888, '', HR, 4);
  heroi.sombra.visible = false; heroi.visible = false;
  const legenda = new Arte(' ', 130, { maxW: 1500, maxLinhas: 2 });
  legenda.position.set(HX, HY + HR + 115); legenda.visible = false;
  const clarao = new PIXI.Graphics().rect(0, 0, W, H).fill(0xfff4d0);
  clarao.alpha = 0;
  camTopo.addChild(raiosBola, haloBola, heroi, legenda, clarao);

  // confete
  const confetes = [];
  function chuvaConfete(n) {
    for (let i = 0; i < n; i++) soltarConfete(rnd(0, W), -20, 1, camFesta, Math.PI / 2, i);
  }
  // direcao: jato em leque (canhão de confete); sem ela, espalha para todos os lados
  function soltarConfete(x, y, n = 80, camada = null, direcao = null, desloc = 0) {
    for (let i = 0; i < n; i++) {
      const c = new PIXI.Sprite(PIXI.Texture.WHITE);
      c.anchor.set(.5); c.tint = PALETA[(i + desloc) % PALETA.length];
      c.lw = rnd(9, 16); c.lh = rnd(14, 24); c.width = c.lw; c.height = c.lh;
      const a = direcao == null ? rnd(0, Math.PI * 2) : direcao + rnd(-.35, .35), v = direcao == null ? rnd(500, 1500) : desloc || y < 0 ? rnd(50, 300) : rnd(900, 2400);
      c.position.set(x, y); c.vx = Math.cos(a) * v; c.vy = Math.sin(a) * v - (y < 0 ? 0 : 350);
      c.rotation = rnd(0, 6); c.vr = rnd(-9, 9); c.f = rnd(0, 6); c.vf = rnd(7, 14); c.vida = 0; c.max = rnd(1.5, 2.6);
      if (camada) camada.addChild(c); else camTopo.addChildAt(c, 2);   // sem camada: atrás da bola
      confetes.push(c);
    }
  }
  function atualizarConfete(dt) {
    for (let i = confetes.length - 1; i >= 0; i--) {
      const c = confetes[i];
      c.vida += dt;
      if (c.vida >= c.max) { c.destroy(); confetes.splice(i, 1); continue; }
      const am = Math.exp(-2.2 * dt);
      c.vx *= am; c.vy = c.vy * am + 750 * dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.rotation += c.vr * dt; c.f += c.vf * dt;
      c.height = Math.max(1, c.lh * Math.abs(Math.cos(c.f)));  // vira no ar
      c.alpha = Math.min(1, (c.max - c.vida) / .4);
    }
  }
  function limparSorteio() {
    limparSuspense();
    cam.z = 0; aplicarCamera(); sopro = 0;
    heroi.visible = legenda.visible = false;
    raiosBola.alpha = haloBola.alpha = clarao.alpha = 0;
    confetes.splice(0).forEach(c => c.destroy());
    rastro.removeChildren().forEach(c => c.destroy());
  }


  // ------------------------------------------------------------------ tubo, comporta e anel de saída
  const tubo = new PIXI.Container();
  const tuboTex = canvasTex(TUBO_L + 24, TUBO_BASE - TUBO_TOPO + 20, (g, w, h) => {
    const go = g.createLinearGradient(0, 0, w, 0);
    go.addColorStop(0, '#9a5a12'); go.addColorStop(.25, '#fff1b0'); go.addColorStop(.5, '#e3a93a'); go.addColorStop(1, '#7a3a08');
    rr(g, 0, 0, w, h, 20); g.fillStyle = go; g.fill();
    const gi = g.createLinearGradient(0, 0, w, 0);
    gi.addColorStop(0, '#000'); gi.addColorStop(.5, '#1a0508'); gi.addColorStop(1, '#000');
    rr(g, 9, 9, w - 18, h - 18, 14); g.fillStyle = gi; g.fill();
    g.strokeStyle = '#3a1a1e'; g.lineWidth = 2;
    for (let y = 36; y < h - 16; y += 44) for (const dx of [-17, 17]) { g.beginPath(); g.arc(w / 2 + dx, y + (dx > 0 ? 22 : 0), 15, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,.16)'; rr(g, 16, 22, 8, h - 44, 4); g.fill();
  }, K);
  const tuboS = new PIXI.Sprite(tuboTex); tuboS.anchor.set(.5, 0); tuboS.position.set(VX, TUBO_TOPO - 10);
  const comportaTex = canvasTex(TUBO_L / 2 + 16, 18, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#f4f6f8'); gr.addColorStop(.5, '#9aa0a8'); gr.addColorStop(1, '#5a5f66');
    rr(g, 0, 0, w, h, 6); g.fillStyle = gr; g.fill(); g.strokeStyle = '#3a3d42'; g.lineWidth = 2; rr(g, 1, 1, w - 2, h - 2, 6); g.stroke();
  }, K);
  const comportaE = new PIXI.Sprite(comportaTex); comportaE.anchor.set(1, .5);
  const comportaD = new PIXI.Sprite(comportaTex); comportaD.anchor.set(0, .5);
  comportaE.position.set(VX, TUBO_TOPO - 4); comportaD.position.set(VX, TUBO_TOPO - 4);
  const rastro = new PIXI.Container();
  const bolasNoTubo = new PIXI.Container();
  const anelSaida = new PIXI.Container();
  const anelG = new PIXI.Graphics();
  anelG.circle(0, 0, 34).stroke({ width: 10, color: 0xff7a10 });
  anelG.circle(0, 0, 34).stroke({ width: 3, color: 0xffe08a });
  const anelBrilho = new PIXI.Sprite(texSuave);
  anelBrilho.anchor.set(.5); anelBrilho.width = anelBrilho.height = 150; anelBrilho.tint = 0xff8a20; anelBrilho.blendMode = ADD; anelBrilho.alpha = .5;
  anelSaida.addChild(anelBrilho, anelG);
  anelSaida.position.set(VX, ANEL_Y);
  tubo.addChild(tuboS, rastro, bolasNoTubo, comportaE, comportaD);

  // ------------------------------------------------------------------ pista oval
  const pista = new PIXI.Container();
  const pistaTex = canvasTex(2 * P_A + 2 * P_R + 70, 2 * P_R + 70, (g, w, h) => {
    const cx = w / 2, cy = h / 2;
    const go = g.createLinearGradient(0, 0, 0, h);
    go.addColorStop(0, '#fff1b0'); go.addColorStop(.3, '#e3a93a'); go.addColorStop(.7, '#8a4a0a'); go.addColorStop(1, '#f2c45a');
    rr(g, 0, 0, w, h, h / 2); g.fillStyle = go; g.fill();
    const gf = g.createLinearGradient(0, 0, 0, h);
    gf.addColorStop(0, '#1b2a8a'); gf.addColorStop(.5, '#0c145a'); gf.addColorStop(1, '#1b2a8a');
    rr(g, 7, 7, w - 14, h - 14, (h - 14) / 2); g.fillStyle = gf; g.fill();
    // canaleta do trilho (estádio) e divisória central
    const est = (rx) => { g.beginPath(); g.moveTo(cx - P_A, cy - rx); g.lineTo(cx + P_A, cy - rx); g.arc(cx + P_A, cy, rx, -Math.PI / 2, Math.PI / 2);
      g.lineTo(cx - P_A, cy + rx); g.arc(cx - P_A, cy, rx, Math.PI / 2, Math.PI * 1.5); g.closePath(); };
    g.lineWidth = R_PISTA * 2 + 8; g.strokeStyle = '#050a30'; est(P_R); g.stroke();
    g.lineWidth = 2; g.strokeStyle = 'rgba(120,150,255,.5)'; est(P_R + R_PISTA + 4); g.stroke(); est(P_R - R_PISTA - 4); g.stroke();
    g.lineWidth = 4; g.strokeStyle = '#d9a441'; g.beginPath(); g.moveTo(cx - P_A + 10, cy); g.lineTo(cx + P_A - 10, cy); g.stroke();
  }, 1);
  const pistaS = new PIXI.Sprite(pistaTex); pistaS.anchor.set(.5); pistaS.position.set(P_CX, P_CY);
  const bolasPista = new PIXI.Container();
  pista.addChild(pistaS, bolasPista);

  camJogo.addChild(fogo, visor, tubo, pista, anelSaida);

  // ------------------------------------------------------------------ faíscas
  const faiscas = [];
  function explodir(x, y, n = 90, cores = [0xffe27a, 0xff9a2a, 0xffffff, 0xff4d3a], camada = camFx) {
    for (let i = 0; i < n; i++) {
      const s = new PIXI.Sprite(texSuave);
      s.anchor.set(.5); s.blendMode = ADD;
      const a = rnd(0, Math.PI * 2), v = rnd(250, 950);
      s.position.set(x, y); s.vx = Math.cos(a) * v; s.vy = Math.sin(a) * v - 150;
      s.vida = 0; s.max = rnd(.5, 1.2); s.tint = cores[i % cores.length]; s.tam = rnd(.25, .6);
      camada.addChild(s); faiscas.push(s);
    }
  }
  function onda(x, y, cor = 0xffd060, camada = camFx) {
    const g = new PIXI.Graphics().circle(0, 0, 50).stroke({ width: 10, color: cor });
    g.position.set(x, y); g.blendMode = ADD; camada.addChild(g);
    gsap.fromTo(g.scale, { x: .6, y: .6 }, { x: 4.2, y: 4.2, duration: .7, ease: 'power2.out' });
    gsap.to(g, { alpha: 0, duration: .7, ease: 'power1.in', onComplete: () => g.destroy() });
  }
  function atualizarFaiscas(dt) {
    for (let i = faiscas.length - 1; i >= 0; i--) {
      const s = faiscas[i];
      s.vida += dt;
      const f = s.vida / s.max;
      if (f >= 1) { s.destroy(); faiscas.splice(i, 1); continue; }
      s.vy += 900 * dt; s.vx *= .985;
      s.x += s.vx * dt; s.y += s.vy * dt;
      s.scale.set(s.tam * (1 - f * .6)); s.alpha = 1 - f;
    }
  }

  // ------------------------------------------------------------------ estado do jogo
  let modo = null;          // 'numeros' | 'palavras'
  let itens = {};
  let sorteados = [];
  let animando = false;
  let terminado = false;    // saiu o bingo (cartela cheia): o sorteio acabou
  let automatico = false;
  let palavras = [];

  async function carregarPalavras() {
    try {
      const r = await fetch('../assets/dbCha.txt');
      const t = await r.text();
      return t.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    } catch (e) {
      return ['Natal', 'Estrela', 'Presépio', 'Anjo', 'Sino', 'Paz', 'Amor', 'Esperança'];
    }
  }
  const corDe = k => modo === 'numeros' ? CORES[faixa(k)] : PALETA[(k - 1) % PALETA.length];
  const rotuloDe = k => modo === 'numeros' ? String(k) : String(sorteados.indexOf(k) + 1 || '?');

  // ------------------------------------------------------------------ cartelas impressas (QR code)
  // output/cartelas.json é gravado pelo bingo.py; o QR de cada cartela traz BNG1:<id>:<n|p>:<25 valores>.
  let cartelas = [];            // [{ id, colunas, chaves:Set }]
  let cartelasModo = null;
  let regra = 'linha';          // todo sorteio começa valendo linha; depois que alguém faz, vale 'cheia'
  let ganhouLinha = [];         // ids de quem ganhou a linha
  let ganhadores = [];          // ids na ordem em que bateram
  let quaseCont = null;
  let nomes = {};               // id -> jogador; ficam no servidor (output/nomes.json)
  const enviar = (rota, dados) => fetch(rota, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados) });
  // avisa o servidor (e os celulares) de cada bola; se falhar, a próxima consulta reenvia
  let publicado = '', encerrado = false;
  const estadoJogo = () => ({ modo, regra, sorteados: [...sorteados], linha: [...ganhouLinha], fim: terminado });
  async function publicar() {
    const d = estadoJogo(), ass = JSON.stringify(d);
    try { const r = await enviar('/api/estado', d); if (r.ok) publicado = ass; } catch (e) { /* sem servidor */ }
  }
  async function sincronizar() {
    try {
      const r = await fetch('/api/estado', { cache: 'no-store' });
      if (r.ok) {
        const { nomes: novo, gerado_em, mudancas } = await r.json();
        // cartelas geradas (ou refeitas) com o jogo já aberto entram sozinhas
        if (`${gerado_em}|${mudancas}` !== cartelasGeracao) { await carregarCartelas(); nomes = novo; atualizarQuase(); conferencia.listar(); }
        const novos = Object.keys(novo).filter(id => novo[id] !== nomes[id]);
        if (JSON.stringify(novo) !== JSON.stringify(nomes)) {
          nomes = novo; atualizarQuase(); conferencia.listar();
          if (novos.length) avisarCadastro(novos);
        }
        if (!animando && JSON.stringify(estadoJogo()) !== publicado) await publicar();
      }
    } catch (e) { /* sem servidor */ }
    if (!encerrado) setTimeout(sincronizar, 1500);
  }
  const nomeCartela = id => `CARTELA ${String(id).padStart(2, '0')}${nomes[id] ? ' · ' + nomes[id] : ''}`;
  let timerCadastro = null;
  function avisarCadastro(ids) {
    const el = document.getElementById('cadastro');
    el.textContent = ids.length > 3 ? `${ids.length} cartelas cadastradas` : 'Cadastrada: ' + ids.map(nomeCartela).join(', ');
    el.classList.add('visivel');
    bip(880, .1, 'sine', .08); setTimeout(() => bip(1320, .14, 'sine', .08), 90);
    clearTimeout(timerCadastro); timerCadastro = setTimeout(() => el.classList.remove('visivel'), 4000);
  }
  let cartelasGeracao = null, cartelasErro = false;
  async function carregarCartelas() {
    cartelasErro = false;
    try {
      const r = await fetch('../output/cartelas.json', { cache: 'no-store' });
      if (r.status === 404) { cartelas = []; cartelasGeracao = 'null|0'; return; }
      if (!r.ok) throw new Error(r.status);
      const d = await r.json();
      cartelasModo = d.modo; cartelasGeracao = `${d.gerado_em}|${d.mudancas || 0}`;
      cartelas = d.cartelas.map(c => Object.assign(Cartelas.preparar(c.id, c.colunas), { celular: !!c.celular }));
    } catch (e) { console.error('cartelas', e); cartelas = []; cartelasGeracao = undefined; cartelasErro = true; }
  }
  // sorteio com o gerador de criptografia do navegador: não dá para prever a próxima bola a partir das que saíram
  function aoAcaso(n) {
    const v = new Uint32Array(1), teto = 2 ** 32 - 2 ** 32 % n;    // descarta a sobra, para todas terem a mesma chance
    do crypto.getRandomValues(v); while (v[0] >= teto);
    return v[0] % n;
  }
  const emJogo = () => Cartelas.emJogo(cartelas, nomes);
  const concorre = c => emJogo().some(o => o.id === c.id);
  const situacao = (c, saiu = new Set(sorteados)) => Cartelas.situacao(c, saiu, regra);
  const texQuase = new Map();
  function atualizarQuase() {
    if (!quaseCont) return;
    quaseCont.removeChildren().forEach(c => c.destroy());
    const x0 = DX + 34, y0 = DY + 632, w = DW - 68, alt = 50;
    const linha = (txt, cor, i, destaque, bolas = [], ou = false) => {
      const ch = [modo, txt, cor, destaque, bolas, ou].join('|');
      let tex = texQuase.get(ch);
      if (!tex) {
        tex = canvasTex(w, alt - 6, (g, ww, hh) => {
          rr(g, 0, 0, ww, hh, 12); g.fillStyle = destaque ? 'rgba(255,205,60,.22)' : 'rgba(255,255,255,.07)'; g.fill();
          g.font = `30px "${F_TIT}"`; g.textBaseline = 'middle';
          const [esq, dir] = txt.split('\t');
          g.lineWidth = 5; g.lineJoin = 'round'; g.strokeStyle = 'rgba(0,0,0,.6)';
          const largBolas = bolas.length ? desenharFaltam(g, bolas, ou, ww - 12, hh, cor) + 12 : 0;
          const cabe = ww - 48 - largBolas - (dir ? g.measureText(dir).width : 0);   // nome comprido encolhe em vez de invadir
          g.textAlign = 'left'; g.strokeText(esq, 16, hh / 2 + 2, cabe); g.fillStyle = '#fff'; g.fillText(esq, 16, hh / 2 + 2, cabe);
          if (dir) { g.textAlign = 'right'; g.strokeText(dir, ww - 16, hh / 2 + 2); g.fillStyle = cor; g.fillText(dir, ww - 16, hh / 2 + 2); }
        }, K);
        texQuase.set(ch, tex);
      }
      const s = new PIXI.Sprite(tex); s.position.set(x0, y0 + i * alt); quaseCont.addChild(s);
    };
    if (!cartelas.length) {
      if (cartelasErro) { linha('Não consegui ler as cartelas.\t', '#fff', 0); linha('Feche e abra o jogo de novo.\t', '#fff', 1); return; }
      linha('Crie as cartelas na tela inicial\t', '#fff', 0);
      linha('para acompanhar aqui.\t', '#fff', 1);
      return;
    }
    if (!sorteados.length) {
      const cad = Object.keys(nomes);
      const n = emJogo().length, sobra = cartelas.length - n;
      linha(`${n} ${n === 1 ? 'cartela' : 'cartelas'} em jogo\t${sobra ? sobra + ' sem nome' : ''}`, '#5fff6a', 0);
      cad.slice(0, cad.length > 3 ? 2 : 3).forEach((id, i) => linha(`${nomeCartela(id)}\t`, '#fff', i + 1));
      if (cad.length > 3) linha(`+ ${cad.length - 2} jogadores\t`, '#fff', 3);
      return;
    }
    Cartelas.maisPerto(emJogo(), new Set(sorteados), regra).slice(0, 4).forEach(({ c, f, bolas, ou }, i) => {
      const txt = f === 0 ? (regra === 'linha' ? 'LINHA!' : 'BINGO!') : bolas.length ? '' : `FALTAM ${f}`;
      const cor = f === 0 ? '#5fff6a' : f === 1 ? '#ff5a3a' : f === 2 ? '#ffb020' : '#ffe27a';
      linha(`${nomeCartela(c.id)}\t${txt}`, cor, i, f <= 1, bolas, ou);
    });
  }
  // bolas que faltam, encostadas à direita; devolve a largura usada
  function desenharFaltam(g, bolas, ou, direita, alt, cor) {
    g.save();
    const num = modo === 'numeros', r = alt / 2 - 2, sep = ou ? 34 : 6;
    let tam = num ? 20 : 23;
    const fonte = () => { g.font = `${tam}px "${num ? F_NUM : F_TIT}"`; };
    const larg = k => num ? r * 2 : g.measureText(itens[k]).width + 20;
    const total = () => bolas.reduce((s, k) => s + larg(k), 0) + sep * (bolas.length - 1);
    fonte();
    while (!num && tam > 13 && total() > 400) { tam--; fonte(); }
    const usado = total();
    let x = direita - usado;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    bolas.forEach((k, i) => {
      const l = larg(k), c = corDe(k), gr = g.createLinearGradient(0, 2, 0, alt - 2);
      gr.addColorStop(0, hex(clarear(c, .35))); gr.addColorStop(1, hex(escurecer(c, .25)));
      rr(g, x, 2, l, alt - 4, num ? r : 10); g.fillStyle = gr; g.fill();
      g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,.75)'; g.stroke();
      if (num) { g.beginPath(); g.arc(x + r, alt / 2, r * .76, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.fillStyle = '#1a1015'; } else {
        g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,.55)'; g.strokeText(itens[k], x + l / 2, alt / 2 + 1); g.fillStyle = '#fff';
      }
      g.fillText(num ? String(k) : itens[k], x + l / 2, alt / 2 + 1);
      x += l;
      if (ou && i < bolas.length - 1) { g.save(); g.font = `20px "${F_TIT}"`; g.fillStyle = cor; g.fillText('ou', x + sep / 2, alt / 2 + 1); g.restore(); }
      x += sep;
    });
    g.restore();
    return usado;
  }
  function conferirGanhadores() {
    const saiu = new Set(sorteados);
    const novos = emJogo().filter(c => !ganhadores.includes(c.id) && situacao(c, saiu).falta === 0).map(c => c.id);
    ganhadores.push(...novos);
    if (regra === 'linha') ganhouLinha.push(...novos);
    return novos;
  }

  // ------------------------------------------------------------------ painel de números (cartela)
  const CEL_W = 80, CEL_H = 64;
  const texCel = {};
  function texturaCelula(n, marcado) {
    const ch = n + (marcado ? 'm' : 'l');
    if (texCel[ch]) return texCel[ch];
    const cor = CORES[faixa(n)];
    texCel[ch] = canvasTex(CEL_W, CEL_H, (g, w, h) => {
      if (marcado) {
        const gr = g.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, hex(clarear(cor, .35))); gr.addColorStop(.5, hex(cor)); gr.addColorStop(1, hex(escurecer(cor, .35)));
        rr(g, 1, 1, w - 2, h - 2, 10); g.fillStyle = gr; g.fill();
        g.fillStyle = 'rgba(255,255,255,.25)'; rr(g, 4, 3, w - 8, h * .4, 8); g.fill();
        g.lineWidth = 2; g.strokeStyle = hex(escurecer(cor, .55)); rr(g, 1, 1, w - 2, h - 2, 10); g.stroke();
      } else {
        const gr = g.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#e9e2cf');
        rr(g, 1, 1, w - 2, h - 2, 10); g.fillStyle = gr; g.fill();
        g.lineWidth = 2; g.strokeStyle = '#8a6a30'; rr(g, 1, 1, w - 2, h - 2, 10); g.stroke();
      }
      g.font = `40px "${F_NUM}"`; g.textAlign = 'center'; g.textBaseline = 'middle';
      if (marcado) { g.lineWidth = 6; g.lineJoin = 'round'; g.strokeStyle = 'rgba(0,0,0,.6)'; g.strokeText(String(n), w / 2, h / 2 + 2); g.fillStyle = '#fff'; }
      else g.fillStyle = '#1a1a1a';
      g.fillText(String(n), w / 2, h / 2 + 2);
    }, K);
    return texCel[ch];
  }

  const lateralE = new PIXI.Container();
  const lateralD = new PIXI.Container();
  camLat.addChild(lateralE, lateralD);
  let celulas = {};
  let celulaAtual = null;
  const destaqueCel = new PIXI.Graphics();
  let chipsCont = null;
  let grande = null, grandeSub = null, ultimasCont = null, contador = null, autoTxt = null;

  const EX = 26, EY = 18, EW = 790, EH = 880;
  const DX = 1104, DY = 18, DW = 790, DH = 880;

  function montarLaterais() {
    bolasUltimas.forEach(b => b.parent && b.parent.removeChild(b));
    if (destaqueCel.parent) destaqueCel.parent.removeChild(destaqueCel);
    lateralE.removeChildren().forEach(c => c.destroy({ children: true }));
    lateralD.removeChildren().forEach(c => c.destroy({ children: true }));
    celulas = {}; celulaAtual = null;

    // ---------- esquerda
    lateralE.addChild(moldura(EX, EY, EW, EH));
    if (modo === 'numeros') {
      lateralE.addChild(barra('PAINEL DE NÚMEROS', EX + EW / 2, EY + 22, 520));
      const x0 = EX + 88, y0 = EY + 100;
      for (let li = 0; li < 5; li++) {
        const yb = y0 + li * 156;
        // etiqueta da faixa (ex.: 1 a 15)
        const cor = CORES[li];
        const etq = canvasTex(58, 2 * CEL_H + 8, (g, w, h) => {
          const gr = g.createLinearGradient(0, 0, w, 0);
          gr.addColorStop(0, hex(clarear(cor, .3))); gr.addColorStop(1, hex(escurecer(cor, .35)));
          rr(g, 0, 0, w, h, 12); g.fillStyle = gr; g.fill();
          g.lineWidth = 2; g.strokeStyle = 'rgba(0,0,0,.5)'; rr(g, 1, 1, w - 2, h - 2, 12); g.stroke();
          g.font = `22px "${F_NUM}"`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
          g.lineWidth = 4; g.lineJoin = 'round'; g.strokeStyle = 'rgba(0,0,0,.6)';
          [[String(li * 15 + 1), h * .25], ['a', h * .5], [String(li * 15 + 15), h * .75]].forEach(([t, y]) => { g.strokeText(t, w / 2, y); g.fillText(t, w / 2, y); });
        }, K);
        const es = new PIXI.Sprite(etq); es.position.set(EX + 22, yb); lateralE.addChild(es);
        for (let c = 0; c < 15; c++) {
          const n = li * 15 + c + 1;
          const col = c % 8, lin = Math.floor(c / 8);
          const s = new PIXI.Sprite(texturaCelula(n, false));
          s.anchor.set(.5);
          s.position.set(x0 + col * (CEL_W + 3) + CEL_W / 2, yb + lin * (CEL_H + 8) + CEL_H / 2);
          s.marcar = (m) => { s.texture = texturaCelula(n, m); };
          celulas[n] = s;
          lateralE.addChild(s);
        }
      }
      lateralE.addChild(destaqueCel);
    } else {
      lateralE.addChild(barra('PALAVRAS SORTEADAS', EX + EW / 2, EY + 22, 540));
      chipsCont = new PIXI.Container(); lateralE.addChild(chipsCont);
    }

    // ---------- direita
    lateralD.addChild(moldura(DX, DY, DW, DH));
    lateralD.addChild(barra(modo === 'numeros' ? 'BOLA DA VEZ' : 'PALAVRA DA VEZ', DX + DW / 2, DY + 22, 440));
    grande = new Arte(' ', modo === 'numeros' ? 210 : 104, modo === 'numeros' ? {} : { maxW: DW - 70, maxLinhas: 2 });
    grande.position.set(DX + DW / 2, DY + 190);
    grandeSub = new Arte(' ', 42, { fonte: F_TIT, grad: ['#ffffff', '#ffe9b0'], sw: 6, maxW: DW - 60 });
    grandeSub.position.set(DX + DW / 2, DY + 320);
    const b2 = barra('ÚLTIMAS BOLAS', DX + DW / 2, DY + 358, 360, 46);
    ultimasCont = new PIXI.Container(); ultimasCont.position.set(DX + DW / 2, DY + 456);
    contador = new Arte('0 / 75', 40, { grad: ['#fff6b0', '#ffd23a', '#ff9a00'], sw: 3, contorno: '#000' });
    contador.position.set(DX + DW / 2, DY + 538);
    const b3 = barra(regra === 'linha' ? 'MAIS PERTO DA LINHA' : 'MAIS PERTO DA CARTELA CHEIA', DX + DW / 2, DY + 572, 560, 46);
    quaseCont = new PIXI.Container();
    autoTxt = new Arte(' ', 24, { fonte: F_TIT, grad: ['#d8ffd8', '#5fff6a'], sw: 4 });
    autoTxt.position.set(DX + DW / 2, DY + DH - 50);
    const ajuda = new Arte('ESPAÇO sorteia · A auto · V celular · L regra · ESC menu', 22, { fonte: F_TIT, grad: ['#ffffff', '#e0d0b0'], sw: 3 });
    ajuda.position.set(DX + DW / 2, DY + DH - 22); ajuda.alpha = .8;
    lateralD.addChild(grande, grandeSub, b2, ultimasCont, contador, b3, quaseCont, autoTxt, ajuda);
    atualizarInfo();
    atualizarQuase();
  }

  function atualizarInfo() {
    if (!contador) return;
    contador.texto = `${sorteados.length} / ${Object.keys(itens).length}`;
    autoTxt.texto = automatico ? '● AUTOMÁTICO LIGADO' : ' ';
  }

  const bolasUltimas = [];
  function atualizarUltimas() {
    const ult = sorteados.slice(-6, -1).reverse();
    while (bolasUltimas.length < 5) bolasUltimas.push(new Bola(0x888888, '0', 46));
    bolasUltimas.forEach((b, i) => {
      if (b.parent !== ultimasCont) ultimasCont.addChild(b);
      b.visible = i < ult.length;
      if (!b.visible) return;
      const k = ult[i];
      b.definir(corDe(k), rotuloDe(k));
      b.x = (i - (ult.length - 1) / 2) * 112;
      b.alpha = 1 - i * .1;
      if (i === 0) gsap.fromTo(b, { x: b.x - 112, alpha: 0 }, { x: b.x, alpha: 1, duration: .5, ease: 'power2.out' });
    });
  }

  const texChip = new Map();
  function desenharChips() {
    if (!chipsCont) return;
    chipsCont.removeChildren().forEach(c => c.destroy());
    const x0 = EX + 30, y0 = EY + 100, xMax = EX + EW - 30, yMax = EY + EH - 26;
    const med = document.createElement('canvas').getContext('2d');
    for (let tam = 46; tam >= 16; tam -= 2) {
      med.font = `${tam}px "${F_TIT}"`;
      let x = x0, y = y0; const alt = Math.round(tam * 1.45); let ok = true; const pos = [];
      for (let i = 0; i < sorteados.length; i++) {
        const k = sorteados[i];
        const txt = `${i + 1}. ${itens[k]}`;
        const w = Math.ceil(med.measureText(txt).width + tam * .9);
        if (x + w > xMax) { x = x0; y += alt + 8; }
        if (y + alt > yMax) { ok = false; break; }
        pos.push([k, txt, x, y, w, alt]); x += w + 8;
      }
      if (ok || tam === 16) {
        pos.forEach(([k, txt, x, y, w, a]) => {
          const atual = k === sorteados[sorteados.length - 1];
          const ch = [txt, tam, w, a, corDe(k), atual].join('|');
          let tex = texChip.get(ch);
          if (!tex) {
            const cor = corDe(k);
            tex = canvasTex(w + 8, a + 8, (g) => {
              const gr = g.createLinearGradient(0, 4, 0, a + 4);
              gr.addColorStop(0, hex(clarear(cor, .3))); gr.addColorStop(1, hex(escurecer(cor, .3)));
              rr(g, 4, 4, w, a, a / 2.4); g.fillStyle = gr; g.fill();
              g.fillStyle = 'rgba(255,255,255,.22)'; rr(g, 8, 6, w - 8, a * .4, a / 3); g.fill();
              g.lineWidth = atual ? 5 : 2; g.strokeStyle = atual ? '#ffd84a' : 'rgba(0,0,0,.5)'; rr(g, 4, 4, w, a, a / 2.4); g.stroke();
              g.font = `${tam}px "${F_TIT}"`; g.textAlign = 'center'; g.textBaseline = 'middle';
              g.lineWidth = Math.max(3, tam / 8); g.lineJoin = 'round'; g.strokeStyle = 'rgba(0,0,0,.55)';
              g.strokeText(txt, 4 + w / 2, 4 + a / 2 + 2); g.fillStyle = '#fff'; g.fillText(txt, 4 + w / 2, 4 + a / 2 + 2);
            }, K);
            texChip.set(ch, tex);
          }
          const s = new PIXI.Sprite(tex); s.position.set(x - 4, y - 4);
          chipsCont.addChild(s);
        });
        break;
      }
    }
  }

  // ------------------------------------------------------------------ animação do sorteio
  function soltarRastro(b, cor) {
    const r = new PIXI.Sprite(texSuave);
    r.anchor.set(.5); r.tint = cor; r.blendMode = ADD; r.alpha = .5;
    r.width = r.height = b.raio * 2.4; r.position.set(b.x, b.y);
    rastro.addChild(r);
    gsap.to(r, { alpha: 0, width: b.raio * .6, height: b.raio * .6, duration: .28, onComplete: () => r.destroy() });
  }
  // a bola que chega empurra de leve as vizinhas, uma depois da outra
  function empurrarVizinhas(idx, sentido) {
    let ordem = 0;
    for (let j = idx - 2; ordem < 5; j -= 2) {
      const k = j < 0 ? 0 : j;                         // a bola 0 fica no centro e serve aos dois lados
      const v = bolasPista.children[k];
      if (!v || k === idx || v.vaga == null) break;
      const d = { s: 0 }, vaga = v.vaga, giro = v.giro;
      const mover = () => { if (v.destroyed) return; const p = pontoPista(vaga + d.s); v.x = p.x; v.y = p.y; v.giro = giro + d.s / R_PISTA; };
      gsap.timeline({ delay: ordem * .035 })
        .to(d, { s: sentido * 7 * Math.pow(.72, ordem), duration: .07, ease: 'power2.out', onUpdate: mover })
        .to(d, { s: 0, duration: .3, ease: 'elastic.out(1, .5)', onUpdate: mover });
      ordem++;
      if (j <= 0) break;
    }
  }

  // --- suspense: falta uma bola para alguém. A bola vem fechada numa casca que se abre a cada batida do coração
  const casca = [1, -1].map((lado) => {                      // 1 = metade de cima, -1 = de baixo
    const S = 256, r = S / 2 - 3;
    const s = new PIXI.Sprite(canvasTex(S, S, (g) => {
      const c = S / 2, dentes = 9;
      g.beginPath(); g.moveTo(0, c);
      for (let i = 0; i <= dentes; i++) g.lineTo(i / dentes * S, c + (i % 2 ? 9 : -9));
      g.lineTo(S, lado > 0 ? 0 : S); g.lineTo(0, lado > 0 ? 0 : S); g.closePath(); g.clip();
      g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2);
      const gr = g.createRadialGradient(c * .7, c * .6, 8, c, c, r);
      gr.addColorStop(0, '#fff3b8'); gr.addColorStop(.35, '#ffc93a'); gr.addColorStop(.8, '#c97a10'); gr.addColorStop(1, '#7a4206');
      g.fillStyle = gr; g.fill();
      g.lineWidth = 5; g.strokeStyle = '#5a2e04'; g.stroke();
      g.font = `150px "${F_NUM}"`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      g.lineWidth = 12; g.strokeStyle = '#6b1216'; g.strokeText('?', c, c + 8); g.fillStyle = '#fff'; g.fillText('?', c, c + 8);
      g.beginPath();                                           // borda quebrada
      for (let i = 0; i <= dentes; i++) g.lineTo(i / dentes * S, c + (i % 2 ? 9 : -9));
      g.lineWidth = 6; g.strokeStyle = '#fff0b0'; g.stroke();
    }, K));
    s.anchor.set(.5); s.width = s.height = R0 * 2.08; s.visible = false;
    heroi.addChild(s);
    return s;
  });
  const vinheta = new PIXI.Sprite(canvasTex(240, 135, (g) => {
    g.scale(240 / 135, 1);
    const gr = g.createRadialGradient(67.5, 67.5, 26, 67.5, 67.5, 82);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(.6, 'rgba(70,0,8,.75)'); gr.addColorStop(1, 'rgba(20,0,2,.97)');
    g.fillStyle = gr; g.fillRect(0, 0, 135, 135);
  }));
  vinheta.width = W; vinheta.height = H; vinheta.alpha = 0; vinheta.eventMode = 'none';
  camTopo.addChildAt(vinheta, 0);
  function limparSuspense() { casca.forEach(c => { c.visible = false; }); vinheta.alpha = 0; }
  function abrirCasca(f) {                                     // 0 = fechada; 1 = metades afastadas de um raio
    casca[0].y = -R0 * f; casca[1].y = R0 * f;
    casca[0].rotation = -f * .25; casca[1].rotation = -f * .2;
  }
  function somCoracao(forca) {
    try {
      const a = audio();
      [[0, 1], [.2, .7]].forEach(([atraso, v]) => {            // tum-tum
        const t = a.currentTime + atraso, g = a.createGain();
        g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.55 * v * forca, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + .24);
        g.connect(saidaEfeitos(a));
        [['sine', 105, 46, 1], ['triangle', 190, 80, .35]].forEach(([tipo, de, ate, vol]) => {   // o 2º dá corpo em caixa de som pequena
          const o = a.createOscillator(), go = a.createGain();
          o.type = tipo; o.frequency.setValueAtTime(de, t); o.frequency.exponentialRampToValueAtTime(ate, t + .13);
          go.gain.value = vol; o.connect(go).connect(g); o.start(t); o.stop(t + .26);
        });
      });
    } catch (e) { /* sem áudio */ }
  }
  const porUmaBola = () => {
    const saiu = new Set(sorteados);
    return emJogo().filter(c => !ganhadores.includes(c.id) && situacao(c, saiu).falta === 1);
  };

  function sortear() {
    if (!modo || animando || terminado) return;
    const disponiveis = Object.keys(itens).map(Number).filter(k => !sorteados.includes(k));
    if (!disponiveis.length) return;
    animando = true;
    audio();
    const chave = disponiveis[aoAcaso(disponiveis.length)];
    const idx = sorteados.length; // posição desta bola na pista (ainda não entrou em 'sorteados')
    const rotulo = modo === 'numeros' ? String(chave) : String(idx + 1);
    const tl = gsap.timeline({ onComplete: () => { animando = false; if (automatico && !anuncio) agendarAuto(); } });
    dicaVisor.visible = false;
    const porUma = porUmaBola(), suspense = porUma.length > 0;

    // 1. soprador liga, bolas se misturam, câmera aproxima
    const liga = { v: 0 };
    tl.to(liga, { v: 1, duration: .35, onUpdate: () => { sopro = liga.v; } }, 0);
    tl.to(cam, { z: 1, duration: 1.1, ease: 'power2.inOut', onUpdate: aplicarCamera }, 0);
    tl.call(() => { grande.alpha = .3; grandeSub.texto = ' '; }, null, 0);
    for (let i = 0; i < 9; i++) tl.call(() => bip(160 + i * 45, .1, 'triangle', .05, 60), null, .1 + i * .13);

    // 2. uma bola é puxada para o centro e vem para a frente
    let t = 1.3, presa = null;
    const puxa = { f: 0, x: 0, y: 0 };
    tl.call(() => {
      presa = bolasGlobo.find(b => b.chave === chave);
      if (!presa) {                                    // a sorteada não estava entre as visíveis: assume o lugar de uma
        presa = bolasGlobo[0]; presa.chave = chave;
        presa.definir(corDe(chave), modo === 'numeros' ? rotulo : '');
      }
      presa.presa = true; puxa.x = presa.x; puxa.y = presa.y;
      globo.addChild(presa);                           // na frente das outras
      bip(300, .3, 'sine', .1, 900);
    }, null, t);
    tl.to(puxa, { f: 1, duration: .28, ease: 'power2.in', onUpdate: () => {
      if (!presa || presa.destroyed) return;
      presa.x = puxa.x * (1 - puxa.f); presa.y = puxa.y * (1 - puxa.f);
      presa.raio = R_BG * (1 + puxa.f * .5);
    } }, t);
    t += .28;
    const voo = { raio: 0 };
    tl.call(() => {
      tirarDoGlobo(presa);
      heroi.definir(corDe(chave), ''); heroi.giro = 0; heroi.alpha = 1;
      heroi.position.set(VX, CAM_Y); heroi.raio = R_BG * 1.5 * (1 + ZOOM); heroi.visible = true;
      voo.raio = heroi.raio;
      if (suspense) {
        abrirCasca(0); casca.forEach(c => { c.visible = true; c.alpha = 1; });
        heroi.definir(corDe(chave), modo === 'numeros' ? rotulo : ''); heroi.lab.y = 0; heroi.lab.alpha = 1;
      }
      somComporta();
    }, null, t);
    tl.fromTo(voo, { raio: R_BG * 1.5 * (1 + ZOOM) }, { raio: HR, duration: .5, ease: 'back.out(1.5)', onUpdate: () => { heroi.raio = voo.raio; } }, t);
    tl.to(heroi, { x: HX, y: HY, duration: .5, ease: 'power2.out' }, t);
    tl.to(liga, { v: 0, duration: .5, onUpdate: () => { sopro = liga.v; } }, t);
    t += .12;

    // números girando no miolo da bola: entram por cima, saem por baixo e vão desacelerando
    const trocas = suspense ? 0 : 11;
    let anterior = null;
    for (let i = 0; i < trocas; i++) {
      const dur = .06 + Math.pow(i / (trocas - 1), 2.6) * .26;
      tl.call(() => {
        let k; do { k = disponiveis[Math.floor(Math.random() * disponiveis.length)]; } while (k === anterior && disponiveis.length > 1);
        anterior = k;
        heroi.definir(corDe(k), modo === 'numeros' ? String(k) : '?');
        gsap.fromTo(heroi.lab, { y: -26, alpha: .2 }, { y: 0, alpha: 1, duration: dur * .8, ease: 'power2.out', overwrite: true });
        bip(700 + i * 55, .04, 'square', .05);
      }, null, t);
      // batida no ritmo das trocas
      if (i > trocas - 5) tl.fromTo(heroi.scale, { x: HR / R0 * 1.05, y: HR / R0 * 1.05 }, { x: HR / R0, y: HR / R0, duration: dur * .9, immediateRender: false }, t);
      t += dur;
    }

    if (suspense) {
      t += .4;
      const oque = regra === 'linha' ? 'LINHA' : 'BINGO';
      tl.call(() => {
        legenda.estilo(74, { fonte: F_TIT, maxW: 1600, maxLinhas: 2 });
        legenda.texto = porUma.length <= 2 ? `${porUma.map(c => nomes[c.id] || nomeCartela(c.id)).join(' e ')}: POR UMA BOLA!` : `${porUma.length} CARTELAS POR UMA BOLA: ${oque}!`;
        legenda.visible = true;
      }, null, t);
      tl.fromTo(legenda.scale, { x: 0, y: 0 }, { x: 1, y: 1, duration: .4, ease: 'back.out(2)', immediateRender: false }, t);
      tl.to(vinheta, { alpha: .8, duration: .8 }, t);
      const vao = { f: 0 }, base = HR / R0;
      [.03, .07, .12, .18, .25, .33, .43, .55].forEach((f, i, todos) => {   // o coração acelera e a casca abre mais a cada batida
        const dur = .95 - i * .065, forca = .6 + .4 * i / (todos.length - 1);
        tl.call(() => somCoracao(forca), null, t);
        tl.fromTo(heroi.scale, { x: base * (1.05 + i * .008), y: base * (1.05 + i * .008) }, { x: base, y: base, duration: dur * .8, ease: 'power2.out', immediateRender: false }, t);
        tl.fromTo(vinheta, { alpha: 1 }, { alpha: .72, duration: dur * .85, immediateRender: false }, t + .02);
        tl.to(vao, { f, duration: dur * .9, ease: 'power1.out', onUpdate: () => abrirCasca(vao.f) }, t);
        t += dur;
      });
      tl.to(vao, { f: 2.6, duration: .4, ease: 'power2.out', onUpdate: () => abrirCasca(vao.f) }, t);
      tl.to(casca, { alpha: 0, duration: .4 }, t);
      tl.to(vinheta, { alpha: 0, duration: .4 }, t);
      tl.call(limparSuspense, null, t + .42);
    }

    // 3. travou: revelação
    tl.call(() => {
      sorteados.push(chave);
      const cor = corDe(chave);
      heroi.definir(cor, rotulo);
      gsap.killTweensOf(heroi.lab); heroi.lab.y = 0; heroi.lab.alpha = 1;
      onda(HX, HY, clarear(cor, .4)); setTimeout(() => { if (animando) onda(HX, HY); }, 130);
      explodir(HX, HY, 120); soltarConfete(HX, HY);
      raiosBola.tint = clarear(cor, .45); haloBola.tint = clarear(cor, .25);
      haloBola.position.set(HX, HY); haloBola.width = haloBola.height = HR * 4.4;
      somRevela();
      const nome = modo === 'numeros' ? extenso(chave).toUpperCase() : itens[chave];
      legenda.estilo(modo === 'numeros' ? 92 : 130, { fonte: modo === 'numeros' ? F_TIT : F_NUM, maxW: 1500, maxLinhas: 2 });
      legenda.texto = nome; legenda.visible = true;
      grande.alpha = 1;
      if (modo === 'numeros') {
        grande.texto = String(chave);
        grandeSub.texto = nome;
        falar(`${extenso(chave)}!`, `num_${String(chave).padStart(2, '0')}`);
      } else {
        grande.texto = nome;
        grandeSub.texto = `${sorteados.length}ª PALAVRA`;
        falar(nome);
      }
    }, null, t);
    tl.fromTo(clarao, { alpha: .32 }, { alpha: 0, duration: .35, ease: 'power2.out', immediateRender: false }, t);
    tl.fromTo(heroi.scale, { x: HR / R0 * 1.32, y: HR / R0 * 1.32 }, { x: HR / R0, y: HR / R0, duration: .75, ease: 'elastic.out(1, .45)', immediateRender: false }, t);
    tl.fromTo(legenda.scale, { x: 0, y: 0 }, { x: 1, y: 1, duration: .45, ease: 'back.out(2)', immediateRender: false }, t + .12);
    tl.fromTo(raiosBola, { alpha: 0, rotation: 0 }, { alpha: .75, duration: .3, immediateRender: false }, t);
    tl.to(raiosBola, { rotation: 1.1, duration: 1.9, ease: 'none' }, t);
    tl.fromTo(raiosBola.scale, { x: .8, y: .8 }, { x: 3, y: 3, duration: .6, ease: 'power3.out', immediateRender: false }, t);
    tl.fromTo(haloBola, { alpha: 0 }, { alpha: .6, duration: .3, immediateRender: false }, t);
    t += 1.5;

    // 4. mergulha no tubo enquanto a câmera volta
    const boca = { x: VX, y: TUBO_TOPO - 22 };
    tl.to([raiosBola, haloBola], { alpha: 0, duration: .25 }, t);
    tl.to(legenda.scale, { x: 0, y: 0, duration: .22, ease: 'back.in(1.6)' }, t);
    tl.to(cam, { z: 0, duration: .6, ease: 'power2.inOut', onUpdate: aplicarCamera }, t);
    tl.to(voo, { raio: R_PISTA + 4, duration: .6, ease: 'power2.inOut', onUpdate: () => { heroi.raio = voo.raio; } }, t);
    tl.to(heroi, { x: boca.x, duration: .6 }, t);
    tl.to(heroi, { y: boca.y, duration: .6, ease: 'back.in(1.3)' }, t);
    tl.to(heroi, { giro: Math.PI * 2, duration: .6, ease: 'power1.in' }, t);
    tl.call(() => {
      // o painel recebe a bola quando volta a ficar visível
      if (modo === 'numeros') {
        const c = celulas[chave];
        c.marcar(true); celulaAtual = c;
        gsap.fromTo(c.scale, { x: 1.6, y: 1.6 }, { x: 1, y: 1, duration: .6, ease: 'back.out(3)' });
        explodir(c.x, c.y, 30, [0xffffff, DOURADO]);
      } else desenharChips();
      gsap.fromTo(grande.scale, { x: .6, y: .6 }, { x: 1, y: 1, duration: .5, ease: 'back.out(2)' });
      atualizarUltimas(); atualizarInfo();
    }, null, t + .4);
    tl.call(somComporta, null, t + .35);
    tl.to(comportaE, { x: VX - 48, duration: .2, ease: 'power2.out' }, t + .35);
    tl.to(comportaD, { x: VX + 48, duration: .2, ease: 'power2.out' }, t + .35);
    t += .6;

    const mini = new Bola(corDe(chave), rotulo, R_PISTA + 4);
    mini.position.set(boca.x, boca.y); mini.visible = false;
    bolasNoTubo.addChild(mini);
    tl.call(() => { heroi.visible = legenda.visible = false; mini.visible = true; }, null, t);
    // queda em ziguezague, batendo nas paredes do vidro
    const lado = Math.random() < .5 ? 1 : -1, folga = 14, DQ = .62;
    const queda = { f: 0 };
    let batida = 0;
    tl.to(queda, { f: 1, duration: DQ, ease: 'power1.in', onUpdate: () => {
      const f = queda.f, fase = f * 3.5;               // cada unidade = uma travessia
      mini.y = boca.y + (TUBO_BASE - 18 - boca.y) * f;
      const tri = 1 - Math.abs(((fase + .5) % 2) - 1) * 2; // onda triangular -1..1
      mini.x = VX + lado * folga * tri * Math.min(1, (1 - f) * 5);
      mini.giro = lado * fase * 2.2;
      const r = mini.raio / R0;
      mini.scale.set(r * (1 - .08 * f), r * (1 + .12 * f)); // estica com a velocidade
      if (Math.floor(fase + .5) > batida) { batida = Math.floor(fase + .5); bip(rnd(700, 950), .03, 'triangle', .07); }
      soltarRastro(mini, corDe(chave));
    } }, t);
    tl.to([comportaE, comportaD], { x: VX, duration: .22, ease: 'power2.in' }, t + .2);
    t += DQ;

    // 5. sai pelo anel, quica na pista e rola até encostar nas outras
    const anda = { raio: R_PISTA + 4 };
    tl.call(() => {
      bolasNoTubo.removeChild(mini); bolasPista.addChild(mini);
      mini.x = VX; mini.raio = R_PISTA + 4;
      gsap.fromTo(anelSaida.scale, { x: 1.35, y: 1.35 }, { x: 1, y: 1, duration: .4, ease: 'back.out(3)' });
      gsap.fromTo(anelBrilho, { alpha: 1.3 }, { alpha: .5, duration: .5 });
      explodir(VX, ANEL_Y, 14, [0xffb040, 0xffe08a]);
    }, null, t);
    tl.to(mini, { y: P_YT, duration: .14, ease: 'none' }, t);
    tl.to(anda, { raio: R_PISTA, duration: .14, onUpdate: () => { mini.raio = anda.raio; } }, t);
    t += .14;
    const alvo = vagaPista(idx), sentido = Math.sign(alvo) || 1;
    // já sai rolando enquanto quica cada vez mais baixo
    const amassar = (v) => gsap.fromTo(mini.scale, { x: R_PISTA / R0 * (1 + .3 * v), y: R_PISTA / R0 * (1 - .3 * v) }, { x: R_PISTA / R0, y: R_PISTA / R0, duration: .16, overwrite: true });
    const pulo = { h: 0 };
    let tq = t;
    [[46, .3], [18, .19], [6, .11]].forEach(([alt, dur], i) => {
      tl.call(() => { somQuique(1 - i * .3); amassar(1 - i * .3); }, null, tq);
      tl.to(pulo, { h: alt, duration: dur / 2, ease: 'power2.out' }, tq);
      tl.to(pulo, { h: 0, duration: dur / 2, ease: 'power2.in' }, tq + dur / 2);
      tq += dur;
    });
    const durRola = Math.max(.8, Math.min(2.1, Math.abs(alvo) / 950));
    const prog = { s: 0 };
    tl.to(prog, { s: alvo, duration: durRola, ease: 'sine.inOut', onUpdate: () => {
      const p = pontoPista(prog.s);
      mini.x = p.x; mini.y = p.y - pulo.h;
      mini.giro = prog.s / R_PISTA;
      if (pulo.h < 1) somRolar();
    } }, t);
    t += durRola;
    tl.call(() => {
      mini.vaga = alvo;
      somQuique(.4); bip(1700, .03, 'triangle', .06);
      empurrarVizinhas(idx, sentido);
      // assenta com o número em pé, para dar para ler na pista
      gsap.to(mini, { giro: Math.round(mini.giro / (Math.PI * 2)) * Math.PI * 2, duration: .35, ease: 'back.out(2)' });
      encherGlobo();
      const novos = conferirGanhadores();
      if (novos.length && regra === 'cheia') terminado = true;
      atualizarQuase(); publicar();
      if (novos.length) anunciarGanhador(novos);
      else if (sorteados.length === Object.keys(itens).length) fimDoJogo();
    }, null, t);
  }

  let timerAuto = null;
  function agendarAuto() {
    clearTimeout(timerAuto);
    if (!automatico) return;
    const espera = Math.max(800, falandoAte - performance.now() + 600);
    timerAuto = setTimeout(() => { if (automatico) sortear(); }, espera);
  }

  // ------------------------------------------------------------------ anúncio de BINGO
  let anuncio = null;
  function mostrarFim() {
    dicaVisor.texto = terminado ? 'SORTEIO ENCERRADO' : 'APERTE ESPAÇO';
    dicaVisor.visible = terminado;
  }
  // para o caso de a cartela premiada não estar com ninguém
  function seguirSorteando() {
    terminado = false; fecharAnuncio(); mostrarFim(); publicar();
  }
  function mudarRegra(nova) {
    regra = nova;
    ganhadores = emJogo().filter(c => situacao(c).falta === 0).map(c => c.id); // não reanuncia quem já bateu
    montarLaterais();
    const ult = sorteados[sorteados.length - 1];
    if (ult != null) {
      if (modo === 'numeros') { sorteados.forEach(k => celulas[k].marcar(true)); celulaAtual = celulas[ult]; } else desenharChips();
      grande.texto = modo === 'numeros' ? String(ult) : itens[ult];
      grandeSub.texto = modo === 'numeros' ? extenso(ult).toUpperCase() : `${sorteados.length}ª PALAVRA`;
      atualizarUltimas();
    }
    publicar();
  }
  // a regra só muda quando fecham o anúncio, para dar tempo de conferir a linha no celular
  function continuarJogo() {
    fecharAnuncio(); mostrarFim();
    if (regra === 'linha') mudarRegra('cheia');
  }
  // --- comemorações: tudo que é animado fica em 'festa', para parar de uma vez ao fechar
  let festa = [], anuncioTexto = null;
  const rotuloItem = k => k === 0 ? '★' : modo === 'numeros' ? String(k) : itens[k];
  function textoNaCaixa(g, txt, cx, cy, larg, alt, max) {
    let tam = max, ls;
    const fonte = modo === 'numeros' || txt === '★' ? F_NUM : F_TIT;
    for (; tam > 9; tam--) {
      g.font = `${tam}px "${fonte}"`; ls = [];
      for (const p of txt.split(' ')) {
        const j = ls.length ? ls[ls.length - 1] + ' ' + p : p;
        if (ls.length && g.measureText(j).width <= larg) ls[ls.length - 1] = j; else ls.push(p);
      }
      if (ls.every(l => g.measureText(l).width <= larg) && ls.length * tam * 1.05 <= alt) break;
    }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    ls.forEach((l, i) => g.fillText(l, cx, cy + (i - (ls.length - 1) / 2) * tam * 1.05 + tam * .04));
  }
  function texturaCasa(k, tam) {
    return canvasTex(tam, tam, (g) => {
      const gr = g.createLinearGradient(0, 0, 0, tam);
      const [a, b] = k === 0 ? ['#e8404e', '#96121e'] : ['#4fd883', '#128043'];
      gr.addColorStop(0, a); gr.addColorStop(1, b);
      rr(g, 3, 3, tam - 6, tam - 6, tam * .14); g.fillStyle = gr; g.fill();
      g.lineWidth = Math.max(2, tam * .035); g.strokeStyle = '#ffe3a0'; g.stroke();
      g.fillStyle = k === 0 ? '#ffd84a' : '#fff'; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 4; g.shadowOffsetY = 2;
      textoNaCaixa(g, rotuloItem(k), tam / 2, tam / 2, tam * .84, tam * .8, tam * (modo === 'numeros' ? .46 : .24));
    }, K);
  }
  // trilha: assets/audio/trilha_bingo.mp3 (ou .m4a/.ogg/.wav), se você puser uma; senão a música que vem no jogo
  const trilhas = {};
  function carregarTrilha(qual) {
    return trilhas[qual] = trilhas[qual] || (async () => {
      for (const url of [...['mp3', 'm4a', 'ogg', 'wav'].map(x => `../assets/audio/trilha_${qual}.${x}`), `musica/${qual === 'inicio' ? 'bingo' : qual}.ogg`]) {
        try {
          const r = await fetch(url);
          if (r.ok) return Object.assign(await audio().decodeAudioData(await r.arrayBuffer()), { propria: url.startsWith('../') });   // propria: arquivo seu, não a que vem no jogo
        } catch (e) { console.warn('Não consegui tocar', url); }
      }
      return null;
    })();
  }
  const DURACAO_BINGO = 55, SUMIR = 3;    // segundos: a música do bingo para aqui, sumindo nos últimos 3
  const PAUSA_VOZ = { linha: 4, bingo: 10 };   // segundos de música alta até a voz repetir
  const VOL_TRILHA = .55, VOL_COM_VOZ = .13;
  let trilhaAtual = null;     // { ganho } enquanto a música toca
  let vozFalando = false;
  function volumeTrilha() {
    if (trilhaAtual) trilhaAtual.ganho.gain.setTargetAtTime(vozFalando ? VOL_COM_VOZ : VOL_TRILHA, audio().currentTime, .12);
  }
  const comVoz = sim => { vozFalando = sim; volumeTrilha(); };
  // tela inicial: Jingle Bells em repetição (ou assets/audio/trilha_inicio.mp3); some quando o sorteio começa
  const VOL_MENU = .35;
  const COMECO_MENU = 12, FADE_MENU = 2.5;   // segundos: a sua música começa neste ponto e entra e sai aos poucos
  let musicaMenu = null;
  async function tocarMenu() {
    const buf = await carregarTrilha('inicio');
    if (!buf || musicaMenu || modo || encerrado) return;
    const a = audio(), minha = musicaMenu = { f: null, g: a.createGain() };
    minha.g.gain.value = VOL_MENU; minha.g.connect(a.destination);
    const inicio = buf.propria && buf.duration > COMECO_MENU + 10 ? COMECO_MENU : fimDoSilencio(buf);
    const d = buf.getChannelData(0);                       // corta o silêncio do fim, para não ficar um buraco
    let ult = d.length - 1;
    while (ult > 0 && Math.abs(d[ult]) < .01) ult--;
    const dura = Math.max(FADE_MENU * 2, ult / buf.sampleRate - inicio);
    // uma volta da música; no fim começa outra, do mesmo ponto
    (function volta() {
      if (musicaMenu !== minha) return;
      const f = minha.f = a.createBufferSource(), fade = a.createGain(), t = a.currentTime, fim = t + dura;
      f.buffer = buf;
      fade.gain.setValueAtTime(0, t); fade.gain.linearRampToValueAtTime(1, t + FADE_MENU);
      fade.gain.setValueAtTime(1, fim - FADE_MENU); fade.gain.linearRampToValueAtTime(0, fim);
      f.connect(fade).connect(minha.g); f.start(0, inicio, dura);
      f.onended = volta;
    })();
  }
  function pararMenu() {
    if (!musicaMenu) return;
    const { f, g } = musicaMenu, t = audio().currentTime;
    musicaMenu = null;
    g.gain.setTargetAtTime(0, t, .25); f.stop(t + 1.5);
  }
  // muitos arquivos começam com um silêncio, que atrasaria a música
  function fimDoSilencio(buf) {
    const d = buf.getChannelData(0), max = Math.min(d.length, buf.sampleRate * 5);
    for (let i = 0; i < max; i++) if (Math.abs(d[i]) > .02) return Math.max(0, i / buf.sampleRate - .02);
    return 0;
  }
  // toca uma vez só (a do bingo, no máximo DURACAO_BINGO), ou até fecharem. Sem música, fica a fanfarra
  async function tocarTrilha(qual, reserva) {
    const minhaFesta = anuncio, buf = await carregarTrilha(qual);
    if (anuncio !== minhaFesta || !anuncio) return;
    if (!buf) { reserva(); return; }
    const a = audio(), f = a.createBufferSource(), ganho = a.createGain();
    f.buffer = buf; ganho.gain.value = vozFalando ? VOL_COM_VOZ : VOL_TRILHA;
    const saida = a.createGain();                           // separado do volume da voz, para um não atrapalhar o outro
    f.connect(ganho).connect(saida).connect(a.destination);
    const inicio = fimDoSilencio(buf), t0 = a.currentTime;
    let dura = buf.duration - inicio;
    f.start(0, inicio);
    if (qual === 'bingo') {
      dura = Math.min(dura, DURACAO_BINGO);
      saida.gain.setValueAtTime(1, t0 + Math.max(0, dura - SUMIR));
      saida.gain.linearRampToValueAtTime(0, t0 + dura);
      f.stop(t0 + dura);
    }
    const minha = trilhaAtual = { ganho, fim: t0 + dura };
    f.onended = () => { if (trilhaAtual === minha) trilhaAtual = null; };
    festa.push({ kill: () => {
      if (trilhaAtual === minha) trilhaAtual = null;
      ganho.gain.cancelScheduledValues(a.currentTime);
      ganho.gain.setTargetAtTime(0, a.currentTime, .2); f.stop(a.currentTime + 1.2);   // some aos poucos
    } });
  }
  function somFanfarra(notas, passo) {
    notas.forEach((f, i) => setTimeout(() => {
      const d = i === notas.length - 1 ? .7 : passo / 1000 * 1.1;
      bip(f, d, 'sawtooth', .05); bip(f * 1.5, d, 'triangle', .05); bip(f / 2, d, 'triangle', .07);
    }, i * passo));
  }
  function somPalmas(dur) {
    try {
      const a = audio(), n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < dur * 170; i++) {              // muitas palmas curtas espalhadas
        const ini = Math.floor(Math.random() * n), tam = Math.floor(a.sampleRate * .012), v = rnd(.2, .8);
        for (let j = 0; j < tam && ini + j < n; j++) d[ini + j] += (Math.random() * 2 - 1) * v * Math.exp(-j / tam * 5);
      }
      const f = a.createBufferSource(), bp = a.createBiquadFilter(), g = a.createGain();
      f.buffer = buf; bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = .7;
      g.gain.setValueAtTime(.0001, a.currentTime); g.gain.linearRampToValueAtTime(.16, a.currentTime + .4);
      g.gain.setValueAtTime(.16, a.currentTime + dur * .6); g.gain.linearRampToValueAtTime(.0001, a.currentTime + dur);
      f.connect(bp).connect(g).connect(a.destination); f.start();
      festa.push({ kill: () => { try { f.stop(); } catch (e) { /* já parou */ } } });
    } catch (e) { /* sem áudio */ }
  }
  function rojao() {
    const x = rnd(180, W - 180), y = rnd(120, 480), cor = PALETA[Math.floor(rnd(0, PALETA.length))];
    const r = new PIXI.Sprite(texSuave);
    r.anchor.set(.5); r.blendMode = ADD; r.tint = 0xffe6a0; r.width = 16; r.height = 60; r.position.set(x, H + 30);
    camFesta.addChild(r);
    bip(300, .5, 'sine', .03, 700);
    const tl = gsap.timeline();
    tl.to(r, { y, duration: .65, ease: 'power2.out' });
    tl.call(() => {
      r.visible = false;
      explodir(x, y, 75, [cor, clarear(cor, .5), 0xffffff], camFesta);
      bip(90, .25, 'triangle', .14, -40);
    });
    festa.push({ kill: () => { tl.kill(); if (!r.destroyed) r.destroy(); } });
  }
  // "Bingo!" + nome + cartela, em áudios separados; se faltar algum, a voz do navegador fala só esse pedaço
  async function falarGanhador(palavra, ids) {
    const minhaFesta = anuncio, nn = id => String(id).padStart(2, '0');
    const partes = [[palavra.toLowerCase(), `${palavra}!`], ...ids.flatMap(id => [   // [arquivo, texto]
      ...(nomes[id] ? [['nome_' + nomeAudio(nomes[id]), nomes[id]]] : []),
      ...(id <= 75 ? [['cartela', 'cartela'], ['num_' + nn(id), extenso(id)]] : [['cartela_' + nn(id), 'cartela ' + extenso(id)]])])];
    const sons = partes.map(([p]) => new Audio(`../assets/audio/${p}.wav`));
    const curta = new Audio(`../assets/audio/${partes[0][0]}_curta.wav`);   // só a palavra, para repetir; sem ela, repete a fala inteira
    const [temCurta, ...prontos] = await Promise.all([curta, ...sons].map(s => new Promise(ok => { s.oncanplaythrough = () => ok(true); s.onerror = () => ok(false); s.load(); })));
    if (anuncio !== minhaFesta) return;                    // já fecharam
    const aberta = () => anuncio === minhaFesta;
    festa.push({ kill: () => { [curta, ...sons].forEach(x => x.pause()); if ('speechSynthesis' in window) speechSynthesis.cancel(); } });
    const tocar = x => new Promise(ok => { x.onended = x.onerror = x.onpause = ok; x.currentTime = 0; x.play().catch(ok); });
    // sem nenhuma voz instalada no sistema, o navegador ficaria mudo: pula o pedaço em vez de esperar
    const peloNavegador = t => !('speechSynthesis' in window) || !speechSynthesis.getVoices().length ? Promise.resolve() : new Promise(ok => { setTimeout(ok, 9000); falarNavegador(t, ok); });   // 9 s: se ele não avisar que terminou
    const pausa = seg => new Promise(ok => setTimeout(ok, seg * 1000));

    comVoz(true);
    for (let i = 0; i < sons.length; i++) { if (!aberta()) return; await (prontos[i] ? tocar(sons[i]) : peloNavegador(partes[i][1])); }
    if (!aberta()) return;
    comVoz(false);

    // enquanto a música toca, a voz repete a palavra; nas pausas a trilha sobe
    for (;;) {
      await pausa(PAUSA_VOZ[palavra.toLowerCase()]);
      if (!aberta() || !trilhaAtual || trilhaAtual.fim - audio().currentTime < SUMIR + 1) return;
      comVoz(true);
      await pausa(.25);                                    // a trilha abaixa antes de a voz entrar
      if (!aberta()) return;
      await (temCurta ? tocar(curta) : prontos[0] ? tocar(sons[0]) : peloNavegador(`${palavra}!`));
      if (!aberta()) return;
      comVoz(false);
    }
  }

  function anunciarGanhador(ids) {
    automatico = false; clearTimeout(timerAuto); atualizarInfo();
    fecharAnuncio(); vozFalando = false;
    anuncio = new PIXI.Container(); anuncioTexto = new PIXI.Container();
    anuncioTexto.eventMode = 'none';
    const fundo = new PIXI.Graphics().rect(0, 0, W, H).fill(0x000000);
    fundo.eventMode = 'static'; fundo.on('pointertap', continuarJogo);
    anuncio.addChild(fundo); camUi.addChild(anuncio); camAnuncio.addChild(anuncioTexto);
    const tl = gsap.timeline(); festa.push(tl);
    if (regra === 'linha') festaLinha(ids, tl, fundo); else festaBingo(ids, tl, fundo);
  }

  // LINHA: as cinco casas da linha viram uma a uma, um raio dourado atravessa e sai serpentina dos lados
  function festaLinha(ids, tl, fundo) {
    const saiu = new Set(sorteados), casas = Cartelas.linhaFeita(cartelas.find(c => c.id === ids[0]), saiu) || [];
    const TAM = 210, PASSO_C = 232, Y = 560;
    tl.fromTo(fundo, { alpha: 0 }, { alpha: .8, duration: .3 }, 0);
    const t = new Arte('LINHA!', 250); t.position.set(W / 2, 250);
    anuncioTexto.addChild(t);
    tl.fromTo(t, { x: -700 }, { x: W / 2, duration: .55, ease: 'back.out(1.3)' }, .1);
    const sprites = casas.map((k, i) => {
      const s = new PIXI.Sprite(texturaCasa(k, TAM));
      s.anchor.set(.5); s.position.set(W / 2 + (i - 2) * PASSO_C, Y); s.scale.set(0, 1);
      anuncioTexto.addChild(s);
      const q = .65 + i * .2;
      tl.to(s.scale, { x: 1, duration: .3, ease: 'back.out(2)' }, q);
      tl.call(() => { bip(520 + i * 130, .12, 'triangle', .12); explodir(s.x, Y, 14, [0xffe27a, 0xffffff], camFesta); }, null, q);
      return s;
    });
    const fim = .65 + 5 * .2 + .15;
    const raio = new PIXI.Sprite(texSuave);
    raio.anchor.set(.5); raio.blendMode = ADD; raio.tint = 0xffc830; raio.width = 420; raio.height = 120; raio.position.set(-250, Y);
    anuncioTexto.addChild(raio);
    tl.to(raio, { x: W + 250, duration: .5, ease: 'power1.in' }, fim);
    sprites.forEach((s, i) => tl.to(s, { y: Y - 46, duration: .16, ease: 'power2.out', yoyo: true, repeat: 1 }, fim + .14 + i * .06));
    tl.call(() => {
      tocarTrilha('linha', () => somFanfarra([392, 523, 659, 784], 120)); somPalmas(2.5);
      soltarConfete(40, 760, 70, camFesta, -Math.PI / 3); soltarConfete(W - 40, 760, 70, camFesta, -Math.PI * 2 / 3);
    }, null, fim + .1);
    const n = new Arte(ids.map(nomeCartela).join('  ·  '), 84, { fonte: F_TIT, grad: ['#ffffff', '#ffe9b0', '#ffd23a'], sw: 9, maxW: 1700, maxLinhas: 2 });
    n.position.set(W / 2, 800); n.scale.set(0); anuncioTexto.addChild(n);
    tl.to(n.scale, { x: 1, y: 1, duration: .45, ease: 'back.out(2)' }, fim + .2);
    tl.call(() => falarGanhador('Linha', ids), null, fim + .75);
    const d = new Arte('Agora vale CARTELA CHEIA · ENTER segue · V confere a cartela', 34, { fonte: F_TIT, grad: ['#ffffff', '#e0d0b0'], sw: 5 });
    d.position.set(W / 2, 970); d.alpha = 0; anuncioTexto.addChild(d);
    tl.to(d, { alpha: 1, duration: .4 }, fim + .9);
  }

  // BINGO: rufo de tambor, letras caindo uma a uma, a cartela inteira acendendo, e fogos até fecharem
  function festaBingo(ids, tl, fundo) {
    tl.fromTo(fundo, { alpha: 0 }, { alpha: .88, duration: .5 }, 0);
    const raios = new PIXI.Sprite(texRaios);
    raios.anchor.set(.5); raios.position.set(W / 2, 560); raios.scale.set(5); raios.tint = 0xffb020; raios.blendMode = ADD; raios.alpha = 0;
    anuncio.addChild(raios);
    for (let i = 0; i < 16; i++) tl.call(() => bip(95 + rnd(-8, 8), .06, 'triangle', .05 + i * .007), null, i * .05);
    // letras
    const letras = [...'BINGO!'].map(l => new Arte(l, 270)), larg = letras.map(l => l.width - 88);
    let x = W / 2 - larg.reduce((a, b) => a + b, 0) / 2;
    letras.forEach((l, i) => {
      const lx = x + larg[i] / 2, q = .8 + i * .17; x += larg[i];
      l.position.set(lx, -260); l.rotation = rnd(-.5, .5); anuncioTexto.addChild(l);
      tl.to(l, { y: 190, rotation: 0, duration: .5, ease: 'bounce.out' }, q);
      tl.call(() => { bip(110, .16, 'sine', .28, -50); explodir(lx, 300, 16, [0xffe27a, 0xff9a2a], camFesta); }, null, q + .18);
    });
    const q = 2.15;
    const flash = new PIXI.Graphics().rect(0, 0, W, H).fill(0xfff0c0); flash.alpha = 0; anuncioTexto.addChild(flash);
    tl.fromTo(flash, { alpha: .4 }, { alpha: 0, duration: .5, immediateRender: false }, q);
    tl.call(() => {
      tocarTrilha('bingo', () => somFanfarra([392, 392, 523, 659, 523, 659, 784], 150)); somPalmas(6);
      onda(W / 2, 540, 0xffd060, camFesta);
      soltarConfete(W / 2, 420, 130, camFesta);
      const giro = gsap.to(raios, { rotation: Math.PI * 2, duration: 30, ease: 'none', repeat: -1 });
      const pulsa = letras.map((l, i) => gsap.to(l, { y: 172, duration: .45, ease: 'sine.inOut', yoyo: true, repeat: -1, delay: i * .08 }));
      const fogos = gsap.timeline({ repeat: -1 });         // fogos e chuva de confete até alguém fechar
      fogos.call(rojao, null, 0).call(() => chuvaConfete(14), null, .3).call(rojao, null, .55).call(() => chuvaConfete(14), null, .8).to({}, { duration: .3 }, .8);
      festa.push(giro, fogos, ...pulsa);
    }, null, q);
    tl.to(raios, { alpha: .45, duration: .6 }, q);
    // até duas cartelas aparecem inteiras; com mais ganhadoras, só os nomes
    const estiloNome = { fonte: F_TIT, grad: ['#ffffff', '#ffe9b0', '#ffd23a'], sw: 9 };
    if (ids.length <= 2) ids.forEach((id, n) => {
      const c = cartelas.find(o => o.id === id), CS = 90, cx = W / 2 + (n - (ids.length - 1) / 2) * 860, cy = 590;
      const g = new PIXI.Container(); g.position.set(cx, cy); g.scale.set(0);
      const m = moldura(-CS * 2.5 - 18, -CS * 2.5 - 18, CS * 5 + 36, CS * 5 + 36); g.addChild(m); anuncioTexto.addChild(g);
      tl.to(g.scale, { x: 1, y: 1, duration: .5, ease: 'back.out(1.6)' }, q + .1);
      for (let col = 0; col < 5; col++) for (let lin = 0; lin < 5; lin++) {
        const s = new PIXI.Sprite(texturaCasa(col === 2 && lin === 2 ? 0 : c.colunas[col][lin], CS));
        s.anchor.set(.5); s.position.set((col - 2) * CS, (lin - 2) * CS); s.scale.set(0); g.addChild(s);
        tl.to(s.scale, { x: 1, y: 1, duration: .25, ease: 'back.out(2.5)' }, q + .5 + (col + lin) * .09);   // acende em diagonal
      }
      const t = new Arte(nomeCartela(id), 76, { ...estiloNome, maxW: ids.length === 1 ? 1700 : 830, maxLinhas: 1 });
      t.position.set(cx, 905); t.scale.set(0); anuncioTexto.addChild(t);
      tl.to(t.scale, { x: 1, y: 1, duration: .45, ease: 'back.out(2)' }, q + 1.3);
    });
    else {
      const t = new Arte(ids.map(nomeCartela).join('  ·  '), 100, { ...estiloNome, maxW: 1700, maxLinhas: 4 });
      t.position.set(W / 2, 620); t.scale.set(0); anuncioTexto.addChild(t);
      tl.to(t.scale, { x: 1, y: 1, duration: .5, ease: 'back.out(2)' }, q + .3);
    }
    for (let i = 0; i < 9; i++) tl.call(() => bip(600 + i * 90, .06, 'triangle', .07), null, q + .5 + i * .09);
    tl.call(() => falarGanhador('Bingo', ids), null, q + 1.5);
    const d = new Arte('SORTEIO ENCERRADO · ENTER fecha · V confere · C continua sorteando', 34, { fonte: F_TIT, grad: ['#ffffff', '#e0d0b0'], sw: 5 });
    d.position.set(W / 2, 1020); d.alpha = 0; anuncioTexto.addChild(d);
    tl.to(d, { alpha: 1, duration: .4 }, q + 1.8);
  }
  function fecharAnuncio() {
    if (!anuncio) return;
    festa.splice(0).forEach(f => f.kill());
    anuncio.destroy({ children: true }); anuncioTexto.destroy({ children: true });
    anuncio = anuncioTexto = null;
  }

  // ------------------------------------------------------------------ fim
  let banner = null;
  function fimDoJogo() {
    automatico = false; atualizarInfo();
    banner = new PIXI.Container();
    const t = new Arte('SORTEIO COMPLETO', 90, { maxW: 1500 });
    t.position.set(VX, 540);
    banner.addChild(t);
    camUi.addChild(banner);
    gsap.from(t.scale, { x: .2, y: .2, duration: .6, ease: 'back.out(2)' });
    for (let i = 0; i < 6; i++) setTimeout(() => explodir(rnd(300, 1600), rnd(150, 600), 70), i * 350);
  }

  // ------------------------------------------------------------------ destaque piscando da última célula
  function atualizarDestaque() {
    destaqueCel.clear();
    if (!celulaAtual || !celulaAtual.parent) return;
    const on = Math.floor(tempo * 4) % 2 === 0;
    const x = celulaAtual.x - CEL_W / 2, y = celulaAtual.y - CEL_H / 2;
    destaqueCel.roundRect(x - 5, y - 5, CEL_W + 10, CEL_H + 10, 13).stroke({ width: 6, color: on ? 0xfff27a : 0xff9a00 });
  }

  // ------------------------------------------------------------------ menu
  const menu = new PIXI.Container();
  camUi.addChild(menu);
  function botao(rotulo, x, y, w, h, cor, acao) {
    const c = new PIXI.Container();
    const mk = (hover) => canvasTex(w, h + 10, (g) => {
      const cc = hover ? clarear(cor, .2) : cor;
      rr(g, 0, 10, w, h, 30); g.fillStyle = hex(escurecer(cor, .6)); g.fill();
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, hex(clarear(cc, .35))); gr.addColorStop(.5, hex(cc)); gr.addColorStop(1, hex(escurecer(cc, .3)));
      rr(g, 0, 0, w, h, 30); g.fillStyle = gr; g.fill();
      g.fillStyle = 'rgba(255,255,255,.25)'; rr(g, 12, 6, w - 24, h * .4, 22); g.fill();
      g.lineWidth = 5; g.strokeStyle = '#ffe3a0'; rr(g, 2.5, 2.5, w - 5, h - 5, 28); g.stroke();
      g.font = `${Math.round(h * .46)}px "${F_TIT}"`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 7; g.lineJoin = 'round'; g.strokeStyle = 'rgba(0,0,0,.55)'; g.strokeText(rotulo, w / 2, h / 2 + 3);
      g.fillStyle = '#fff'; g.fillText(rotulo, w / 2, h / 2 + 3);
    }, K);
    const tn = mk(false), th = mk(true);
    const s = new PIXI.Sprite(tn); s.anchor.set(.5);
    c.addChild(s); c.position.set(x, y);
    c.eventMode = 'static'; c.cursor = 'pointer';
    c.on('pointerover', () => { s.texture = th; gsap.to(c.scale, { x: 1.05, y: 1.05, duration: .2 }); });
    c.on('pointerout', () => { s.texture = tn; gsap.to(c.scale, { x: 1, y: 1, duration: .2 }); });
    c.on('pointertap', acao);
    return c;
  }
  // tela inicial: fundo, título e botões vêm prontos em web/img; aqui entram as bolas, a neve, as luzes e o brilho
  const BOLAS_MENU = [[63, 248, 797, 39], [58, 138, 844, 44], [53, 193, 893, 49], [48, 398, 935, 53], [47, 555, 944, 54], [33, 1308, 891, 53],
    [38, 1428, 930, 65], [13, 1526, 772, 37], [18, 1733, 814, 41], [23, 1787, 862, 45], [28, 1677, 909, 50]];
  const LUZES_MENU = [[1380, 24], [31, 684], [159, 114], [1846, 264], [411, 58], [59, 256], [24, 114], [353, 95], [262, 72], [1418, 50], [310, 21],
    [108, 22], [500, 31], [257, 910], [1800, 141], [1914, 538], [1873, 410], [251, 1035], [285, 1063], [134, 360], [1740, 430]];
  let menuVivo = null;      // { bolas, luzes, neve, feixe } quando a arte carregou
  function botaoImagem(tex, x, y, acao) {
    const c = new PIXI.Container(), s = new PIXI.Sprite(tex), luz = new PIXI.Sprite(tex);
    s.anchor.set(.5); luz.anchor.set(.5); luz.blendMode = ADD; luz.alpha = 0;
    c.addChild(s, luz); c.position.set(x, y); c.eventMode = 'static'; c.cursor = 'pointer';
    const anima = (e, a) => { gsap.to(c.scale, { x: e, y: e, duration: .2 }); gsap.to(luz, { alpha: a, duration: .2 }); };
    c.on('pointerover', () => anima(1.05, .28)); c.on('pointerout', () => anima(1, 0));
    c.on('pointertap', acao);
    return c;
  }
  async function montarMenu() {
    let t;
    try {
      const nomesImg = ['menu', 'botao_numeros', 'botao_palavras', 'botao_encerrar', 'titulo_mascara'];
      t = await Promise.all(nomesImg.map(n => PIXI.Assets.load(`img/${n}.webp`)));
    } catch (e) { console.warn('Sem a arte da tela inicial', e); montarMenuSimples(); return; }
    const fundo = new PIXI.Sprite(t[0]); fundo.width = W; fundo.height = H;
    menu.addChild(fundo);
    const brilho = (x, y, tam, cor) => {
      const l = new PIXI.Sprite(texSuave);
      l.anchor.set(.5); l.position.set(x, y); l.width = l.height = tam; l.tint = cor; l.blendMode = ADD;
      menu.addChild(l); return l;
    };
    const luzes = LUZES_MENU.map(([x, y]) => Object.assign(brilho(x, y, rnd(70, 110), 0xffa63a), { fase: rnd(0, 6.3), vel: rnd(1.2, 3) }));
    // reflexo que atravessa só o dourado do título
    const mascara = new PIXI.Sprite(t[4]); mascara.position.set(173, 122); mascara.width = 1584; mascara.height = 269;
    const feixe = new PIXI.Sprite(texSuave);
    feixe.anchor.set(.5); feixe.width = 210; feixe.height = 900; feixe.rotation = .35; feixe.y = 256; feixe.blendMode = ADD; feixe.mask = mascara;
    menu.addChild(mascara, feixe);
    const neve = Array.from({ length: 70 }, () => {
      const f = new PIXI.Sprite(texSuave), z = rnd(.3, 1);
      f.anchor.set(.5); f.width = f.height = 5 + z * 9; f.alpha = .25 + z * .45;
      Object.assign(f, { x: rnd(0, W), y: rnd(0, H), vy: 25 + z * 55, fase: rnd(0, 6.3), balanco: rnd(8, 26) });
      menu.addChild(f); return f;
    });
    menu.addChild(
      botaoImagem(t[1], 618, 560.5, () => iniciar('numeros')),
      botaoImagem(t[2], 1306, 560.5, () => iniciar('palavras')),
      botaoImagem(t[3], 1769, 61, perguntarEncerrar));
    menu.children.slice(-3).forEach(b => b.children.forEach(s => s.scale.set(.96)));   // recortes feitos em 2000 px de largura
    menu.addChild(botao('CARTELAS', W / 2, 722, 420, 104, 0xc98a00, () => painelCartelas.abrir()));
    const bolas = BOLAS_MENU.map(([n, x, y, raio], i) => {
      const b = new Bola(CORES[faixa(n)], String(n), raio);
      Object.assign(b, { x0: x, y0: y, x, y, fase: i * 1.7, pulo: 0, proximo: n === 48 || n === 38 ? Infinity : rnd(1, 9) });   // atrás destas duas o fundo foi retocado
      menu.addChild(b); return b;
    });
    menuVivo = { bolas, luzes, neve, feixe };
  }
  function animarMenu(dt) {
    if (!menuVivo) return;
    menuVivo.luzes.forEach(l => { l.alpha = .12 + .5 * Math.max(0, Math.sin(tempo * l.vel + l.fase)); });
    menuVivo.neve.forEach(f => {
      f.y += f.vy * dt; f.x += Math.cos(tempo + f.fase) * f.balanco * dt;
      if (f.y > H + 12) { f.y = -12; f.x = rnd(0, W); }
    });
    menuVivo.feixe.x = -100 + (tempo % 5) / 1.6 * 2100;      // passa em 1,6 s e descansa até completar 5 s
    menuVivo.bolas.forEach(b => {                            // balançam no lugar e, de vez em quando, uma pula girando
      b.proximo -= dt;
      if (b.proximo <= 0) { b.pulo = 1; b.proximo = rnd(6, 16); }
      b.pulo = Math.max(0, b.pulo - dt / .9);
      const p = 1 - b.pulo;
      b.y = b.y0 + Math.sin(tempo * 1.1 + b.fase) * 4 - (b.pulo ? Math.sin(p * Math.PI) * 90 : 0);
      b.giro = Math.sin(tempo * .6 + b.fase) * .35 + (b.pulo ? p * Math.PI * 2 : 0);
    });
  }
  // quadro da tela inicial: QR (com o IP, que todo celular entende) e, ao lado, os endereços para digitar
  let quadroConexao = null, conexaoAtual = null;
  async function mostrarConexao() {
    let c;
    try { const r = await fetch('/api/conexao', { cache: 'no-store' }); if (!r.ok) return; c = await r.json(); } catch (e) { return; }
    if (JSON.stringify(c) === conexaoAtual) return;
    const qr = c.url ? new Image() : null;
    if (qr) { qr.src = '/api/conexao.svg?' + Date.now(); try { await qr.decode(); } catch (e) { return; } }
    conexaoAtual = JSON.stringify(c);
    if (quadroConexao) quadroConexao.destroy({ children: true, texture: true, textureSource: true });
    const w = 620, h = 232;
    quadroConexao = new PIXI.Sprite(canvasTex(w, h, (g) => {
      rr(g, 3, 3, w - 6, h - 6, 24); g.fillStyle = 'rgba(30,3,9,.86)'; g.fill(); g.lineWidth = 5; g.strokeStyle = '#e3a93a'; g.stroke();
      g.textBaseline = 'middle'; g.textAlign = 'left';
      const texto = (t, x, y, tam, cor, larg) => { g.font = `${tam}px "${F_TIT}"`; g.fillStyle = cor; g.fillText(t, x, y, larg); };
      if (!qr) {
        g.textAlign = 'center';
        texto('JOGUE PELO CELULAR', w / 2, 84, 40, '#ffcd3c', w - 40); texto('Conecte este PC ao Wi-Fi para mostrar o QR', w / 2, 146, 26, '#fff', w - 40);
        return;
      }
      rr(g, 14, 14, 204, 204, 14); g.fillStyle = '#fff'; g.fill();
      g.imageSmoothingEnabled = false; g.drawImage(qr, 16, 16, 200, 200);
      const x = 238, larg = w - x - 18;
      texto('JOGUE PELO CELULAR', x, 42, 37, '#ffcd3c', larg);
      texto('No mesmo Wi-Fi, leia o QR ou digite:', x, 82, 21, '#ffe9b0', larg);
      texto(c.nome, x, 122, 38, '#fff', larg);
      texto('ou ' + c.url.split('/c?')[0].replace('http://', ''), x, 161, 25, '#fff', larg);
      texto('Código: ' + c.codigo, x, 199, 29, '#ffcd3c', larg);
    }, K));
    quadroConexao.position.set((W - w) / 2 - 26, 790);      // entre as bolas do rodapé
    quadroConexao.eventMode = 'static'; quadroConexao.cursor = 'pointer';
    quadroConexao.on('pointertap', () => conferencia.abrir());
    menu.addChild(quadroConexao);
  }
  // confere de tempos em tempos: se o PC mudar de rede, o QR muda junto
  async function vigiarConexao() {
    if (!modo) await mostrarConexao();
    if (!encerrado) setTimeout(vigiarConexao, 4000);
  }
  const bolasMenu = [];
  // só se a arte não carregar
  function montarMenuSimples() {
    const tit = new Arte('Bingo de Natal', 190);
    tit.position.set(W / 2, 250);
    const sub = new Arte('ESCOLHA O MODO', 52, { fonte: F_TIT, grad: ['#ffffff', '#ffe9b0'], sw: 7 });
    sub.position.set(W / 2, 420);
    menu.addChild(tit, sub,
      botao('NÚMEROS (1 a 75)', W / 2 - 340, 560, 620, 130, 0x179a4c, () => iniciar('numeros')),
      botao('PALAVRAS', W / 2 + 340, 560, 620, 130, 0xb8202e, () => iniciar('palavras')),
      botao('CARTELAS', W / 2, 722, 420, 104, 0xc98a00, () => painelCartelas.abrir()),
      botao('ENCERRAR', W - 160, 66, 250, 72, 0x6a5560, perguntarEncerrar));
    bolasMenu.length = 0;
    for (let i = 0; i < 14; i++) {
      const n = i * 5 + 3;
      const b = new Bola(CORES[faixa(n)], String(n), 44);
      b.fase = i / 14 * Math.PI * 2;
      menu.addChild(b); bolasMenu.push(b);
    }
    const dica = new Arte('Teclas 1 / 2 escolhem · V conectar celular / conferir cartela · F tela cheia', 26, { fonte: F_TIT, grad: ['#ffffff', '#e0d0b0'], sw: 4 });
    dica.position.set(W / 2, 1040); dica.alpha = .8;
    menu.addChild(dica);
  }

  // ------------------------------------------------------------------ iniciar / menu
  async function iniciar(m) {
    carregarTrilha('linha'); carregarTrilha('bingo');      // já deixa pronta, para entrar na hora
    audio();
    modo = m; pararMenu();
    sorteados = [];
    animando = false; automatico = false;
    clearTimeout(timerAuto);
    if (banner) { banner.destroy({ children: true }); banner = null; }
    fecharAnuncio(); ganhadores = []; ganhouLinha = []; regra = 'linha'; terminado = false; mostrarFim();
    await carregarCartelas();
    if (m === 'numeros') {
      itens = {}; for (let i = 1; i <= 75; i++) itens[i] = String(i);
    } else {
      if (!palavras.length) palavras = await carregarPalavras();
      itens = {}; palavras.slice(0, 76).forEach((p, i) => { itens[i + 1] = p; });
    }
    bolasPista.removeChildren().forEach(c => c.destroy({ children: true }));
    bolasNoTubo.removeChildren().forEach(c => c.destroy({ children: true }));
    limparSorteio(); esvaziarGlobo(); encherGlobo(); dicaVisor.visible = true;
    menu.visible = false;
    camJogo.visible = true;
    montarLaterais(); publicar();
  }
  function irMenu() {
    gsap.globalTimeline.clear();
    modo = null; automatico = false; animando = false; clearTimeout(timerAuto);
    if (banner) { banner.destroy({ children: true }); banner = null; }
    fecharAnuncio(); quaseCont = null;
    limparSorteio(); esvaziarGlobo();
    celulaAtual = null;
    comportaE.x = comportaD.x = VX;
    camJogo.visible = false;
    lateralE.visible = lateralD.visible = false;
    menu.visible = true;
    sorteados = []; ganhouLinha = []; regra = 'linha'; terminado = false; publicar();
    tocarMenu();
  }

  // ------------------------------------------------------------------ entrada
  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const k = e.key.toLowerCase();
    if (dlgFim.open || painelCartelas.aberto() || encerrado) return;               // o próprio diálogo trata as teclas
    if (conferencia.aberta()) { if (k === 'escape') conferencia.fechar(); return; } // digitação vai para os campos
    if (k === 'f') { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); return; }
    if (k === 'v') { e.preventDefault(); conferencia.abrir(); return; }
    if (!modo) {
      if (k === '1') iniciar('numeros');
      if (k === '2') iniciar('palavras');
      if (k === '3') { e.preventDefault(); painelCartelas.abrir(); }
      return;
    }
    if (k === 'c' && terminado) { seguirSorteando(); return; }
    if (anuncio) { if (k === ' ' || k === 'enter' || k === 'escape') { e.preventDefault(); continuarJogo(); } return; }
    if (k === 'l' && !animando && !terminado) {
      mudarRegra(regra === 'cheia' ? 'linha' : 'cheia');
      return;
    }
    if (k === ' ' || k === 'enter') { e.preventDefault(); sortear(); }
    if (k === 'a' && !terminado) { automatico = !automatico; atualizarInfo(); if (automatico && !animando) sortear(); }
    if (k === 'escape') irMenu();
  });
  // criar e imprimir cartelas sem sair do jogo (o servidor roda o bingo.py)
  const painelCartelas = (() => {
    const el = document.getElementById('gerar'), $ = id => el.querySelector('#ger-' + id);
    const qtd = $('qtd'), msg = $('msg'), criar = $('criar');
    let ocupado = false, confirmando = false;
    const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
    const valor = () => { const n = Number(qtd.value); return Number.isInteger(n) && qtd.value !== '' && n >= 0 && n <= 200 ? n : null; };
    function avisar(texto, tipo = '') { msg.textContent = texto; msg.className = tipo; }
    function atualizar() {
      const n = valor(), tem = cartelas.length, papel = cartelas.filter(c => !c.celular).length;
      $('folhas').textContent = n === 0 ? 'Sem papel: cada um entra pelo próprio celular' : n ? `${plural(Math.ceil(n / 4), 'folha A4', 'folhas A4')}, com 4 cartelas em cada` : 'Escolha de 0 a 200';
      $('atuais').hidden = !tem;
      const nomeadas = Object.keys(nomes).length;
      $('atuais').querySelector('p').textContent = `Em uso (${cartelasModo === 'palavras' ? 'palavras' : 'números'}): ${papel} de papel e ${tem - papel} no celular` + (nomeadas ? `, ${nomeadas} com nome` : '');
      $('imprimir').hidden = !papel;
      criar.textContent = confirmando ? 'Sim, trocar pelas novas' : 'Criar cartelas';
      criar.classList.toggle('perigo', confirmando); criar.classList.toggle('verde', !confirmando);
      el.querySelectorAll('button, input').forEach(b => { b.disabled = ocupado; });
      if (!ocupado) criar.disabled = n === null;
    }
    function mudou() { confirmando = false; avisar(''); $('abrir').hidden = true; atualizar(); }
    async function abrir() {
      if (el.open || modo) return;
      confirmando = false; avisar(''); $('abrir').hidden = true;
      await carregarCartelas();
      if (el.open || modo) return;
      if (cartelas.length) el.querySelector(`[value=${cartelasModo}]`).checked = true;
      atualizar(); el.showModal(); qtd.select();
    }
    async function pedir(dados, espera, pronto) {
      ocupado = true; confirmando = false; $('abrir').hidden = true; avisar(espera); atualizar();
      let certo = false;
      try {
        const r = await enviar('/api/cartelas', dados), d = await r.json();
        if (!r.ok) throw new Error(d.erro);
        await carregarCartelas();
        if (dados.acao === 'novas') nomes = {};
        avisar(pronto(d.total), 'ok'); certo = cartelas.some(c => !c.celular);
      } catch (e) {
        avisar(e instanceof TypeError ? 'Não consegui falar com o servidor. Feche e abra o jogo de novo.' : e.message, 'erro');
      }
      ocupado = false; atualizar();
      $('abrir').hidden = !certo;
      (certo ? $('abrir') : $('fechar')).focus();
    }
    $('form').addEventListener('submit', (e) => {
      e.preventDefault();
      const n = valor();
      if (ocupado || n === null) return;
      if (cartelas.length && !confirmando) {
        confirmando = true; $('abrir').hidden = true; atualizar();
        avisar('As cartelas atuais, de papel e de celular, deixam de valer. Uma cópia fica guardada em output/anteriores.', 'erro');
        return;
      }
      pedir({ acao: 'novas', quantidade: n, modo: el.querySelector('[name=tipo]:checked').value }, 'Criando as cartelas…',
        t => t ? `${plural(t, 'cartela pronta', 'cartelas prontas')}!` : 'Pronto! Feche e aperte V: cada jogador lê o QR e entra.');
    });
    $('imprimir').addEventListener('click', () => pedir({ acao: 'reimprimir' }, 'Montando o PDF…', () => 'PDF pronto, com as mesmas cartelas!'));
    $('abrir').addEventListener('click', () => window.open('../output/bingo_cartelas.pdf?v=' + Date.now(), '_blank'));
    $('menos').addEventListener('click', () => { qtd.value = Math.max(0, (valor() ?? 1) - 1); mudou(); });
    $('mais').addEventListener('click', () => { qtd.value = Math.min(200, (valor() || 0) + 1); mudou(); });
    qtd.addEventListener('input', mudou);
    el.querySelectorAll('[name=tipo]').forEach(r => r.addEventListener('change', mudou));
    $('fechar').addEventListener('click', () => el.close());
    el.addEventListener('cancel', (e) => { if (ocupado) e.preventDefault(); });
    return { abrir, aberto: () => el.open };
  })();
  const conferencia = (() => {
    const el = document.getElementById('conferir');
    const qr = el.querySelector('#conf-qr');
    const campo = el.querySelector('#conf-num');
    const nomeCampo = el.querySelector('#conf-nome');
    const grade = el.querySelector('#conf-grade');
    const res = el.querySelector('#conf-res');
    const camMsg = el.querySelector('#conf-cam');
    let atual = null, esperaNome = null;
    const aberta = () => el.classList.contains('aberta');
    async function abrir() {
      el.classList.add('aberta'); campo.value = ''; nomeCampo.value = ''; grade.innerHTML = ''; res.textContent = ''; res.className = '';
      atual = null;
      if (!cartelas.length) await carregarCartelas();
      if (cartelasModo === 'palavras' && !palavras.length) palavras = await carregarPalavras();
      listar();
      setTimeout(() => campo.focus(), 50);
      try {
        const { url, nome, codigo } = await (await fetch('/api/conexao', { cache: 'no-store' })).json();
        qr.hidden = !url;
        if (url) qr.src = '/api/conexao.svg?' + Date.now();
        camMsg.textContent = url ? `Ou digite no celular: ${nome}\nCódigo: ${codigo}\nSe não abrir: ${url.split('/c?')[0].replace('http://', '')}` : 'Conecte o PC ao Wi-Fi e abra esta tela de novo';
      } catch (e) {
        qr.hidden = true; camMsg.textContent = 'Abra o jogo pelo bingo.sh para usar o celular';
      }
    }
    const fechar = () => el.classList.remove('aberta');
    // sem cartela escolhida, o lado direito mostra quem já foi cadastrado
    function listar() {
      const cad = Object.keys(nomes), ul = el.querySelector('#conf-lista');
      ul.hidden = !!atual || !cartelas.length;
      ul.textContent = '';
      const t = document.createElement('h3');
      t.textContent = cad.length ? `Jogando: ${cad.length}` + (cartelas.length > cad.length ? ` · ${cartelas.length - cad.length} sem nome não contam` : '') : 'Ninguém cadastrado: todas as cartelas contam'; ul.appendChild(t);
      cad.forEach(id => { const d = document.createElement('div'); d.textContent = nomeCartela(id); ul.appendChild(d); });
    }
    const rotuloItem = (k, md) => {
      if ((md || cartelasModo) === 'palavras') return palavras[k - 1] || String(k);
      return String(k);
    };
    function mostrar(c, md) {
      atual = c; campo.value = c.id; nomeCampo.value = nomes[c.id] || ''; listar();
      const saiu = new Set(sorteados);
      const s = situacao(c, saiu);
      grade.innerHTML = '';
      grade.classList.toggle('numeros', (md || cartelasModo) !== 'palavras');
      for (let l = 0; l < 5; l++) for (let col = 0; col < 5; col++) {
        const d = document.createElement('div');
        const v = c.colunas[col][l];
        if (col === 2 && l === 2) { d.className = 'livre'; d.textContent = '★'; }
        else {
          d.textContent = rotuloItem(v, md);
          if (saiu.has(v)) d.className = 'saiu';
          if (s.faltam.includes(v)) d.classList.add('falta');
        }
        grade.appendChild(d);
      }
      if (!modo) { res.textContent = `Cartela ${c.id} — sorteio ainda não começou`; res.className = ''; }
      else if (!concorre(c)) { res.textContent = `Cartela ${c.id} está sem nome: não concorre. Ponha o nome para ela valer.`; res.className = 'nao'; }
      else if (s.falta === 0) { res.textContent = `✔ ${regra === 'linha' ? 'LINHA CONFIRMADA' : 'BINGO CONFIRMADO'}! Cartela ${c.id}${nomes[c.id] ? ' — ' + nomes[c.id] : ''}`; res.className = 'ok'; }
      else { res.textContent = `${ganhouLinha.includes(c.id) ? 'Ganhou a linha. Cartela cheia: ' : 'Ainda não: '}${s.falta === 1 ? 'falta 1' : 'faltam ' + s.falta} (${s.faltam.map(k => rotuloItem(k, md)).join(', ')})`; res.className = 'nao'; }
    }
    campo.addEventListener('input', () => {
      const id = Number(campo.value);
      const c = cartelas.find(x => x.id === id);
      if (c) mostrar(c); else { grade.innerHTML = ''; res.textContent = campo.value ? 'Não existe cartela com esse número' : ''; res.className = ''; atual = null; listar(); }
    });
    nomeCampo.addEventListener('input', () => {
      if (!atual) return;
      const n = nomeCampo.value.trim();
      if (n) nomes[atual.id] = n; else delete nomes[atual.id];
      atualizarQuase();
      const id = atual.id; clearTimeout(esperaNome);
      esperaNome = setTimeout(() => enviar('/api/nome', { id, nome: n }).catch(() => {}), 400);
    });
    el.querySelector('#conf-fechar').addEventListener('click', fechar);
    return { abrir, fechar, aberta, listar };
  })();

  // ------------------------------------------------------------------ encerrar
  const dlgFim = document.getElementById('encerrar');
  function perguntarEncerrar() {
    const tem = cartelas.length > 0;
    dlgFim.querySelector('p').textContent = tem
      ? `Há ${cartelas.length} cartelas salvas${Object.keys(nomes).length ? ' com os nomes dos jogadores' : ''}. Quer guardá-las para outro sorteio ou apagar?`
      : 'O jogo e a conexão com os celulares serão fechados.';
    dlgFim.querySelector('#fim-aviso').hidden = dlgFim.querySelector('#fim-apagar').hidden = !tem;
    dlgFim.querySelector('#fim-manter').textContent = tem ? 'Guardar e encerrar' : 'Encerrar';
    dlgFim.showModal();
  }
  async function encerrar(apagar) {
    try {
      const r = await enviar('/api/encerrar', { apagar });
      if (!r.ok) throw new Error(r.status);
      encerrado = true; pararMenu();
      dlgFim.close();
      document.body.innerHTML = '<div id="tchau">Bingo encerrado. Pode fechar esta janela.</div>';
      app.ticker.stop();
      window.close();
    } catch (e) { dlgFim.querySelector('p').textContent = 'Não consegui falar com o servidor. Feche a janela para sair; as cartelas continuam salvas.'; }
  }
  dlgFim.querySelector('#fim-manter').addEventListener('click', () => encerrar(false));
  dlgFim.querySelector('#fim-apagar').addEventListener('click', () => encerrar(true));
  dlgFim.querySelector('#fim-cancelar').addEventListener('click', () => dlgFim.close());

  // navegador que só libera o som depois do primeiro toque
  ['pointerdown', 'keydown'].forEach(ev => addEventListener(ev, () => audio(), { once: true }));
  anel.eventMode = 'static'; anel.cursor = 'pointer';
  anel.on('pointertap', () => { if (!anuncio) sortear(); });

  // ------------------------------------------------------------------ laço
  let tempo = 0;
  app.ticker.add((tk) => {
    const dt = Math.min(.05, tk.deltaMS / 1000);
    tempo += dt;
    atualizarFaiscas(dt); atualizarConfete(dt);
    if (menu.visible) {
      animarMenu(dt);
      bolasMenu.forEach((b) => {
        const a = tempo * .5 + b.fase;
        b.x = W / 2 + Math.cos(a) * 820;
        b.y = 850 + Math.sin(a) * 110;
        b.raio = 36 + 20 * (Math.sin(a) + 1) / 2;
        b.giro = -a * 2;
      });
      return;
    }
    lateralE.visible = lateralD.visible = true;
    atualizarFogo(dt);
    intensidade += ((animando ? .9 : .35) - intensidade) * Math.min(1, dt * 2);
    const passo = Math.floor(tempo * (animando ? 24 : 6));
    lampadas.forEach((l, i) => {
      const aceso = animando ? (i + passo) % 5 < 2 : (i + passo) % 2 === 0;
      l.tint = aceso ? 0xfff0a0 : 0x7a3a10;
      l.alpha = aceso ? 1 : .55;
      l.width = l.height = aceso ? 30 : 20;
    });
    aura.scale.set((VR * 4.2 / 64) * (1 + Math.sin(tempo * 3) * .03));
    passoGlobo(dt);
    atualizarDestaque();
  });

  if (new URLSearchParams(location.search).has('debug')) window.__bingo = { app, bolasGlobo, bolasPista, animando: () => animando, sortear: () => sortear(), situacao, cartelas: () => cartelas };
  camJogo.visible = false;
  montarMenu().then(vigiarConexao); window.introFim.then(tocarMenu);
  sincronizar();
})();
