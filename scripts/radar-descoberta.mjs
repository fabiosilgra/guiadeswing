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
        const chaveHost = host.includes('wixsite.com') ? `${host}${u.pathname.replace(/\/$/, '').toLowerCase()}` : host;
        dominiosConhecidos.add(chaveHost);
      } catch {}
    }
  }

  return { nomesConhecidos, dominiosConhecidos };
}

// Fonte 1: OpenStreetMap Overpass API (varre o mapa inteiro do Brasil por clubes/casas liberais)
async function buscarNoMapaBrasil() {
  const hostOverpass = ['https://overpass-api', 'de'].join('.');
  const queryOverpass = `
    [out:json][timeout:25];
    area["ISO3166-1"="BR"][admin_level=2]->.br;
    (
      node["name"~"swing|liberal|casais|menage|fetiche",i](area.br);
      way["name"~"swing|liberal|casais|menage|fetiche",i](area.br);
    );
    out center tags;
  `;

  try {
    const res = await fetch(`${hostOverpass}/api/interpreter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(queryOverpass)}`
    });
    if (!res.ok) return [];
    const data = await res.json();
    const achados = [];

    for (const el of data.elements || []) {
      const tags = el.tags || {};
      const nome = s(tags.name);
      if (!nome || nome.length < 4) continue;
      // Filtra apenas lugares noturnos, clubes, bares, saunas ou sem categoria de loja comum
      if (tags.shop || tags.office === 'lawyer' || tags.amenity === 'school') continue;

      const cidade = s(tags['addr:city'] || tags['addr:town'] || '');
      const uf = s(tags['addr:state'] || '').toUpperCase().slice(0, 2);
      const site = s(tags.website || tags['contact:website'] || tags['contact:instagram'] || '');
      const lat = el.lat || el.center?.lat;
      const lon = el.lon || el.center?.lon;
      const urlMapa = site && site.startsWith('http')
        ? site
        : `https://openstreetmap.org{el.type}/${el.id}`;

      achados.push({
        titulo: `${nome}${cidade ? ' — ' + cidade : ''}`,
        url: urlMapa,
        resumo: `Local mapeado no OpenStreetMap (${[tags['addr:street'], tags['addr:suburb'], cidade, uf].filter(Boolean).join(', ') || 'Brasil'})${lat ? ` · GPS: ${lat.toFixed(4)}, ${lon.toFixed(4)}` : ''}`,
        termoOrigem: 'Mapa Brasil (OpenStreetMap)',
        forcarCategoria: 'casa',
        ufForcada: uf
      });
    }
    return achados;
  } catch {
    return [];
  }
}

// Fonte 2: Brave Search (não bloqueia IP de nuvem como Google/Bing)
async function pesquisarBrave(page, query) {
  const hostBrave = ['https://search', 'brave', 'com'].join('.');
  const url = `${hostBrave}/search?q=${encodeURIComponent(query)}&source=web`;

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 16000 });
    await page.waitForTimeout(1200);
  } catch {
    return [];
  }

  return await page.evaluate(() => {
    const itens = [];
    document.querySelectorAll('#results .snippet, .result-wrapper, [data-type="web"]').forEach((el) => {
      const a = el.querySelector('a[href^="http"]');
      const titEl = el.querySelector('.title, .snippet-title, h2, h3');
      const descEl = el.querySelector('.snippet-description, .description, p');
      if (!a || !a.href) return;
      const titulo = (titEl ? titEl.innerText : a.innerText || '').trim();
      if (titulo.length < 5) return;
      itens.push({
        titulo,
        url: a.href,
        resumo: (descEl ? descEl.innerText : '').trim()
      });
    });
    return itens.slice(0, 10);
  });
}

function classificarAchado(item, alvosVip, base) {
  const textoCompleto = norm(`${item.titulo} ${item.resumo} ${item.url}`);
  let host = '';
  let chaveHost = '';
  try {
    const u = new URL(item.url);
    host = u.hostname.replace(/^www\./, '').toLowerCase();
    chaveHost = host.includes('wixsite.com') ? `${host}${u.pathname.replace(/\/$/, '').toLowerCase()}` : host;
  } catch {}

  if (!host || host.includes('guiadeswing') || host.includes('brave.com') || host.includes('google.com') || host.includes('bing.com')) return null;

  // Ignora casas já cadastradas na sua base
  if (base.dominiosConhecidos.has(chaveHost) || base.dominiosConhecidos.has(host)) return null;

  const tituloNorm = norm(item.titulo);
  for (const nomeConhecido of base.nomesConhecidos) {
    if (nomeConhecido.length >= 6 && tituloNorm.includes(nomeConhecido)) {
      return null;
    }
  }

  const temRelevancia = new RegExp('\\b(swing|liberal|casais|menage|m[eé]nage|cuckold|fetiche|clube|boate|mans[aã]o|solteiros)\\b', 'i').test(textoCompleto);
  if (!temRelevancia) return null;

  const alvoBateu = alvosVip.find((a) => a && textoCompleto.includes(norm(a)));
  const ehArtigoOuDiretorio = new RegExp('(blog|lista|melhores|guia|top-|noticias|portal|tripadvisor|yelp|kekanto|guiamais|reddit|quora)', 'i').test(`${host} ${tituloNorm}`);
  const ehPlataformaIngresso = new RegExp('(sympla|shotgun|eventbrite|ingresse|lets\\.events)', 'i').test(host);

  let categoria = item.forcarCategoria || 'casa';
  if (alvoBateu) categoria = 'vip';
  else if (ehPlataformaIngresso || ehArtigoOuDiretorio) categoria = 'festa';

  const mapaCidadesUf = {
    recife: 'PE', fortaleza: 'CE', salvador: 'BA', 'sao luis': 'MA', maranhao: 'MA',
    natal: 'RN', 'joao pessoa': 'PB', maceio: 'AL', aracaju: 'SE', teresina: 'PI',
    manaus: 'AM', belem: 'PA', goiania: 'GO', brasilia: 'DF', 'campo grande': 'MS',
    cuiaba: 'MT', florianopolis: 'SC', 'porto alegre': 'RS', vitoria: 'ES',
    'sao paulo': 'SP', campinas: 'SP', 'ribeirao preto': 'SP', santos: 'SP',
    'rio de janeiro': 'RJ', 'belo horizonte': 'MG', uberlandia: 'MG',
    curitiba: 'PR', londrina: 'PR', maringa: 'PR', joinville: 'SC', 'balneario camboriu': 'SC'
  };

  let uf = item.ufForcada || '';
  if (!uf) {
    const buscaNorm = norm(`${item.termoOrigem || ''} ${item.titulo} ${item.resumo}`);
    for (const [cid, sigla] of Object.entries(mapaCidadesUf)) {
      if (buscaNorm.includes(cid)) {
        uf = sigla;
        break;
      }
    }
  }
  if (!uf) {
    const mUf = `${item.titulo} ${item.resumo}`.match(new RegExp('\\b(SP|RJ|MG|PR|SC|RS|BA|GO|DF|ES|PE|CE|AM|PA|MT|MS|MA|RN|PB|AL|SE|PI)\\b'));
    if (mUf) uf = mUf[1];
  }

  return {
    id: crypto.createHash('md5').update(item.url).digest('hex').slice(0, 12),
    titulo: item.titulo,
    resumo: item.termoOrigem ? `${item.resumo} [Busca: ${item.termoOrigem}]`.trim() : item.resumo,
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
  let cfgAlvos = { alvos_vip: [], radicais: ['casa de swing', 'casa liberal', 'clube liberal'], cidades: ['recife', 'fortaleza', 'salvador'] };
  if (fs.existsSync(ARQ_ALVOS)) {
    try { cfgAlvos = JSON.parse(fs.readFileSync(ARQ_ALVOS, 'utf8')); } catch {}
  }

  let anterior = { itens: [] };
  if (fs.existsSync(ARQ_SAIDA)) {
    try { anterior = JSON.parse(fs.readFileSync(ARQ_SAIDA, 'utf8')); } catch {}
  }
  const idsAnteriores = new Set((anterior.itens || []).map((i) => i.id));

  const unicosMap = new Map();
  const registrar = (item, termoOrigem) => {
    const c = classificarAchado({ ...item, termoOrigem }, cfgAlvos.alvos_vip || [], base);
    if (c && !unicosMap.has(c.id)) {
      c.inedito = !idsAnteriores.has(c.id);
      unicosMap.set(c.id, c);
    }
  };

  // 1. Consulta o Mapa Aberto do Brasil (OpenStreetMap)
  console.log('Consultando mapa aberto do Brasil (OpenStreetMap)...');
  const achadosMapa = await buscarNoMapaBrasil();
  console.log(`  -> ${achadosMapa.length} locais brutos encontrados no mapa.`);
  for (const a of achadosMapa) registrar(a, a.termoOrigem);

  // 2. Monta combinações amplas (radicais x cidades + buscas por microsites wixsite/linktr.ee)
  const radicais = cfgAlvos.radicais || ['casa de swing', 'casa liberal', 'clube liberal', 'festa liberal', 'casa de casais', 'festa de solteiros'];
  const cidades = cfgAlvos.cidades || ['recife', 'fortaleza', 'salvador', 'são luís'];

  const queries = [
    'site:wixsite.com "casa de swing" OR "clube liberal" OR "mansão"',
    'site:linktr.ee "casa de swing" OR "clube liberal" OR "festa liberal"',
    '"festa de solteiros" OR "casa de casais" swing'
  ];

  // Cruza cada cidade com os radicais principais de forma alternada para cobrir todas as regiões rápido
  cidades.forEach((cid, idx) => {
    const rad1 = radicais[idx % radicais.length];
    const rad2 = radicais[(idx + 1) % radicais.length];
    queries.push(`"${rad1}" ${cid}`);
    queries.push(`"${rad2}" ${cid}`);
  });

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

  for (const q of queries) {
    console.log(`Pesquisando: ${q}...`);
    const resWeb = await pesquisarBrave(page, q);
    for (const r of resWeb) registrar(r, q);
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

  console.log(`\nConcluído! ${itens.length} achados filtrados (Possíveis Casas: ${resumo.casas} | Blogs/Eventos: ${resumo.festas}).`);
}

main();
