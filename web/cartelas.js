/* Regras das cartelas, usadas pelo jogo (bingo.js) e pela tela do celular (celular.html). */
window.Cartelas = (() => {
  function preparar(id, colunas) {
    const chaves = new Set();
    colunas.forEach((col, c) => col.forEach((v, l) => { if (!(c === 2 && l === 2) && v) chaves.add(v); }));
    return { id, colunas, chaves };
  }
  // QR impresso: BNG1:<id>:<n|p>:<25 valores coluna a coluna, 0 = espaço livre>
  function lerQR(txt) {
    const m = /^BNG1:(\d+):([np]):([\d,]+)$/.exec((txt || '').trim());
    if (!m) return null;
    const v = m[3].split(',').map(Number);
    if (v.length !== 25) return null;
    const colunas = [0, 1, 2, 3, 4].map(c => v.slice(c * 5, c * 5 + 5));
    return { ...preparar(Number(m[1]), colunas), modo: m[2] === 'p' ? 'palavras' : 'numeros' };
  }
  const iguais = (a, b) => [...Array(25).keys()].every(i => i === 12 || a.colunas[Math.floor(i / 5)][i % 5] === b.colunas[Math.floor(i / 5)][i % 5]);
  const linhas = (() => {
    const n = [0, 1, 2, 3, 4], ls = [n.map(j => [j, j]), n.map(j => [j, 4 - j])];
    n.forEach(i => ls.push(n.map(j => [j, i]), n.map(j => [i, j])));
    return ls;
  })();
  const livre = ([x, y]) => x === 2 && y === 2;
  // itens da linha completa (0 = espaço livre), ou null
  function linhaFeita(c, saiu) {
    const ln = linhas.find(l => l.every(p => livre(p) || saiu.has(c.colunas[p[0]][p[1]])));
    return ln ? ln.map(p => livre(p) ? 0 : c.colunas[p[0]][p[1]]) : null;
  }
  // quanto falta para a cartela bater na regra e quais itens faltam
  function situacao(c, saiu, regra) {
    if (regra === 'cheia') {
      const faltam = [...c.chaves].filter(k => !saiu.has(k));
      return { falta: faltam.length, faltam };
    }
    let melhor = null, opcoes = [];      // opcoes: na linha, faltando 1, pode haver mais de uma bola que serve
    for (const ln of linhas) {
      const faltam = ln.filter(([x, y]) => !livre([x, y]) && !saiu.has(c.colunas[x][y])).map(([x, y]) => c.colunas[x][y]);
      if (!melhor || faltam.length < melhor.falta) melhor = { falta: faltam.length, faltam };
      if (faltam.length === 1 && !opcoes.includes(faltam[0])) opcoes.push(faltam[0]);
    }
    return melhor.falta === 1 ? { ...melhor, opcoes } : melhor;
  }
  // bolas para mostrar na tela: só quando faltam 3 ou menos
  const bolasQueFaltam = s => s.falta === 0 || s.falta > 3 ? [] : [...(s.opcoes || s.faltam)].sort((a, b) => a - b).slice(0, 3);
  // só concorrem as cartelas com nome (sobra de papel não conta); se ninguém se cadastrou, valem todas
  function emJogo(lista, nomes) {
    const comNome = lista.filter(c => nomes[c.id]);
    return comNome.length ? comNome : lista;
  }
  // da mais perto para a mais longe; na linha, o empate é decidido por quem tem mais itens marcados
  function maisPerto(lista, saiu, regra) {
    return lista.map(c => { const s = situacao(c, saiu, regra); return { c, f: s.falta, bolas: bolasQueFaltam(s), ou: !!s.opcoes && s.opcoes.length > 1, total: situacao(c, saiu, 'cheia').falta }; })
      .sort((a, b) => a.f - b.f || a.total - b.total || a.c.id - b.c.id);
  }
  return { preparar, lerQR, iguais, situacao, linhaFeita, maisPerto, emJogo };
})();
