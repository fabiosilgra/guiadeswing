# Festas v2: agenda com calendário + cadastro de festas

Esta pasta substitui a festas-v1 (tem tudo dela mais os ajustes desta rodada). Se já subiu a v1, suba de novo os arquivos listados abaixo.

Esta entrega já inclui tudo da **ajustes-v1** (Consulte a casa, rodapé novo, ordem pelas mais procuradas). Pode subir só esta.

## 1. Subir no GitHub, mantendo as pastas

Substituem os atuais:
- `build.mjs`
- `assets/style.css`
- `package.json`
- `README.md`

Novos (festas):
- `build/festas.mjs`
- `assets/festas.js`
- `ferramentas/festa.html` (a ferramenta de cadastrar festas)
- `dados/festas/_exemplo.json` (só um modelo; o `_` no começo faz o site ignorar. Ele também cria a pasta `dados/festas`)
- `tests/festas.test.mjs`
- `build/limpar-festas.mjs` (limpeza automática)
- `.github/workflows/limpar-festas.yml` (a ação que roda a limpeza toda segunda)

Se você **ainda não subiu a ajustes-v1**, suba também estes (são os mesmos da ajustes-v1): `assets/app.js`, `assets/logo-branco.png`, `build/valores.mjs`, `ferramentas/cadastro.html`, `tests/valores.test.mjs`, `ferramentas/supabase/04-visitas-casas.sql`.

## 2. Supabase
**As festas não precisam de SQL.** O único SQL é o da ajustes-v1 (`04-visitas-casas.sql`, contagem de visitas). Se você já rodou, não precisa rodar de novo.

## 3. Cadastrar uma festa
1. Abra `ferramentas/festa.html` no navegador (duplo clique).
2. Escolha a casa (a lista vem do site publicado) ou "Outro local", preencha nome, data e horário, envie o banner e, se quiser, valores e texto.
3. Festa fixa: marque "Repetir a primeira data" (toda semana, a cada 15 dias ou todo mês) e escolha até quando.
4. "Gerar arquivo da festa" e envie o `.json` para a pasta `dados/festas` do GitHub (Add file → Upload files).

A festa some do site sozinha quando a última data termina.

## 4. Limpeza automática dos arquivos antigos
Toda segunda-feira (7h de Brasília) a ação **Limpar festas antigas** apaga da pasta `dados/festas` os `.json` de festas que terminaram há mais de 7 dias e grava isso no GitHub sozinha. Você não precisa apagar nada. Festas fixas (toda semana etc.) só saem depois da data "até".

- Para rodar na hora: aba **Actions** → "Limpar festas antigas" → **Run workflow**.
- O upload pelo navegador às vezes não leva a pasta `.github`. Se não aparecer na aba Actions: no GitHub, **Add file → Create new file**, digite o nome `.github/workflows/limpar-festas.yml` e cole o conteúdo do arquivo desta pasta.
- Se a ação der erro de permissão ao gravar: **Settings → Actions → General → Workflow permissions → Read and write permissions** → Save.

## O que aparece no site
- Página do estado e das regiões: "Próximas festas" logo abaixo do banner do topo, com o calendário "Agenda de festas" ao lado e o botão "Veja todas as festas". O bloco só aparece quando há festas.
- `/sp/festas/`: todas as próximas festas, com calendário, "Hoje", "Este fim de semana" e filtro por região.
- Página de cada festa: banner no formato original (quadrado, vertical ou horizontal; o horizontal ocupa a largura toda), datas, valores, WhatsApp com "Vim pelo site Guia de Swing...", "Salvar na agenda" e link para a casa.
- Página da casa: "Próximas festas" na coluna da direita.
- Logo depois dos anúncios laterais, a lista de casas passa a ter 3 cards por linha.

## Quantas festas e em que ordem
- Página do estado/região: até **12** no carrossel. Primeiro as marcadas como **Destaque**, depois por data (a mais próxima antes). No fim vem o cartão "Divulgue sua festa" (WhatsApp).
- `/sp/festas/`: todas, por data, **24 por vez** com o botão "Mostrar mais festas". Não há página 2; o calendário e o filtro de região ajudam a achar.
- Página da festa: o card da casa e o texto "Sobre a festa" ficam centralizados embaixo do banner.
- Link "Festas" no menu do topo (só quando há festas).
