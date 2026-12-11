# Festas v3: banner +18 desfocado ("toque para ver")

Se você já subiu a **festas-v2**, basta substituir estes 6 arquivos (mesmas pastas):
- `build.mjs`
- `build/festas.mjs`
- `assets/festas.js`
- `assets/style.css`
- `ferramentas/festa.html`
- `README.md`

Não precisa rodar SQL no Supabase.

Dica: suba todos de uma vez só (um único "Commit changes"). Assim o GitHub faz uma publicação só e não aparece o aviso vermelho de "Canceling since a higher priority waiting request".

## Como usar
1. Abra `ferramentas/festa.html` e, no banner, marque **"Banner com nudez ou muito sensual"**. Para uma festa que já existe, use "Abrir arquivo", marque e gere o arquivo de novo.
2. Envie o `.json` para `dados/festas`, substituindo o antigo.

## O que muda no site
- O banner aparece desfocado nos cards, na página da festa e na página da casa, com "+18 · Toque para ver".
- O primeiro toque só tira o desfoque. No card, o segundo toque abre a festa.
- A imagem não é usada na prévia do link quando alguém compartilha no WhatsApp ou nas redes, nem nos dados enviados ao Google. No lugar dela vai a imagem padrão do site.
