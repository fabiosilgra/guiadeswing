import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { lerXlsx } from '../build/xlsx.mjs';
import { lerCasas } from '../build/casas.mjs';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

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
        dominiosConhecidos.add(u.hostname.replace(/^www\./, '').toLowerCase());
      } catch {}
    }
  }

  return { nomesConhecidos, dominiosConhecidos };
}

async function fetchTexto(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 18000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8'
      }
    });
    clearTimeout(timer);
    if (!res.ok) return '';
    return await res.text();
  } catch {
    clearTimeout(timer);
    return '';
  }
}

// Busca no DuckDuckGo HTML (indexador aberto sem bloqueio de chave)
async function buscarWeb(query) {
  const hostDdg = ['https://html', 'duckduckgo', 'com'].join('.');
  const url = `${hostDdg}/html/?q=${encodeURIComponent(query)}`;
  const html = await fetchTexto(url);
  if (!html) return [];

  const resultados = [];
  const blocos = html.split(new RegExp('class=["\']result__body["\']', 'i')).slice(1);

  for (const bloco of blocos.slice(0, 12)) {
    const linkM = bloco.match(new RegExp('<a[^>]*class=["\']result__a["\'][^>]*href=["\']([^"\']+)["\'][^>]*>([\\s\\S]*?)<\\/a>', 'i'));
    const snipM = bloco.match(new RegExp('class=["\']result__snippet["\'][^>]*>([\\s\\S]*?)<\\/a>', 'i'));
    if (!linkM) continue;

    let href = s(linkM[1]);
    // Decodifica redirecionamento uddg do DuckDuckGo se houver
    const uddg = href.match(new RegExp('[?&]uddg=([^&]+)'));
    if (uddg) {
      try { href = decodeURIComponent(uddg[1]); } catch {}
    }
    if (!href.startsWith('http')) continue;

    const titulo = linkM[2].replace(new RegExp('<[^>]+>', 'g'), ' ').replace(new RegExp('\\s+', 'g'), ' ').trim();
    const resumo = snipM ? snipM[1].replace(new RegExp('<[^>]+>', 'g'), ' ').replace(new RegExp('\\s+', 'g'), ' ').trim() : '';

    resultados.push({ titulo, url: href, resumo });
  }
  return resultados;
}

// Varre diretamente o catálogo público do Sympla para termos liberais
async function buscarSymplaDireto(termo) {
  const hostSympla = ['https://www', 'sympla', 'com', 'br'].join('.');
  const url = `${hostSympla}/eventos?s=${encodeURIComponent(termo)}`;
  const html = await fetchTexto(url);
  if (!html) return [];

  const achados = [];
  const reCard = new RegExp('<a\\b[^>]*href=["\'](https:\\/\\/www\\.sympla\\.com\\.br\\/evento\\/[^"\']+)["\'][^>]*>([\\s\\S]*?)<\\/a>', 'gi');
  const vistos = new Set();
  let m;
  while ((m = reCard.exec(html)) !== null) {
    const link = m[1];
    if (vistos.has(link)) continue;
    vistos.add(link);

    const texto = m[2].replace(new RegExp('<[^>]+>', 'g'), ' ').replace(new RegExp('\\s+', 'g'), ' ').trim();
    if (texto.length < 8) continue;

    achados.push({
      titulo: texto.slice(0, 110),
      url: link,
      resumo: `Evento encontrado no Sympla na busca por "${termo}".`
    });
  }
  return achados.slice(0, 15);
}

function classificarAchado(item, alvosVip, base) {
  const textoCompleto = norm(`${item.titulo} ${item.resumo} ${item.url}`);
  let host = '';
  try {
    host = new URL(item.url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {}

  // Ignora resultados do próprio Guia de Swing
  if (host.includes('guiadeswing')) return null;

  // Verifica se bate com algum Alvo VIP (ex: japafenix, route 77)
  const alvoBateu = alvosVip.find((a) => textoCompleto.includes(norm(a)));

  const ehPlataformaIngresso = new RegExp('(sympla|shotgun|eventbrite|ingresse|lets\\.events|ticket)', 'i').test(host);

  // Se o domínio já pertence a uma casa cadastrada e não é plataforma de ingresso nem alvo VIP, ignora
  if (host && base.dominiosConhecidos.has(host) && !alvoBateu && !ehPlataformaIngresso) {
    return null;
  }

  // Se não é alvo VIP nem plataforma de ingresso, verifica se o nome da casa já está cadastrado
  if (!alvoBateu && !ehPlataformaIngresso) {
    for (const nomeConhecido of base.nomesConhecidos) {
      if (nomeConhecido.length >= 6 && textoCompleto.includes(nomeConhecido)) {
        return null;
      }
    }
  }

  let categoria = 'casa';
  if (alvoBateu) categoria = 'vip';
  else if (ehPlataformaIngresso || new RegExp('\\b(festa|ingresso|sympla|shotgun|lista vip|edi[cç][aã]o)\\b', 'i').test(textoCompleto)) {
    categoria = 'festa';
  }

  // Tenta identificar UF mencionada no texto
  const mUf = `${item.titulo} ${item.resumo}`.match(new RegExp('\\b(SP|RJ|MG|PR|SC|RS|BA|GO|DF|ES|PE|CE|AM|PA|MT|MS)\\b'));
  const uf = mUf ? mUf[1] : '';

  return {
    id: crypto.createHash('md5').update(item.url).digest('hex').slice(0, 12),
    titulo: item.titulo,
    resumo: item.resumo,
    url: item.url,
    fonte: host || 'Web',
    categoria,
    alvo_vip: alvoBateu || '',
    uf,
    encontrado_em: new Date().toISOString()
  };
}

async function main() {
  const base = carregarBaseExistente();
  let cfgAlvos = { alvos_vip: ['japafenix', 'route 77'], termos_busca: ['casa de swing inauguração', 'festa liberal sympla'] };
  if (fs.existsSync(ARQ_ALVOS)) {
    try { cfgAlvos = JSON.parse(fs.readFileSync(ARQ_ALVOS, 'utf8')); } catch {}
  }

  let anterior = { itens: [] };
  if (fs.existsSync(ARQ_SAIDA)) {
    try { anterior = JSON.parse(fs.readFileSync(ARQ_SAIDA, 'utf8')); } catch {}
  }
  const idsAnteriores = new Set((anterior.itens || []).map((i) => i.id));

  const brutos = [];

  // 1. Busca específica para cada Alvo VIP
  for (const alvo of cfgAlvos.alvos_vip || []) {
    console.log(`Buscando Alvo VIP: ${alvo}...`);
    const rWeb = await buscarWeb(`"${alvo}" festa OR evento OR swing OR instagram`);
    const rSympla = await buscarSymplaDireto(alvo);
    brutos.push(...rWeb, ...rSympla);
  }

  // 2. Busca por novas casas e festas em plataformas de ingresso
  console.log('Buscando eventos liberais no Sympla...');
  for (const termoSympla of ['swing', 'festa liberal', 'meio liberal']) {
    brutos.push(...(await buscarSymplaDireto(termoSympla)));
  }

  for (const termo of cfgAlvos.termos_busca || []) {
    console.log(`Buscando na web: ${termo}...`);
    brutos.push(...(await buscarWeb(termo)));
  }

  const unicosMap = new Map();
  for (const b of brutos) {
    const classificado = classificarAchado(b, cfgAlvos.alvos_vip || [], base);
    if (!classificado) continue;
    if (!unicosMap.has(classificado.id)) {
      classificado.inedito = !idsAnteriores.has(classificado.id);
      unicosMap.set(classificado.id, classificado);
    }
  }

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

  console.log(`\nConcluído! ${itens.length} achados inéditos salvos (Casas: ${resumo.casas} | Festas: ${resumo.festas} | VIPs: ${resumo.vips}).`);
}

main();
