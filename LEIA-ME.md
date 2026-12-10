# Ajustes: "Consulte a casa", rodapé novo e ordem pelas mais procuradas

## 1. Rodar o SQL no Supabase (uma vez)
Supabase → SQL Editor → New query → cole todo o `ferramentas/supabase/04-visitas-casas.sql` → Run.
Ele cria a contagem de visitas das casas. Pode rodar de novo sem problema.

## 2. Subir no GitHub, mantendo as pastas
Substituem os atuais:
- `build.mjs`
- `assets/style.css`
- `assets/app.js`
- `README.md`

Novos:
- `assets/logo-branco.png` (logo oficial para o fundo preto do rodapé)
- `ferramentas/supabase/04-visitas-casas.sql`

Se você ainda não subiu a entrega **valores-v1**, estes arquivos já a incluem: suba também `build/valores.mjs`, `ferramentas/cadastro.html`, `tests/valores.test.mjs` e `package.json` que estão aqui (são os mesmos da valores-v1).

## 3. Nada a mudar nos fluxos do GitHub
O `publicar.yml` já publica o site sozinho todo dia às 6h, e é nessa hora que a ordem das casas se atualiza. Não precisa de outro fluxo.

## O que muda
- **Casas sem valores:** quadro "Consulte a casa para saber os valores" com botão para o WhatsApp da casa e a mensagem pronta: "Olá, <casa>! Vim pelo site Guia de Swing e gostaria de saber os valores da entrada." O link "WhatsApp da casa" dos contatos também abre com "Olá! Vim pelo site Guia de Swing."
- **Rodapé:** logo oficial e "© 2026 SGRDigital" com link para sgrdigital.com.br (o ano muda sozinho).
- **Ordem das casas:** mais visitadas nos últimos 30 dias primeiro; empates e casas sem visitas em ordem alfabética (cidade, bairro, nome). A contagem só começa depois do SQL e com o site lançado (`"lancado": true`). Até lá, tudo continua em ordem alfabética, sem erro.
- Os Destaques (carrossel) não mudam.
