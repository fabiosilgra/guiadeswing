import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { lerXlsx } from '../build/xlsx.mjs';
import { lerCasas } from '../build/casas.mjs';
import { lerFestas } from '../build/festas.mjs';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR_FLYERS = path.join(ROOT, 'dados/festas-rascunho/flyers');
const ARQ_SAIDA = path.join(ROOT, 'dados/festas-capturadas.json');

const s = (v) => String(v ?? '').trim();
const sim = (v) => new RegExp('^(sim|s|1|true|yes)$', 'i').test(s(v));

const slugify = (txt) =>
  s(txt)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

function carregarCasasPublicadas() {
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
  return rowsL.filter((r) => sim(r.publicar) && r.id && r.nome && s(r.site));
}

async function fetchHtml(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 22000);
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
    if (!res.ok) return null;
    return { html: await res.text(), finalUrl: res.url || url };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

function resolverUrl(base, rel) {
  try {
    if (!rel || rel.startsWith('data:')) return '';
    return new URL(rel, base).href;
  } catch {
    return '';
  }
}

// Procura links internos de agenda/festas/programação dentro da home
function descobrirLinkAgenda(html, baseUrl) {
  const reLink = new RegExp('<a\\b[^>]*href=["\']([^"\'#]+)["\'][^>]*>([\\s\\S]*?)<\\/a>', 'gi');
  let m;
  while ((m = reLink.exec(html)) !== null) {
    const href = s(m[1]);
    const texto = s(m[2].replace(/<[^>]+>/g, ' '));
    const alvo = (href + ' ' + texto).toLowerCase();
    if (new RegExp('\\b(agenda|festas|eventos|programacao|programação|calendario|calendário)\\b', 'i').test(alvo)) {
      const full = resolverUrl(baseUrl, href);
      if (full && full.startsWith('http') && full !== baseUrl) return full;
    }
  }
  return '';
}

function detectarDataIso(texto) {
  const hoje = new Date(Date.now() - 3 * 3600000);
  const anoAtual = hoje.getUTCFullYear();
  const mesAtual = hoje.getUTCMonth() + 1;

  // Formato DD/MM ou DD/MM/AAAA
  const mData = texto.match(/\b([0-3]?\d)\/([01]?\d)(?:\/(20\d{2}))?\b/);
  if (mData) {
    const dia = Number(mData[1]);
    const mes = Number(mData[2]);
    let ano = mData[3] ? Number(mData[3]) : anoAtual;
    if (dia >= 1 && dia <= 31 && mes >= 1 && mes <= 12) {
      if (!mData[3] && mes < mesAtual - 1) ano += 1;
      return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
    }
  }

  // Próximo dia da semana mencionado
  const diasMap = [
    { re: /\bdomingo\b/i, dow: 0 },
    { re: /\bsegunda\b/i, dow: 1 },
    { re: /\bter[cç]a\b/i, dow: 2 },
    { re: /\bquarta\b/i, dow: 3 },
    { re: /\bquinta\b/i, dow: 4 },
    { re: /\bsexta\b/i, dow: 5 },
    { re: /\bs[aá]bado\b/i, dow: 6 }
  ];
  for (const d of diasMap) {
    if (d.re.test(texto)) {
      const diff = (d.dow - hoje.getUTCDay() + 7) % 7;
      const prox = new Date(hoje.getTime() + diff * 86400000);
      return prox.toISOString().slice(0, 10);
    }
  }
  return hoje.toISOString().slice(0, 10);
}

function detectarHorario(texto) {
  const m = texto.match(/\b([01]?\d|2[0-3])[:h]([0-5]\d)\b/i);
  if (m) return `${String(m[1]).padStart(2, '0')}:${m[2]}`;
  return '22:00';
}

function extrairCandidatos(html, pageUrl) {
  const candidatos = [];
  const urlsVistas = new Set();

  // Extrai imagens que parecem flyers (ignora ícones, logos e avatares pequenos)
  const reImg = new RegExp('<img\\b[^>]*>', 'gi');
  let m;
  while ((m = reImg.exec(html)) !== null) {
    const tag = m[0];
    const srcMatch = tag.match(/\b(?:data-src|data-lazy-src|src)=["']([^"']+)["']/i);
    const altMatch = tag.match(/\balt=["']([^"']*)["']/i);
    if (!srcMatch) continue;

    const imgUrl = resolverUrl(pageUrl, srcMatch[1]);
    if (!imgUrl || urlsVistas.has(imgUrl)) continue;
    if (new RegExp('(logo|icon|favicon|avatar|pixel|spinner|whatsapp|instagram|facebook|banner-fixo|1x1|\\.svg)', 'i').test(imgUrl)) continue;

    urlsVistas.add(imgUrl);

    // Captura contexto de texto próximo da imagem no HTML (600 chars antes e 900 depois)
    const ini = Math.max(0, m.index - 600);
    const fim = Math.min(html.length, m.index + tag.length + 900);
    const trechoHtml = html.slice(ini, fim)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const alt = s(altMatch ? altMatch[1] : '');
    const contexto = `${alt} ${trechoHtml}`.trim();

    const temSinalFesta = new RegExp('\\b(festa|evento|s[aá]bado|sexta|quinta|quarta|domingo|open bar|tem[aá]tica|dj|show|lista|ingresso|noite|especial|balada|[0-3]?\\d\\/[01]?\\d)\\b', 'i').test(contexto);
    const nomeArquivoFesta = new RegExp('(festa|evento|flyer|banner|sabado|sexta|programacao|agenda|202[5-9])', 'i').test(imgUrl);

    if (!temSinalFesta && !nomeArquivoFesta) continue;

    // Tenta extrair um título limpo do alt ou das primeiras frases do trecho
    let titulo = alt.length >= 5 && alt.length <= 90 ? alt : '';
    if (!titulo) {
      const frases = trechoHtml
        .split(/[|•\-–\n]/)
        .map((x) => x.trim())
        .filter((x) => x.length >= 6 && x.length <= 85 && !/^(saiba mais|comprar|ver mais|clique|home|menu)/i.test(x));
      titulo = frases[0] || '';
    }

    candidatos.push({
      imgUrl,
      titulo,
      dataIso: detectarDataIso(contexto),
      horario: detectarHorario(contexto),
      descricao: trechoHtml.slice(0, 260)
    });
  }

  return candidatos.slice(0, 6);
}

async function baixarFlyer(imgUrl, prefixoNome) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 18000);
  try {
    const res = await fetch(imgUrl, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
      }
    });
    clearTimeout(timer);
    if (!res.ok) return null;

    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (!ctype.startsWith('image/')) return null;

    const buf = Buffer.from(await res.arrayBuffer());
    // Ignora imagens minúsculas (< 18 KB) que costumam ser miniaturas ou ícones
    if (buf.length < 18000) return null;

    const ext = ctype.includes('png') ? 'png' : ctype.includes('webp') ? 'webp' : 'jpg';
    const hash = crypto.createHash('md5').update(buf).digest('hex').slice(0, 8);
    const nomeArquivo = `${prefixoNome}-${hash}.${ext}`;
    const destino = path.join(DIR_FLYERS, nomeArquivo);

    fs.writeFileSync(destino, buf);
    return {
      arquivo: nomeArquivo,
      caminhoRelativo: `dados/festas-rascunho/flyers/${nomeArquivo}`,
      tamanhoKb: Math.round(buf.length / 1024),
      hash
    };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function main() {
  fs.mkdirSync(DIR_FLYERS, { recursive: true });

    const ufsObj = Object.fromEntries(['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'].map(u => [u, { uf: u, nome: u }]));
  const festasExistentes = lerFestas(path.join(ROOT, 'dados/festas'), ufsObj, () => {});

  const idsJaCadastrados = new Set(festasExistentes.festas.map((f) => f.id));

  let anterior = { itens: [] };
  if (fs.existsSync(ARQ_SAIDA)) {
    try { anterior = JSON.parse(fs.readFileSync(ARQ_SAIDA, 'utf8')); } catch {}
  }
  const hashesAnteriores = new Set((anterior.itens || []).map((i) => i.flyer_hash).filter(Boolean));

  const capturadas = [];
  const hashesNestaRodada = new Set();

  console.log(`Varrendo sites de ${casas.length} casas em busca de festas e flyers...`);

  for (const c of casas) {
    let url = s(c.site);
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;

    const home = await fetchHtml(url);
    if (!home) continue;

    let candidatos = extrairCandidatos(home.html, home.finalUrl);

    // Se existir página interna de agenda/festas, varre ela também
    const urlAgenda = descobrirLinkAgenda(home.html, home.finalUrl);
    if (urlAgenda) {
      const pagAgenda = await fetchHtml(urlAgenda);
      if (pagAgenda) {
        candidatos = candidatos.concat(extrairCandidatos(pagAgenda.html, pagAgenda.finalUrl));
      }
    }

    for (const cand of candidatos) {
      const flyer = await baixarFlyer(cand.imgUrl, `${c.id}-${cand.dataIso}`);
      if (!flyer) continue;
      if (hashesNestaRodada.has(flyer.hash)) continue;
      hashesNestaRodada.add(flyer.hash);

      const tituloFinal = cand.titulo || `Festa Especial — ${c.nome}`;
      const idSugerido = slugify(`${c.id}-${cand.dataIso}-${tituloFinal}`);
      if (idsJaCadastrados.has(idSugerido)) continue;

      const jsonPronto = {
        id: idSugerido,
        id_local: c.id,
        nome: tituloFinal,
        tematica: '',
        datas: [
          {
            data: cand.dataIso,
            inicio: cand.horario,
            fim: ''
          }
        ],
        repetir: { a_cada: '', ate: '' },
        valores: '',
        descricao: cand.descricao,
        flyer: `assets/flyers/${flyer.arquivo}`,
        link_ingresso: urlAgenda || url,
        destaque: false,
        publicar: true
      };

      capturadas.push({
        uid: `${c.id}-${flyer.hash}`,
        novo_nesta_rodada: !hashesAnteriores.has(flyer.hash),
        capturado_em: new Date().toISOString(),
        casa_id: c.id,
        casa_nome: c.nome,
        uf: s(c.uf).toUpperCase(),
        cidade: s(c.cidade),
        regiao: s(c.regiao),
        fonte_url: urlAgenda || url,
        flyer_url_original: cand.imgUrl,
        flyer_arquivo: flyer.arquivo,
        flyer_caminho: flyer.caminhoRelativo,
        flyer_tamanho_kb: flyer.tamanhoKb,
        flyer_hash: flyer.hash,
        json_festa: jsonPronto
      });

      console.log(`  [+] ${c.nome}: "${tituloFinal}" (${cand.dataIso}) -> ${flyer.arquivo}`);
    }
  }

  const saida = {
    atualizado_em: new Date().toISOString(),
    total: capturadas.length,
    itens: capturadas
  };

  fs.writeFileSync(ARQ_SAIDA, JSON.stringify(saida, null, 2));
  console.log(`\nConcluído! ${capturadas.length} festas/flyers extraídos e salvos em dados/festas-capturadas.json.`);
}

main();
