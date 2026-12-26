/**
 * RELATÓRIOS EM PDF • Central FJU
 * Semana (todas as aulas) e turma (uma aula). Tudo é desenhado no próprio aparelho.
 */
const Relatorios = (() => {
  const MARGEM = 12;
  const LARGURA = 210 - MARGEM * 2;
  const LIMITE_Y = 280; // abaixo disso fica o rodapé

  const TINTA = '#0f172a';
  const APOIO = '#475569';
  const LINHA = '#dbe4f0';
  const FUNDO = '#f1f6fe';
  const AZUL = '#257de0';
  const AZUL_CLARO = '#84b9f3';
  const LARANJA = '#f47230';
  const CARTOES = ['#1d5fd1', '#6a4ce2', '#0f766e', '#be185d'];
  const COR_DIA = { DOM: '#257de0', SEG: '#f47230', TER: '#00b894', QUA: '#f2a600', QUI: '#ee7fac', SEX: '#008a17', SAB: '#6a4ce2' };
  const SITUACOES = {
    frequente: { nome: 'Frequente', cor: '#0aac23', fundo: '#e4f7e7', texto: '#0b5f18' },
    risco: { nome: 'Em risco', cor: '#fbb315', fundo: '#fef3d6', texto: '#7a4b00' },
    ausente: { nome: 'Sem presença', cor: '#dc3c3d', fundo: '#fde8e8', texto: '#991b1b' }
  };

  const numero = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  const plural = (n, um, varios) => `${numero(n)} ${n === 1 ? um : varios}`;
  const somar = (lista, campo) => lista.reduce((t, r) => t + (Number(r[campo]) || 0), 0);

  // ---------- Peças de desenho ----------
  function escrever(doc, texto, x, y, { tam = 9, cor = TINTA, forte = false, alinhar = 'left', largura = 0 } = {}) {
    doc.setFont('helvetica', forte ? 'bold' : 'normal');
    doc.setFontSize(tam);
    doc.setTextColor(cor);
    let t = String(texto ?? '');
    if (largura && doc.getTextWidth(t) > largura) {
      while (t && doc.getTextWidth(`${t}...`) > largura) t = t.slice(0, -1);
      t = `${t.trim()}...`;
    }
    doc.text(t, x, y, { align: alinhar });
  }

  function caixa(doc, x, y, w, h, cor, raio = 2.5, borda = null) {
    doc.setFillColor(cor);
    if (borda) {
      doc.setDrawColor(borda);
      doc.setLineWidth(0.25);
    }
    const r = Math.min(raio, w / 2, h / 2);
    doc.roundedRect(x, y, w, h, r, r, borda ? 'FD' : 'F');
  }

  function painel(doc, x, y, w, h, titulo, apoio = '') {
    caixa(doc, x, y, w, h, '#ffffff', 3, LINHA);
    escrever(doc, titulo, x + 5, y + 7.5, { tam: 10.5, forte: true, largura: w - 10 });
    if (apoio) escrever(doc, apoio, x + 5, y + 12.3, { tam: 7.8, cor: APOIO, largura: w - 10 });
  }

  /** O logo é WebP; o PDF só aceita PNG ou JPEG. */
  async function carregarLogo() {
    try {
      const img = new Image();
      img.src = document.getElementById('fjuLogoImg').src;
      await img.decode();
      const tela = document.createElement('canvas');
      tela.width = tela.height = 447;
      tela.getContext('2d').drawImage(img, 0, 0, 447, 447);
      return tela.toDataURL('image/png');
    } catch (_) {
      return null;
    }
  }

  function cabecalho(doc, logo, titulo, linha) {
    caixa(doc, MARGEM, 12, LARGURA, 27, '#38bdf8', 4);
    caixa(doc, MARGEM, 12, LARGURA, 25.6, '#1d4ed8', 4);
    const x = logo ? MARGEM + 30 : MARGEM + 6;
    if (logo) {
      doc.setFillColor('#ffffff');
      doc.circle(MARGEM + 14.75, 24.75, 11.4, 'F');
      doc.addImage(logo, 'PNG', MARGEM + 4, 14, 21.5, 21.5);
    }
    escrever(doc, 'CENTRAL FJU', x, 19.5, { tam: 8, cor: '#dbeafe', forte: true });
    escrever(doc, titulo, x, 26.5, { tam: 16, cor: '#ffffff', forte: true, largura: 152 });
    escrever(doc, linha, x, 32.3, { tam: 9.5, cor: '#dbeafe', largura: 152 });
    return 44;
  }

  function cartoes(doc, y, itens) {
    const w = (LARGURA - 9) / 4;
    itens.forEach((k, i) => {
      const x = MARGEM + i * (w + 3);
      caixa(doc, x, y, w, 25, CARTOES[i], 3);
      escrever(doc, k.nome, x + 4, y + 6.5, { tam: 8.5, cor: '#ffffff', forte: true, largura: w - 8 });
      escrever(doc, k.valor, x + 4, y + 16.2, { tam: 20, cor: '#ffffff', forte: true });
      escrever(doc, k.apoio, x + 4, y + 21.7, { tam: 7.6, cor: '#ffffff', largura: w - 7 });
    });
    return y + 30;
  }

  function legenda(doc, x, y, itens) {
    itens.forEach(({ nome, cor }) => {
      caixa(doc, x, y - 2.4, 3, 3, cor, 0.7);
      escrever(doc, nome, x + 4.3, y, { tam: 7.8, cor: APOIO });
      x += 9 + doc.getTextWidth(nome);
    });
  }

  /** Colunas em pé. Cada item tem partes empilhadas de baixo para cima; o total vai em cima. */
  function colunas(doc, x, y, w, h, itens) {
    const maior = Math.max(1, ...itens.map(i => i.partes.reduce((t, p) => t + p.valor, 0)));
    const passo = w / itens.length;
    const larg = Math.min(passo * 0.62, 11);
    const base = y + h - 5;
    const alto = h - 11;
    doc.setDrawColor(LINHA);
    doc.setLineWidth(0.3);
    doc.line(x, base, x + w, base);
    itens.forEach((item, i) => {
      const cx = x + passo * (i + 0.5);
      let topo = base;
      const partes = item.partes.filter(p => p.valor > 0);
      partes.forEach((p, j) => {
        const alt = Math.max(0.9, (p.valor / maior) * alto);
        const vao = j > 0 ? 0.5 : 0;
        const ultima = j === partes.length - 1;
        doc.setFillColor(p.cor);
        if (ultima && alt - vao > 2) {
          doc.roundedRect(cx - larg / 2, topo - alt, larg, alt - vao, 1, 1, 'F');
          doc.rect(cx - larg / 2, topo - alt + 1, larg, alt - vao - 1, 'F');
        } else {
          doc.rect(cx - larg / 2, topo - alt, larg, alt - vao, 'F');
        }
        topo -= alt;
      });
      escrever(doc, item.valor, cx, topo - 1.6, { tam: 8.5, forte: true, alinhar: 'center' });
      escrever(doc, item.nome, cx, base + 4, { tam: 7.8, cor: item.destaque ? TINTA : APOIO, forte: item.destaque, alinhar: 'center' });
    });
  }

  function barras(doc, x, y, w, itens, { nomeW, cor, altura = 5.8 }) {
    const maior = Math.max(1, ...itens.map(i => i.valor));
    itens.forEach((item, i) => {
      const cy = y + i * altura;
      const util = w - nomeW - 9;
      escrever(doc, item.nome, x, cy + 3.1, { tam: 8.2, largura: nomeW - 2 });
      if (item.valor > 0) caixa(doc, x + nomeW, cy + 2.05 - (altura - 2.2) / 2, Math.max(1.2, (item.valor / maior) * util), altura - 2.2, cor, 0.9);
      escrever(doc, item.valor, x + nomeW + (item.valor / maior) * util + 1.6, cy + 3.1, { tam: 8.2, forte: true });
    });
  }

  function rosca(doc, cx, cy, raio, fatias) {
    const total = fatias.reduce((t, f) => t + f.valor, 0);
    const furo = raio * 0.62;
    let angulo = -Math.PI / 2;
    (total ? fatias : [{ valor: 1, cor: LINHA }]).filter(f => f.valor > 0).forEach((f) => {
      const giro = (f.valor / (total || 1)) * Math.PI * 2;
      const passos = Math.max(2, Math.ceil(giro / 0.05));
      const pontos = [];
      for (let i = 0; i <= passos; i++) pontos.push([raio, angulo + (giro * i) / passos]);
      for (let i = passos; i >= 0; i--) pontos.push([furo, angulo + (giro * i) / passos]);
      const xy = pontos.map(([r, a]) => [cx + r * Math.cos(a), cy + r * Math.sin(a)]);
      doc.setFillColor(f.cor);
      doc.setDrawColor('#ffffff');
      doc.setLineWidth(0.6);
      doc.lines(xy.slice(1).map((p, i) => [p[0] - xy[i][0], p[1] - xy[i][1]]), xy[0][0], xy[0][1], [1, 1], total === f.valor ? 'F' : 'FD', true);
      angulo += giro;
    });
  }

  /** Cada situação tem um desenho próprio, para não depender só da cor (ou da impressão colorida). */
  function selo(doc, x, y, tipo) {
    const s = SITUACOES[tipo];
    caixa(doc, x, y, 27, 5.2, s.fundo, 2.6);
    const cx = x + 3.4;
    const cy = y + 2.6;
    doc.setFillColor(s.cor);
    doc.setLineWidth(0.45);
    if (tipo === 'risco') {
      doc.triangle(cx, cy - 1.7, cx - 1.8, cy + 1.4, cx + 1.8, cy + 1.4, 'F');
      doc.setDrawColor(TINTA);
      doc.line(cx, cy - 0.7, cx, cy + 0.3);
      doc.line(cx, cy + 0.9, cx, cy + 0.95);
    } else {
      doc.circle(cx, cy, 1.7, 'F');
      doc.setDrawColor('#ffffff');
      if (tipo === 'frequente') {
        doc.line(cx - 0.8, cy + 0.1, cx - 0.2, cy + 0.7);
        doc.line(cx - 0.2, cy + 0.7, cx + 0.9, cy - 0.6);
      } else {
        doc.line(cx - 0.65, cy - 0.65, cx + 0.65, cy + 0.65);
        doc.line(cx - 0.65, cy + 0.65, cx + 0.65, cy - 0.65);
      }
    }
    escrever(doc, s.nome, x + 6.4, y + 3.6, { tam: 7.6, cor: s.texto, forte: true });
  }

  function rodape(doc, texto) {
    const paginas = doc.getNumberOfPages();
    for (let i = 1; i <= paginas; i++) {
      doc.setPage(i);
      doc.setDrawColor(LINHA);
      doc.setLineWidth(0.3);
      doc.line(MARGEM, 285, MARGEM + LARGURA, 285);
      escrever(doc, texto, MARGEM, 289.5, { tam: 7.6, cor: APOIO, largura: 150 });
      escrever(doc, `Página ${i} de ${paginas}`, MARGEM + LARGURA, 289.5, { tam: 7.6, cor: APOIO, alinhar: 'right' });
    }
  }

  // ---------- Relatório da semana ----------
  function painelDaSemana(doc, y, domingo, registros) {
    const metade = (LARGURA - 4) / 2;
    const direita = MARGEM + metade + 4;

    painel(doc, MARGEM, y, metade, 62, 'Presenças por dia', 'Quanto da turma já vinha e quanto veio pela 1ª vez');
    legenda(doc, MARGEM + 5, y + 18, [{ nome: 'Já participavam', cor: AZUL }, { nome: '1ª vez', cor: LARANJA }]);
    colunas(doc, MARGEM + 4, y + 20, metade - 8, 40, DAYS_META.map((d) => {
      const doDia = registros.filter(r => r.dayCode === d.code);
      const total = somar(doDia, 'totalStudents');
      const novos = Math.min(total, somar(doDia, 'firstTimeStudents'));
      return {
        nome: d.short,
        valor: doDia.length ? total : '—',
        partes: [{ valor: total - novos, cor: AZUL }, { valor: novos, cor: LARANJA }]
      };
    }));

    painel(doc, direita, y, metade, 62, 'Últimas 8 semanas', 'Total de presenças. A data é o domingo de cada semana');
    colunas(doc, direita + 4, y + 16, metade - 8, 44, Array.from({ length: 8 }, (_, i) => {
      const inicio = addDaysISO(domingo, (i - 7) * 7);
      const recs = getRecordsForWeek(inicio);
      const total = somar(recs, 'totalStudents');
      return {
        nome: formatDateBR(inicio).slice(0, 5),
        valor: recs.length ? total : '—',
        destaque: i === 7,
        partes: [{ valor: total, cor: i === 7 ? AZUL : AZUL_CLARO }]
      };
    }));
    y += 66;

    const nomeAula = (r) => `${r.className} (${(DAYS_META.find(d => d.code === r.dayCode) || {}).short || r.dayCode})`;
    const maiores = [...registros].sort((a, b) => b.totalStudents - a.totalStudents).slice(0, 10);
    painel(doc, MARGEM, y, metade, 76, 'Aulas com mais presenças', registros.length > 10 ? `As 10 maiores, entre ${registros.length} lançadas` : 'Aulas lançadas na semana');
    if (maiores.length) barras(doc, MARGEM + 5, y + 16.5, metade - 8, maiores.map(r => ({ nome: nomeAula(r), valor: r.totalStudents })), { nomeW: 36, cor: '#00b894' });
    else escrever(doc, 'Nenhuma aula lançada nesta semana.', MARGEM + 5, y + 21, { cor: APOIO });

    const porTribo = new Map();
    state.enrollments.forEach((e) => {
      const nome = (e.tribe || '').trim() || 'Sem tribo';
      porTribo.set(nome, (porTribo.get(nome) || 0) + 1);
    });
    const tribos = [...porTribo].map(([nome, valor]) => ({ nome, valor })).sort((a, b) => (a.nome === 'Sem tribo') - (b.nome === 'Sem tribo') || b.valor - a.valor || a.nome.localeCompare(b.nome));
    painel(doc, direita, y, metade, 76, 'Matrículas por tribo', `Situação de hoje, com ${plural(state.enrollments.length, 'matrícula', 'matrículas')}`);
    if (tribos.length) barras(doc, direita + 5, y + 16, metade - 8, tribos.slice(0, 13), { nomeW: 24, cor: '#6a4ce2', altura: 4.55 });
    else escrever(doc, 'Nenhum aluno matriculado ainda.', direita + 5, y + 21, { cor: APOIO });
    y += 80;

    // Avisos: o que falta lançar e quem precisa de atenção (sem nomes, porque este relatório circula)
    const lancadas = new Set(registros.map(r => r.classId));
    const faltam = state.schedule.filter(c => !lancadas.has(c.id));
    const risco = new Set(getStudentsAtRisk().map(r => normalizeWhatsappDigits(r.enr.whatsapp) || r.enr.studentName)).size;
    const lista = faltam.map(c => `${c.name} (${(DAYS_META.find(d => d.code === c.day) || {}).short || c.day} ${formatClassTime(c.time)})`).join(', ');
    caixa(doc, MARGEM, y, metade, 27, faltam.length ? '#fef3d6' : '#e4f7e7', 3);
    escrever(doc, faltam.length ? plural(faltam.length, 'aula sem lançamento', 'aulas sem lançamento') : 'Todas as aulas foram lançadas', MARGEM + 5, y + 7, { tam: 10, forte: true, cor: faltam.length ? '#7a4b00' : '#0b5f18' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    const linhas = lista ? doc.splitTextToSize(lista, metade - 10) : [];
    linhas.slice(0, 4).forEach((l, i) => escrever(doc, i === 3 && linhas.length > 4 ? `${l.slice(0, l.lastIndexOf(','))} e outras` : l, MARGEM + 5, y + 12.3 + i * 3.9, { tam: 7.8 }));
    caixa(doc, direita, y, metade, 27, risco ? '#fde8e8' : '#e4f7e7', 3);
    escrever(doc, risco ? plural(risco, 'aluno em risco', 'alunos em risco') : 'Nenhum aluno em risco', direita + 5, y + 7, { tam: 10, forte: true, cor: risco ? '#991b1b' : '#0b5f18' });
    escrever(doc, risco ? 'Situação de hoje: faltaram às 2 últimas aulas ou mais.' : 'Pelas chamadas feitas até agora.', direita + 5, y + 12.3, { tam: 7.8 });
    if (risco) escrever(doc, 'Os nomes estão no painel do ADM e no PDF de cada aula.', direita + 5, y + 16.2, { tam: 7.8 });
  }

  function medirCartao(doc, rec, fotos, w) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    const tema = doc.splitTextToSize(`Tema: ${rec.theme || '—'}`, w - 34).slice(0, 14);
    // Fotos na proporção original, em fileiras de até 3
    const fileiras = [];
    for (let i = 0; i < fotos.length; i += 3) {
      const grupo = fotos.slice(i, i + 3);
      const soma = grupo.reduce((t, f) => t + f.proporcao, 0);
      fileiras.push({ grupo, h: Math.min(fotos.length === 1 ? 62 : 46, (w - 10 - (grupo.length - 1) * 2.5) / soma) });
    }
    const altoFotos = fileiras.reduce((t, f) => t + f.h + 2.5, 0);
    return { rec, tema, fileiras, h: Math.max(25, 18.5 + tema.length * 4) + (altoFotos ? altoFotos + 1.5 : 0), fotosH: altoFotos };
  }

  function cartaoDaAula(doc, m, x, y, w, h) {
    const { rec } = m;
    caixa(doc, x, y, w, h, '#ffffff', 2.5, LINHA);
    caixa(doc, x, y, 1.8, h, COR_DIA[rec.dayCode] || AZUL, 0.9);
    escrever(doc, rec.className, x + 6, y + 6.8, { tam: 11.5, forte: true, largura: w - 36 });
    escrever(doc, `${formatClassTime(rec.scheduledTime)}  •  ${rec.teacher || '—'}`, x + 6, y + 12, { cor: APOIO, tam: 8.8, largura: w - 36 });
    m.tema.forEach((l, i) => escrever(doc, l, x + 6, y + 17.2 + i * 4, { tam: 8.8 }));
    const bx = x + w - 27;
    caixa(doc, bx, y + 3, 24, 12.5, '#e3effd', 2);
    escrever(doc, rec.totalStudents, bx + 12, y + 9.3, { tam: 14, forte: true, cor: '#1757ac', alinhar: 'center' });
    escrever(doc, rec.totalStudents === 1 ? 'presença' : 'presenças', bx + 12, y + 13.3, { tam: 7.4, cor: '#1757ac', alinhar: 'center' });
    if (rec.firstTimeStudents > 0) {
      caixa(doc, bx, y + 16.7, 24, 5, '#fde9dd', 2);
      escrever(doc, `${rec.firstTimeStudents} pela 1ª vez`, bx + 12, y + 20.1, { tam: 7.4, forte: true, cor: '#8a3208', alinhar: 'center' });
    }
    let fy = y + h - m.fotosH - 1;
    m.fileiras.forEach(({ grupo, h: fh }) => {
      let fx = x + 6;
      grupo.forEach((f) => {
        doc.addImage(f.dados, f.tipo, fx, fy, fh * f.proporcao, fh);
        fx += fh * f.proporcao + 2.5;
      });
      fy += fh + 2.5;
    });
  }

  async function semana(domingo) {
    const doc = new window.jspdf.jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const logo = await carregarLogo();
    const sabado = addDaysISO(domingo, 6);
    const periodo = `${formatDateBR(domingo)} a ${formatDateBR(sabado)}`;
    const ordem = Object.fromEntries(DAYS_META.map((d, i) => [d.code, i]));
    const registros = [...getRecordsForWeek(domingo)].sort((a, b) =>
      (ordem[a.dayCode] ?? 9) - (ordem[b.dayCode] ?? 9) || parseTimeMinutes(a.scheduledTime) - parseTimeMinutes(b.scheduledTime));
    const anteriores = getRecordsForWeek(addDaysISO(domingo, -7));

    const total = somar(registros, 'totalStudents');
    const novos = somar(registros, 'firstTimeStudents');
    const diferenca = total - somar(anteriores, 'totalStudents');
    const maior = [...registros].sort((a, b) => b.totalStudents - a.totalStudents)[0];
    const pendentes = state.schedule.filter(c => !registros.some(r => r.classId === c.id)).length;

    let y = cabecalho(doc, logo, 'Relatório semanal', `${periodo}  •  gerado em ${formatDateBR(getTodayISOInTZ())}`);
    y = cartoes(doc, y, [
      { nome: 'Presenças', valor: numero(total), apoio: sabado >= getTodayISOInTZ() ? 'semana em andamento' : !anteriores.length ? 'soma de todas as aulas' : diferenca === 0 ? 'igual à semana anterior' : `${numero(Math.abs(diferenca))} a ${diferenca > 0 ? 'mais' : 'menos'} que na anterior` },
      { nome: 'Pela 1ª vez', valor: numero(novos), apoio: `${total ? Math.round((novos / total) * 100) : 0}% das presenças` },
      { nome: 'Aulas lançadas', valor: `${registros.length}`, apoio: pendentes ? plural(pendentes, 'ainda sem lançamento', 'ainda sem lançamento') : 'nenhuma pendente' },
      { nome: 'Média por aula', valor: registros.length ? numero(total / registros.length) : '—', apoio: maior ? `maior: ${maior.className}, ${maior.totalStudents}` : 'sem aulas lançadas' }
    ]);
    painelDaSemana(doc, y, domingo, registros);

    let semFoto = 0;
    if (registros.length) {
      doc.addPage();
      y = 14;
      for (const dia of DAYS_META) {
        const medidas = [];
        for (const rec of registros.filter(r => r.dayCode === dia.code)) {
          const fotos = [];
          for (const p of Array.isArray(rec.photos) ? rec.photos : []) {
            try {
              const dados = await loadImageAsDataUrlForPDF(p);
              const info = doc.getImageProperties(dados);
              fotos.push({ dados, tipo: info.fileType, proporcao: info.width / info.height });
            } catch (_) {
              semFoto += 1;
            }
          }
          medidas.push({ rec, fotos });
        }
        if (!medidas.length) continue;

        // Aulas sem foto vão lado a lado; com foto, na largura toda
        const linhas = [];
        for (let i = 0; i < medidas.length; i++) {
          const a = medidas[i];
          const b = medidas[i + 1];
          if (!a.fotos.length && b && !b.fotos.length) {
            const w = (LARGURA - 4) / 2;
            linhas.push({ w, itens: [a, b].map(m => medirCartao(doc, m.rec, [], w)) });
            i += 1;
          } else {
            linhas.push({ w: LARGURA, itens: [medirCartao(doc, a.rec, a.fotos, LARGURA)] });
          }
        }
        linhas.forEach((linha, i) => {
          const h = Math.max(...linha.itens.map(m => m.h));
          if (y + h + (i === 0 ? 10 : 0) > LIMITE_Y) {
            doc.addPage();
            y = 14;
          }
          if (i === 0) {
            caixa(doc, MARGEM, y, LARGURA, 7.5, FUNDO, 2);
            doc.setFillColor(COR_DIA[dia.code]);
            doc.circle(MARGEM + 4.5, y + 3.75, 1.6, 'F');
            escrever(doc, dia.name, MARGEM + 8.5, y + 5.1, { tam: 10, forte: true });
            escrever(doc, `${formatDateBR(addDaysISO(domingo, dia.offset))}  •  ${plural(somar(medidas.map(m => m.rec), 'totalStudents'), 'presença', 'presenças')}`, MARGEM + LARGURA - 4, y + 5.1, { tam: 8.5, cor: APOIO, alinhar: 'right' });
            y += 10;
          }
          linha.itens.forEach((m, j) => cartaoDaAula(doc, m, MARGEM + j * (linha.w + 4), y, linha.w, h));
          y += h + 3.5;
        });
        y += 2.5;
      }
    }
    rodape(doc, `Central FJU  •  Relatório semanal  •  ${periodo}${semFoto ? `  •  ${plural(semFoto, 'foto não carregou', 'fotos não carregaram')}` : ''}`);
    doc.save(`Relatorio-Central-FJU-${domingo}.pdf`);
  }

  // ---------- Relatório de uma turma ----------
  function dadosDaTurma(cls) {
    const chamada = state.rollCallRecords.filter(r => r.classId === cls.id && r.present);
    const datas = [...new Set(chamada.map(r => r.lessonDate))].sort();
    const emRisco = new Set(getStudentsAtRisk().filter(r => r.cls.id === cls.id).map(r => r.enr.id));
    const alunos = state.enrollments.filter(e => e.classId === cls.id).map((e) => {
      const vindas = new Set(chamada.filter(r => r.enrollmentId === e.id).map(r => r.lessonDate));
      // Aula anterior à matrícula não conta como falta
      const entrada = String(e.createdAt || '').slice(0, 10);
      const esperadas = datas.filter(d => d >= entrada || vindas.has(d));
      return {
        nome: e.studentName,
        whatsapp: e.whatsapp,
        tribo: e.tribe || '—',
        vindas,
        esperadas,
        pct: esperadas.length ? Math.round((vindas.size / esperadas.length) * 100) : 0,
        situacao: vindas.size === 0 ? 'ausente' : emRisco.has(e.id) ? 'risco' : 'frequente'
      };
    }).sort((a, b) => b.vindas.size - a.vindas.size || a.nome.localeCompare(b.nome));
    const porData = datas.map(d => ({ data: d, total: chamada.filter(r => r.lessonDate === d).length }));
    return { datas, alunos, porData };
  }

  const COL = { nome: 3, whats: 48, tribo: 77, barra: 97, ultimas: 130, selo: 157 };

  function topoDaTabela(doc, y) {
    caixa(doc, MARGEM, y, LARGURA, 8, '#1d4ed8', 2);
    [['Aluno', COL.nome], ['WhatsApp', COL.whats], ['Tribo', COL.tribo], ['Presenças', COL.barra], ['Últimas aulas', COL.ultimas], ['Situação', COL.selo]]
      .forEach(([t, x]) => escrever(doc, t, MARGEM + x, y + 5.3, { tam: 8.4, cor: '#ffffff', forte: true }));
    return y + 8.8;
  }

  async function turma(cls) {
    const doc = new window.jspdf.jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const logo = await carregarLogo();
    const { datas, alunos, porData } = dadosDaTurma(cls);
    const dia = (DAYS_META.find(d => d.code === cls.day) || { name: cls.day }).name;
    const quantos = (s) => alunos.filter(a => a.situacao === s).length;
    const comAula = alunos.filter(a => a.esperadas.length);
    const media = comAula.length ? Math.round(somar(comAula, 'pct') / comAula.length) : 0;
    const desde = cls.periodoInicio ? `  •  desde ${formatDateBR(cls.periodoInicio)}` : '';

    let y = cabecalho(doc, logo, cls.name, `${dia}, ${formatClassTime(cls.time)}${desde}  •  gerado em ${formatDateBR(getTodayISOInTZ())}`);
    y = cartoes(doc, y, [
      { nome: 'Inscritos', valor: numero(alunos.length), apoio: 'matriculados nesta aula' },
      { nome: 'Aulas com chamada', valor: numero(datas.length), apoio: datas.length ? `última em ${formatDateBR(datas[datas.length - 1])}` : 'nenhuma até agora' },
      { nome: 'Frequência média', valor: comAula.length ? `${media}%` : '—', apoio: 'média da turma' },
      { nome: 'Precisam de atenção', valor: numero(quantos('risco') + quantos('ausente')), apoio: 'em risco ou sem presença' }
    ]);

    const wa = 74;
    painel(doc, MARGEM, y, wa, 52, 'Situação da turma');
    rosca(doc, MARGEM + 20, y + 30, 14.5, Object.entries(SITUACOES).map(([k, s]) => ({ valor: quantos(k), cor: s.cor })));
    escrever(doc, alunos.length, MARGEM + 20, y + 31, { tam: 14, forte: true, alinhar: 'center' });
    escrever(doc, alunos.length === 1 ? 'aluno' : 'alunos', MARGEM + 20, y + 35, { tam: 7.4, cor: APOIO, alinhar: 'center' });
    Object.keys(SITUACOES).forEach((k, i) => {
      selo(doc, MARGEM + 38, y + 18 + i * 9, k);
      escrever(doc, quantos(k), MARGEM + 71.5, y + 22 + i * 9, { tam: 11, forte: true, alinhar: 'right' });
    });

    const wb = LARGURA - wa - 4;
    const recentes = porData.slice(-10);
    painel(doc, MARGEM + wa + 4, y, wb, 52, 'Presenças em cada aula', porData.length > 10 ? 'As 10 últimas aulas com chamada' : `Alunos presentes, de ${plural(alunos.length, 'inscrito', 'inscritos')}`);
    if (recentes.length) {
      colunas(doc, MARGEM + wa + 8, y + 14, wb - 8, 36, recentes.map(d => ({
        nome: formatDateBR(d.data).slice(0, 5), valor: d.total, partes: [{ valor: d.total, cor: AZUL }]
      })));
    } else {
      escrever(doc, 'Ainda não houve chamada nesta aula.', MARGEM + wa + 9, y + 24, { cor: APOIO });
    }
    y += 56;

    // Como ler a tabela
    const ly = y + 2.5;
    caixa(doc, MARGEM, ly - 2.4, 3, 3, '#0aac23', 0.7);
    escrever(doc, 'veio', MARGEM + 4.3, ly, { tam: 7.8, cor: APOIO });
    caixa(doc, MARGEM + 13, ly - 2.4, 3, 3, '#ffffff', 0.7, '#94a3b8');
    escrever(doc, 'faltou', MARGEM + 17.3, ly, { tam: 7.8, cor: APOIO });
    caixa(doc, MARGEM + 30, ly - 1.2, 2, 0.6, '#94a3b8', 0.3);
    escrever(doc, 'ainda não era da turma', MARGEM + 33.3, ly, { tam: 7.8, cor: APOIO });
    escrever(doc, 'Em risco: faltou às 2 últimas aulas ou mais.', MARGEM + LARGURA, ly, { tam: 7.8, cor: APOIO, alinhar: 'right' });
    y = topoDaTabela(doc, y + 5.5);

    if (!alunos.length) escrever(doc, 'Nenhum aluno cadastrado nesta aula ainda.', MARGEM + 3, y + 6, { cor: APOIO });
    const ultimas = datas.slice(-6);
    alunos.forEach((a, i) => {
      if (y + 8 > LIMITE_Y) {
        doc.addPage();
        y = topoDaTabela(doc, 14);
      }
      if (i % 2 === 0) caixa(doc, MARGEM, y, LARGURA, 8, FUNDO, 1.5);
      const t = y + 5.2;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.6);
      const nome = doc.splitTextToSize(a.nome, COL.whats - COL.nome - 2);
      if (nome.length === 1) escrever(doc, nome[0], MARGEM + COL.nome, t, { tam: 8.6, forte: true });
      else [nome[0], nome.slice(1).join(' ')].forEach((l, j) => escrever(doc, l, MARGEM + COL.nome, y + 3.6 + j * 3.2, { tam: 7.8, forte: true, largura: COL.whats - COL.nome - 2 }));
      escrever(doc, a.whatsapp || '—', MARGEM + COL.whats, t, { tam: 8.2, largura: 28 });
      escrever(doc, a.tribo, MARGEM + COL.tribo, t, { tam: 8.2, largura: 19 });
      caixa(doc, MARGEM + COL.barra, y + 2.7, 13, 2.6, '#cce3fd', 1.3);
      if (a.pct > 0) caixa(doc, MARGEM + COL.barra, y + 2.7, Math.max(2.6, 13 * a.pct / 100), 2.6, AZUL, 1.3);
      escrever(doc, a.esperadas.length ? `${a.vindas.size}/${a.esperadas.length} (${a.pct}%)` : '—', MARGEM + COL.barra + 14.5, t, { tam: 7.8 });
      ultimas.forEach((d, j) => {
        if (!a.esperadas.includes(d)) {
          caixa(doc, MARGEM + COL.ultimas + j * 4 + 0.6, y + 3.7, 2, 0.6, '#94a3b8', 0.3);
          return;
        }
        const veio = a.vindas.has(d);
        caixa(doc, MARGEM + COL.ultimas + j * 4, y + 2.4, 3.2, 3.2, veio ? '#0aac23' : '#ffffff', 0.7, veio ? '#0aac23' : '#94a3b8');
      });
      selo(doc, MARGEM + COL.selo, y + 1.4, a.situacao);
      y += 8;
    });

    rodape(doc, `Central FJU  •  ${cls.name}, ${dia}  •  contém dados pessoais, uso interno da equipe`);
    const arquivo = cls.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    doc.save(`Aula-${arquivo}-${getTodayISOInTZ()}.pdf`);
  }

  return { semana, turma };
})();
