# Festas: agenda com calendário + cadastro de festas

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

Se você **ainda não subiu a ajustes-v1**, suba também estes (são os mesmos da ajustes-v1): `assets/app.js`, `assets/logo-branco.png`, `build/valores.mjs`, `ferramentas/cadastro.html`, `tests/valores.test.mjs`, `ferramentas/supabase/04-visitas-casas.sql`.

## 2. Supabase
**As festas não precisam de SQL.** O único SQL é o da ajustes-v1 (`04-visitas-casas.sql`, contagem de visitas). Se você já rodou, não precisa rodar de novo.

## 3. Cadastrar uma festa
1. Abra `ferramentas/festa.html` no navegador (duplo clique).
2. Escolha a casa (a lista vem do site publicado) ou "Outro local", preencha nome, data e horário, envie o banner e, se quiser, valores e texto.
3. Festa fixa: marque "Repetir a primeira data" (toda semana, a cada 15 dias ou todo mês) e escolha até quando.
4. "Gerar arquivo da festa" e envie o `.json` para a pasta `dados/festas` do GitHub (Add file → Upload files).

A festa some sozinha quando a última data termina. Não precisa apagar nada.

## O que aparece no site
- Página do estado e das regiões: "Próximas festas" logo abaixo do banner do topo, com o calendário "Agenda de festas" ao lado e o botão "Veja todas as festas". O bloco só aparece quando há festas.
- `/sp/festas/`: todas as próximas festas, com calendário, "Hoje", "Este fim de semana" e filtro por região.
- Página de cada festa: banner no formato original (quadrado, vertical ou horizontal; o horizontal ocupa a largura toda), datas, valores, WhatsApp com "Vim pelo site Guia de Swing...", "Salvar na agenda" e link para a casa.
- Página da casa: "Próximas festas" na coluna da direita.
- Link "Festas" no menu do topo (só quando há festas).
