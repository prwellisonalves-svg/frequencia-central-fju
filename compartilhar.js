/**
 * IMAGEM DA CONQUISTA • Central FJU
 * Desenhada no próprio aparelho. A foto do aluno não é enviada nem guardada.
 */
const Compartilhar = (() => {
  const L = 1080;
  const A = 1350;
  const $ = (id) => document.getElementById(id);
  let atual = null;
  let foto = null;
  let arquivo = null;

  const carregar = (src) => new Promise((ok, erro) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = erro;
    img.src = src;
  });

  /** Diminui a letra até o texto caber na largura. */
  function texto(ctx, conteudo, y, { tamanho, peso, cor, largura = 920 }) {
    ctx.fillStyle = cor;
    do {
      ctx.font = `${peso} ${tamanho}px Inter, Arial, sans-serif`;
      tamanho -= 2;
    } while (ctx.measureText(conteudo).width > largura && tamanho > 24);
    ctx.fillText(conteudo, L / 2, y);
  }

  function circulo(ctx, x, y, raio, cor) {
    ctx.beginPath();
    ctx.arc(x, y, raio, 0, Math.PI * 2);
    ctx.fillStyle = cor;
    ctx.fill();
  }

  async function medalha(ctx, x, y, raio) {
    circulo(ctx, x, y, raio, '#ffffff');
    circulo(ctx, x, y, raio * 0.92, atual.ouro ? '#b45309' : '#2563eb');
    const lado = raio * 1.1;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${atual.icone}</svg>`;
    ctx.drawImage(await carregar(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`), x - lado / 2, y - lado / 2, lado, lado);
  }

  async function desenhar() {
    await Promise.all(['900', '700', '500'].map((p) => document.fonts.load(`${p} 48px Inter`))).catch(() => {});
    const canvas = $('shareCanvas');
    const ctx = canvas.getContext('2d');
    const fundo = ctx.createLinearGradient(0, 0, L, A);
    fundo.addColorStop(0, '#2563eb');
    fundo.addColorStop(1, '#172f86');
    ctx.fillStyle = fundo;
    ctx.fillRect(0, 0, L, A);
    circulo(ctx, L / 2, 510, 420, 'rgba(255, 255, 255, 0.06)');
    circulo(ctx, L / 2, 510, 350, 'rgba(255, 255, 255, 0.07)');

    ctx.textAlign = 'center';
    texto(ctx, '@centralfju', 118, { tamanho: 46, peso: 900, cor: '#ffffff' });

    if (foto) {
      const raio = 280;
      circulo(ctx, L / 2, 490, raio + 14, '#ffffff');
      ctx.save();
      ctx.beginPath();
      ctx.arc(L / 2, 490, raio, 0, Math.PI * 2);
      ctx.clip();
      // Cobre o círculo e puxa para cima, onde o rosto costuma estar
      const escala = (raio * 2) / Math.min(foto.width, foto.height);
      const w = foto.width * escala;
      const h = foto.height * escala;
      ctx.drawImage(foto, L / 2 - w / 2, 490 - raio - (h - raio * 2) * 0.3, w, h);
      ctx.restore();
      await medalha(ctx, L / 2 + 215, 700, 112);
    } else {
      await medalha(ctx, L / 2, 510, 240);
    }

    texto(ctx, atual.aluno, 930, { tamanho: 58, peso: 700, cor: '#ffffff' });
    texto(ctx, 'conquistou', 992, { tamanho: 38, peso: 500, cor: '#dbeafe' });
    texto(ctx, atual.nome, 1108, { tamanho: 112, peso: 900, cor: atual.ouro ? '#fcd34d' : '#7dd3fc' });
    texto(ctx, atual.curso, 1184, { tamanho: 50, peso: 700, cor: '#ffffff' });
    texto(ctx, `Participou de ${atual.presencas} ${atual.presencas === 1 ? 'aula' : 'aulas'}`, 1262, { tamanho: 34, peso: 500, cor: '#dbeafe' });

    canvas.setAttribute('aria-label', `${atual.aluno} conquistou ${atual.nome} em ${atual.curso}`);
    const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.92));
    arquivo = new File([blob], 'conquista-central-fju.jpg', { type: 'image/jpeg' });
    $('btnRemoveSharePhoto').classList.toggle('hidden', !foto);
    $('sharePhotoLabel').textContent = foto ? 'Trocar foto' : 'Adicionar minha foto';
  }

  function baixar() {
    if (!arquivo) return;
    const url = URL.createObjectURL(arquivo);
    const link = document.createElement('a');
    link.href = url;
    link.download = arquivo.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function compartilhar() {
    if (!arquivo) return;
    if (!navigator.canShare?.({ files: [arquivo] })) {
      baixar();
      showToast('Imagem baixada. Agora é só postar onde quiser!', 'success');
      return;
    }
    try {
      await navigator.share({ files: [arquivo], text: `Conquistei ${atual.nome} em ${atual.curso} na Central FJU!` });
    } catch (err) {
      if (err.name !== 'AbortError') baixar(); // AbortError: a pessoa só fechou a janela
    }
  }

  async function escolherFoto(e) {
    const [file] = e.target.files;
    e.target.value = '';
    if (!file) return;
    const rotulo = $('sharePhotoLabel');
    rotulo.textContent = 'Preparando a foto...';
    try {
      foto = await Fotos.abrir(file);
    } catch (err) {
      console.error('foto', file.type, file.size, err);
      showToast('Não foi possível abrir esta foto. Verifique a internet e tente de novo, ou use um print dela.', 'error');
    }
    await desenhar(); // também devolve o texto do botão
  }

  async function abrir(conquista) {
    atual = conquista;
    foto = null;
    arquivo = null;
    toggleModal('shareModal', true);
    await desenhar();
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('btnCloseShareModal').addEventListener('click', () => {
      foto = null;
      toggleModal('shareModal', false);
    });
    $('inputSharePhoto').addEventListener('change', escolherFoto);
    $('btnRemoveSharePhoto').addEventListener('click', () => {
      foto = null;
      desenhar();
    });
    $('btnDownloadShare').addEventListener('click', baixar);
    $('btnShareNow').addEventListener('click', compartilhar);
  });

  return { abrir };
})();
