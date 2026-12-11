# Guia de Swing — código do site

Site estático (sem servidor e sem banco de dados) que o GitHub publica de graça.
Você edita **uma planilha Excel**; o site é gerado automaticamente.
Feito a partir do modelo-base do Vou pra Missa.

## Onde fica cada coisa

| Arquivo | Para que serve |
|---|---|
| `dados/guia-de-swing.xlsx` | **A planilha.** Abas `Leia-me`, `Locais`, `Horarios`, `Valores`, `Destaques` e `Listas` |
| `ferramentas/cadastro.html` | **Formulário visual** para cadastrar casas |
| `dados/casas/` | Uma casa por arquivo `.json` (gerado pelo formulário) |
| `ferramentas/festa.html` / `dados/festas/` | Formulário de festas e uma festa por arquivo `.json` |
| `dados/regioes.json` | Estados, regiões e o menu de regiões |
| `dados/banners.json` | Anunciantes (imagem + link por posição) |
| `dados/config.json` | Nome, WhatsApp, e-mail, domínio e a chave **lancado** |
| `assets/` | Visual (`style.css`), comportamento (`app.js`), logo e ícones |

## Cadastrar uma casa pelo formulário (recomendado)

1. Abra `ferramentas/cadastro.html` no navegador (duplo clique; funciona sem internet).
2. Preencha os dados, os horários (marcando os dias), os valores (uma linha por dia e condição) e o texto da casa. O texto pode ser escrito no editor visual (botões H2, H3, lista, link) ou colado como HTML na aba "Código HTML". O painel de SEO avisa se faltam títulos, parágrafos, nome da casa etc.
3. Clique em **Gerar arquivo da casa**. Será baixado `<id>.json`.
4. No GitHub, abra a pasta `dados/casas` → *Add file → Upload files* → envie o arquivo → *Commit changes*. O site atualiza em 1 a 2 minutos.
5. Para corrigir uma casa: no formulário, **Abrir casa existente**, escolha o `.json`, altere e gere de novo (envie com o mesmo nome; ele substitui o antigo).

**Fotos e logo pelo formulário:** na seção 6, clique ou arraste as fotos (até 8; a primeira é a capa; arraste para reordenar) e escolha o logo na seção 1. O formulário reduz tudo sozinho (fotos ~1200 px e até ~230 KB; logo 400 px) e guarda dentro do `.json` da casa. Ao gerar o site, elas viram `assets/fotos/<id>/` e `assets/logos/<id>`. Não precisa enviar imagem nem preencher caminho. Só fachada e ambiente vazio, nunca pessoas ou imagens explícitas. Cada foto pesa ~150 a 230 KB, então o arquivo de uma casa com 5 fotos fica em torno de 1 MB. Banners e imagens de destaque continuam sendo enviados à pasta `assets/` do GitHub.

Regras do texto "sobre": o H1 da página é o nome da casa, então comece em **H2** e use **H3** dentro das seções. O site aceita só `h2, h3, h4, p, ul, ol, li, strong, em, a, br, blockquote`; o resto (scripts, estilos, div) é removido. Texto simples, sem HTML, continua funcionando. Se o id for o mesmo de uma linha da planilha, o arquivo da casa vale mais que a planilha. Arquivos que começam com `_` em `dados/casas` são ignorados (modelo: `_exemplo.json`).

## Cadastrar um lugar pela planilha (alternativa)

1. Abra `dados/guia-de-swing.xlsx`, aba **Locais**, e preencha a primeira linha vazia.
2. Colunas com título **vermelho** são obrigatórias; as **cinzas** são opcionais. Passe o mouse sobre o título para ver a dica.
3. Use as setinhas (listas) em `tipo`, `uf`, `regiao` e `publicar`.
4. Na aba **Horarios**, crie uma linha por horário, com o mesmo `id` do lugar em `id_local`:
   - `tipo`: `funcionamento` (alimenta o "Funciona hoje"), `festa` (nome da festa em `obs`) ou `atendimento`
   - `dias`: `sex-sab`, `dom`, `qua,sex`, `todos`
   - `hora`: `22:00-05:00` (pode virar a madrugada) ou só `22:00`
5. Troque `publicar` para **SIM**, salve e envie o arquivo ao GitHub. O site atualiza em 1 a 2 minutos.

O gerador avisa, em português, se algo estiver errado (região inexistente, dia ilegível, id repetido, casa sem autorização). Veja os avisos na aba **Actions** do GitHub.

As linhas com `exemplo = SIM` são de teste, **com nomes fictícios**. Apague-as (ou troque `publicar` para NÃO) antes de lançar.

## Valores por dia e horário (aba Valores, opcional)

Para casas com preços diferentes por dia ou várias condições no mesmo dia (até 23h, após 23h, opcional...). Uma linha por **dia + condição**, com o `id_local` da casa:
- `dia`: `terça-feira`, `sex-sab`, `dom`, `todos` ou texto livre (ex.: `Véspera de feriado`). Linhas do mesmo dia ficam agrupadas; escreva igual e uma abaixo da outra.
- `condicao`: `Até 23h`, `Após 23h`, `Opcional - qualquer horário`...
- `casal`, `mulher_solteira`, `homem_solteiro`: escreva no padrão `$150` (só o valor), `$100 Cons.` (tudo vira consumo), `$150 Cons. $50` (R$ 50 viram consumo) ou `VIP` (entrada grátis). Outro texto (`Consulte a casa`) aparece do jeito que foi escrito. Coluna vazia não aparece.
- `outros` (`Nome: valor; Nome: valor`) e `obs` são opcionais.

No site, cada dia vira um botão e cada público uma linha, com o preço em destaque e a condição ao lado ("até 23h · consumível"). Dias com valores iguais se juntam ("Sex e Sáb"), "Véspera de feriado" e outros textos livres ficam em botões próprios, e a página abre no dia de hoje (ou no próximo dia com valores). O aviso de que os valores podem mudar fica ao lado do título. No formulário de cadastro (`ferramentas/cadastro.html`) cada público tem os campos Valor, Consumação e VIP, que gravam esse mesmo padrão. Sem linhas nessa aba, vale a coluna `valores` simples da aba Locais.

**Casa sem nenhum valor informado:** a seção Valores mostra "Consulte a casa para saber os valores" com um botão que abre o WhatsApp da casa já com a mensagem "Olá, <casa>! Vim pelo site Guia de Swing e gostaria de saber os valores da entrada.". Sem WhatsApp, o botão vira ligar, Instagram ou site da casa (o que houver).

## Texto, Google (SEO), fotos e selos

- **`sobre`**: 2 a 3 parágrafos sobre a casa (Alt+Enter pula linha na célula). É o que mais ajuda no Google.
- **`descricao_seo`** (opcional): frase de até 155 letras que aparece no resultado do Google. Se vazia, o site monta uma sozinho (tipo, bairro, cidade).
- **`palavras_chave`** (opcional): ajudam a busca interna do site. O Google ignora esse campo, então o texto de `sobre` é que conta.
- **Fotos**: só fachada e ambiente vazio. **Nunca pessoas, nunca imagem explícita.** Reduza para ~1200 px de largura e até ~300 KB, envie para `assets/fotos/<id>/` e liste os caminhos em `fotos`, separados por `;`. Peça autorização à casa e a quem fotografou.
- **`confirmado_em`**: data da última confirmação. Selo verde (recente), amarelo (mais de 120 dias) ou cinza ("a confirmar").
- **`autorizado`**: SIM quando a casa autorizou a divulgação. O gerador avisa se faltar.

## "Funciona hoje"

Os horários da semana ficam gravados no site e o navegador calcula na hora, no fuso de São Paulo:
- dentro do horário → **Aberto agora · até 05h** (considera casas que fecham de madrugada)
- abre ainda hoje → **Funciona hoje · abre às 22h**
- senão → **Amanhã · 22h** ou **Próxima: sex · 22h**

Só entram nesse cálculo os horários do tipo `funcionamento`. Feriados e datas especiais não são tratados.

## Aviso +18

Na primeira visita aparece uma tela pedindo confirmação de maioridade; a resposta fica salva só no aparelho. É um aviso, não uma verificação de idade. As páginas também levam a marcação de conteúdo adulto (`rating`/RTA), que ajuda filtros parentais.

## Destaques (carrossel)

Na página de cada estado há um carrossel de **até 10 destaques** (baladas, festas, eventos). Eles ficam na aba **Destaques** da planilha:
- `titulo` e `legenda`: nome e uma linha de apoio (ex.: "Sexta · 23h · Pinheiros"); `selo`: etiqueta no canto (Festa, Evento, Balada...)
- `imagem`: arte ou foto horizontal (800 × 400 px, até 300 KB, sem pessoas), enviada para `assets/destaques/`
- `id_local`: se o destaque é de uma casa cadastrada, o clique abre a página dela; senão, use `link`
- `uf`: o estado onde aparece. Nas páginas de região e de tipo aparecem só os destaques daquela região/tipo.

Sem imagem, o site usa a 1ª foto da casa, depois o logo dela, depois as iniciais do nome.

## Logo (foto de perfil) de cada casa

Na coluna `logo` da aba Locais, coloque o caminho da imagem que a casa enviar (quadrada, ~400 × 400 px, até 200 KB), por exemplo `assets/logos/gds-sp-001.png`. Ela aparece no cartão da lista e na página da casa. **Sem logo, o site mostra as iniciais do nome; o logo do Guia de Swing nunca aparece no lugar.**

## Banners

Tamanhos: **topo 1375 × 280**, **laterais (2, um abaixo do outro) 420 × 551**, **rodapé (3, lado a lado) 436 × 326**. Coloque a imagem em `assets/banners/` e preencha `img`, `link` e `alt` em `dados/banners.json`. Sem imagem, o site mostra "Anuncie aqui". Anúncios vendidos por você, sem AdSense.

**Topo fixo ou carrossel:** em `topo`, a lista `itens` aceita quantas imagens você quiser. Com **uma**, o banner é fixo. Com **duas ou mais**, vira carrossel com troca suave (fade); `intervalo` é o tempo em segundos entre as trocas. O carrossel pausa quando o mouse está em cima e não troca sozinho para quem usa "reduzir movimento".

## Blog (artigos para atrair visitas do Google)

1. Abra `ferramentas/post.html` no navegador. Preencha título (até 60 letras, com a palavra-chave no começo), palavra-chave principal, descrição para o Google (120 a 155 letras), texto (editor visual ou HTML colado; H2 nas seções, H3 nos subtítulos), FAQ (3 a 5 perguntas), categoria, data, capa e, se quiser, as casas citadas. O painel **Nota de SEO** pontua o artigo e mostra o que falta (meta: 80+).
2. Clique em **Gerar arquivo do artigo** e envie o `.json` para `dados/blog/` no GitHub (pode usar subpastas por ano). Para editar, use "Abrir artigo existente" e envie de novo com o mesmo nome.
3. **Agendamento:** data futura = o artigo entra sozinho no dia (o site é refeito todo dia). `publicar` desmarcado ou nome começando com `_` = fora do site.
4. O site gera: `/blog/` (lista, 9 por página), `/blog/categoria/<categoria>/`, `/blog/<artigo>/`, `/blog/feed.xml`, sitemap com data de atualização, dados estruturados (BlogPosting, FAQPage, BreadcrumbList), índice "Neste artigo", artigos relacionados, casas citadas e bloco "Do blog" na página inicial. O link "Blog" aparece no menu quando houver artigos.
5. Regras de conteúdo: nada explícito, sem fotos de pessoas, texto original (não copie de outros sites) e foco em respeito e consentimento.
6. Depois do lançamento, envie o `https://SEU-DOMINIO/sitemap.xml` ao Google Search Console.

## Festas (agenda com calendário)

Na página de cada estado (e das regiões), logo abaixo do banner do topo, aparece **"Próximas festas"** com um calendário ao lado. Clicar num dia mostra as festas daquele dia; o botão **"Veja todas as festas"** abre `/sp/festas/` com todos os cartões, o calendário e o filtro por região. Cada festa tem página própria (banner inteiro, valores, botão de WhatsApp com "Vim pelo site Guia de Swing...", "Salvar na agenda") e aparece também na página da casa. O link **Festas** entra no menu quando houver alguma festa.

1. Abra `ferramentas/festa.html` no navegador. Escolha a casa (a lista vem do site publicado; sem internet, digite o código da casa, igual ao nome do arquivo em `dados/casas`) ou "Outro local".
2. Preencha nome, data, hora de início e de término (pode virar a madrugada), envie o banner (quadrado 1080 × 1080 ou post do Instagram 1080 × 1350; o formulário reduz sozinho) e, se quiser, valores, temática, texto e link de ingresso.
3. Festa fixa? Marque **Repetir a primeira data**: toda semana, a cada 15 dias ou todo mês (mesma semana do mês), até a data que você escolher.
4. Clique em **Gerar arquivo da festa** e envie o `.json` para `dados/festas/` no GitHub (*Add file → Upload files*). Para corrigir: "Abrir festa existente", altere e envie de novo com o mesmo nome.
5. **Some sozinha:** quando a última data termina, a festa sai da agenda na hora (o navegador esconde) e do site na geração seguinte (todo dia às 6h). Os arquivos `.json` de festas que terminaram há mais de 7 dias são apagados sozinhos toda segunda-feira pela ação `.github/workflows/limpar-festas.yml` (`node build/limpar-festas.mjs`; com `--simular` só mostra o que apagaria). Desmarcar "Publicar no site" tira a festa do ar.
6. **Banner +18:** se o banner tiver nudez, marque "Banner com nudez ou muito sensual" na ferramenta (`"banner_sensivel": true` no JSON). O site mostra a imagem desfocada com "+18 · Toque para ver" e não a usa na prévia do link (WhatsApp/redes) nem nos dados para o Google.
6. "Festa em destaque" faz a festa aparecer primeiro em "Próximas festas". Repetições aparecem no calendário até 120 dias à frente.

Não usa Supabase. Banner: sem pessoas e sem imagem explícita.

## Anúncios por página (um arquivo por anunciante)

Cada anunciante tem um arquivo em `dados/anuncios/<codigo>.json`, gerado por `ferramentas/anuncio.html`:
1. Abra `ferramentas/anuncio.html` no navegador, preencha anunciante, link, datas (opcionais) e escolha **em quais páginas** o anúncio aparece: site inteiro, página de um estado, de uma região/zona, de um tipo (ex.: baladas de SP) ou de uma casa. A caixinha "páginas de dentro" faz o pacote (estado inclui regiões, tipos e casas; região e tipo incluem as casas).
2. Envie as imagens dos espaços comprados (topo, lateral 1 e 2, rodapé 1 a 3). O formulário ajusta o tamanho e avisa.
3. Clique em **Gerar arquivo do anúncio** e envie o `.json` para `dados/anuncios/` no GitHub. Para alterar, use "Abrir anúncio existente", edite e envie de novo com o mesmo nome. Para encerrar antes, desmarque "Anúncio ativo" ou ponha uma data final.
4. **Exclusivo:** um anunciante por espaço e página. Se houver disputa, vence quem marcou a página mais de perto (a própria página vence "páginas de dentro", que vence "site inteiro"); no empate, quem começou antes. O gerador avisa o conflito.
5. Anúncio fora do prazo sai sozinho (o site é refeito todo dia às 06h de Brasília; ou ao enviar qualquer arquivo). Espaço sem anúncio mostra "Anuncie aqui" (ou os banners de `dados/banners.json`, se preenchidos).
6. O link recebe UTM e os cliques são contados por anúncio e espaço (evento `banner-<codigo>-<espaco>`).

## Publicar um banner e medir o retorno (modo simples, banners.json)

1. Envie a imagem (no tamanho exato) para `assets/banners/` no GitHub (*Add file → Upload files*).
2. Em `dados/banners.json`, preencha `img` (ex.: `assets/banners/swingr.jpg`), `link` (ex.: `https://www.swingr.com.br/`), `alt` (texto curto) e, se quiser, `campanha` (ex.: `swingr-nov`). Salve (*Commit changes*).
3. **UTM automático:** o site acrescenta ao link `utm_source=guiadeswing&utm_medium=banner&utm_campaign=<campanha>&utm_content=<posição>` (topo-1, topo-2, lateral1, rodape2...). O anunciante vê isso no Google Analytics ou ferramenta dele. Se o link já tiver `utm_`, nada é alterado.
4. **Cliques medidos aqui (sem cookies, Umami):** crie conta grátis em umami.is, cadastre o site e copie o *Website ID*. Em `dados/config.json` acrescente `"estatisticas": { "umamiId": "COLE-O-ID" }`. Só funciona com `"lancado": true`. No painel, em *Events*, aparecem `banner-topo-1`, `banner-lateral1` etc., com contagem de cliques por banner.
5. Para saber a taxa de clique, compare os cliques do banner com as visitas das páginas onde ele aparece (painel do Umami).

## Ordem das casas (mais procuradas primeiro)

As listas de casas mostram primeiro as mais visitadas nos últimos 30 dias; empates e casas sem visitas seguem cidade, bairro e nome (ordem alfabética).
- Cada visita à página de uma casa conta 1 vez por pessoa por dia, guardada no mesmo Supabase dos classificados (rode `ferramentas/supabase/04-visitas-casas.sql` uma vez). Só conta no site publicado (`"lancado": true`), nunca na prévia.
- O site lê os totais ao ser gerado. A publicação automática de todo dia às 6h (`publicar.yml`) já atualiza a ordem.
- Opcional em `dados/config.json`: `"ordemCasas": { "dias": 30 }` muda o período; `"ordemCasas": { "ativo": false }` volta à ordem alfabética e para de contar.
- Ver os números: Supabase → SQL Editor → `select * from popularidade_casas(30);`
- Testar sem Supabase: crie `dados/popularidade.json` com `{ "casas": { "id-da-casa": 100 } }` (não suba esse arquivo).

## Publicar no GitHub (uma vez)

1. Crie o repositório `guiadeswing` (público) e envie **todos** os arquivos desta pasta, inclusive `.github`.
   Se o envio pelo navegador não levar a pasta `.github`, crie manualmente: *Add file → Create new file*, nome `.github/workflows/publicar.yml`, e cole o conteúdo do arquivo de mesmo nome.
2. Em **Settings → Pages**, em *Source*, escolha **GitHub Actions**.
3. Aba **Actions**: aguarde o fluxo "Publicar site" ficar verde. O endereço aparece em Settings → Pages.

## Endereço do site

**Por enquanto** o site fica no endereço grátis do GitHub: `https://fabiosilgra.github.io/guiadeswing/`. Em `dados/config.json` isso está assim:
`"siteUrl": "https://fabiosilgra.github.io/guiadeswing"`, `"basePath": "/guiadeswing"` e `"usarDominioProprio": false`.

### Quando for ligar o domínio www.guiadeswing.com.br (versão final)
1. Em `dados/config.json`, troque para: `"siteUrl": "https://www.guiadeswing.com.br"`, `"basePath": ""` e `"usarDominioProprio": true`.
2. Em Settings → Pages → *Custom domain*, informe `www.guiadeswing.com.br`.
3. No painel do seu domínio (registro.br ou onde ele estiver), crie um registro **CNAME** de `www` apontando para `fabiosilgra.github.io`.
4. Para `guiadeswing.com.br` (sem www) abrir também, crie quatro registros **A** apontando para `185.199.108.153`, `185.199.109.153`, `185.199.110.153` e `185.199.111.153`.
5. Marque *Enforce HTTPS* quando o GitHub liberar.

## Antes de lançar para o público

- [ ] Trocar WhatsApp e e-mail em `config.json` (e o Instagram, se houver)
- [ ] Substituir os dados de exemplo pelos reais (e tirar `exemplo = SIM`)
- [ ] Conferir `autorizado = SIM` e `confirmado_em` em todas as casas
- [ ] Mudar `"lancado": true` (libera o Google e remove a faixa "Versão de testes")
- [ ] Revisar os textos de Privacidade e Sobre
- [ ] Rever as regras de conteúdo do GitHub Pages para conteúdo adulto; manter o site sem imagens explícitas

## Conferir no computador

`node build.mjs --preview` gera `dist-preview/`; abra `dist-preview/index.html` no navegador. `node tests/horarios.test.mjs` roda os testes.

## Classificados liberais (Supabase)

Aba gratuita de anúncios, com **foto opcional**, **email obrigatório confirmado** e moderação. Fica **desligada** até você pôr o bloco abaixo em `dados/config.json`:

```json
"classificados": { "supabaseUrl": "https://SEU-PROJETO.supabase.co", "supabaseAnonKey": "SUA-CHAVE-ANON-PUBLIC" }
```

Opcionais dentro de `"classificados"`:
- `"porPagina": 12` — anúncios por página na lista (de 4 a 60).
- `"anuncioNaLista": { ... }` — card de publicidade que aparece no meio de cada página da lista. Sem esse bloco, aparece o da Swingr. Campos: `titulo`, `texto`, `botao`, `link`, `campanha`, `img` (ex.: `assets/banners/swingr-rodape1-436x326.png`). Para desligar: `"anuncioNaLista": { "ativo": false }`.

**Fluxo:** a pessoa preenche (com email) → recebe um link e confirma o email → o anúncio aparece para você em `ferramentas/moderar.html` → aprovado (email com link para remover) ou recusado (email com o motivo e um link para editar e reenviar, válido por 7 dias). Confirmar o email não garante a publicação. Anúncios não confirmados em 48 h são apagados.

Instalação:
1. Crie um projeto grátis em supabase.com. Em **Authentication → Users → Add user**, crie o seu usuário moderador (e-mail + senha).
2. No **SQL Editor**, rode `ferramentas/supabase/01-criar-tabelas.sql` (troque o e-mail na função `eh_moderador`) e depois `03-classificados-email-foto.sql`. (Opcional: `02-dados-de-teste.sql`; para apagá-los: `delete from public.classificados where codigo_hash = 'seed';`)
3. Em **Project Settings → API**, copie a *Project URL* e a chave *anon public* para o `config.json`.
4. Emails: crie conta grátis no **Resend** (resend.com), verifique o domínio `guiadeswing.com.br` (registros DNS que ele mostra) e crie uma *API key*.
5. Em **Edge Functions → Deploy a new function → Via Editor**, crie a função com o nome `classificados`, cole `ferramentas/supabase/functions/classificados/index.ts` e publique. Nos detalhes da função, **desligue "Verify JWT"**. Em **Edge Functions → Secrets**, cadastre `RESEND_API_KEY`, `EMAIL_REMETENTE` (ex.: `Guia de Swing <nao-responda@guiadeswing.com.br>`) e `SITE_URL` (`https://guiadeswing.com.br`).
6. Moderação: abra `ferramentas/moderar.html`, informe URL, chave e seu login. Você vê a foto, aprova, recusa com motivo (pronto ou escrito), tira do ar ou apaga. Com 3 denúncias o anúncio volta para moderação.

A chave *anon public* pode ficar no site (é pública por desenho). **Nunca** coloque a chave `service_role` no site: ela só existe dentro da Edge Function. O site não acessa a tabela direto: só a visão `classificados_publicos` (sem contato e sem email), a função `classificados` e funções do banco com validação, bloqueio de termos e limite por IP. Fotos ficam numa pasta privada até você aprovar; só então vão para a pasta pública.
