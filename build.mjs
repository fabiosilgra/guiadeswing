// Gerador do site Guia de Swing.
//
//   node build.mjs            -> gera a pasta dist/ (versão para publicar)
//   node build.mjs --preview  -> gera dist-preview/ (abre direto no computador, sem servidor)
//
// Lê a planilha dados/guia-de-swing.xlsx (abas "Locais" e "Horarios") e os arquivos
// dados/*.json, e gera páginas HTML estáticas.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  esc, slugify, sim, parseDias, labelDias, jsDia, DIAS,
  parseFaixa, fmtFaixa, hhmm, fmtData, parseLista, parsePares, ehUrl, fmtDataCurta, idadeDias
} from './build/lib.mjs';
import { lerXlsx, horaExcel, dataExcel } from './build/xlsx.mjs';
import { lerCasas, sanitizarHtml, ehHtml, textoPuro } from './build/casas.mjs';
import { lerAnuncios, escolher, TAM_ESPACO, hojeSP } from './build/anuncios.mjs';
import { lerPosts, dataBR } from './build/blog.mjs';
import { secaoValores, AVISO_VALORES, interpretarValor } from './build/valores.mjs';
import { lerFestas, faixaFesta } from './build/festas.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const PREVIEW = args.includes('--preview');
const outArg = args.find((a) => a.startsWith('--out='));
const OUT = path.resolve(ROOT, outArg ? outArg.slice(6) : PREVIEW ? 'dist-preview' : 'dist');

const readJSON = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

const avisos = [];
const warn = (m) => avisos.push(m);

/* =====================================================================
   1. Carregar e validar os dados
   ===================================================================== */
const cfg = readJSON('dados/config.json');
const geo = readJSON('dados/regioes.json');
const banners = readJSON('dados/banners.json');

const estados = {};
for (const m of geo.macro) {
  for (const uf of m.estados) {
    const e = geo.estados[uf];
    if (!e) { warn(`regioes.json: estado ${uf} listado em "${m.nome}" mas sem definição.`); continue; }
    estados[uf] = { uf, nome: e.nome, macro: m.nome, regioes: e.regioes.map((n) => ({ nome: n, slug: slugify(n) })) };
  }
}

// "em São Paulo", "no Rio de Janeiro", "na Bahia" (para títulos e textos)
const EM_ESTADO = {
  RJ: 'no Rio de Janeiro', ES: 'no Espírito Santo', PR: 'no Paraná', RS: 'no Rio Grande do Sul', BA: 'na Bahia',
  CE: 'no Ceará', PB: 'na Paraíba', MA: 'no Maranhão', RN: 'no Rio Grande do Norte', PI: 'no Piauí', DF: 'no Distrito Federal',
  AM: 'no Amazonas', PA: 'no Pará', AC: 'no Acre', AP: 'no Amapá', TO: 'no Tocantins'
};
const emEstado = (uf) => EM_ESTADO[uf] || `em ${estados[uf].nome}`;
const emRegiao = (nome) => (/^zona\b/i.test(nome) ? `na ${nome}` : /^centro\b/i.test(nome) ? `no ${nome}` : `em ${nome}`);

/* Tipos de lugar (a coluna "tipo" da planilha) */
const TIPOS = {
  'casa-de-swing': { um: 'Casa de swing', varios: 'Casas de swing' },
  'balada-liberal': { um: 'Balada liberal', varios: 'Baladas liberais' },
  'clube-liberal': { um: 'Clube liberal', varios: 'Clubes liberais' },
  'sauna-liberal': { um: 'Sauna liberal', varios: 'Saunas liberais' },
  prive: { um: 'Privê', varios: 'Privês' },
  'motel-liberal': { um: 'Motel com ambiente liberal', varios: 'Motéis com ambiente liberal' },
  outro: { um: 'Espaço liberal', varios: 'Espaços liberais' }
};

const arqPlanilha = cfg.fontes.planilha || 'dados/guia-de-swing.xlsx';
const casasJson = lerCasas(path.join(ROOT, 'dados/casas'), warn);
const temPlanilha = fs.existsSync(path.join(ROOT, arqPlanilha));
if (!temPlanilha && !casasJson.arquivos) {
  throw new Error(`Não encontrei a planilha "${arqPlanilha}" nem casas em dados/casas/. Gere uma casa pelo formulário (cadastro.html) ou use a planilha.`);
}
const abas = temPlanilha ? lerXlsx(fs.readFileSync(path.join(ROOT, arqPlanilha))) : {};
const achar = (n) => abas[Object.keys(abas).find((k) => slugify(k) === n)];
const aL = achar('locais') || [], aH = achar('horarios') || [];
if (temPlanilha && (!aL.length && !aH.length && !achar('locais'))) throw new Error('A planilha precisa ter as abas "Locais" e "Horarios".');
const txt = (o, dataCols = [], horaCols = []) => Object.fromEntries(Object.entries(o).map(([k, v]) =>
  [k, dataCols.includes(k) ? dataExcel(v) : horaCols.includes(k) ? horaExcel(v) : String(v ?? '').trim()]));
// casas em dados/casas/*.json têm prioridade sobre a planilha com o mesmo id
const idsJson = new Set(casasJson.L.map((r) => r.id));
let rowsL = [...aL.map((o) => txt(o, ['confirmado_em'])).filter((r) => !idsJson.has(r.id)), ...casasJson.L];
let rowsH = [...aH.map((o) => txt(o, [], ['hora'])).filter((r) => !idsJson.has(r.id_local)), ...casasJson.H];
// só entra no site quem tem "publicar" = sim
const totalLinhas = rowsL.length;
rowsL = rowsL.filter((r) => sim(r.publicar));
const despublicados = totalLinhas - rowsL.length;
const pub = new Set(rowsL.map((r) => r.id));
rowsH = rowsH.filter((r) => pub.has(r.id_local));
// aba opcional "Valores": tabela de preços por dia e condição
const todosIds = new Set([...aL.map((o) => String(o.id ?? '').trim()), ...idsJson]);
let rowsV = [...(achar('valores') || []).map((o) => txt(o)).filter((r) => !idsJson.has(r.id_local)), ...casasJson.V].filter((r) => pub.has(r.id_local) || !todosIds.has(r.id_local));
if (!rowsL.length) warn('A planilha ainda não tem nenhum lugar com "publicar = SIM"; o site foi gerado vazio.');

const ids = new Set();
const slugs = new Set();
const locais = [];
for (const r of rowsL) {
  if (!r.id || !r.nome) { warn(`Locais: linha sem "id" ou "nome" ignorada (${JSON.stringify(r).slice(0, 70)}...)`); continue; }
  if (ids.has(r.id)) { warn(`Locais: id repetido "${r.id}" — a segunda linha foi ignorada.`); continue; }
  const uf = (r.uf || '').toUpperCase();
  if (!estados[uf]) { warn(`Locais: "${r.nome}" tem UF "${r.uf}" desconhecida — linha ignorada.`); continue; }
  ids.add(r.id);
  const reg = estados[uf].regioes.find((x) => slugify(x.nome) === slugify(r.regiao));
  if (!reg) warn(`Locais: "${r.nome}" (${r.id}) usa a região "${r.regiao}", que não existe em ${uf}. Confira dados/regioes.json.`);
  // aceita o código ("casa-de-swing"), o nome ("Casa de swing") ou o plural ("Casas de swing")
  const tipoDigitado = slugify(r.tipo);
  let tipoSlug = Object.keys(TIPOS).find((k) => k === tipoDigitado || slugify(TIPOS[k].um) === tipoDigitado || slugify(TIPOS[k].varios) === tipoDigitado) || tipoDigitado;
  if (!TIPOS[tipoSlug]) {
    warn(`Locais: "${r.nome}" (${r.id}) tem o tipo "${r.tipo}", que não conheço — usei "Espaço liberal". Tipos aceitos: ${Object.values(TIPOS).map((t) => t.um).join(', ')}.`);
    tipoSlug = 'outro';
  }
  let slug = slugify(`${r.nome}-${r.bairro}`);
  if (slugs.has(slug)) slug += '-' + slugify(r.id);
  slugs.add(slug);
  locais.push({
    ...r, uf, slug, tipoSlug, tipoNome: TIPOS[tipoSlug].um,
    regiaoSlug: reg ? reg.slug : slugify(r.regiao),
    regiaoNome: reg ? reg.nome : r.regiao,
    exemplo: sim(r.exemplo),
    fotos: parseLista(r.fotos),
    valores: parsePares(r.valores),
    regras: parseLista(r.regras),
    ambiente: parseLista(r.ambiente),
    horarios: { funcionamento: [], festa: [], atendimento: [] },
    tabelaValores: []
  });
}
const porId = Object.fromEntries(locais.map((c) => [c.id, c]));

/* Destaques do carrossel: aba "Destaques" (baladas, festas, eventos) */
const MAX_DEST = 10;
const destaquesTodos = [];
for (const r0 of (achar('destaques') || [])) {
  const r = txt(r0);
  if (!sim(r.publicar)) continue;
  const uf = (r.uf || '').toUpperCase();
  if (!r.titulo) { warn('Destaques: linha sem "titulo" ignorada.'); continue; }
  if (!estados[uf]) { warn(`Destaques: "${r.titulo}" tem UF "${r.uf}" desconhecida — ignorado.`); continue; }
  let local = null;
  if (r.id_local) {
    local = porId[r.id_local] || null;
    if (!local) warn(`Destaques: "${r.titulo}" aponta para id_local "${r.id_local}", que não existe ou não está com publicar = SIM.`);
  }
  if (r.imagem && !ehUrl(r.imagem)) {
    const arq = path.join(ROOT, r.imagem);
    if (!fs.existsSync(arq)) warn(`Destaques: a imagem "${r.imagem}" de "${r.titulo}" não foi encontrada.`);
    else if (fs.statSync(arq).size > 600 * 1024) warn(`Destaques: a imagem "${r.imagem}" passa de 600 KB. Reduza para abrir rápido no celular.`);
  }
  destaquesTodos.push({ uf, selo: r.selo || 'Destaque', titulo: r.titulo, legenda: r.legenda, imagem: r.imagem, link: r.link, local });
}
for (const uf of new Set(destaquesTodos.map((d) => d.uf))) {
  const n = destaquesTodos.filter((d) => d.uf === uf).length;
  if (n > MAX_DEST) warn(`Destaques: ${uf} tem ${n} destaques; só os ${MAX_DEST} primeiros aparecem no carrossel.`);
}

const TIPOS_HOR = { funcionamento: 'Funcionamento', festa: 'Festas e noites temáticas', atendimento: 'Atendimento e reservas' };
const ALIAS_HOR = { festas: 'festa', evento: 'festa', eventos: 'festa', reserva: 'atendimento', reservas: 'atendimento', abre: 'funcionamento', aberto: 'funcionamento' };
for (const h of rowsH) {
  const c = porId[h.id_local];
  const ref = `Horarios (${h.id_local} · ${h.tipo} · ${h.dias} · ${h.hora})`;
  if (!c) { warn(`${ref}: não existe lugar com esse id na aba Locais.`); continue; }
  let tipo = slugify(h.tipo || 'funcionamento');
  tipo = ALIAS_HOR[tipo] || tipo;
  if (!TIPOS_HOR[tipo]) { warn(`${ref}: tipo desconhecido (use funcionamento, festa ou atendimento).`); continue; }
  const dias = parseDias(h.dias);
  if (!dias.length) { warn(`${ref}: não entendi os dias "${h.dias}" (exemplos: sex-sab, dom, ter,qui, todos).`); continue; }
  const faixa = parseFaixa(h.hora);
  if (!faixa) { warn(`${ref}: não entendi a hora "${h.hora}" (exemplos: 22:00 ou 22:00-05:00).`); continue; }
  c.horarios[tipo].push({ dias, faixa, obs: h.obs || '' });
}
/* Aba Valores: "dia" aceita terça-feira, sex-sab, todos ou um texto livre (ex.: Véspera de feriado) */
function diaValores(texto) {
  const limpo = String(texto).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s-]*feira/g, '').trim();
  const dias = limpo ? parseDias(limpo) : [];
  return { dias, rotulo: dias.length ? labelDias(dias) : String(texto).trim() };
}
for (const v of rowsV) {
  const c = porId[v.id_local];
  const ref = `Valores (${v.id_local} · ${v.dia} · ${v.condicao})`;
  if (!c) { if (!todosIds.has(v.id_local)) warn(`${ref}: não existe lugar com esse id na aba Locais.`); continue; }
  if (!v.dia) { warn(`${ref}: linha sem "dia" ignorada.`); continue; }
  const outros = parsePares(v.outros);
  if (!v.casal && !v.mulher_solteira && !v.homem_solteiro && !outros.length) { warn(`${ref}: linha sem nenhum valor preenchido ignorada.`); continue; }
  c.tabelaValores.push({ ...diaValores(v.dia), condicao: v.condicao || '', obs: v.obs || '', casal: v.casal || '', mulher: v.mulher_solteira || '', homem: v.homem_solteiro || '', outros });
}
const imagensGeradas = new Set(casasJson.imagens.map((i) => i.rel));
for (const c of locais) {
  c.capa = c.fotos[0] || '';
  for (const f of [...c.fotos, ...(c.logo ? [c.logo] : [])]) {
    if (ehUrl(f) || imagensGeradas.has(f)) continue; // imagens vindas do formulário são criadas na hora de gerar o site
    const arq = path.join(ROOT, f);
    if (!fs.existsSync(arq)) { warn(`"${c.nome}" (${c.id}): a foto "${f}" não foi encontrada. Confira o nome e se o arquivo foi enviado.`); continue; }
    const kb = Math.round(fs.statSync(arq).size / 1024);
    if (kb > 600) warn(`"${c.nome}" (${c.id}): o arquivo "${f}" tem ${kb} KB. Reduza para até ~300 KB para o site abrir rápido no celular.`);
  }
  if (!c.exemplo) {
    const dias = idadeDias(c.confirmado_em);
    if (dias == null) warn(`"${c.nome}" (${c.id}): sem data em "confirmado_em" — o site mostrará "informações a confirmar".`);
    else if (dias > 90) warn(`"${c.nome}" (${c.id}): informações confirmadas há ${dias} dias. Vale pedir reconfirmação à casa.`);
    if (!sim(c.autorizado)) warn(`"${c.nome}" (${c.id}): sem "autorizado = SIM". Combine a divulgação com a casa antes de lançar o site.`);
    if (!c.sobre) warn(`"${c.nome}" (${c.id}): sem texto em "sobre". Um texto de 2 a 3 parágrafos ajuda muito no Google.`);
  }
  if (!c.horarios.funcionamento.length) warn(`"${c.nome}" (${c.id}) ainda não tem horários de funcionamento.`);
  c.tokens = [...new Set(c.horarios.funcionamento.flatMap((m) =>
    m.dias.map((d) => `${jsDia(d)}@${hhmm(m.faixa.a)}-${m.faixa.b == null ? '' : hhmm(m.faixa.b)}`)))].join(' ');
}

/* Índices */
const ativosUF = new Set(locais.map((c) => c.uf));
const regAtivas = {};
const tiposPorUf = {};
for (const c of locais) {
  (regAtivas[c.uf] ??= new Set()).add(c.regiaoSlug);
  (tiposPorUf[c.uf] ??= new Set()).add(c.tipoSlug);
}
/* Ordem dos cards: mais procuradas primeiro (visitas dos últimos 30 dias, lidas do Supabase na hora de
   gerar o site, veja "Ordem das casas" mais abaixo), depois cidade, bairro e nome.
   Sem visitas contadas, fica a ordem alfabética de sempre. */
let POP = {};
const visitas = (c) => Number(POP[c.slug] || 0);
const ordenar = (lista) =>
  [...lista].sort((a, b) =>
    visitas(b) - visitas(a) ||
    a.cidade.localeCompare(b.cidade, 'pt-BR') ||
    a.bairro.localeCompare(b.bairro, 'pt-BR') ||
    a.nome.localeCompare(b.nome, 'pt-BR'));

/* =====================================================================
   2. Peças de HTML
   ===================================================================== */
let CTX;
/* ?v=xxxx no fim de .css e .js: quando o arquivo muda, o navegador baixa a versão nova
   (sem isso, quem já visitou o site pode continuar vendo o estilo antigo). */
const VERSOES = {};
function versao(p) {
  if (!/\.(css|js)$/.test(p)) return '';
  if (!(p in VERSOES)) {
    try { VERSOES[p] = '?v=' + crypto.createHash('md5').update(fs.readFileSync(path.join(ROOT, p))).digest('hex').slice(0, 8); } catch { VERSOES[p] = ''; }
  }
  return VERSOES[p];
}
function mkctx(depth, abs) {
  if (abs != null) return { root: abs, a: (p) => abs + p + versao(p), u: (p = '') => abs + p };
  const root = depth ? '../'.repeat(depth) : './';
  return {
    root,
    a: (p) => root + p + versao(p),
    u: (p = '') => root + p + (PREVIEW && (p === '' || p.endsWith('/')) ? 'index.html' : '')
  };
}

const svgPin = (size, cor = '#F0030C', furo = '#fff') =>
  `<svg viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true"><path d="M32 3C18.7 3 8 13.4 8 26.4C8 43 27 57.5 32 62C37 57.5 56 43 56 26.4C56 13.4 45.3 3 32 3Z" fill="${cor}"/><circle cx="32" cy="26" r="9.5" fill="${furo}"/></svg>`;
const ICON = {
  zap: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.1 5.1 0 0 0 1.1 2.7 11.7 11.7 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  search: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#5E5B5C" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  pin: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#5E5B5C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  phone: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#5E5B5C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z"/></svg>',
  globe: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#5E5B5C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
  mail: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#5E5B5C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  clock: '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  clockSm: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  heart: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path class="heart" d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
  heartSm: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#F0030C" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>'
};

const PALAVRAS_TIPO = /^(casa|balada|clube|sauna|priv[eê]|motel|de|da|do|das|dos|e|the)$/i;
const iniciais = (nome) => {
  const pal = nome.split(/\s+/).filter(Boolean);
  const uteis = pal.filter((w) => !PALAVRAS_TIPO.test(w));
  const base = (uteis.length ? uteis : pal).slice(0, 2);
  return base.map((w) => w[0]).join('').toUpperCase();
};
// Logo da própria casa (coluna "logo"); sem logo, mostra as iniciais do nome.
const avatarHtml = (c) => (c.logo
  ? `<img src="${esc(fotoSrc(c.logo))}" alt="" loading="lazy">`
  : `<span class="mono" aria-hidden="true">${esc(iniciais(c.nome))}</span>`);

const fotoSrc = (p) => (ehUrl(p) ? p : CTX.a(String(p).replace(/^\/+/, '')));

/* Selo de confirmação das informações. curto=true nos cartões, completo na página do lugar. */
function seloConfirmacao(c, curto = false) {
  const iso = c.confirmado_em;
  const dias = idadeDias(iso);
  if (dias == null) {
    return `<span class="badge-pend" title="A casa ainda não confirmou as informações">${ICON.clockSm}${curto ? 'a confirmar' : 'Informações ainda não confirmadas pela casa'}</span>`;
  }
  if (dias > 120) {
    return `<span class="badge-velho" title="Confirmado em ${fmtData(iso)}. Pode estar desatualizado.">${ICON.clockSm}${curto ? `confirmado em ${fmtDataCurta(iso)}` : `Confirmado em ${fmtData(iso)} · reconfirmar com a casa`}</span>`;
  }
  return `<span class="badge-ok">${ICON.check}${curto ? `confirmado em ${fmtDataCurta(iso)}` : `Informações confirmadas em ${fmtData(iso)}`}</span>`;
}

const wa = (msg) => `https://wa.me/${cfg.whatsapp}?text=${encodeURIComponent(msg)}`;
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;

const dimBanner = (b) => (b.tamanho.match(/\d+/g) || []).map(Number);
/* Link do anunciante com marcação de origem (UTM), para ele medir o retorno no próprio site.
   "campanha" (opcional, em banners.json) vira utm_campaign; se o link já tiver utm_, nada é alterado. */
function linkAnuncio(link, nome, campanha) {
  if (!/^https?:\/\//i.test(link || '')) return link || '#';
  try {
    const u = new URL(link);
    if (![...u.searchParams.keys()].some((k) => k.startsWith('utm_'))) {
      u.searchParams.set('utm_source', 'guiadeswing');
      u.searchParams.set('utm_medium', 'banner');
      u.searchParams.set('utm_campaign', campanha || nome);
      u.searchParams.set('utm_content', nome);
    }
    return u.toString();
  } catch { return link; }
}
const evAnuncio = (nome, campanha) => ` data-umami-event="banner-${esc(nome)}"${campanha ? ` data-umami-event-campanha="${esc(campanha)}"` : ''}`;
function bannerItem(pos, b, nome = pos) {
  const [w, h] = dimBanner(b);
  if (b.img) {
    return `<a class="ad ad-${pos}" href="${esc(linkAnuncio(b.link, nome, b.campanha))}"${evAnuncio(nome, b.campanha)} target="_blank" rel="sponsored noopener"><span class="ad-tag">publicidade</span><img src="${esc(CTX.a(b.img))}" alt="${esc(b.alt || 'Publicidade')}" width="${w}" height="${h}" loading="lazy"></a>`;
  }
  return `<a class="ad vazio ad-${pos}" style="aspect-ratio:${w}/${h}" href="${esc(CTX.u('anuncie/'))}"><span class="ad-tag">publicidade</span><b>Anuncie aqui</b><small>${esc(b.tamanho)} px</small></a>`;
}
/* Página que está sendo gerada (para escolher os anúncios dela) */
let PAG = { kind: 'site' };
const ANUNCIOS = lerAnuncios(path.join(ROOT, 'dados/anuncios'), warn);
const BLOG = lerPosts(path.join(ROOT, 'dados/blog'), warn, hojeSP());
/* Festas (dados/festas, gerados por ferramentas/festa.html). As que já aconteceram ficam de fora. */
const FESTAS = lerFestas(path.join(ROOT, 'dados/festas'), warn, { casas: new Map(locais.map((c) => [c.id, c])), estados });
for (const f of FESTAS.festas) if (!ativosUF.has(f.uf)) warn(`Festa "${f.nome}": ${f.uf} ainda não tem casas publicadas, então a festa não aparece no site.`);
const festasDe = (uf) => FESTAS.festas.filter((f) => f.uf === uf && ativosUF.has(f.uf));
const ufsComFestas = [...new Set(FESTAS.festas.filter((f) => ativosUF.has(f.uf)).map((f) => f.uf))];
function anuncioPara(pos) {
  const r = escolher(ANUNCIOS.ads, PAG, pos, warn);
  if (!r) return null;
  return { tamanho: TAM_ESPACO[pos], img: r.img, link: r.ad.link, alt: r.ad.alt, campanha: r.ad.campanha, nome: `${r.ad.id}-${pos}` };
}
function banner(pos) {
  const a = anuncioPara(pos);
  if (a) return bannerItem(pos, a, a.nome);
  const b = banners[pos];
  return b ? bannerItem(pos, b) : '';
}
/* Topo: fixo (1 imagem) ou carrossel com transição fade (2 ou mais imagens em "itens") */
function bannerTopo() {
  const a = anuncioPara('topo');
  if (a) return bannerItem('topo', a, a.nome);
  const b = banners.topo;
  if (!b) return '';
  const itens = (b.itens && b.itens.length ? b.itens : [b]).filter((i) => i && i.img);
  if (itens.length < 2) return bannerItem('topo', itens.length ? { ...b, ...itens[0] } : b, 'topo-1');
  const [w, h] = dimBanner(b);
  const slides = itens.map((i, n) =>
    `<a class="fade-slide${n === 0 ? ' on' : ''}" href="${esc(linkAnuncio(i.link, `topo-${n + 1}`, i.campanha))}"${evAnuncio(`topo-${n + 1}`, i.campanha)} target="_blank" rel="sponsored noopener"${n === 0 ? '' : ' aria-hidden="true" tabindex="-1"'}><img src="${esc(CTX.a(i.img))}" alt="${esc(i.alt || 'Publicidade')}" width="${w}" height="${h}"${n === 0 ? '' : ' loading="lazy"'}></a>`).join('');
  const dots = itens.map((_, n) => `<button type="button" aria-label="Banner ${n + 1} de ${itens.length}" aria-current="${n === 0}"></button>`).join('');
  return `<div class="ad ad-topo fade-car" style="aspect-ratio:${w}/${h}" data-intervalo="${esc(b.intervalo || 6)}" role="group" aria-roledescription="carrossel" aria-label="Publicidade"><span class="ad-tag">publicidade</span>${slides}<div class="fade-dots">${dots}</div></div>`;
}
const bannersRodape = () => `<div class="ads-rodape">${['rodape1', 'rodape2', 'rodape3'].map(banner).join('')}</div>`;

function menuHtml(ufAtual) {
  const macroAtual = ufAtual && estados[ufAtual] ? estados[ufAtual].macro : geo.macro[0].nome;
  const tabs = geo.macro.map((m) =>
    `<li><button type="button" role="tab" data-macro="${slugify(m.nome)}" aria-selected="${m.nome === macroAtual}">${esc(m.nome)}</button></li>`).join('');
  const panels = geo.macro.map((m) => {
    const cols = m.estados.filter((uf) => estados[uf]).map((uf) => {
      const e = estados[uf];
      if (!ativosUF.has(uf)) {
        return `<div class="mm-estado"><h3 class="soon">${esc(e.nome)}<small>em breve</small></h3></div>`;
      }
      const regs = e.regioes.map((r) => regAtivas[uf].has(r.slug)
        ? `<li><a href="${CTX.u(`${uf.toLowerCase()}/${r.slug}/`)}">${esc(r.nome)}</a></li>`
        : `<li><span class="soon" title="Em breve">${esc(r.nome)}</span></li>`).join('');
      return `<div class="mm-estado"><h3><a href="${CTX.u(uf.toLowerCase() + '/')}">${esc(e.nome)}</a></h3><ul>${regs}</ul></div>`;
    }).join('');
    return `<div class="mm-panel" role="tabpanel" data-macro="${slugify(m.nome)}"${m.nome === macroAtual ? '' : ' hidden'}><div class="mm-cols">${cols}</div></div>`;
  }).join('');
  return `<div class="mm" id="mm" hidden><div class="mm-box"><div class="mm-card"><ul class="mm-macros" role="tablist" aria-label="Macrorregiões">${tabs}</ul><div class="mm-panels">${panels}</div></div></div></div>`;
}

function buscaHtml(id, placeholder) {
  return `<form class="busca js-busca" role="search" action="#"><label class="sr-only" for="${id}">Buscar casa, bairro ou cidade</label>${ICON.search}<input id="${id}" type="search" autocomplete="off" placeholder="${esc(placeholder)}"><ul class="busca-res" hidden></ul></form>`;
}

function gateHtml() {
  return `<div class="gate" id="gate" role="dialog" aria-modal="true" aria-labelledby="gate-t"><div class="gate-box">
<img src="${CTX.a('assets/logo.png')}" alt="${esc(cfg.nome)}" width="170" height="72">
<h2 id="gate-t">Conteúdo para maiores de 18 anos</h2>
<p>O ${esc(cfg.nome)} reúne informações sobre casas, baladas e clubes do meio liberal e é destinado exclusivamente a <strong>maiores de 18 anos</strong>. Não exibimos imagens explícitas.</p>
<div class="gate-btns"><button type="button" class="btn" id="gate-sim">Tenho 18 anos ou mais — entrar</button><a class="btn sec" href="https://www.google.com.br" rel="noopener">Sou menor de 18 — sair</a></div>
<small>Ao entrar, você declara ser maior de idade e ter ciência de que o conteúdo trata de ambientes para adultos.</small>
</div></div>`;
}

function linkFestas(ufAtual) {
  if (!ufsComFestas.length) return '';
  const uf = ufsComFestas.includes(ufAtual) ? ufAtual : ufsComFestas[0];
  return `<a class="festas-link${PAG.kind === 'festas' ? ' atual' : ''}" href="${CTX.u(`${uf.toLowerCase()}/festas/`)}">${ICON_CAL(18)}Festas</a>`;
}
function header(ufAtual, opts = {}) {
  const label = ufAtual && estados[ufAtual] ? estados[ufAtual].nome : 'Escolha a região';
  const proto = cfg.lancado ? '' : `<div class="proto-bar">Versão de testes · os dados desta versão são de exemplo e não devem ser usados como informação real</div>`;
  return `${proto}<header class="hdr"><div class="hdr-in">
<a class="logo" href="${CTX.u('')}" aria-label="${esc(cfg.nome)}, página inicial"><img src="${CTX.a('assets/logo.png')}" alt="${esc(cfg.nome)}" width="118" height="50"></a>
<button type="button" class="mm-btn" id="mm-btn" aria-expanded="false" aria-controls="mm">${esc(label)}${ICON.chevron}</button>
${opts.semBusca ? '' : buscaHtml('q-topo', 'Digite o nome da casa, bairro ou cidade')}
<nav aria-label="Principal">${linkFestas(ufAtual)}${CLS.on ? `<a class="cls-link" href="${CTX.u('classificados/')}">Classificados</a>` : ''}${BLOG.posts.length ? `<a class="blog-link" href="${CTX.u('blog/')}">Blog</a>` : ''}<a class="lista-link" href="${CTX.u('minha-lista/')}">${ICON.heartSm}<span>Minha lista (<span class="js-lista-count">0</span>)</span></a><a class="btn-cta" href="${CTX.u('cadastre-sua-casa/')}">Cadastre sua casa</a></nav>
</div>${menuHtml(ufAtual)}</header>`;
}

function footer() {
  const insta = cfg.instagram ? `<a href="${esc(cfg.instagram)}" rel="noopener">Instagram</a>` : '';
  return `<footer class="ftr"><div class="ftr-in"><div class="ftr-top">
<div><a class="ftr-logo" href="${CTX.u('')}" aria-label="${esc(cfg.nome)}, página inicial"><img src="${CTX.a('assets/logo-branco.png')}" alt="${esc(cfg.nome)}" width="160" height="68" loading="lazy"></a><p>${esc(cfg.slogan)}: horários, valores, regras de entrada e endereços.</p></div>
<div class="ftr-cols">
<div><b>Para casas</b><a href="${CTX.u('cadastre-sua-casa/')}">Cadastre sua casa</a><a href="${CTX.u('cadastre-sua-casa/')}">Atualizar informações</a></div>
<div><b>Anuncie</b><a href="${CTX.u('anuncie/')}">Espaços e preços</a><a href="${esc(wa('Olá! Quero falar sobre o Guia de Swing.'))}">Fale conosco</a></div>
<div><b>Site</b>${CLS.on ? `<a href="${CTX.u('classificados/')}">Classificados</a>` : ''}${BLOG.posts.length ? `<a href="${CTX.u('blog/')}">Blog</a>` : ''}<a href="${CTX.u('sobre/')}">Sobre o projeto</a><a href="${CTX.u('privacidade/')}">Privacidade</a>${insta}</div>
</div></div>
<div class="ftr-fim"><strong>Conteúdo exclusivo para maiores de 18 anos.</strong> Projeto independente. Horários, valores e regras são informados pelas próprias casas e podem mudar: confirme antes de ir. Respeite sempre as regras de cada casa e o consentimento de todas as pessoas.</div>
<div class="ftr-cred">© ${new Date().getFullYear()} <a href="https://www.sgrdigital.com.br" target="_blank" rel="noopener">SGRDigital</a></div>
</div></footer>`;
}

function layout({ title, desc, canonical, noindex, body, jsonld, uf, semBusca, keywords, ogType = 'website', ogImage, headExtra = '', cls = false, visita = '', festas = false }) {
  const full = title ? `${title} | ${cfg.nome}` : `${cfg.nome} — ${cfg.slogan}`;
  const bloquear = noindex || !cfg.lancado;
  const imgOg = ogImage ? cfg.siteUrl + '/' + ogImage : (fs.existsSync(path.join(ROOT, 'assets/og.png')) ? cfg.siteUrl + '/assets/og.png' : '');
  const og = imgOg ? `<meta property="og:image" content="${esc(imgOg)}">\n<meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">';
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>try{if(localStorage.getItem('gds.maior')==='1')document.documentElement.className+=' maior'}catch(e){}</script>
<title>${esc(full)}</title>
<meta name="description" content="${esc(desc || cfg.slogan)}">
${keywords ? `<meta name="keywords" content="${esc(keywords)}">` : ''}
<meta name="rating" content="adult">
<meta name="RATING" content="RTA-5042-1996-1400-1577-RTA">
${bloquear ? '<meta name="robots" content="noindex, nofollow">' : ''}
${canonical != null ? `<link rel="canonical" href="${esc(cfg.siteUrl + canonical)}">` : ''}
<meta property="og:type" content="${ogType}">
<meta property="og:locale" content="pt_BR">
<meta property="og:site_name" content="${esc(cfg.nome)}">
<meta property="og:title" content="${esc(full)}">
<meta property="og:description" content="${esc(desc || cfg.slogan)}">
${og}
<meta name="theme-color" content="#0E0E10">
<link rel="icon" href="${CTX.a('assets/favicon.svg')}" type="image/svg+xml">
<link rel="apple-touch-icon" href="${CTX.a('assets/apple-touch-icon.png')}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Outfit:wght@500;600;700&amp;family=Figtree:wght@400;500;600;700&amp;display=swap">
<link rel="stylesheet" href="${CTX.a('assets/style.css')}">
<noscript><style>.gate{display:none!important}html:not(.maior) body{overflow:auto!important}</style></noscript>
${headExtra}
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>` : ''}
</head>
<body data-root="${esc(CTX.root)}" data-preview="${PREVIEW ? 1 : 0}">
${header(uf, { semBusca })}
<main>
${body}
</main>
${footer()}
${gateHtml()}
${visita && VISITAS_ON ? `<script>window.GDS_VISITA=${JSON.stringify({ url: CLS.url, key: CLS.key, slug: visita }).replace(/</g, '\\u003c')};</script>\n` : ''}<script src="${CTX.a('assets/app.js')}" defer></script>
${festas ? `<script src="${CTX.a('assets/festas.js')}" defer></script>
` : ''}${cls && CLS.on ? `<script>window.GDS_CLS=${JSON.stringify({ url: CLS.url, key: CLS.key, fn: CLS.funcaoUrl, porPagina: CLS.porPagina }).replace(/</g, '\\u003c')};</script>\n<script src="${CTX.a('assets/classificados.js')}" defer></script>` : ''}
${estatisticasHtml()}
</body>
</html>
`;
}

/* Estatística sem cookies (Umami). Só entra no site lançado e se "estatisticas.umamiId" estiver em config.json. */
function estatisticasHtml() {
  const id = cfg.estatisticas && cfg.estatisticas.umamiId;
  if (!id || !cfg.lancado || PREVIEW) return '';
  const src = (cfg.estatisticas.umamiSrc || 'https://cloud.umami.is/script.js');
  return `<script defer src="${esc(src)}" data-website-id="${esc(id)}"></script>`;
}

function cardHtml(c) {
  const selo = seloConfirmacao(c, true) + (c.exemplo ? '<span class="badge-ex">exemplo</span>' : '');
  return `<div class="card-wrap"><a class="card" href="${CTX.u(`local/${c.slug}/`)}">
<span class="card-top"><span class="avatar">${avatarHtml(c)}</span>
<span class="card-title"><span class="nome">${esc(c.nome)}</span><span class="sub">${esc(c.tipoNome)}</span></span></span>
<span class="card-loc">${ICON.pin}${esc(c.bairro)} · ${esc(c.cidade)}</span>
<span class="card-badges"><span class="badge badge-prox js-proxima" data-horarios="${esc(c.tokens)}">${ICON.clockSm}<span>Ver horários</span></span>${selo}</span>
<span class="card-links">horários &middot; valores &middot; regras de entrada &middot; como chegar</span>
</a><button type="button" class="save" data-id="${esc(c.id)}" data-nome="${esc(c.nome)}" aria-pressed="false" aria-label="Salvar na minha lista: ${esc(c.nome)}">${ICON.heart}</button></div>`;
}

function destaqueHtml(d) {
  const img = d.imagem || (d.local && d.local.fotos[0]) || '';
  const href = d.local ? CTX.u(`local/${d.local.slug}/`) : (d.link || '');
  const externo = !d.local && d.link;
  const dentro = `${img ? `<img src="${esc(fotoSrc(img))}" alt="" loading="lazy">` : `<span class="destaque-marca" aria-hidden="true">${d.local && d.local.logo ? `<img src="${esc(fotoSrc(d.local.logo))}" alt="">` : `<span class="mono">${esc(iniciais(d.local ? d.local.nome : d.titulo))}</span>`}</span>`}<span class="selo">${esc(d.selo)}</span><span class="leg"><b>${esc(d.titulo)}</b>${d.legenda ? `<span>${esc(d.legenda)}</span>` : ''}</span>`;
  return href
    ? `<a class="destaque" href="${esc(href)}"${externo ? ' target="_blank" rel="noopener"' : ''}>${dentro}</a>`
    : `<div class="destaque">${dentro}</div>`;
}
const SETA = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
function carrosselDestaques(lista) {
  if (!lista.length) return '';
  return `<section class="dest-car" role="group" aria-roledescription="carrossel" aria-label="Destaques"><div class="sec-tit"><h2 class="sec">Destaques</h2><span>${plural(lista.length, 'destaque', 'destaques')}</span></div>
<div class="dest-wrap"><button type="button" class="dest-nav prev" aria-label="Destaques anteriores" hidden>${SETA('M15 5l-7 7 7 7')}</button><div class="dest-track" tabindex="0">${lista.map(destaqueHtml).join('')}</div><button type="button" class="dest-nav next" aria-label="Próximos destaques" hidden>${SETA('M9 5l7 7-7 7')}</button></div></section>`;
}

/* =====================================================================
   3. Páginas
   ===================================================================== */
const paginas = []; // { rel, html, url?, indexar }

function emitir(rel, html, url, indexar = false, lastmod = '') {
  paginas.push({ rel, html, url, indexar, lastmod });
}

function blogHome() {
  if (!BLOG.posts.length) return '';
  return `<section class="bloco"><h2>Do blog</h2><p>Guias e dicas para quem está começando e para quem já frequenta o meio liberal.</p><div class="post-grid">${BLOG.posts.slice(0, 3).map(cardPost).join('')}</div><p style="margin-top:14px"><a class="btn" href="${CTX.u('blog/')}">Ver todos os artigos</a></p></section>`;
}


/* =====================================================================
   Classificados liberais (Supabase) — só aparece se config.json tiver
   "classificados": { "supabaseUrl": "...", "supabaseAnonKey": "..." }
   ===================================================================== */
const CLS = (() => {
  const c = cfg.classificados || {};
  const url = String(c.supabaseUrl || '').trim(), key = String(c.supabaseAnonKey || '').trim();
  const on = /^https:\/\/[a-z0-9-]+\.supabase\.(co|in)\/?$/i.test(url) && key.length > 20 && c.ativo !== false;
  if ((url || key) && !on) warn('Classificados: confira "supabaseUrl" (https://xxxx.supabase.co) e "supabaseAnonKey" em dados/config.json. A aba ficou desligada.');
  const porPagina = Math.min(60, Math.max(4, parseInt(c.porPagina, 10) || 12));
  const funcaoUrl = String(c.funcaoUrl || (on ? url.replace(/\/+$/, '') + '/functions/v1/classificados' : '')).trim();
  // Card de publicidade no meio da lista (padrão: Swingr). Para trocar ou desligar, use
  // "anuncioNaLista" dentro de "classificados" em config.json (veja o README).
  const pad = { ativo: true, titulo: 'Swingr: a rede social do meio liberal', texto: 'Crie seu perfil, converse com casais e singles com calma e combine encontros com mais segurança.', botao: 'Conhecer a Swingr', link: 'https://www.swingr.com.br', campanha: 'swingr', img: 'assets/banners/swingr-rodape1-436x326.png', alt: 'Swingr' };
  const promo = { ...pad, ...(c.anuncioNaLista || {}) };
  if (promo.img && !fs.existsSync(path.join(ROOT, promo.img))) { warn(`Classificados: imagem "${promo.img}" do anuncioNaLista não existe.`); promo.img = ''; }
  return { on, url, key, porPagina, funcaoUrl, promo: promo.ativo === false || !promo.link ? null : promo };
})();

/* =====================================================================
   Ordem das casas (mais procuradas): usa o mesmo Supabase dos classificados.
   Cada visita à página de uma casa conta 1 por pessoa por dia (função registrar_visita,
   arquivo ferramentas/supabase/04-visitas-casas.sql). Aqui, ao gerar o site, lemos o total
   dos últimos 30 dias. Para testar sem Supabase, crie dados/popularidade.json:
   { "casas": { "inner-club-santo-amaro": 120, ... } }
   ===================================================================== */
const ORDEM_DIAS = Math.min(365, Math.max(1, parseInt((cfg.ordemCasas || {}).dias, 10) || 30));
if (fs.existsSync(path.join(ROOT, 'dados/popularidade.json'))) {
  POP = readJSON('dados/popularidade.json').casas || {};
  console.log('  Ordem das casas: usando dados/popularidade.json (teste).');
} else if (CLS.on && (cfg.ordemCasas || {}).ativo !== false) {
  try {
    const r = await fetch(CLS.url.replace(/\/+$/, '') + '/rest/v1/rpc/popularidade_casas', {
      method: 'POST', headers: { apikey: CLS.key, Authorization: `Bearer ${CLS.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_dias: ORDEM_DIAS }), signal: AbortSignal.timeout(15000)
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}${r.status === 404 ? ' (rode o 04-visitas-casas.sql no Supabase)' : ''}`);
    for (const x of await r.json()) POP[x.slug] = Number(x.visitas) || 0;
    console.log(`  Ordem das casas: ${Object.keys(POP).length} casas com visitas nos últimos ${ORDEM_DIAS} dias.`);
  } catch (e) {
    warn(`Ordem das casas: não consegui ler as visitas no Supabase (${e.message}). Ficou a ordem alfabética.`);
  }
}
const VISITAS_ON = CLS.on && cfg.lancado && !PREVIEW && (cfg.ordemCasas || {}).ativo !== false;
const CLS_UFS = { AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo', GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais', PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima', SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins' };
const CLS_CATS = ['Casais Procuram', 'Singles Procuram', 'Festas & Eventos', 'Serviços & Produtos'];
const CLS_PERFIS = ['Casal Ele/Ela', 'Casal Ela/Ela', 'Casal Ele/Ele', 'Single Feminina', 'Single Masculino', 'Organizador / Empresa'];
const clsOpts = (arr, ph) => `<option value="">${ph}</option>` + arr.map((x) => `<option>${esc(x)}</option>`).join('');
const clsUfOpts = (ph) => `<option value="">${ph}</option>` + Object.entries(CLS_UFS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
const clsAviso = `<p class="cls-aviso"><strong>Conteúdo para maiores de 18 anos.</strong> Os classificados são gratuitos e escritos pelos próprios anunciantes. Não verificamos as pessoas: tenha cuidado, não envie dinheiro e combine o primeiro encontro em local público. Anúncios de acompanhantes, programas pagos ou que envolvam menores são proibidos e removidos.</p>`;

function clsHome() {
  if (!CLS.on) return '';
  return `<section class="bloco" data-cls="home"><h2>Últimos Classificados</h2><p>Casais e solteiros procurando conhecer pessoas, festas e serviços do meio liberal. Grátis e com moderação.</p><div class="cls-grid" aria-live="polite"></div><p style="margin-top:14px;display:flex;gap:10px;flex-wrap:wrap"><a class="btn" href="${CTX.u('classificados/')}">Ver todos os classificados</a><a class="btn-cta" style="display:inline-block" href="${CTX.u('classificados/anunciar/')}">Anunciar grátis</a></p></section>`;
}

function paginasClassificados() {
  if (!CLS.on) return;
  const crumb = (...x) => `<nav class="migalha" aria-label="Você está em">${migalhaBase()}${x.join('<span aria-hidden="true">›</span>')}</nav>`;

  // Chips de categoria (sincronizam com o <select name="cat" hidden> via assets/classificados.js)
  const chipsCat = () => `<div class="cls-chips" role="group" aria-label="Filtrar por categoria"><button type="button" class="cls-chip" data-cat="" aria-pressed="true">Todas</button>${CLS_CATS.map((c) => `<button type="button" class="cls-chip" data-cat="${esc(c)}" aria-pressed="false">${esc(c)}</button>`).join('')}</div>`;

  // Hero compacto: fica DENTRO de [data-cls="lista"] para o JS achar uf/cat/cidade
  const hero = (uf, h1, sub) => `<header class="cls-hero">
<h1 class="titulo">${h1}</h1>
<p class="cls-hero-sub">${sub}</p>
<div class="cls-busca" role="search">${uf ? '' : `<select name="uf" aria-label="Estado">${clsUfOpts('Todos os estados')}</select>`}<input type="search" name="cidade" placeholder="Buscar por cidade" aria-label="Cidade" maxlength="60"><button type="button" class="btn-cta" data-cls="buscar">Buscar</button></div>
<select name="cat" aria-label="Categoria" hidden>${clsOpts(CLS_CATS, 'Todas as categorias')}</select>
${chipsCat()}
<div class="cls-hero-acoes"><a class="btn-cta" href="${CTX.u('classificados/anunciar/')}">Anunciar Grátis</a><span>Com foto opcional, moderação e email confirmado.</span></div>
</header>`;

  // Grade de estados em cartões brancos
  const ufLinks = () => `<nav class="cls-ufs-grid" aria-label="Classificados por estado">${Object.entries(CLS_UFS).map(([k, v]) => `<a class="cls-uf-card" href="${CTX.u(`classificados/${k.toLowerCase()}/`)}"><strong>${esc(v)}</strong><span>${k}</span></a>`).join('')}</nav>`;

  // Card de publicidade que o JS coloca no meio de cada página da lista (agora com .cls-thumb)
  const promoTpl = () => {
    const p = CLS.promo;
    if (!p) return '';
    const href = linkAnuncio(p.link, 'classificados-lista', p.campanha);
    return `<template class="cls-promo-tpl"><a class="cls-card cls-promo" href="${esc(href)}"${evAnuncio('classificados-lista', p.campanha)} target="_blank" rel="sponsored noopener">${p.img ? `<span class="cls-thumb cls-thumb-promo"><img src="${esc(CTX.a(p.img))}" alt="${esc(p.alt || p.titulo)}" loading="lazy" width="436" height="326"></span>` : ''}<span class="cls-corpo"><span class="cls-badges"><span class="cls-pub">Publicidade</span></span><strong class="cls-titulo">${esc(p.titulo)}</strong><span class="cls-desc">${esc(p.texto || '')}</span><span class="cls-pe"><span class="btn-cta">${esc(p.botao || 'Saiba mais')}</span></span></span></a></template>`;
  };

  const listaHtml = (uf, h1, sub) => `<section data-cls="lista"${uf ? ` data-uf="${uf}"` : ''}>${hero(uf, h1, sub)}${clsAviso}<div class="cls-grid" aria-live="polite"><p class="cls-vazio">Carregando anúncios…</p></div><nav class="cls-pag" aria-label="Páginas dos classificados" hidden></nav>${promoTpl()}<noscript><p>Ative o JavaScript para ver os anúncios.</p></noscript></section>`;

  const jsonld = (nome, url) => ({ '@context': 'https://schema.org', '@type': 'CollectionPage', name: nome, url: cfg.siteUrl + url, isPartOf: { '@type': 'WebSite', name: cfg.nome, url: cfg.siteUrl + '/' } });

  const SUB = 'Casais e solteiros procurando conhecer pessoas, festas e serviços do meio liberal. Grátis, com moderação e só para maiores de 18 anos.';

  // /classificados/
  CTX = mkctx(1); PAG = { kind: 'site' };
  emitir('classificados/index.html', layout({
    title: 'Classificados liberais grátis: casais, singles, festas e serviços',
    desc: 'Anúncios gratuitos do meio liberal: casais e solteiros procurando conhecer pessoas, festas e serviços. Com moderação, para maiores de 18 anos.',
    canonical: '/classificados/', cls: true, jsonld: jsonld('Classificados liberais', '/classificados/'),
    body: `<div class="conteudo">${crumb('Classificados')}
${listaHtml('', 'Classificados liberais', SUB)}
<section class="cls-estados"><h2>Classificados por estado</h2>${ufLinks()}</section>${bannersRodape()}</div>`
  }), '/classificados/', true);

  // /classificados/<uf>/
  for (const [uf, nome] of Object.entries(CLS_UFS)) {
    CTX = mkctx(2); PAG = { kind: 'site' };
    const url = `/classificados/${uf.toLowerCase()}/`;
    emitir(`classificados/${uf.toLowerCase()}/index.html`, layout({
      title: `Classificados liberais em ${nome}`,
      desc: `Anúncios gratuitos do meio liberal em ${nome}: casais, singles, festas e serviços. Com moderação, para maiores de 18 anos.`,
      canonical: url, cls: true, jsonld: jsonld(`Classificados liberais em ${nome}`, url),
      body: `<div class="conteudo">${crumb(`<a href="${CTX.u('classificados/')}">Classificados</a>`, esc(nome))}
${listaHtml(uf, `Classificados liberais em ${esc(nome)}`, SUB)}
<section class="cls-estados"><h2>Outros estados</h2>${ufLinks()}</section>${bannersRodape()}</div>`
    }), url, true);
  }

    // /classificados/anunciar/
  CTX = mkctx(2); PAG = { kind: 'site' };
  const campo = (rot, inner, extra = '', req = true) => `<div class="cls-campo"><label><span class="cls-rot">${rot}${req ? ' <span class="cls-req" aria-hidden="true">*</span>' : ''}</span>${inner}</label>${extra}</div>`;
  const opc = '<span class="cls-opc">(opcional)</span>';
  const linkSwingr = linkAnuncio('https://swingr.com.br', 'classificados-anunciar', 'swingr-convite');
  const linkMidia = linkAnuncio(cfg.contato ? `mailto:${cfg.contato}?subject=${encodeURIComponent('Anunciar banner no Guia de Swing')}` : CTX.u('anuncie/'), 'classificados-anunciar', 'midia-banners');

  emitir('classificados/anunciar/index.html', layout({
    title: 'Anunciar nos classificados liberais (grátis para casais e singles)', desc: 'Publique seu anúncio nos classificados do Guia de Swing. Grátis para casais e singles; taxa promocional de R$ 5,90 para festas e serviços.',
    canonical: '/classificados/anunciar/', cls: true,
    body: `<div class="conteudo">${crumb(`<a href="${CTX.u('classificados/')}">Classificados</a>`, 'Anunciar')}
<header class="cls-anunciar-topo"><h1 class="titulo" data-cls="titulo-form">Criar novo anúncio</h1><p class="cls-hero-sub">Grátis para casais e singles. Anúncios comerciais (festas, eventos e serviços) têm taxa promocional de <strong>R$ 5,90</strong> após aprovação.</p></header>
${clsAviso}
<div class="cls-anunciar-grid">
<div class="cls-anunciar-main">
<div class="cls-editando" data-cls="editando" hidden><strong>Seu anúncio foi recusado.</strong> <span>Motivo: <span class="cls-motivo"></span></span><small>Ajuste o que for preciso e envie de novo para a moderação. Não precisa confirmar o email outra vez.</small></div>
<form class="cls-form" data-cls="form" novalidate>
<fieldset><legend>Seu anúncio</legend>
<div class="cls-dupla">${campo('Categoria', `<select name="categoria" required>${clsOpts(CLS_CATS, 'Escolha')}</select>`)}${campo('Perfil', `<select name="perfil" required>${clsOpts(CLS_PERFIS, 'Escolha')}</select>`)}</div>

<div class="cls-box-cat cls-box-pago" data-cls="aviso-pago" hidden>
  <fieldset class="cls-plano" data-cls="plano">
<legend>Escolha como publicar</legend>
<label class="cls-plano-op">
 <input type="radio" name="plano" value="padrao" checked>
 <span><strong>Publicação padrão</strong> · R$ 5,90<br><small>No ar por 30 dias.</small></span>
</label>
<label class="cls-plano-op cls-plano-dest">
 <input type="radio" name="plano" value="destaque">
 <span><strong>★ Anúncio em Destaque</strong> · R$ 14,90<br><small>Aparece no topo das pesquisas por 15 dias.</small></span>
</label>
<p class="cls-ajuda">Depois de confirmar seu e-mail, enviamos a chave Pix e um código de referência. O anúncio vai ao ar após a aprovação e o recebimento do Pix, e os dias contam a partir da publicação.</p>
</fieldset>

  <div class="cls-upsell">
    <span>Quer mais destaque? Anuncie seu banner nas páginas das cidades e estados do Guia de Swing.</span>
    <a href="${esc(linkMidia)}"${evAnuncio('classificados-anunciar', 'midia-banners')} target="_blank" rel="noopener">Conhecer espaços publicitários →</a>
  </div>
</div>

<div class="cls-box-cat cls-box-swingr" data-cls="aviso-swingr" hidden>
  <strong>Dica: conheça também a Swingr (100% grátis)</strong>
  <p>Quer conversar em tempo real pelo chat privado, ver fotos protegidas e não precisar expor seu WhatsApp ou Telegram? Crie seu perfil gratuito na nossa rede social.</p>
  <a class="cls-link-swingr" href="${esc(linkSwingr)}"${evAnuncio('classificados-anunciar', 'swingr-convite')} target="_blank" rel="noopener">Criar conta grátis na Swingr →</a>
</div>

${campo('Título', '<input name="titulo" required minlength="5" maxlength="80" placeholder="Ex.: Casal procura outros casais para conversar">', '<small>De 5 a 80 caracteres.</small>')}
${campo('Descrição', '<textarea name="descricao" required rows="10" minlength="20" maxlength="3000" placeholder="Conte quem vocês são e o que procuram."></textarea>', '<small><span data-cls="descricao-cont">0</span>/3000 caracteres. Não coloque telefone, e-mail, @ nem links aqui: use o bloco de contato.</small>')}
</fieldset>
<fieldset><legend>Onde</legend>
<div class="cls-dupla">${campo('Estado', `<select name="estado" required>${clsUfOpts('Escolha')}</select>`)}${campo('Cidade', '<input name="cidade" required maxlength="80" placeholder="Ex.: São Paulo">')}</div>
${campo(`Bairro ${opc}`, '<input name="bairro" maxlength="80" placeholder="Ex.: Moema">', '', false)}
</fieldset>
<fieldset><legend>Foto ${opc}</legend>
<p class="cls-dica">Anúncios com foto passam mais confiança. A foto também passa pela moderação antes de aparecer.</p>
<label class="cls-upl cls-upl-quadro"><span class="cls-prev" aria-hidden="true"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#DD0210" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="12" cy="12" r="3.5"/><path d="M8 5l1.5-2h5L16 5"/></svg></span><span><strong class="cls-upl-t">Escolher uma foto</strong><small>JPG, PNG ou WebP. Ela é reduzida e os dados do celular (como localização) são removidos.</small></span><input type="file" name="fotos" accept="image/jpeg,image/png,image/webp" multiple>
</label>
<ul class="cls-fotos-grade" data-cls="fotos-grade" aria-live="polite"></ul>
<label class="cls-check cls-tira-foto" hidden><input type="checkbox" name="remover_foto"><span>Remover a foto que eu tinha enviado</span></label>
<div class="cls-proib"><strong>Fotos proibidas (recusadas na hora):</strong><ul><li>Nudez ou conteúdo sexual explícito</li><li>Qualquer pessoa menor de idade, ou que aparente ser</li><li>Pessoas que não autorizaram aparecer, ou fotos de terceiros</li><li>Telefone, @, links ou qualquer coisa contra as regras do site</li></ul></div>
<label class="cls-check cls-ok-foto" hidden><input type="checkbox" name="foto_ok"><span>Declaro que a foto é minha, <strong>não é explícita</strong>, não mostra menores e todos que aparecem nela autorizaram.</span></label>
</fieldset>
<fieldset><legend>Contato</legend>
<div class="cls-dupla">${campo('Contato por', `<select name="contato_tipo" required>${clsOpts(['Telegram', 'WhatsApp', 'Instagram', 'E-mail'], 'Escolha')}</select>`)}${campo('Seu contato', '<input name="contato_valor" required maxlength="120">', '<small>Só aparece para quem clicar em “Ver contato”.</small>')}</div>
<div class="cls-email">${campo('Seu email', '<input name="email" type="email" required maxlength="120" autocomplete="email" placeholder="voce@exemplo.com">', '<small>Privado, nunca aparece no anúncio. Vamos mandar o link de confirmação e o resultado da moderação.</small>')}</div>
</fieldset>
<fieldset><legend>Regras</legend>
<div class="cls-hp" aria-hidden="true"><label>Não preencha<input name="site" tabindex="-1" autocomplete="off"></label></div>
<label class="cls-check"><input type="checkbox" name="maior" required><span>Declaro que tenho <strong>18 anos ou mais</strong> e que todas as pessoas citadas no anúncio também são maiores de idade.</span></label>
<label class="cls-check"><input type="checkbox" name="regras" required><span>Declaro que o anúncio <strong>não oferece serviços sexuais pagos</strong> (acompanhantes ou programas), não contém conteúdo ilegal e não expõe dados de terceiros. Concordo com as <a href="${CTX.u('privacidade/')}" target="_blank">regras e a política de privacidade</a>.</span></label>
</fieldset>
<p class="cls-msg" role="alert"></p>
<div class="cls-enviar"><button type="submit" class="btn-cta">Enviar e confirmar email</button><small>Confirmar o email não garante a publicação: o anúncio ainda passa pela moderação.</small></div>
</form>

<div class="cls-ok" data-cls="ok" hidden>
  <div class="cls-ok-ico" aria-hidden="true"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#DD0210" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg></div>
  <h2>Falta só confirmar seu email</h2>
  <p>Enviamos um link para <strong class="cls-ok-email"></strong>. Abra seu email e clique em “Confirmar meu anúncio” em até 48 horas.</p>
  <p class="cls-alerta">Confirmar o email não garante a publicação. Depois da confirmação, o anúncio vai para a moderação e você recebe a resposta por email.</p>

  <div class="cls-pos-card cls-pos-swingr" data-cls="pos-swingr" hidden>
    <strong>Enquanto aguarda a moderação, conheça a Swingr</strong>
    <p>Converse agora mesmo com casais e solteiros verificados perto de você, com chat privado e proteção nas fotos.</p>
    <a class="btn-cta" href="${esc(linkSwingr)}"${evAnuncio('classificados-pos-envio', 'swingr-convite')} target="_blank" rel="noopener">Acessar a Swingr grátis</a>
  </div>

  <div class="cls-pos-card cls-pos-pago" data-cls="pos-pago" hidden>
    <strong>Próximo passo para seu anúncio comercial (R$ 5,90)</strong>
    <p>Assim que você confirmar seu e-mail e nossa equipe aprovar o texto, enviaremos o Pix de <b>R$ 5,90</b> para ativação. Quer anunciar também nos banners fixos das cidades?</p>
    <a class="btn" href="${esc(linkMidia)}"${evAnuncio('classificados-pos-envio', 'midia-banners')} target="_blank" rel="noopener">Falar sobre banners publicitários</a>
  </div>

  <p class="cls-dica">Não chegou? Olhe a caixa de spam ou <button type="button" class="cls-link-btn" data-cls="reenviar">reenvie o email</button>.</p>
  <p class="cls-msg" role="status"></p>
</div>

<div class="cls-ok" data-cls="ok-edicao" hidden><h2>Anúncio reenviado para a moderação</h2><p>Obrigado pelos ajustes. Você recebe a resposta por email, normalmente em até 24 horas.</p><p><a class="btn" href="${CTX.u('classificados/')}">Ver os classificados</a></p></div>
</div>
<aside class="cls-anunciar-lado" aria-label="Como funciona">
<div class="cls-fluxo" data-cls="fluxo"><h2>Como funciona</h2><ol class="cls-passos"><li><b>Preencha</b> o anúncio (grátis para casais/singles; R$ 5,90 para festas/serviços).</li><li><b>Confirme</b> pelo link que vamos enviar no seu email.</li><li><b>Moderação</b> confere as regras e ativa seu anúncio.</li></ol><p>Confirmar o email <strong>não garante</strong> a publicação: anúncios fora das regras são recusados, com o motivo e um link para corrigir.</p></div>
<details class="cls-rem-box" data-cls="rem-box"><summary>Remover um anúncio</summary><form class="cls-rem" data-cls="remover"><p class="cls-dica">Use o link ou o código que veio no email de aprovação.</p><input name="codigo" required minlength="8" maxlength="20" placeholder="Código do anúncio" aria-label="Código do anúncio"><button class="btn" type="submit">Remover</button><span class="cls-msg" role="status"></span></form></details>
</aside>
</div>
</div>`
  }), '/classificados/anunciar/', true);
  
  // /classificados/anuncio/ (detalhes do anúncio via ?id=)
CTX = mkctx(2); PAG = { kind: 'site' };
emitir('classificados/anuncio/index.html', layout({
 title: 'Anúncio · Classificados liberais',
 desc: 'Detalhes do anúncio nos classificados do Guia de Swing.',
 canonical: '/classificados/anuncio/', noindex: true, cls: true,
 body: `<div class="conteudo">${crumb(`<a href="${CTX.u('classificados/')}">Classificados</a>`, 'Anúncio')}
<article class="cls-an" data-cls="anuncio">
<p class="cls-an-status" data-cls="an-status" role="status">Carregando anúncio…</p>
<div data-cls="an-conteudo" hidden>
 <p class="cls-dest" data-cls="an-destaque" hidden>★ Destaque</p>
 <h1 class="cls-an-titulo" data-cls="an-titulo"></h1>
 <p class="cls-an-meta" data-cls="an-meta"></p>
 <section class="cls-galeria" data-cls="an-galeria" aria-label="Fotos do anúncio" hidden>
   <a class="cls-galeria-principal" data-cls="an-principal" href="#" target="_blank" rel="noopener">
     <img data-cls="an-foto" alt="" decoding="async">
   </a>
   <ul class="cls-galeria-minis" data-cls="an-minis"></ul>
 </section>
 <div class="cls-an-texto" data-cls="an-descricao"></div>
 <section class="cls-an-contato" aria-label="Contato">
   <button type="button" class="btn" data-cls="an-contato-btn">Ver contato</button>
   <div class="cls-saida" data-cls="an-contato" hidden></div>
   <p class="cls-an-dica">Dica de segurança: converse com calma, nunca envie dinheiro e combine o primeiro encontro em local público. Conteúdo para maiores de 18 anos.</p>
 </section>
 <p class="cls-an-meta" data-cls="an-validade"></p>
 <p><button type="button" class="cls-an-denunciar" data-cls="an-denunciar">Denunciar este anúncio</button></p>
</div>
<p class="cls-an-erro" data-cls="an-erro" role="alert" hidden>Este anúncio não está mais no ar ou o link está incorreto. <a href="${CTX.u('classificados/')}">Ver todos os classificados</a></p>
</article></div>`
}), null, false);


  // /classificados/confirmar/ (link do email de confirmação)
CTX = mkctx(2); PAG = { kind: 'site' };
const linkSwingrConf = linkAnuncio('https://swingr.com.br', 'classificados-confirmacao', 'swingr-convite');
emitir('classificados/confirmar/index.html', layout({
  title: 'Confirmar email do anúncio', desc: 'Confirmação do email do anúncio nos classificados do Guia de Swing.', noindex: true, cls: true,
  body: `<div class="conteudo">${crumb(`<a href="${CTX.u('classificados/')}">Classificados</a>`, 'Confirmar email')}
  <div class="cls-ok cls-confirma" data-cls="confirmar"><h1 class="titulo">Confirmando seu email…</h1><p class="cls-dica">Aguarde um instante.</p></div>
  <div class="cls-pos-card cls-pos-swingr" style="margin-top:20px;max-width:640px">
    <strong>Enquanto aguarda a moderação, conheça a Swingr</strong>
    <p>Converse agora mesmo com casais e solteiros verificados perto de você, com chat privado e proteção nas fotos.</p>
    <a class="btn-cta" href="${esc(linkSwingrConf)}"${evAnuncio('classificados-confirmacao', 'swingr-convite')} target="_blank" rel="noopener">Criar conta grátis na Swingr →</a>
  </div></div>`
}), null, false);

}

function paginaEntrada() {
  CTX = mkctx(0); PAG = { kind: 'site' };
  const estadosHtml = geo.macro.flatMap((m) => m.estados).filter((uf) => estados[uf]).map((uf) => {
    const e = estados[uf];
    const ativo = ativosUF.has(uf);
    const n = locais.filter((c) => c.uf === uf).length;
    const regs = ativo
      ? e.regioes.filter((r) => regAtivas[uf].has(r.slug)).map((r) => `<a href="${CTX.u(`${uf.toLowerCase()}/${r.slug}/`)}">${esc(r.nome)}</a>`).join(' &middot; ')
      : '';
    return `<div class="estado${ativo ? '' : ' soon'}"><span class="estado-badge" aria-hidden="true">${uf}</span><div>
<h3>${ativo ? `<a href="${CTX.u(uf.toLowerCase() + '/')}">${esc(e.nome)}</a>` : esc(e.nome)}</h3>
<p>${ativo ? `${regs}<br>${plural(n, 'lugar', 'lugares')}` : 'Em breve'}</p></div></div>`;
  }).join('');

  const tiposHtml = [...ativosUF].map((uf) => {
    const chips = Object.keys(TIPOS).filter((t) => tiposPorUf[uf].has(t))
      .map((t) => `<a class="chip" href="${CTX.u(`${uf.toLowerCase()}/tipo/${t}/`)}">${esc(TIPOS[t].varios)}</a>`).join(' ');
    return `<div class="linha-chips"><span class="rot">${esc(estados[uf].nome)}</span>${chips}</div>`;
  }).join('');

  const body = `
<section class="hero"><div class="wrap">
<h1>${esc(cfg.slogan)}</h1>
<p>Horários, valores, regras de entrada e endereços das casas do meio liberal, sempre à mão.</p>
${buscaHtml('q-hero', 'Digite o nome da casa, bairro ou cidade')}
</div></section>
<div class="wrap">
<section class="card-regiao"><h2>Escolha uma região</h2><div class="estados">${estadosHtml}</div></section>
<section class="bloco"><h2>Ou escolha pelo tipo de lugar</h2><p>Casas de swing, baladas liberais, clubes e outros ambientes para adultos.</p>${tiposHtml || '<span class="chip soon">Em breve</span>'}</section>
${clsHome()}
${blogHome()}
<section class="bloco"><h2>A sua casa ainda não está aqui?</h2><p>O cadastro é gratuito. Envie horários, valores e regras de entrada e a sua casa passa a aparecer para quem procura na região.</p><a class="btn-cta" style="display:inline-block" href="${CTX.u('cadastre-sua-casa/')}">Cadastre sua casa</a></section>
<div style="margin-top:22px">${bannersRodape()}</div>
</div>`;
    emitir('index.html', layout({
    title: '', desc: `${cfg.slogan}. Casas de swing, baladas liberais e clubes por estado e região, com horários, valores e regras de entrada.`,
    canonical: '/', body, semBusca: true, cls: true
  }), '/', true);
}

function listagem({ depth, rel, uf, kicker, h1, crumbs, lista, regSel, tipoSel, title, desc, canonicalPath }) {
  CTX = mkctx(depth);
  PAG = { kind: tipoSel ? 'tipo' : regSel ? 'regiao' : 'estado', uf, regiaoSlug: regSel, tipoSlug: tipoSel };
  const e = estados[uf];
  const base = uf.toLowerCase();
  const chipsReg = [
    `<a class="chip${!regSel && !tipoSel ? ' sel' : ''}" href="${CTX.u(base + '/')}">Todas</a>`,
    ...e.regioes.map((r) => regAtivas[uf]?.has(r.slug)
      ? `<a class="chip${regSel === r.slug ? ' sel' : ''}" href="${CTX.u(`${base}/${r.slug}/`)}">${esc(r.nome)}</a>`
      : `<span class="chip soon" title="Em breve">${esc(r.nome)}</span>`)
  ].join('');
  const tiposUf = Object.keys(TIPOS).filter((t) => tiposPorUf[uf]?.has(t));
  const chipsTipo = tiposUf.length
    ? [`<a class="chip${!tipoSel && !regSel ? ' sel' : ''}" href="${CTX.u(base + '/')}">Todos</a>`,
       ...tiposUf.map((t) => `<a class="chip${tipoSel === t ? ' sel' : ''}" href="${CTX.u(`${base}/tipo/${t}/`)}">${esc(TIPOS[t].varios)}</a>`)].join('')
    : '';

  const ordenada = ordenar(lista);
  const dest = destaquesTodos
    .filter((d) => d.uf === uf && (!d.local || ((!regSel || d.local.regiaoSlug === regSel) && (!tipoSel || d.local.tipoSlug === tipoSel))))
    .slice(0, MAX_DEST);

  const body = `
<div class="faixa"><div class="faixa-in">
<div class="linha-chips"><span class="rot">Regiões</span>${chipsReg}</div>
${chipsTipo ? `<div class="linha-chips"><span class="rot">Tipos</span>${chipsTipo}</div>` : ''}
</div></div>
<div class="conteudo">
<nav class="migalha" aria-label="Você está em">${crumbs}</nav>
<div><p class="kicker">${esc(kicker)}</p><h1 class="titulo">${esc(h1)}</h1></div>
${bannerTopo()}
${tipoSel ? '' : blocoFestas(uf, regSel)}
${carrosselDestaques(dest)}
<section class="lista-casas" aria-label="Casas e horários"><div class="sec-tit"><h2 class="sec">Casas e horários</h2><span>${plural(ordenada.length, 'lugar', 'lugares')}</span></div>
${ordenada.map(cardHtml).join('')}
<aside class="col-side" aria-label="Publicidade">${banner('lateral1')}${banner('lateral2')}</aside>
</section>
${bannersRodape()}
</div>`;
    const bloquear = lista.every((c) => c.exemplo) || Boolean(tipoSel);
  emitir(rel, layout({ title, desc, canonical: canonicalPath, body, uf, noindex: bloquear, festas: !tipoSel }), canonicalPath, !bloquear);
}

const migalhaBase = () => `<a href="${CTX.u('')}">Início</a><span aria-hidden="true">›</span>`;

function paginasListagem() {
  for (const uf of ativosUF) {
    const e = estados[uf];
    const base = uf.toLowerCase();
    const doEstado = locais.filter((c) => c.uf === uf);
    // Estado
    listagem({
      depth: 1, rel: `${base}/index.html`, uf, kicker: 'Casas de swing e baladas liberais', h1: e.nome,
      crumbs: (CTX = mkctx(1), `${migalhaBase()}<span>${esc(e.nome)}</span>`), lista: doEstado,
      title: `Casas de Swing ${emEstado(uf)}: Lista Completa, Endereços e Festas`,
      desc: `Guia completo das casas de swing e baladas liberais ${emEstado(uf)}. Veja endereços, dias de funcionamento, valores, regras de entrada e agenda de festas.`,
      canonicalPath: `/${base}/`
    });
    // Regiões
    for (const r of e.regioes.filter((x) => regAtivas[uf].has(x.slug))) {
      const lista = doEstado.filter((c) => c.regiaoSlug === r.slug);
      listagem({
        depth: 2, rel: `${base}/${r.slug}/index.html`, uf, regSel: r.slug, kicker: 'Casas de swing e baladas liberais', h1: `${r.nome}, ${e.nome}`,
        crumbs: (CTX = mkctx(2), `${migalhaBase()}<a href="${CTX.u(base + '/')}">${esc(e.nome)}</a><span aria-hidden="true">›</span><span>${esc(r.nome)}</span>`),
        lista, title: `Casas de Swing ${emRegiao(r.nome)}, ${e.nome}: Melhores Clubes e Festas`,
        desc: `Procurando casa de swing ${emRegiao(r.nome)}, ${e.nome}? Conheça ${plural(lista.length, 'o clube liberal da região', 'os clubes liberais da região')} com endereços, horários, valores e programação.`,
        canonicalPath: `/${base}/${r.slug}/`
      });
    }
    // Tipos (ex.: /sp/tipo/casa-de-swing/)
    for (const t of Object.keys(TIPOS).filter((x) => tiposPorUf[uf].has(x))) {
      const lista = doEstado.filter((c) => c.tipoSlug === t);
      listagem({
        depth: 3, rel: `${base}/tipo/${t}/index.html`, uf, tipoSel: t, kicker: 'Lugares do tipo', h1: `${TIPOS[t].varios} ${emEstado(uf)}`,
        crumbs: (CTX = mkctx(3), `${migalhaBase()}<a href="${CTX.u(base + '/')}">${esc(e.nome)}</a><span aria-hidden="true">›</span><span>${esc(TIPOS[t].varios)}</span>`),
        lista, title: `${TIPOS[t].varios} ${emEstado(uf)}`,
        desc: `${TIPOS[t].varios} ${emEstado(uf)}: horários, valores, regras de entrada e endereços de ${plural(lista.length, 'lugar', 'lugares')}.`,
        canonicalPath: `/${base}/tipo/${t}/`
      });
    }
  }
}

/* ---------- Página do lugar ---------- */
function agrupar(entradas) {
  const mapa = new Map();
  for (const x of entradas) {
    const k = x.dias.join(',');
    if (!mapa.has(k)) mapa.set(k, { dias: x.dias, itens: [] });
    mapa.get(k).itens.push(x);
  }
  const linhas = [...mapa.values()];
  linhas.sort((a, b) => DIAS.indexOf(a.dias[0]) - DIAS.indexOf(b.dias[0]) || b.dias.length - a.dias.length);
  linhas.forEach((l) => l.itens.sort((x, y) => x.faixa.a - y.faixa.a));
  return linhas;
}
const celula = (l) => l.itens.map((i) => `<span class="hora">${fmtFaixa(i.faixa)}${i.obs ? ` <small>${esc(i.obs)}</small>` : ''}</span>`).join('');
const linhaHtml = (l, extra = '') =>
  `<tr data-dias="${l.dias.map(jsDia).join(',')}"><th scope="row">${esc(labelDias(l.dias))}${extra ? `<small>${esc(extra)}</small>` : ''}</th><td>${celula(l)}</td></tr>`;

/* Casa sem valores divulgados: botão para perguntar direto à casa (WhatsApp com mensagem pronta, ou telefone/Instagram/site). */
const MSG_VALORES = (c) => `Olá, ${c.nome}! Vim pelo site Guia de Swing e gostaria de saber os valores da entrada.`;
const zapCasa = (c, msg) => `https://wa.me/${c.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(msg)}`;
function consulteValores(c) {
  const botao = c.whatsapp
    ? `<a class="btn zap cv-btn" href="${esc(zapCasa(c, MSG_VALORES(c)))}" target="_blank" rel="noopener" data-umami-event="consultar-valores">${ICON.zap}Consultar valores no WhatsApp</a>`
    : c.telefone
    ? `<a class="btn cv-btn" href="tel:${esc(c.telefone.replace(/[^\d+]/g, ''))}">Ligar para a casa</a>`
    : c.instagram
    ? `<a class="btn cv-btn" href="${esc(c.instagram)}" target="_blank" rel="noopener">Perguntar no Instagram</a>`
    : c.site
    ? `<a class="btn cv-btn" href="${esc(c.site)}" target="_blank" rel="noopener">Ver no site da casa</a>`
    : '';
  return `<section class="secao consulte-valores"><h2>Valores</h2><div class="cv-box"><div class="cv-txt"><b>Consulte a casa para saber os valores</b><span>${esc(c.nome)} ainda não divulgou os valores da entrada aqui no guia.${c.whatsapp ? ' Toque no botão e a mensagem já vai pronta:' : ''}</span>${c.whatsapp ? `<q>${esc(MSG_VALORES(c))}</q>` : ''}</div>${botao}</div></section>`;
}

function paginaLocal(c) {
  CTX = mkctx(2);
  PAG = { kind: 'casa', uf: c.uf, regiaoSlug: c.regiaoSlug, tipoSlug: c.tipoSlug, casaId: c.id };
  const e = estados[c.uf];
  const base = c.uf.toLowerCase();
  const urlAbs = `${cfg.siteUrl}/local/${c.slug}/`;
  const consulta = c.endereco ? `${c.endereco}, ${c.cidade} - ${c.uf}` : `${c.nome}, ${c.bairro}, ${c.cidade} - ${c.uf}`;
  const mapaUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(consulta)}`;
  const wazeUrl = `https://waze.com/ul?q=${encodeURIComponent(consulta)}&navigate=yes`;
  const contatos = [
    `<li>${ICON.pin}<span>${esc(c.endereco || `${c.bairro}, ${c.cidade} - ${c.uf}`)}${c.endereco ? '' : ' <em style="color:#5E5B5C">(endereço completo em breve)</em>'} · <a href="${mapaUrl}" target="_blank" rel="noopener">ver no mapa</a></span></li>`,
    c.telefone ? `<li>${ICON.phone}<a href="tel:${esc(c.telefone.replace(/[^\d+]/g, ''))}">${esc(c.telefone)}</a></li>` : '',
    c.whatsapp ? `<li>${ICON.phone}<a href="${esc(zapCasa(c, 'Olá! Vim pelo site Guia de Swing.'))}" target="_blank" rel="noopener">WhatsApp da casa</a></li>` : '',
    c.email ? `<li>${ICON.mail}<a href="mailto:${esc(c.email)}">${esc(c.email)}</a></li>` : '',
    c.site ? `<li>${ICON.globe}<a href="${esc(c.site)}" target="_blank" rel="noopener">${esc(c.site.replace(/^https?:\/\//, ''))}</a></li>` : '',
    c.instagram ? `<li>${ICON.globe}<a href="${esc(c.instagram)}" target="_blank" rel="noopener">Instagram</a></li>` : ''
  ].join('');

  const selo = `<div class="selos">${seloConfirmacao(c)}${c.exemplo ? '<span class="badge-ex">dados de exemplo</span>' : ''}</div>`;

  /* Galeria de fotos (fachada e ambiente, nunca pessoas) */
  const fotos = [...new Set(c.fotos)];
  const galeria = fotos.length
    ? `<section class="secao galeria" aria-label="Fotos de ${esc(c.nome)}">
<div class="gal-stage"><img class="gal-main" src="${esc(fotoSrc(fotos[0]))}" alt="${esc(`Foto 1 de ${fotos.length} — ${c.nome}`)}" width="1200" height="750">
${fotos.length > 1 ? `<button type="button" class="gal-nav prev" aria-label="Foto anterior"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><button type="button" class="gal-nav next" aria-label="Próxima foto"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button><span class="gal-count" aria-live="polite">1 / ${fotos.length}</span>` : ''}</div>
${fotos.length > 1 ? `<div class="gal-thumbs">${fotos.map((f, i) => `<a class="gal-thumb" href="${esc(fotoSrc(f))}" data-src="${esc(fotoSrc(f))}" data-alt="${esc(`Foto ${i + 1} de ${fotos.length} — ${c.nome}`)}" aria-label="Ver foto ${i + 1}" aria-current="${i === 0}"><img src="${esc(fotoSrc(f))}" alt="" loading="lazy" width="96" height="64"></a>`).join('')}</div>` : ''}
</section>`
    : `<section class="secao galeria vazia" aria-label="Fotos"><div class="gal-stage gal-vazia"><div class="gal-vazia-txt"><b>Esta casa ainda não enviou fotos.</b><span>Se você é responsável por ela, envie fotos da fachada e do ambiente (sem pessoas) para aparecerem aqui.</span><a class="btn-cta" href="${CTX.u('cadastre-sua-casa/')}">Enviar fotos</a></div></div></section>`;

  const func = agrupar(c.horarios.funcionamento);
  const atend = agrupar(c.horarios.atendimento).map((l) => linhaHtml(l, TIPOS_HOR.atendimento));

  const festas = [...c.horarios.festa].sort((a, b) => DIAS.indexOf(a.dias[0]) - DIAS.indexOf(b.dias[0]) || a.faixa.a - b.faixa.a);
  const festasHtml = festas.length
    ? `<section class="secao"><h2>Festas e noites temáticas</h2><table class="horarios"><tbody>${festas.map((g) =>
      `<tr data-dias="${g.dias.map(jsDia).join(',')}"><th scope="row">${esc(g.obs || 'Festa')}<small>${esc(labelDias(g.dias))}</small></th><td><span class="hora">${fmtFaixa(g.faixa)}</span></td></tr>`).join('')}</tbody></table></section>`
    : '';

  const valoresHtml = c.tabelaValores.length
    ? secaoValores(c.tabelaValores, c.id)
    : c.valores.length
    ? `<section class="secao"><div class="v-cab"><h2>Valores</h2>${AVISO_VALORES}</div><ul class="valores">${c.valores.map((v) => `<li>${v.rotulo ? `<span>${esc(v.rotulo)}</span>` : '<span>Valor</span>'}<strong>${esc(v.valor)}</strong></li>`).join('')}</ul></section>`
    : consulteValores(c);
  const regrasHtml = c.regras.length
    ? `<section class="secao"><h2>Regras de entrada</h2><ul class="regras">${c.regras.map((r) => `<li>${esc(r)}</li>`).join('')}</ul><p class="obs-suave">Respeite as regras da casa e o consentimento de todas as pessoas.</p></section>`
    : '';

  const sobreEhHtml = ehHtml(c.sobre);
  const sobreHtml = sobreEhHtml ? sanitizarHtml(c.sobre, (m) => warn(`"${c.nome}" (${c.id}): ${m}`)) : '';
  const paragrafos = sobreEhHtml
    ? (sobreHtml.match(/<p>[\s\S]*?<\/p>/g) || []).map(textoPuro).filter(Boolean)
    : (c.sobre || '').split(/\n+/).filter(Boolean);
  const sobre = sobreEhHtml
    ? sobreHtml
    : paragrafos.length
    ? paragrafos.map((p) => `<p>${esc(p)}</p>`).join('')
    : `<p style="color:#5E5B5C">A casa ainda não enviou o texto de apresentação. Se você é responsável por ela, <a class="link" style="color:#B50009;font-weight:600" href="${CTX.u('cadastre-sua-casa/')}">envie as informações</a>.</p>`;

  const perto = ordenar(locais.filter((x) => x.id !== c.id && x.uf === c.uf && x.regiaoSlug === c.regiaoSlug)).slice(0, 3);
  const maisPerto = perto.length ? perto : ordenar(locais.filter((x) => x.id !== c.id && x.uf === c.uf)).slice(0, 3);

  const body = `
<div class="conteudo">
<nav class="migalha" aria-label="Você está em">${migalhaBase()}<a href="${CTX.u(base + '/')}">${esc(e.nome)}</a><span aria-hidden="true">›</span><a href="${CTX.u(`${base}/${c.regiaoSlug}/`)}">${esc(c.regiaoNome)}</a><span aria-hidden="true">›</span><span>${esc(c.nome)}</span></nav>
${c.exemplo ? '<div class="aviso-ex"><strong>Dados de exemplo.</strong> Esta página é fictícia e serve apenas para testar o site: nome, endereço, horários e valores não correspondem a nenhum lugar real.</div>' : ''}
<section class="ficha">
<div class="ficha-info"><span class="avatar">${avatarHtml(c)}</span>
<div style="min-width:0;display:flex;flex-direction:column"><h1>${esc(c.nome)}</h1>
<div class="tipo">${esc(c.tipoNome)} · ${esc(c.bairro)}, ${esc(c.cidade)}/${esc(c.uf)}</div>
${c.ambiente.length ? `<div class="chips-simples" style="margin-top:10px">${c.ambiente.map((a) => `<span class="chip">${esc(a)}</span>`).join('')}</div>` : ''}
<ul class="contatos">${contatos}</ul>${selo}</div></div>
<div class="ficha-acoes">
<div class="proxbox js-proxima-box" data-horarios="${esc(c.tokens)}">${ICON.clock}<div><div class="pb-label">Horários</div><div class="pb-time">a confirmar</div></div></div>
<a class="btn" href="${mapaUrl}" target="_blank" rel="noopener">Como chegar</a>
<button type="button" class="save btn save-big" data-id="${esc(c.id)}" data-nome="${esc(c.nome)}" aria-pressed="false">${ICON.heart}<span class="save-txt">Salvar na minha lista</span></button>
<a class="btn zap" href="https://wa.me/?text=${encodeURIComponent(`${c.nome} — horários e valores: ${urlAbs}`)}" target="_blank" rel="noopener">Compartilhar no WhatsApp</a>
</div></section>
<div class="duas-col"><div class="col-main" style="gap:20px">
${galeria}
<section class="secao"><div class="secao-cab"><h2>Horários de funcionamento</h2>${seloConfirmacao(c, true)}</div>${func.length ? `<table class="horarios"><tbody>${func.map((l) => linhaHtml(l)).join('')}</tbody></table>` : '<p style="color:#5E5B5C">A casa ainda não informou os horários de funcionamento.</p>'}</section>
${festasHtml}
${valoresHtml}
${regrasHtml}
${atend.length ? `<section class="secao"><h2>Atendimento e reservas</h2><table class="horarios"><tbody>${atend.join('')}</tbody></table></section>` : ''}
<section class="secao sobre-html">${sobreEhHtml && /<h2/i.test(sobreHtml) ? '' : '<h2>Sobre a casa</h2>'}${sobre}</section>
<section class="secao" id="mapa"><h2>Como chegar</h2><p>${esc(c.endereco || `${c.bairro}, ${c.cidade} - ${c.uf}`)}</p><div class="mapa-links"><a class="btn" href="${mapaUrl}" target="_blank" rel="noopener">Abrir no Google Maps</a><a class="btn sec" href="${wazeUrl}" target="_blank" rel="noopener">Rota no Waze</a></div></section>
<section class="nota"><div><strong>Algo desatualizado?</strong> Horários, valores e regras podem mudar. Confirme com a casa e nos ajude a manter tudo correto.</div><a class="btn" href="${esc(wa(`Quero corrigir informações de ${c.nome} (${c.bairro}) no Guia de Swing: ${urlAbs}`))}" target="_blank" rel="noopener">Informar correção</a></section>
</div>
<aside class="col-side" aria-label="Publicidade e outros lugares">${festasDaCasa(c)}${banner('lateral1')}
${maisPerto.length ? `<div class="perto"><h2>Outros lugares${perto.length ? ' perto' : ''}</h2>${maisPerto.map((p) => `<a href="${CTX.u(`local/${p.slug}/`)}"><b>${esc(p.nome)}</b><span>${esc(p.tipoNome)} · ${esc(p.bairro)}</span></a>`).join('')}</div>` : ''}
${banner('lateral2')}
</aside></div>
${bannersRodape()}
</div>`;

    const descPadrao = `Conheça ${c.nome} (${c.tipoNome}) em ${c.bairro}, ${c.cidade}/${c.uf}: endereço completo, horários de funcionamento, valores, dias de festa e regras de entrada.`;
  const jsonld = c.exemplo ? null : {
    '@context': 'https://schema.org', '@type': 'LocalBusiness', name: c.nome, url: urlAbs,
    description: c.descricao_seo || paragrafos[0] || descPadrao,
    address: { '@type': 'PostalAddress', streetAddress: c.endereco || undefined, addressLocality: c.cidade, addressRegion: c.uf, addressCountry: 'BR' },
    telephone: c.telefone || undefined
  };
  emitir(`local/${c.slug}/index.html`, layout({
    title: `${c.nome} — ${c.tipoNome} em ${c.bairro}, ${c.cidade}`,
    desc: c.descricao_seo || descPadrao, keywords: c.palavras_chave,
    canonical: `/local/${c.slug}/`, body, uf: c.uf, jsonld, noindex: c.exemplo, visita: c.exemplo ? '' : c.slug, festas: FESTAS.festas.some((f) => f.local.id === c.id)
  }), `/local/${c.slug}/`, !c.exemplo);
}

/* =====================================================================
   Festas: bloco "Próximas festas" + calendário (página do estado e das regiões),
   página "Todas as festas" (/sp/festas/), página de cada festa e bloco na página da casa.
   Datas que terminam somem na hora pelo navegador (assets/festas.js) e saem do HTML
   na próxima geração do site (todo dia às 6h).
   ===================================================================== */
const ICON_CAL = (n = 18, cor = '#F0030C') => `<svg viewBox="0 0 24 24" width="${n}" height="${n}" fill="none" stroke="${cor}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>`;
const SEM_F = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const SEM_L = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const MES_F = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MES_L = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const dsF = (iso) => new Date(iso + 'T12:00:00Z').getUTCDay();
const dataLonga = (iso) => { const [a, m, d] = iso.split('-').map(Number); return `${SEM_L[dsF(iso)]}, ${d} de ${MES_L[m - 1]} de ${a}`; };
const urlFesta = (f) => `${f.uf.toLowerCase()}/festas/${f.id}/`;
const ondeFesta = (f) => [f.local.bairro, f.regiaoNome || f.local.cidade].filter(Boolean).join(' · ');
const ICON_REL = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
const ICON_PIN = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';

function dinheiroF(n) {
  const num = Number(String(n).replace(',', '.'));
  return Number.isFinite(num) ? 'R$ ' + num.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : `R$ ${n}`;
}
/* "$150 Cons. $50" → { forte: "R$ 150", extra: "R$ 50 de consumação" } */
function valorFesta(txt) {
  const v = interpretarValor(txt) || {};
  if (v.vip) return { forte: 'VIP', extra: 'entrada grátis' };
  if (v.texto) return { forte: v.texto.replace(/(^|[^R])\$\s*(\d)/g, '$1R$ $2'), extra: '' };
  return { forte: dinheiroF(v.preco), extra: v.consumivel ? 'consumível' : v.consumacao ? `${dinheiroF(v.consumacao)} de consumação` : '' };
}
/* Banner sensível (nudez): sai desfocado, com "toque para ver" (assets/festas.js tira o desfoque) */
const SENS_AVISO = '<span class="sens-aviso" role="button" tabindex="0" aria-label="Mostrar banner (conteúdo +18)"><b>+18</b><span>Toque para ver</span></span>';
const imgFesta = (f, cls = '') => f.banner
  ? `<img${cls}${f.sensivel ? ' class="sens"' : ''} src="${esc(fotoSrc(f.banner))}" alt="${esc(f.bannerAlt)}" loading="lazy">${f.sensivel ? SENS_AVISO : ''}`
  : `<span class="festa-sem"${cls}>${f.local.logo ? `<img src="${esc(fotoSrc(f.local.logo))}" alt="" loading="lazy">` : `<b>${esc(f.nome)}</b>`}</span>`;
const seloData = (iso, ate = '') => { const [, m, d] = iso.split('-').map(Number), [, m2, d2] = (ate || iso).split('-').map(Number);
  return `<span class="festa-data"><small>${SEM_F[dsF(iso)]}${ate ? `–${SEM_F[dsF(ate)]}` : ''}</small><b>${d}${ate ? `–${d2}` : ''}</b><span>${MES_F[m - 1]}${m2 !== m ? `/${MES_F[m2 - 1]}` : ''}</span></span>`; };

/* Um cartão por data da festa (o navegador escolhe quais mostrar) */
function cardFesta(f, d, todas = false) {
  const v = f.valores[0];
  // todas = true: leva as próximas datas da festa (o navegador usa no calendário e troca a data quando uma passa)
  const datas = todas ? ` data-datas="${esc(JSON.stringify(f.datas.map((x) => [x.data, x.ini, x.fimMs, faixaFesta(x), x.dataFim || ''])))}"` : '';
  const forte = v ? valorFesta(v.txt).forte : '';
  const preco = v ? `<span${forte.length > 9 ? ' class="longo"' : ''}>${esc(v.rot)} <strong>${esc(forte)}</strong></span>` : '<span>Consulte valores</span>';
  return `<a class="festa" href="${CTX.u(urlFesta(f))}" data-festa="${esc(f.id)}" data-dia="${d.data}" data-ini="${d.ini}" data-fim="${d.fimMs}"${d.dataFim ? ` data-dia-fim="${d.dataFim}"` : ''} data-reg="${esc(f.regiaoSlug)}"${f.destaque ? ' data-dest="1"' : ''}${datas}>
<span class="festa-img">${imgFesta(f)}${seloData(d.data, d.dataFim)}</span>
<span class="festa-corpo"><span class="festa-nome">${esc(f.nome)}</span>
<span class="festa-casa">${f.local.logo ? `<img src="${esc(fotoSrc(f.local.logo))}" alt="" loading="lazy">` : ''}${esc(f.local.nome)}</span>
<span class="festa-info"><span>${ICON_REL}<span class="js-hora">${esc(faixaFesta(d))}</span></span>${ondeFesta(f) ? `<span>${ICON_PIN}${esc(ondeFesta(f))}</span>` : ''}</span>
<span class="festa-pe">${preco}<span class="ver">Ver festa ›</span></span></span></a>`;
}
const cardsFestas = (lista) => lista.map((f) => cardFesta(f, f.proxima, true)).join('');
/* Cartão "Divulgue sua festa" (aparece quando há poucas festas e no fim do carrossel) */
const cardDivulgue = () => `<a class="festa festa-cta" href="${esc(wa('Olá! Quero divulgar uma festa no Guia de Swing.'))}" target="_blank" rel="noopener" data-umami-event="festa-divulgue">
<span class="festa-img"><span class="festa-cta-in">${ICON_CAL(44, '#fff')}<b>Sua casa tem festa?</b><span>Divulgue aqui de graça</span></span></span>
<span class="festa-corpo"><span class="festa-nome">Divulgue sua festa</span><span class="festa-info">Envie a arte, a data e os valores pelo WhatsApp. A festa entra na agenda e no calendário.</span><span class="festa-pe"><span></span><span class="ver">Falar no WhatsApp ›</span></span></span></a>`;

/* Bloco da página do estado/região: próximas festas à esquerda, calendário à direita */
function blocoFestas(uf, regSel) {
  const lista = festasDe(uf).filter((f) => !regSel || f.regiaoSlug === regSel);
  if (!lista.length) return '';
  const todas = CTX.u(`${uf.toLowerCase()}/festas/`);
  return `<section class="fx-home" data-fx="home" aria-label="Festas">
<div class="fx-home-main"><div class="fx-home-tit"><h2 class="sec">Próximas festas</h2><span class="js-fx-n"></span></div><div class="fx-faixa" aria-label="Escolha o dia"></div>
<div class="fx-home-wrap"><button type="button" class="fx-seta" data-dir="p" aria-label="Festas anteriores" hidden>‹</button><div class="fx-home-track">${cardsFestas(lista)}${cardDivulgue()}</div><button type="button" class="fx-seta" data-dir="n" aria-label="Próximas festas" hidden>›</button></div></div>
<aside class="fx-home-side"><div class="fx-agenda"><div class="fx-agenda-cab">${ICON_CAL(30)}<div><b>Agenda de festas</b><small>Escolha um dia ou veja todas</small></div></div>
<div class="cal" aria-label="Calendário de festas"></div>
<a class="fx-todas" href="${todas}">Veja todas as festas <span aria-hidden="true">→</span></a></div></aside>
</section>`;
}

/* Página da casa: próximas festas dela */
function festasDaCasa(c) {
  const lista = FESTAS.festas.filter((f) => f.local.id === c.id);
  if (!lista.length) return '';
  return `<div class="perto fx-mini"><h2>Próximas festas</h2>${lista.map((f) => { const d = f.proxima, [, m, dd] = d.data.split('-').map(Number);
    return `<a href="${CTX.u(urlFesta(f))}" data-fim="${f.datas.at(-1).fimMs}"><span class="fx-mini-img">${imgFesta(f)}</span><span class="fx-mini-txt"><b>${esc(f.nome)}</b><span>${d.dataFim ? '' : `${SEM_L[dsF(d.data)]}, ${dd}/${pad2(m)} · `}${esc(faixaFesta(d))}</span></span></a>`; }).join('')}
<a class="fx-mini-todas" href="${CTX.u(`${c.uf.toLowerCase()}/festas/`)}">Ver todas as festas ›</a></div>`;
}
const pad2 = (n) => String(n).padStart(2, '0');

function paginasFestas() {
  for (const uf of ufsComFestas) {
    const e = estados[uf], base = uf.toLowerCase(), lista = festasDe(uf);
    // Página "Todas as festas"
    CTX = mkctx(2); PAG = { kind: 'festas', uf };
    const regs = e.regioes.filter((r) => lista.some((f) => f.regiaoSlug === r.slug));
    const body = `
<div class="conteudo fx-pagina" data-fx="agenda">
<nav class="migalha" aria-label="Você está em">${migalhaBase()}<a href="${CTX.u(base + '/')}">${esc(e.nome)}</a><span aria-hidden="true">›</span><span>Festas</span></nav>
<div class="fx-topo"><div><p class="kicker">Agenda de festas liberais</p><h1 class="titulo">Próximas festas ${emEstado(uf)}</h1>
<p class="sub">Festas temáticas das casas de swing e baladas liberais, dia a dia. Escolha uma data no calendário ou veja todas.</p></div>
<div class="fx-atalhos"><button type="button" data-a="hoje" aria-pressed="false">Hoje</button><button type="button" data-a="fds" aria-pressed="false">Este fim de semana</button><button type="button" data-a="todas" aria-pressed="true">Todas</button></div></div>
<div class="fx-grade"><aside class="fx-lado"><div class="fx-faixa" aria-label="Escolha o dia"></div><div class="cal" aria-label="Calendário de festas"></div>
${regs.length > 1 ? `<div class="fx-filtro"><b>Região</b><div class="fx-regs"><button type="button" class="fx-chip sel" data-reg="">Todas</button>${regs.map((r) => `<button type="button" class="fx-chip" data-reg="${r.slug}">${esc(r.nome)}</button>`).join('')}</div></div>` : ''}
<p class="fx-aviso">Festas que já aconteceram saem da agenda sozinhas. Confirme valores e horários com a casa antes de ir.</p></aside>
<div class="fx-lista"><p class="fx-res js-fx-n" aria-live="polite"></p><div class="fx-cards">${cardsFestas(lista)}${cardDivulgue()}</div><p class="fx-vazio" hidden>Nenhuma festa cadastrada nesse dia. <button type="button" class="fx-ver-todas">Ver todas as próximas festas</button></p><button type="button" class="btn sec fx-mais" hidden>Mostrar mais festas</button></div></div>
${bannersRodape()}
</div>`;
    const url = `/${base}/festas/`;
    emitir(`${base}/festas/index.html`, layout({
      title: `Festas liberais ${emEstado(uf)}: agenda das casas de swing`,
      desc: `Agenda de festas das casas de swing e baladas liberais ${emEstado(uf)}: datas, horários, valores e temas das próximas festas.`,
      canonical: url, body, uf, festas: true,
      jsonld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: `Festas ${emEstado(uf)}`, url: cfg.siteUrl + url }
    }), url, true);
    for (const f of lista) paginaFesta(f, lista);
  }
}

function paginaFesta(f, doEstado) {
  CTX = mkctx(3); PAG = { kind: 'festas', uf: f.uf };
  const e = estados[f.uf], base = f.uf.toLowerCase();
  const urlRel = `/${urlFesta(f)}`, urlAbs = cfg.siteUrl + urlRel;
  const d0 = f.proxima;
  const msg = (d) => `Olá! Vim pelo site Guia de Swing e gostaria de saber mais sobre a festa ${f.nome} de ${d.dataFim ? `${d.data.slice(8)}/${d.data.slice(5, 7)} a ${d.dataFim.slice(8)}/${d.dataFim.slice(5, 7)}` : `${SEM_L[dsF(d.data)]}, ${d.data.slice(8)}/${d.data.slice(5, 7)}`}.`;
  const quando = (d) => dataLonga(d.data) + (d.dataFim ? ` a ${dataLonga(d.dataFim)}` : '');
  const ficha = [
    ...f.valores.map((v) => { const x = valorFesta(v.txt); return `<div><span class="k">${esc(v.rot)}</span><span class="v"><strong>${esc(x.forte)}</strong>${x.extra ? ` · ${esc(x.extra)}` : ''}</span></div>`; }),
    f.tematica ? `<div><span class="k">Temática</span><span class="v">${esc(f.tematica)}</span></div>` : '',
    `<div><span class="k">Onde</span><span class="v">${esc([f.local.nome, f.local.endereco || [f.local.bairro, f.local.cidade].filter(Boolean).join(', ')].filter(Boolean).join(' · '))}</span></div>`
  ].join('');
  const datas = f.datas.map((d) => `<li data-dia="${d.data}" data-ini="${d.ini}" data-fim="${d.fimMs}" data-quando="${esc(quando(d))}" data-hora="${esc(faixaFesta(d))}" data-msg="${esc(msg(d))}">${seloData(d.data, d.dataFim)}</li>`).join('');
  const zapUrl = f.whatsapp ? `https://wa.me/${f.whatsapp}?text=${encodeURIComponent(msg(d0))}` : '';
  const consulta = f.local.endereco ? `${f.local.endereco}, ${f.local.cidade} - ${f.uf}` : `${f.local.nome}, ${f.local.bairro}, ${f.local.cidade} - ${f.uf}`;
  const casaBox = f.local.slug
    ? `<div class="pf-casa">${f.local.logo ? `<img src="${esc(fotoSrc(f.local.logo))}" alt="" loading="lazy">` : ''}<div><b>${esc(f.local.nome)}</b><span>${esc([f.local.tipoNome, f.local.bairro, f.regiaoNome].filter(Boolean).join(' · '))}</span></div><a href="${CTX.u(`local/${f.local.slug}/`)}">Ver página da casa ›</a></div>`
    : `<div class="pf-casa"><div><b>${esc(f.local.nome)}</b><span>${esc([f.local.bairro, f.local.cidade].filter(Boolean).join(' · '))}</span></div><a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(consulta)}" target="_blank" rel="noopener">Ver no mapa ›</a></div>`;
  const outras = doEstado.filter((x) => x.id !== f.id).slice(0, 4);
  const body = `
<div class="conteudo" data-fx="festa" data-nome="${esc(f.nome)}" data-local="${esc(consulta)}" data-url="${esc(urlAbs)}">
<nav class="migalha" aria-label="Você está em">${migalhaBase()}<a href="${CTX.u(base + '/')}">${esc(e.nome)}</a><span aria-hidden="true">›</span><a href="${CTX.u(base + '/festas/')}">Festas</a><span aria-hidden="true">›</span><span>${esc(f.nome)}</span></nav>
<div class="pf${f.bannerMed && f.bannerMed.w > f.bannerMed.h * 1.15 ? ' larga' : ''}"><div class="pf-flyer">${f.banner ? `<img${f.sensivel ? ' class="sens"' : ''} src="${esc(fotoSrc(f.banner))}" alt="${esc(f.bannerAlt)}"${f.bannerMed ? ` width="${f.bannerMed.w}" height="${f.bannerMed.h}"` : ''}>${f.sensivel ? SENS_AVISO : ''}` : imgFesta(f)}</div>
<div class="pf-info"><div><p class="kicker">Festa · ${esc(f.local.nome)}</p><h1 class="titulo">${esc(f.nome)}</h1></div>
<p class="pf-acabou" hidden><strong>Esta festa já aconteceu.</strong> <a href="${CTX.u(base + '/festas/')}">Veja as próximas festas ›</a></p>
<div class="pf-quando">${seloData(d0.data, d0.dataFim)}<p><strong class="js-quando">${esc(cap1(quando(d0)))}</strong><span class="js-hora">${esc(cap1(faixaFesta(d0)))}</span></p></div>
${f.datas.length > 1 ? `<div class="pf-datas"><b>Próximas datas</b><ul>${datas}</ul></div>` : `<ul hidden>${datas}</ul>`}
<div class="pf-ficha">${ficha}</div>
<div class="pf-btns">${zapUrl ? `<a class="btn-wa js-zap" href="${esc(zapUrl)}" data-zap="${esc(f.whatsapp)}" target="_blank" rel="noopener" data-umami-event="festa-whatsapp">${ICON.zap}Reservar pelo WhatsApp</a>` : ''}${f.ingresso ? `<a class="btn-wa ingresso" href="${esc(f.ingresso)}" target="_blank" rel="noopener" data-umami-event="festa-ingresso">Comprar ingresso</a>` : ''}<button type="button" class="btn-out js-ics">${ICON_CAL(18, 'currentColor')}Salvar na agenda</button><a class="btn-out" href="https://wa.me/?text=${encodeURIComponent(`${f.nome} — ${urlAbs}`)}" target="_blank" rel="noopener">Compartilhar</a></div>
</div></div>
<div class="pf-baixo">${casaBox}
${f.sobre ? `<div class="pf-txt sobre-html">${/<h2/i.test(f.sobre) ? '' : '<h2>Sobre a festa</h2>'}${f.sobre}</div>` : ''}
<p class="pf-nota">Informações enviadas pela casa ou organizador. Valores e horários podem mudar: confirme antes de ir.</p></div>
${outras.length ? `<section class="fx-outras"><div class="sec-tit"><h2 class="sec">Outras festas ${emEstado(f.uf)}</h2><a class="link" href="${CTX.u(base + '/festas/')}">Ver todas ›</a></div><div class="fx-cards">${outras.map((x) => cardFesta(x, x.proxima)).join('')}</div></section>` : ''}
${bannersRodape()}
</div>`;
  const local = { '@type': 'Place', name: f.local.nome, address: { '@type': 'PostalAddress', streetAddress: f.local.endereco || undefined, addressLocality: f.local.cidade || undefined, addressRegion: f.uf, addressCountry: 'BR' } };
  const iso = (ms) => new Date(ms - 3 * 3600000).toISOString().slice(0, 19) + '-03:00';
  const jsonld = { '@context': 'https://schema.org', '@type': 'Event', name: f.nome, url: urlAbs, startDate: iso(d0.ini), endDate: iso(d0.fimMs),
    eventStatus: 'https://schema.org/EventScheduled', eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode', location: local,
    image: f.banner && !f.sensivel ? [cfg.siteUrl + '/' + f.banner] : undefined, description: f.tematica || `Festa em ${f.local.nome}`,     typicalAgeRange: '18-',
    organizer: { '@type': 'Organization', name: f.local.nome, url: f.local.slug ? `${cfg.siteUrl}/local/${f.local.slug}/` : cfg.siteUrl },
    performer: { '@type': 'PerformingGroup', name: f.tematica || f.local.nome },
    offers: { '@type': 'Offer', url: f.ingresso || urlAbs, priceCurrency: 'BRL', validFrom: iso(Date.now()) }
  };
  emitir(`${urlFesta(f)}index.html`, layout({
    title: `${f.nome} — ${f.local.nome}, ${d0.data.slice(8)}/${d0.data.slice(5, 7)}`,
    desc: `${f.nome} em ${f.local.nome} (${ondeFesta(f) || e.nome}): ${quando(d0)}, ${faixaFesta(d0)}. Valores, temática e como reservar.`,
    canonical: urlRel, body, uf: f.uf, festas: true, jsonld, ogImage: (!f.sensivel && f.banner) || undefined
  }), urlRel, true);
}
const cap1 = (t) => t.charAt(0).toUpperCase() + t.slice(1);

/* ---------- Páginas de texto ---------- */
function paginaTexto(rel, titulo, desc, conteudo, canonical) {
  CTX = mkctx(1); PAG = { kind: 'site' };
  const body = `<div class="conteudo"><nav class="migalha" aria-label="Você está em">${migalhaBase()}<span>${esc(titulo)}</span></nav><article class="texto"><h1 class="titulo">${esc(titulo)}</h1>${conteudo()}</article>${bannersRodape()}</div>`;
  emitir(rel, layout({ title: titulo, desc, canonical, body }), canonical, true);
}

/* ---------- Blog ---------- */
const BLOG_POR_PAGINA = 9;
function cardPost(p) {
  const url = CTX.u(`blog/${p.slug}/`);
  const img = p.capa ? `<img src="${esc(CTX.a(p.capa))}" alt="" width="1200" height="630" loading="lazy">` : `<span class="post-sem" aria-hidden="true">${svgPin(46)}</span>`;
  return `<article class="post-card"><a class="post-img" href="${url}" tabindex="-1" aria-hidden="true">${img}</a><div class="post-info"><a class="post-cat" href="${CTX.u(`blog/categoria/${p.catSlug}/`)}">${esc(p.categoria)}</a><h3><a href="${url}">${esc(p.titulo)}</a></h3><p>${esc(p.resumo)}</p><small>${dataBR(p.data)} · ${p.minutos} min de leitura</small></div></article>`;
}
const catsBarra = (atual = '') => `<nav class="post-cats" aria-label="Categorias do blog"><a class="chip${atual ? '' : ' on'}" href="${CTX.u('blog/')}">Todos</a>${BLOG.categorias.map((c) => `<a class="chip${c.slug === atual ? ' on' : ''}" href="${CTX.u(`blog/categoria/${c.slug}/`)}">${esc(c.nome)} <small>${c.n}</small></a>`).join('')}</nav>`;
const blogMigalha = (...extra) => `<nav class="migalha" aria-label="Você está em">${migalhaBase()}${extra.join('<span aria-hidden="true">›</span>')}</nav>`;
const listaJsonld = (itens, nome, url) => ({ '@context': 'https://schema.org', '@type': 'CollectionPage', name: nome, url: cfg.siteUrl + url, isPartOf: { '@type': 'WebSite', name: cfg.nome, url: cfg.siteUrl + '/' } });

function paginasBlog() {
  const posts = BLOG.posts;
  if (!posts.length) return;
  const total = Math.ceil(posts.length / BLOG_POR_PAGINA);
  for (let n = 1; n <= total; n++) {
    CTX = mkctx(n === 1 ? 1 : 3); PAG = { kind: 'site' };
    const rel = n === 1 ? 'blog/' : `blog/pagina/${n}/`;
    const url = '/' + rel;
    const pag = total > 1 ? `<nav class="paginacao" aria-label="Páginas do blog">${n > 1 ? `<a class="btn" rel="prev" href="${CTX.u(n === 2 ? 'blog/' : `blog/pagina/${n - 1}/`)}">← Mais recentes</a>` : ''}<span>Página ${n} de ${total}</span>${n < total ? `<a class="btn" rel="next" href="${CTX.u(`blog/pagina/${n + 1}/`)}">Mais antigos →</a>` : ''}</nav>` : '';
    const body = `<div class="conteudo">${blogMigalha(n === 1 ? 'Blog' : `<a href="${CTX.u('blog/')}">Blog</a><span aria-hidden="true">›</span>Página ${n}`)}
<header class="blog-topo"><h1 class="titulo">Blog do ${esc(cfg.nome)}: guias e dicas sobre swing e meio liberal</h1><p>Etiqueta, segurança, primeira vez, relacionamento e novidades das casas. Conteúdo para adultos, escrito com respeito e consentimento no centro.</p></header>
${catsBarra()}<div class="post-grid${n === 1 ? ' com-destaque' : ''}">${posts.slice((n - 1) * BLOG_POR_PAGINA, n * BLOG_POR_PAGINA).map(cardPost).join('')}</div>${pag}${bannersRodape()}</div>`;
    emitir(`${rel}index.html`, layout({
      title: n === 1 ? 'Blog: guias e dicas sobre swing e meio liberal' : `Blog — página ${n}`,
      desc: 'Guias, dicas de etiqueta e segurança e respostas para quem está começando no meio liberal. Leia o blog do Guia de Swing.',
      canonical: url, body, headExtra: `<link rel="alternate" type="application/rss+xml" title="${esc(cfg.nome)}" href="${esc(cfg.siteUrl)}/blog/feed.xml">`,
      jsonld: listaJsonld(posts, `Blog do ${cfg.nome}`, url)
    }), url, true);
  }
  for (const c of BLOG.categorias) {
    CTX = mkctx(3); PAG = { kind: 'site' };
    const url = `/blog/categoria/${c.slug}/`;
    const lista = posts.filter((p) => p.catSlug === c.slug);
    const body = `<div class="conteudo">${blogMigalha(`<a href="${CTX.u('blog/')}">Blog</a>`, esc(c.nome))}
<header class="blog-topo"><h1 class="titulo">${esc(c.nome)}: artigos do blog</h1><p>${plural(lista.length, 'artigo', 'artigos')} sobre ${esc(c.nome.toLowerCase())} no ${esc(cfg.nome)}.</p></header>
${catsBarra(c.slug)}<div class="post-grid">${lista.map(cardPost).join('')}</div>${bannersRodape()}</div>`;
    emitir(`blog/categoria/${c.slug}/index.html`, layout({
      title: `${c.nome}: artigos do blog`, desc: `Leia os artigos sobre ${c.nome.toLowerCase()} no blog do ${cfg.nome}: guias práticos para o meio liberal.`,
      canonical: url, body, jsonld: listaJsonld(lista, c.nome, url)
    }), url, true);
  }
  for (const p of posts) paginaPost(p);
}

function paginaPost(p) {
  CTX = mkctx(2); PAG = { kind: 'site' };
  const url = `/blog/${p.slug}/`;
  const capaAbs = p.capa ? p.capa : '';
  const relacionados = [...posts_outros(p)].slice(0, 3);
  const casas = p.casas.map((id) => locais.find((c) => c.id === id)).filter(Boolean);
  p.casas.filter((id) => !locais.some((c) => c.id === id)).forEach((id) => warn(`Blog "${p.titulo}": a casa "${id}" não existe.`));
  const toc = p.toc.length >= 3 ? `<nav class="toc" aria-label="Neste artigo"><b>Neste artigo</b><ol>${p.toc.map((t) => `<li><a href="#${t.id}">${esc(t.txt)}</a></li>`).join('')}</ol></nav>` : '';
  const faq = p.faq.length ? `<section class="faq"><h2>Perguntas frequentes</h2>${p.faq.map((q) => `<details><summary>${esc(q.p)}</summary><p>${esc(q.r)}</p></details>`).join('')}</section>` : '';
  const regioesAtivas = [...ativosUF].map((uf) => `<a class="chip" href="${CTX.u(uf.toLowerCase() + '/')}">${esc(estados[uf].nome)}</a>`).join(' ');
  const body = `<div class="conteudo">${blogMigalha(`<a href="${CTX.u('blog/')}">Blog</a>`, `<a href="${CTX.u(`blog/categoria/${p.catSlug}/`)}">${esc(p.categoria)}</a>`, esc(p.titulo))}
<article class="post">
<header><a class="post-cat" href="${CTX.u(`blog/categoria/${p.catSlug}/`)}">${esc(p.categoria)}</a><h1 class="titulo">${esc(p.titulo)}</h1>
<p class="post-meta">Por ${esc(p.autor)} · <time datetime="${p.data}">${dataBR(p.data)}</time>${p.atualizado !== p.data ? ` · atualizado em <time datetime="${p.atualizado}">${dataBR(p.atualizado)}</time>` : ''} · ${p.minutos} min de leitura</p></header>
${capaAbs ? `<img class="post-capa" src="${esc(CTX.a(capaAbs))}" alt="${esc(p.capaAlt)}" width="1200" height="630" fetchpriority="high">` : ''}
${toc}
<div class="sobre-html post-corpo">${p.html.replace(/href="\/(?!\/)/g, `href="${cfg.basePath || ''}/`)}</div>
${faq}
</article>
${casas.length ? `<section class="bloco"><h2>Casas citadas neste artigo</h2><div class="cards">${casas.map(cardHtml).join('')}</div></section>` : ''}
<section class="bloco"><h2>Encontre casas e baladas perto de você</h2><p>Veja horários, valores e regras de entrada das casas do meio liberal por região.</p><p>${regioesAtivas}</p></section>
${relacionados.length ? `<section class="bloco"><h2>Continue lendo</h2><div class="post-grid">${relacionados.map(cardPost).join('')}</div></section>` : ''}
${bannersRodape()}</div>`;
  const autor = { '@type': 'Organization', name: p.autor };
  const jsonld = [{
    '@context': 'https://schema.org', '@type': 'BlogPosting', headline: p.titulo, description: p.desc, inLanguage: 'pt-BR',
    ...(p.capa ? { image: [cfg.siteUrl + '/' + p.capa] } : {}), datePublished: p.data, dateModified: p.atualizado, wordCount: p.palavras,
    articleSection: p.categoria, ...(p.tags.length ? { keywords: p.tags.join(', ') } : {}), author: autor,
    publisher: { '@type': 'Organization', name: cfg.nome, logo: { '@type': 'ImageObject', url: cfg.siteUrl + '/assets/logo.png' } },
    mainEntityOfPage: { '@type': 'WebPage', '@id': cfg.siteUrl + url }
  }, {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Início', item: cfg.siteUrl + '/' },
      { '@type': 'ListItem', position: 2, name: 'Blog', item: cfg.siteUrl + '/blog/' },
      { '@type': 'ListItem', position: 3, name: p.categoria, item: cfg.siteUrl + `/blog/categoria/${p.catSlug}/` },
      { '@type': 'ListItem', position: 4, name: p.titulo }]
  }, ...(p.faq.length ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: p.faq.map((q) => ({ '@type': 'Question', name: q.p, acceptedAnswer: { '@type': 'Answer', text: q.r } })) }] : [])];
  emitir(`blog/${p.slug}/index.html`, layout({
    title: p.titulo, desc: p.desc, canonical: url, body, jsonld, ogType: 'article', ogImage: p.capa || '', keywords: [p.palavraChave, ...p.tags].filter(Boolean).join(', '),
    headExtra: `<meta property="article:published_time" content="${p.data}">\n<meta property="article:modified_time" content="${p.atualizado}">\n<meta property="article:section" content="${esc(p.categoria)}">`
  }), url, true, p.atualizado);
}
function* posts_outros(p) {
  const outros = BLOG.posts.filter((x) => x.slug !== p.slug);
  yield* outros.filter((x) => x.catSlug === p.catSlug);
  yield* outros.filter((x) => x.catSlug !== p.catSlug);
}

function paginasTexto() {
        const mockupClassificados = () => `
<figure class="mk-cls">
  <div class="mk-cls-fundo" role="img" aria-label="Comparativo entre o card padrão e o card em destaque dos classificados">
    <div class="mk-cls-topo"><span>Guia de Swing · Classificados</span><span>Exemplo na lista do estado</span></div>
    <div class="mk-cls-linha">
      <div class="mk-col">
        <article class="mk-card">
          <div class="mk-foto mk-foto-festa"><span class="mk-foto-tag">3 fotos</span><span class="mk-av">FE</span></div>
          <div class="mk-corpo">
            <div class="mk-bdg"><span>Festas &amp; Eventos</span><span>Organizador / Empresa</span></div>
            <h4>Festa Liberal Mascarada — Sábado 23h</h4>
            <p class="mk-loc">Moema • São Paulo - SP</p>
            <p class="mk-prev-txt">Open bar até 01h, pista eletrônica, dark room e camarotes exclusivos para casais e solteiros…</p>
            <span class="mk-bt">Ver anúncio</span>
          </div>
        </article>
        <div class="mk-rot"><b>Card Padrão · R$ 5,90</b>No ar por 30 dias na ordem cronológica da lista</div>
      </div>
      <div class="mk-col">
        <article class="mk-card mk-card-ouro">
          <div class="mk-foto mk-foto-festa-vip"><span class="mk-topo-pill">1º lugar nas buscas</span><span class="mk-foto-tag">5 fotos</span><span class="mk-av">FE</span></div>
          <div class="mk-corpo">
            <div class="mk-bdg"><span class="mk-dest">★ Destaque</span><span>Festas &amp; Eventos</span><span>Organizador / Empresa</span></div>
            <h4>Festa Liberal Mascarada — Sábado 23h</h4>
            <p class="mk-loc">Moema • São Paulo - SP</p>
            <p class="mk-prev-txt">Open bar até 01h, pista eletrônica, dark room e camarotes exclusivos para casais e solteiros…</p>
            <span class="mk-bt">Ver anúncio</span>
          </div>
        </article>
        <div class="mk-rot mk-rot-ouro"><b>Card em Destaque · R$ 14,90</b>Borda e selo dourados, fixo no topo por 15 dias</div>
      </div>
    </div>
  </div>
  <figcaption>Simulação real de exibição na lista. Ao clicar no card, o visitante abre a página exclusiva com até 5 fotos, descrição de 3.000 caracteres e botão direto para seu WhatsApp.</figcaption>
</figure>`;

  const mockupBanners = () => `
<figure class="mk-ban">
  <div class="mk-pag" role="img" aria-label="Simulação visual de uma página do Guia de Swing com banners reais posicionados no topo, carrossel destaque, laterais e rodapé">
    <div class="mk-nav"><span><strong>Guia de Swing</strong> · Casas &amp; Baladas</span><span>São Paulo / SP</span></div>
    <div class="mk-b mk-topo mk-sim-banner">
      <span class="mk-tag">Banner Topo · ${esc(banners.topo.tamanho)} px</span>
      <strong>SUA MARCA OU EVENTO EM DESTAQUE NO TOPO DA PÁGINA</strong>
      <small>Visibilidade imediata assim que o visitante abre o guia</small>
    </div>
    <div class="mk-meio">
      <div class="mk-principal">
        <div class="mk-car-linha">
          <div class="mk-b mk-car mk-sim-vip">
            <span class="mk-tag">Carrossel Destaque</span>
            <strong>Sua Casa / Festa</strong>
            <small>${esc(banners.rodape1.tamanho)} px</small>
          </div>
          <div class="mk-lista">
            <div class="mk-casa-sim"><b>Clube Liberal SP</b><span>Moema · Aberto hoje</span></div>
            <div class="mk-casa-sim"><b>Inner Club</b><span>Jardins · Lista VIP</span></div>
            <div class="mk-casa-sim"><b>Enigma Club</b><span>Itaim · Festa temática</span></div>
          </div>
        </div>
        <div class="mk-conteudo">
          <div class="mk-bloco-txt"><strong>Guia completo da cidade</strong><span>Endereços, horários, regras da casa, fotos e avaliações verificadas…</span></div>
          <div class="mk-bloco-txt"><strong>Agenda da semana</strong><span>Programação atualizada de festas liberais e eventos temáticos…</span></div>
        </div>
      </div>
      <div class="mk-laterais">
        <div class="mk-b mk-lat mk-sim-lat">
          <span class="mk-tag">Lateral 1</span>
          <strong>Arte Vertical</strong>
          <small>${esc(banners.lateral1.tamanho)} px</small>
        </div>
        <div class="mk-b mk-lat mk-sim-lat">
          <span class="mk-tag">Lateral 2</span>
          <strong>Arte Vertical</strong>
          <small>${esc(banners.lateral1.tamanho)} px</small>
        </div>
      </div>
    </div>
    <div class="mk-rodape">
      <div class="mk-b mk-rod mk-sim-rod"><span class="mk-tag">Rodapé 1</span><strong>${esc(banners.rodape1.tamanho)} px</strong><small>Todas as páginas</small></div>
      <div class="mk-b mk-rod mk-sim-rod"><span class="mk-tag">Rodapé 2</span><strong>${esc(banners.rodape1.tamanho)} px</strong><small>Todas as páginas</small></div>
      <div class="mk-b mk-rod mk-sim-rod"><span class="mk-tag">Rodapé 3</span><strong>${esc(banners.rodape1.tamanho)} px</strong><small>Todas as páginas</small></div>
    </div>
  </div>
  <ul class="mk-leg">
    <li><b>Topo</b> ${esc(banners.topo.tamanho)} px</li>
    <li><b>Lateral 1 e 2</b> ${esc(banners.lateral1.tamanho)} px</li>
    <li><b>Carrossel Destaque</b> ${esc(banners.rodape1.tamanho)} px</li>
    <li><b>Rodapé 1, 2 e 3</b> ${esc(banners.rodape1.tamanho)} px</li>
  </ul>
  <figcaption>Simulação de como os banners se integram ao layout real das páginas de estados, zonas e casas.</figcaption>
</figure>`;

  paginaTexto('anuncie/index.html', `Anuncie no ${cfg.nome}`, 'Espaços de publicidade e classificados comerciais para quem quer falar com o público liberal.', () => `
<p>O <strong>${esc(cfg.nome)}</strong> reúne milhares de pessoas que procuram casas de swing, baladas liberais, eventos e serviços na sua região. Escolha entre publicar um <strong>classificado imediato</strong> ou reservar <strong>banners exclusivos</strong> nas páginas do guia.</p>

<h2>1. Classificados Comerciais (Exclusivo na Seção de Classificados)</h2>
<p>Ideal para divulgar festas, eventos, massagens, ensaios, hotéis e produtos do meio liberal diretamente na área de classificados:</p>
<div class="anuncie-planos">
  <div class="anuncie-plano">
    <span class="anuncie-tag">Mais acessível</span>
    <h3>Classificado Padrão</h3>
    <p class="anuncie-preco">R$ 5,90 <small>/ 30 dias</small></p>
    <ul>
      <li>Exclusivo para a página de classificados</li>
      <li>Até 5 fotos revisadas e texto de até 3.000 caracteres</li>
      <li>Botão direto para seu WhatsApp, Telegram ou Instagram</li>
    </ul>
    <a class="btn" href="${CTX.u('classificados/anunciar/')}">Criar anúncio padrão →</a>
  </div>
  <div class="anuncie-plano plano-ouro">
    <span class="plano-selo">★ Máxima visibilidade</span>
    <h3>Classificado em Destaque</h3>
    <p class="anuncie-preco">R$ 14,90 <small>/ 15 dias</small></p>
    <ul>
      <li><strong>Aparece no topo</strong> das buscas e da página do seu estado nos classificados</li>
      <li>Card com borda e selo dourado de destaque</li>
      <li>Até 5 fotos, descrição completa e contato direto</li>
    </ul>
    <a class="btn-cta" href="${CTX.u('classificados/anunciar/')}">Criar anúncio em destaque →</a>
  </div>
</div>
${mockupClassificados()}

<h2>2. Banners Exclusivos nas Páginas do Guia (Sob Consulta)</h2>
<p>Diferente dos classificados, os banners aparecem fixos dentro do conteúdo principal do portal. Os valores são personalizados conforme o <strong>alcance</strong> (página de uma casa, zona, estado inteiro ou site todo) e o <strong>período</strong> (semanal para festas pontuais, quinzena ou pacote mensal):</p>
${mockupBanners()}

<table><thead><tr><th>Espaço</th><th>Onde aparece</th><th>Tamanho da arte</th></tr></thead><tbody>
<tr><td><strong>Topo</strong></td><td>Faixa larga no alto das páginas de região e de tipo (fixo ou carrossel).</td><td>${esc(banners.topo.tamanho)} px</td></tr>
<tr><td><strong>Lateral (2 espaços)</strong></td><td>Um abaixo do outro, ao lado da lista e da página de cada lugar.</td><td>${esc(banners.lateral1.tamanho)} px</td></tr>
<tr><td><strong>Rodapé (3 espaços)</strong></td><td>Lado a lado, antes do rodapé, em todas as páginas do site.</td><td>${esc(banners.rodape1.tamanho)} px</td></tr>
<tr><td><strong>Destaque</strong></td><td>Carrossel de até 10 baladas, festas e eventos no topo da lista do estado.</td><td>Imagem a combinar</td></tr>
</tbody></table>

<h2>Como contratar banners e regras</h2>
<ol><li>Escolha o espaço, a região desejada (casa específica, zona, estado ou site inteiro) e o período (semanal ou mensal).</li><li>Envie a imagem no tamanho indicado e o link de destino.</li><li>Publicamos e você acompanha os cliques durante o período combinado.</li></ol>
<p>O site é para maiores de 18 anos, mas <strong>não aceitamos imagens explícitas, nudez ou conteúdo que exponha pessoas sem autorização</strong>. Anúncios fora das regras são recusados.</p>
<p><strong>Como funciona o orçamento de banners:</strong> Clique no botão abaixo e informe qual espaço deseja, a região e o período para receber nossa tabela de lançamento.</p>
<p><a class="btn-cta" style="display:inline-block" href="${esc(wa('Olá! Gostaria de receber um orçamento para anunciar um banner nas páginas do Guia de Swing.'))}" target="_blank" rel="noopener">Solicitar orçamento de banner no WhatsApp</a></p>`, '/anuncie/');




  const destinoCadastro = cfg.formularioCadastro
    ? `<a class="btn" style="display:inline-block" href="${esc(cfg.formularioCadastro)}" target="_blank" rel="noopener">Preencher o formulário</a>`
    : `<a class="btn" style="display:inline-block" href="${esc(wa('Olá! Quero cadastrar a minha casa no Guia de Swing.'))}" target="_blank" rel="noopener">Cadastrar pelo WhatsApp</a>`;
  paginaTexto('cadastre-sua-casa/index.html', 'Cadastre sua casa', 'Cadastro gratuito de casas de swing, baladas liberais e clubes no Guia de Swing.', () => `
<p>O cadastro é gratuito. Quanto mais completas as informações, mais fácil é para as pessoas encontrarem a sua casa.</p>
<h2>O que vamos pedir</h2>
<ul><li>Nome, tipo de lugar (casa de swing, balada, clube...) e endereço completo</li><li>Dias e horários de funcionamento, e festas ou noites temáticas</li><li>Valores e regras de entrada (casais, solteiros, dress code, reservas)</li><li>WhatsApp, Instagram e site para contato</li><li>Fotos da fachada e do ambiente vazio, e um texto de apresentação (opcionais)</li></ul>
<h2>Importante</h2>
<ul><li>O pedido deve ser feito por quem é responsável pela casa. Ao cadastrar, você autoriza a divulgação das informações enviadas.</li><li><strong>Não publicamos fotos de pessoas</strong> nem imagens explícitas. Só fachada e ambiente.</li><li>Não divulgamos dados pessoais de frequentadores.</li></ul>
<h2>Como funciona</h2>
<ol><li>Você envia as informações.</li><li>Nossa equipe confere e publica a página da sua casa.</li><li>Para corrigir ou atualizar, basta nos avisar. Cada página mostra a data da última confirmação.</li></ol>
<p>${destinoCadastro}</p>`, '/cadastre-sua-casa/');

  paginaTexto('sobre/index.html', 'Sobre o projeto', `Conheça o ${cfg.nome}, um guia independente de casas de swing, baladas liberais e clubes do Brasil.`, () => `
<p>O <strong>${esc(cfg.nome)}</strong> é um guia independente que ajuda adultos a encontrar casas de swing, baladas liberais, clubes e outros ambientes do meio liberal, com horários, valores e regras de entrada em um só lugar.</p>
<h2>Nosso cuidado</h2>
<ul><li>Conteúdo <strong>exclusivo para maiores de 18 anos</strong>.</li><li>Sem imagens explícitas. Fotos dos classificados só aparecem depois de revisadas pela moderação.</li><li>As casas são listadas com a autorização dos responsáveis.</li><li>Cada página mostra a data da última confirmação das informações.</li></ul>
<h2>Antes de ir</h2>
<ul><li>Horários, valores e regras podem mudar em festas e datas especiais: confirme com a casa.</li><li>Leve documento com foto e respeite as regras do local.</li><li>Consentimento vem sempre em primeiro lugar. Um "não" é um "não".</li></ul>
<p>Encontrou algo errado? Use o botão "Informar correção" na página do lugar.</p>`, '/sobre/');

  paginaTexto('privacidade/index.html', 'Privacidade', `Como o ${cfg.nome} trata os seus dados.`, () => `
<p><em>Texto provisório, a ser revisado antes do lançamento oficial.</em></p>
<h2>O que coletamos</h2>
<p>Não pedimos cadastro nem login. A sua lista de lugares favoritos e a confirmação de que você é maior de 18 anos ficam salvas apenas no seu aparelho (armazenamento local do navegador) e não são enviadas para nós.</p>
<h2>Fontes e serviços externos</h2>
<p>As fontes de letra são carregadas dos servidores do Google. Ao abrir mapas ou rotas, você é levado ao Google Maps ou ao Waze, que têm suas próprias políticas de privacidade.</p>
<h2>Estatísticas de acesso</h2>
${cfg.estatisticas && cfg.estatisticas.umamiId
  ? '<p>Medimos visitas e cliques em anúncios com uma ferramenta de estatística que <strong>não usa cookies</strong> e não identifica você. Os dados servem para saber quais páginas e anúncios são mais acessados.</p>'
  : ''}
<p>Se passarmos a usar ferramentas de estatística ou publicidade com cookies, avisaremos aqui e pediremos o seu consentimento.</p>
${CLS.on ? '<h2>Classificados</h2><p>Quem publica um anúncio nos Classificados envia título, descrição, cidade, um contato (Telegram, WhatsApp, Instagram ou e-mail), um email e, se quiser, uma foto. Esses dados ficam guardados em um banco de dados seguro (Supabase). O contato só aparece quando alguém clica em "Ver contato". O email <strong>nunca aparece no anúncio</strong>: ele serve só para confirmar o anúncio e avisar o resultado da moderação, e os emails são enviados pelo serviço Resend. A foto é reduzida no seu aparelho (o que remove dados como a localização) e só fica visível depois de aprovada pela moderação. O anúncio expira em 30 dias, e você pode removê-lo antes pelo link enviado por email. Para evitar abusos, guardamos uma versão codificada (hash) do endereço de internet de quem envia.</p>' : ''}
<h2>Dados de quem cadastra uma casa</h2>
<p>Usamos as informações enviadas apenas para publicar a página da casa. Você pode pedir a correção ou a remoção a qualquer momento.</p>
<h2>Contato</h2>
<p>Dúvidas ou pedidos sobre dados: <a href="mailto:${esc(cfg.email)}">${esc(cfg.email)}</a>.</p>`, '/privacidade/');

  CTX = mkctx(1);
  emitir('minha-lista/index.html', layout({
    title: 'Minha lista', desc: 'Os lugares que você salvou neste aparelho.', noindex: true,
    body: `<div class="conteudo"><nav class="migalha" aria-label="Você está em">${migalhaBase()}<span>Minha lista</span></nav><h1 class="titulo">Minha lista</h1><p style="margin:0;color:#5E5B5C">Os lugares que você salvou ficam guardados neste aparelho, sem precisar de login.</p><div id="minha-lista" aria-live="polite"></div></div>`
  }), '/minha-lista/', false);
}

function pagina404() {
  CTX = mkctx(0, (cfg.basePath || '') + '/'); PAG = { kind: 'site' };
  emitir('404.html', layout({
    title: 'Página não encontrada', noindex: true,
    body: `<div class="conteudo"><div class="vazio-msg"><h1 class="titulo">Página não encontrada</h1><p>O endereço que você abriu não existe ou foi movido.</p><a class="btn" href="${CTX.u('')}">Voltar ao início</a></div></div>`
  }), null, false);
}

/* =====================================================================
   4. Gerar tudo
   ===================================================================== */
paginaEntrada();
paginasListagem();
for (const c of locais) paginaLocal(c);
paginasTexto();
paginasBlog();
paginasClassificados();
paginasFestas();
pagina404();

fs.rmSync(OUT, { recursive: true, force: true });
const gravar = (rel, conteudo) => {
  const dest = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, conteudo);
};
for (const p of paginas) gravar(p.rel, p.html);
fs.cpSync(path.join(ROOT, 'assets'), path.join(OUT, 'assets'), { recursive: true });
for (const im of casasJson.imagens) gravar(im.rel, im.buf); // logos e fotos enviados pelo formulário
for (const im of ANUNCIOS.imagens) gravar(im.rel, im.buf); // imagens dos anúncios
for (const im of BLOG.imagens) gravar(im.rel, im.buf); // capas dos artigos
for (const im of FESTAS.imagens) gravar(im.rel, im.buf); // banners das festas

// Dados para busca e "Minha lista" (carregados só quando necessário)
const dadosJs = locais.map((c) => ({
  id: c.id, slug: c.slug, nome: c.nome, tipo: c.tipoNome, bairro: c.bairro, cidade: c.cidade, uf: c.uf,
  regiao: c.regiaoNome, kw: c.palavras_chave || '', horarios: c.tokens
}));
gravar('data/locais.js', `window.GDS_DATA=${JSON.stringify(dadosJs)};\n`);

const festasJs = FESTAS.festas.map((f) => ({
  id: f.id,
  nome: f.nome,
  uf: f.uf,
  estadoNome: estados[f.uf] ? estados[f.uf].nome : f.uf,
  regiaoNome: f.regiaoNome || '',
  regiaoSlug: f.regiaoSlug || '',
  local: { nome: f.local.nome, bairro: f.local.bairro, cidade: f.local.cidade },
  tematica: f.tematica || '',
  destaque: f.destaque,
  datas: f.datas.map((d) => ({ data: d.data, inicio: d.inicio, fim: d.fim, dataFim: d.dataFim }))
}));
gravar('data/festas.js', `window.GDS_FESTAS=${JSON.stringify(festasJs)};\n`);

if (fs.existsSync(path.join(ROOT, 'dados/saude-casas.json'))) {
  const saudeTxt = fs.readFileSync(path.join(ROOT, 'dados/saude-casas.json'), 'utf8');
  gravar('data/saude-casas.js', `window.GDS_SAUDE=${saudeTxt};\n`);
}

if (fs.existsSync(path.join(ROOT, 'dados/festas-capturadas.json'))) {
  const capTxt = fs.readFileSync(path.join(ROOT, 'dados/festas-capturadas.json'), 'utf8');
  gravar('data/festas-capturadas.js', `window.GDS_CAPTURADAS=${capTxt};\n`);
}

if (fs.existsSync(path.join(ROOT, 'dados/radar-descobertas.json'))) {
  const radarTxt = fs.readFileSync(path.join(ROOT, 'dados/radar-descobertas.json'), 'utf8');
  gravar('data/radar-descobertas.js', `window.GDS_RADAR=${radarTxt};\n`);
}

// robots.txt e sitemap.xml
const indexaveis = paginas.filter((p) => p.indexar && p.url);
gravar('robots.txt', cfg.lancado
  ? `User-agent: *\nAllow: /\nSitemap: ${cfg.siteUrl}/sitemap.xml\n`
  : 'User-agent: *\nDisallow: /\n');
gravar('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${
  (cfg.lancado ? indexaveis : []).map((p) => `  <url><loc>${esc(cfg.siteUrl + p.url)}</loc>${p.lastmod ? `<lastmod>${p.lastmod}</lastmod>` : ''}</url>`).join('\n')
}\n</urlset>\n`);
if (BLOG.posts.length) {
  const rfc = (iso) => new Date(iso + 'T12:00:00-03:00').toUTCString();
  gravar('blog/feed.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>${esc(cfg.nome)} — Blog</title><link>${esc(cfg.siteUrl)}/blog/</link><description>${esc('Guias e dicas sobre swing e meio liberal.')}</description><language>pt-BR</language>\n${
    BLOG.posts.slice(0, 20).map((p) => `<item><title>${esc(p.titulo)}</title><link>${esc(cfg.siteUrl)}/blog/${p.slug}/</link><guid>${esc(cfg.siteUrl)}/blog/${p.slug}/</guid><pubDate>${rfc(p.data)}</pubDate><category>${esc(p.categoria)}</category><description>${esc(p.resumo)}</description></item>`).join('\n')
  }\n</channel></rss>\n`);
}
if (!PREVIEW && cfg.usarDominioProprio) gravar('CNAME', cfg.dominio + '\n');
gravar('.nojekyll', '');

/* Resumo */
console.log(`\n${cfg.nome} — site gerado em ${path.relative(process.cwd(), OUT) || '.'}/`);
console.log(`  ${plural(locais.length, 'lugar', 'lugares')} · ${paginas.length} páginas${PREVIEW ? ' · modo preview (abre direto no computador)' : ''}`);
console.log(`  Blog: ${plural(BLOG.posts.length, 'artigo publicado', 'artigos publicados')}${BLOG.agendados ? ` · ${BLOG.agendados} agendado(s) para o futuro` : ''}.`);
console.log(`  Festas: ${plural(FESTAS.festas.length, 'festa na agenda', 'festas na agenda')}${FESTAS.encerradas ? ` · ${plural(FESTAS.encerradas, 'festa já aconteceu e saiu', 'festas já aconteceram e saíram')} do site (a limpeza semanal apaga o arquivo sozinha)` : ''}.`);
console.log(`  Fonte: ${arqPlanilha} · ${despublicados} linhas sem "publicar = SIM" ficaram de fora.`);
if (!cfg.lancado) console.log('  Aviso: "lancado" está false em dados/config.json — o Google NÃO vai indexar o site (bom para testes).');
if (avisos.length) {
  console.log(`\n  ${plural(avisos.length, 'aviso', 'avisos')} nos dados:`);
  for (const a of avisos) console.log(`   - ${a}`);
} else console.log('  Nenhum aviso nos dados.');
console.log('');
