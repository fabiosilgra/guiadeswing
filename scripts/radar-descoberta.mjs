import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { lerXlsx } from '../build/xlsx.mjs';
import { lerCasas } from '../build/casas.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARQ_ALVOS = path.join(ROOT, 'dados/radar-alvos.json');
const ARQ_SAIDA = path.join(ROOT, 'dados/radar-descobertas.json');

const s = (v) => String(v ?? '').trim();
const norm = (v) =>
  s(v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function carregarBaseExistente() {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'dados/config.json'), 'utf8'));
  const arqPlanilha = path.join(ROOT, cfg.fontes?.planilha || 'dados/guia-de-swing.xlsx');
  const casasJson = lerCasas(path.join(ROOT, 'dados/casas'), () => {});
  const idsJson = new Set(casasJson.L.map((r) => r.id));

  let rowsL = [...casasJson.L];
  if (fs.existsSync(arqPlanilha)) {
    const abas = lerXlsx(fs.readFileSync(arqPlanilha));
    const abaLocais = abas[Object.keys(abas).find((k) => k.toLowerCase().includes('locais'))] || [];
    for (const r of abaLocais) {
      const limpo = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, s(v)]));
      if (limpo.id && !idsJson.has(limpo.id)) rowsL.push(limpo);
    }
  }

  const nomesConhecidos = new Set();
  const dominiosConhecidos = new Set();

  for (const c of rowsL) {
    const n = norm(c.nome);
    if (n.length >= 4) nomesConhecidos.add(n);
    if (s(c.site)) {
      try {
        const u = new URL(c.site.startsWith('http') ? c.site : 'https://' + c.site);
        const host = u.hostname.replace(/^www\./, '').toLowerCase();
        // Para subdomínios como wixsite.com, guarda o caminho junto
        const chaveHost = host.includes('wixsite.com') ? `${host}${u.pathname.replace(/\/$/, '').toLowerCase()}` : host;
        dominiosConhecidos.add(chaveHost);
      } catch {}
    }
  }

  return { nomesConhecidos, dominiosConhecidos };
}

async function pesquisarNoBuscador(page, query) {
  const hostBing = ['https://www', 'bing', 'com'].join('.');
  const url = `${hostBing}/search?q=${encodeURIComponent(query)}&cc=BR&setlang=pt-BR`;

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForTimeout(1000);
  } catch {
    return [];
  }

  return await page.evaluate(() => {
    const itens = [];
    document.querySelectorAll('li.b_algo').forEach((li) => {
      const a = li.querySelector('h2 a');
      const p = li.querySelector('.b_caption p, p');
      if (!a || !a.href || !a.href.startsWith('http')) return;
      itens.push({
        titulo: (a.innerText || '').trim(),
        url: a.href,
        resumo: (p ? p.innerText : '').trim()
      });
    });
    return itens.slice(0, 10);
  });
}

function classificarAchado(item, termoOrigem, alvosVip, base) {
  const textoCompleto = norm(`${item.titulo} ${item.resumo} ${item.url}`);
  let host = '';
  let chaveHost = '';
  try {
    const u = new URL(item.url);
    host = u.hostname.replace(/^www\./, '').toLowerCase();
    chaveHost = host.includes('wixsite.com') ? `${host}${u.pathname.replace(/\/$/, '').toLowerCase()}` : host;
  } catch {}

  // Ignora o próprio Guia de Swing e buscadores/redes genéricas sem página específica
  if (!host || host.includes('guiadeswing') || host.includes('bing.com') || host.includes('google.com')) return null;

  // Ignora se o domínio já está cadastrado na sua base
  if (base.dominiosConhecidos.has(chaveHost) || base.dominiosConhecidos.has(host)) return null;

  // Ignora se o nome de uma casa já cadastrada aparece no título
  const tituloNorm = norm(item.titulo);
  for (const nomeConhecido of base.nomesConhecidos) {
    if (nomeConhecido.length >= 6 && tituloNorm.includes(nomeConhecido)) {
      return null;
    }
  }

  // Exige relevância real com o meio liberal/swing (evita resultados aleatórios)
  const temRelevancia = new RegExp('\\b(swing|liberal|casais|menage|m[eé]nage|cuckold|fetiche|clube|boate|mans[aã]o)\\b', 'i').test(textoCompleto);
  if (!temRelevancia) return null;

  const alvoBateu = alvosVip.find((a) => a && textoCompleto.includes(norm(a)));
  const ehArtigoOuDiretorio = new RegExp('(blog|lista|melhores|guia|top-|noticias|portal|tripadvisor|yelp|kekanto|guiamais)', 'i').test(`${host} ${tituloNorm}`);
  const ehPlataformaIngresso = new RegExp('(sympla|shotgun|eventbrite|ingresse|lets\\.events)', 'i').test(host);

  let categoria = 'casa';
  if (alvoBateu) categoria = 'vip';
  else if (ehPlataformaIngresso) categoria = 'festa';
  else if (ehArtigoOuDiretorio) categoria = 'festa'; // Blogs/listas que citam casas da região

  // Extrai UF pelo termo de busca ou pelo texto
  const mapaCidadesUf = {
    recife: 'PE', fortaleza: 'CE', salvador: 'BA', 'sao luis': 'MA', maranhao: 'MA',
    natal: 'RN', 'joao pessoa': 'PB', maceio: 'AL', aracaju: 'SE', teresina: 'PI',
    manaus: 'AM', belem: 'PA', goiania: 'GO', brasilia: 'DF', 'campo grande': 'MS',
    cuiaba: 'MT', florianopolis: 'SC', 'porto alegre': 'RS', vitoria: 'ES',
    'sao paulo': 'SP', 'rio de janeiro': 'RJ', 'belo horizonte': 'MG', curitiba: 'PR'
  };

  let uf = '';
  const buscaNorm = norm(`${termoOrigem} ${item.titulo} ${item.resumo}`);
  for (const [cid, sigla] of Object.entries(mapaCidadesUf)) {
    if (buscaNorm.includes(cid)) {
      uf = sigla;
      break;
    }
  }
  if (!uf) {
    const mUf = `${item.titulo} ${item.resumo}`.match(new RegExp('\\b(SP|RJ|MG|PR|SC|RS|BA|GO|DF|ES|PE|CE|AM|PA|MT|MS|MA|RN|PB|AL|SE|PI)\\b'));
    if (mUf) uf = mUf[1];
  }

  return {
    id: crypto.createHash('md5').update(item.url).digest('hex').slice(0, 12),
    titulo: item.titulo,
    resumo: `${item.resumo} (Busca: "${termoOrigem}")`.trim(),
    url: item.url,
    fonte: host,
    categoria,
    alvo_vip: alvoBateu || '',
    uf,
    encontrado_em: new Date().toISOString()
  };
}

async function main() {
  const base = carregarBaseExistente();
  let cfgAlvos = { alvos_vip: [], termos_busca: ['casa de swing recife', 'casa de swing fortaleza'] };
  if (fs.existsSync(ARQ_ALVOS)) {
    try { cfgAlvos = JSON.parse(fs.readFileSync(ARQ_ALVOS, 'utf8')); } catch {}
  }

  let anterior = { itens: [] };
  if (fs.existsSync(ARQ_SAIDA)) {
    try { anterior = JSON.parse(fs.readFileSync(ARQ_SAIDA, 'utf8')); } catch {}
  }
  const idsAnteriores = new Set((anterior.itens || []).map((i) => i.id));

  const browser = await chromium.launch({
    headless: true,
    args: ['--disable-blink-features=AutomationControlled', '--no-sandbox']
  });
  const context = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    locale: 'pt-BR'
  });
  const page = await context.newPage();

  const unicosMap = new Map();

  for (const alvo of cfgAlvos.alvos_vip || []) {
    if (!s(alvo)) continue;
    console.log(`Buscando Alvo VIP: ${alvo}...`);
    const achados = await pesquisarNoBuscador(page, `"${alvo}" swing OR festa OR clube`);
    for (const a of achados) {
      const c = classificarAchado(a, alvo, cfgAlvos.alvos_vip || [], base);
      if (c && !unicosMap.has(c.id)) {
        c.inedito = !idsAnteriores.has(c.id);
        unicosMap.set(c.id, c);
      }
    }
  }

  for (const termo of cfgAlvos.termos_busca || []) {
    if (!s(termo)) continue;
    console.log(`Pesquisando: ${termo}...`);
    const achados = await pesquisarNoBuscador(page, termo);
    for (const a of achados) {
      const c = classificarAchado(a, termo, cfgAlvos.alvos_vip || [], base);
      if (c && !unicosMap.has(c.id)) {
        c.inedito = !idsAnteriores.has(c.id);
        unicosMap.set(c.id, c);
      }
    }
  }

  await browser.close();

  const itens = [...unicosMap.values()];
  const resumo = {
    total: itens.length,
    casas: itens.filter((i) => i.categoria === 'casa').length,
    festas: itens.filter((i) => i.categoria === 'festa').length,
    vips: itens.filter((i) => i.categoria === 'vip').length
  };

  fs.writeFileSync(ARQ_SAIDA, JSON.stringify({
    atualizado_em: new Date().toISOString(),
    resumo,
    itens
  }, null, 2));

  console.log(`\nConcluído! ${itens.length} resultados regionais filtrados (Possíveis Casas: ${resumo.casas} | Blogs/Eventos: ${resumo.festas}).`);
}

main();
