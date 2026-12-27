# App Android da Central FJU

Abre o site em tela cheia pelo navegador do aparelho. Mudança no site aparece no app sem gerar APK novo.
Só gere outro APK para mudar o nome, o ícone ou o endereço do site.

- `montar.sh` espera as ferramentas em `lib/` (aapt2, r8, android.jar bibliotecas androidx e androidbrowserhelper 2.6.2, das notificações) e a chave em `chave/central-fju.jks`
- Uso: `SENHA=... VC=3 VN=1.2 ./montar.sh`, sempre com `VC` maior que o anterior (o publicado é o 2)
- A chave **não** fica neste repositório. Sem ela não dá para atualizar o app de quem já instalou
- A impressão digital da chave está em `.well-known/assetlinks.json`: é ela que libera a tela cheia
