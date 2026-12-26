/**
 * BAIXAR O APP • Central FJU
 * Android: APK ou instalação pelo navegador. iPhone: Adicionar à Tela de Início.
 */
(() => {
  const $ = (id) => document.getElementById(id);
  const aberturas = document.querySelectorAll('[data-baixar-app]');
  const noApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
    || document.referrer.startsWith('android-app://app.centralfju.frequencia');
  let instalar = null;

  // Quem já está no app não precisa do convite para baixar
  if (noApp) return;
  aberturas.forEach(b => b.classList.remove('hidden'));

  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  function mostrar(sistema) {
    ['android', 'iphone'].forEach((s) => {
      $(`appPassos-${s}`).classList.toggle('hidden', s !== sistema);
      const aba = $(`appAba-${s}`);
      aba.setAttribute('aria-pressed', String(s === sistema));
      aba.className = `flex-1 py-2.5 rounded-lg text-sm font-extrabold cursor-pointer transition ${s === sistema ? 'bg-white text-blue-800 shadow' : 'text-slate-700 hover:text-blue-800'}`;
    });
  }

  aberturas.forEach(b => b.addEventListener('click', () => {
    mostrar(iphone ? 'iphone' : 'android');
    toggleModal('appModal', true);
  }));
  $('btnCloseAppModal').addEventListener('click', () => toggleModal('appModal', false));
  $('appAba-android').addEventListener('click', () => mostrar('android'));
  $('appAba-iphone').addEventListener('click', () => mostrar('iphone'));

  // O navegador avisa quando sabe instalar o site como app, sem APK
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    instalar = e;
    $('appInstalarDireto').classList.remove('hidden');
  });
  $('btnInstallApp').addEventListener('click', async () => {
    if (!instalar) return;
    instalar.prompt();
    const { outcome } = await instalar.userChoice;
    instalar = null;
    $('appInstalarDireto').classList.add('hidden');
    if (outcome === 'accepted') toggleModal('appModal', false);
  });
})();
