/**
 * FOTOS • Central FJU
 * Abre a foto do aparelho, de qualquer tamanho, e deixa leve para enviar.
 */
const Fotos = (() => {
  const LADO_MAXIMO = 1280;
  const PESO_MAXIMO = 300 * 1024;
  // Só é baixado quando aparece uma foto de iPhone (HEIC) num aparelho que não abre esse formato
  const LEITOR_HEIC = {
    src: 'https://cdn.jsdelivr.net/npm/heic-to@1.6.7/dist/iife/heic-to.js',
    integrity: 'sha384-f0j56i/85T2+bZ9Y5sSaw7lvxHImEr3LuncAm2tNkfvJdhfcNBPj7ES//QWvXCYC'
  };
  let leitorHeic = null;

  /** Reconhece pelo conteúdo: o nome e o tipo do arquivo nem sempre dizem a verdade. */
  async function ehHeic(arquivo) {
    const inicio = new TextDecoder('latin1').decode(await arquivo.slice(4, 32).arrayBuffer());
    return inicio.startsWith('ftyp') && /hei[cmsx]|hev[cmsx]|mif1|msf1/.test(inicio);
  }

  function carregarLeitorHeic() {
    leitorHeic ??= new Promise((ok, erro) => {
      const script = Object.assign(document.createElement('script'), { ...LEITOR_HEIC, crossOrigin: 'anonymous' });
      script.onload = () => ok(window.HeicTo);
      script.onerror = () => {
        leitorHeic = null; // sem internet agora: tenta de novo na próxima foto
        script.remove();
        erro(new Error('leitor HEIC não carregou'));
      };
      document.head.appendChild(script);
    });
    return leitorHeic;
  }

  /** Desenha já reduzida. Por link, e não por texto, a foto grande não ocupa memória duas vezes. */
  async function desenhar(arquivo, ladoMaximo) {
    const url = URL.createObjectURL(arquivo);
    try {
      const img = new Image();
      await new Promise((ok, erro) => {
        img.onload = ok;
        img.onerror = () => erro(new Error('formato não aberto'));
        img.src = url;
      });
      const escala = Math.min(1, ladoMaximo / Math.max(img.naturalWidth, img.naturalHeight));
      const tela = document.createElement('canvas');
      tela.width = Math.max(1, Math.round(img.naturalWidth * escala));
      tela.height = Math.max(1, Math.round(img.naturalHeight * escala));
      const ctx = tela.getContext('2d');
      ctx.fillStyle = '#ffffff'; // fundo de imagem transparente
      ctx.fillRect(0, 0, tela.width, tela.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, tela.width, tela.height);
      return tela;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function abrir(arquivo, ladoMaximo = LADO_MAXIMO) {
    try {
      return await desenhar(arquivo, ladoMaximo);
    } catch (err) {
      if (!(await ehHeic(arquivo))) throw err;
      const converter = await carregarLeitorHeic();
      return desenhar(await converter({ blob: arquivo, type: 'image/jpeg', quality: 0.9 }), ladoMaximo);
    }
  }

  const pesoDe = (dataUrl) => Math.round((dataUrl.length - dataUrl.indexOf(',') - 1) * 0.75);

  /** Devolve a foto em JPEG, com até 1280 px e cerca de 300 KB. */
  async function comprimir(arquivo) {
    const tela = await abrir(arquivo);
    let qualidade = 0.82;
    let dataUrl = tela.toDataURL('image/jpeg', qualidade);
    while (pesoDe(dataUrl) > PESO_MAXIMO && qualidade > 0.45) {
      qualidade -= 0.1;
      dataUrl = tela.toDataURL('image/jpeg', qualidade);
    }
    return dataUrl;
  }

  return { abrir, comprimir };
})();
