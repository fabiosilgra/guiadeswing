import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { lerXlsx } from '../build/xlsx.mjs';
import { lerCasas } from '../build/casas.mjs';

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
    .slice(0, 52);

function listarIdsFestasExistentes(dir) {
  const ids = new Set();
  if (!fs.existsSync(dir)) return ids;
  const percorrer = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) percorrer(p);
      else if (ent.name.endsWith('.json')) ids.add(ent.name.replace(/\.json$/i, ''));
    }
  };
  percorrer(dir);
  return ids;
}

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

function detectarDataIso(texto) {
  const hoje = new Date(Date.now() - 3 * 3600000);
  const anoAtual = hoje.getUTCFullYear();
  const mesAtual = hoje.getUTCMonth() + 1;

  const mData = texto.match(new RegExp('\\b([0-3]?\\d)\\/([01]?\\d)(?:\\/(20\\d{2}))?\\b'));
  if (mData) {
    const dia = Number(mData[1]);
    const mes = Number(mData[2]);
    let ano = mData[3] ? Number(mData[3]) : anoAtual;
    if (dia >= 1 && dia <= 31 && mes >= 1 && mes <= 12) {
      if (!mData[3] && mes < mesAtual - 1) ano += 1;
      return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
    }
  }

  const meses = {
    janeiro: 1, fevereiro: 2, marco: 3, março: 3, abril: 4, maio: 5, junho: 6,
    julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12
  };
  const mExt = texto.toLowerCase().match(new RegExp('\\b([0-3]?\\d)\\s+de\\s+(janeiro|fevereiro|mar[cç]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(?:\\s+de\\s+(20\\d{2}))?\\b'));
  if (mExt) {
    const dia = Number(mExt[1]);
    const mes = meses[mExt[2]];
    let ano = mExt[3] ? Number(mExt[3]) : anoAtual;
    if (!mExt[3] && mes < mesAtual - 1) ano += 1;
    return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  }

  const diasMap = [
    { re: new RegExp('\\bdomingo\\b', 'i'), dow: 0 },
    { re: new RegExp('\\bsegunda\\b', 'i'), dow: 1 },
    { re: new RegExp('\\bter[cç]a\\b', 'i'), dow: 2 },
    { re: new RegExp('\\bquarta\\b', 'i'), dow: 3 },
    { re: new RegExp('\\bquinta\\b', 'i'), dow: 4 },
    { re: new RegExp('\\bsexta\\b', 'i'), dow: 5 },
    { re: new RegExp('\\bs[aá]bado\\b', 'i'), dow: 6 }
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

function detectarHorarios(texto) {
  const mIntervalo = texto.match(new RegExp('([01]?\\d|2[0-3])(?:[:h]([0-5]\\d)|h)\\s*(?:[aà]s|ate|até|-|–|·\\s*fecha\\s*[aà]s)\\s*([01]?\\d|2[0-3])(?:[:h]([0-5]\\d)|h)', 'i'));
  if (mIntervalo) {
    return {
      inicio: `${String(mIntervalo[1]).padStart(2, '0')}:${mIntervalo[2] || '00'}`,
      fim: `${String(mIntervalo[3]).padStart(2, '0')}:${mIntervalo[4] || '00'}`
    };
  }
  const mUnico = texto.match(new RegExp('\\b([01]?\\d|2[0-3])(?:[:h]([0-5]\\d)|h)\\b', 'i'));
  if (mUnico) {
    return { inicio: `${String(mUnico[1]).padStart(2, '0')}:${mUnico[2] || '00'}`, fim: '' };
  }
  return { inicio: '22:00', fim: '' };
}

function escolherMelhorTitulo(alt, textoBloco, nomeCasa) {
  const ehInvalido = (t) => {
    const x = t.trim();
    if (x.length < 4 || x.length > 85) return true;
    if (new RegExp('^\\d{1,2}[:h]\\d{0,2}(\\s*[-–aà]s?\\s*\\d{1,2}[:h]\\d{0,2})?$', 'i').test(x)) return true;
    if (new RegExp('^[0-3]?\\d[\\/\\-][01]?\\d([\\/\\-]20\\d{2})?$', 'i').test(x)) return true;
    if (new RegExp('^\\d{1,2}\\s*(qua|qui|sex|sab|sáb|dom|seg|ter|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\\.?$', 'i').test(x)) return true;
    if (new RegExp('^(saiba mais|comprar|ver mais|clique|home|menu|normal|valores|mais informa[cç][oõ]es|ingressos|reservas|ver programa[cç][aã]o)$', 'i').test(x)) return true;
    return false;
  };

  if (alt && !ehInvalido(alt)) return alt.trim();

  for (const linha of textoBloco.split('\n')) {
    const parte = linha.split(new RegExp('\\s+[-–|]\\s+'))[0].trim();
    if (!ehInvalido(parte)) return parte;
  }
  return `Evento — ${nomeCasa}`;
}

async function extrairDaPagina(page, url) {
  try {
    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
  } catch {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    } catch {
      return { itens: [], linksAgenda: [] };
    }
  }

  // Espera extra para apps em React/Next.js renderizarem (ex: Riozin) e rola a tela
  await page.waitForTimeout(2500);
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 500) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 150));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(1500);

  return await page.evaluate(() => {
    const ignorarUrl = /(logo|icon|favicon|avatar|pixel|spinner|whatsapp|instagram|facebook|1x1|\.svg)/i;
    const ignorarTexto = /(encerrado|encerrada|não estaremos funcionando|dias que a casa estará fechada|recesso|anfitriões do|conheça os ambientes|nossa história|mascote do)/i;

    const itens = [];
    const vistos = new Set();

    const registrarCandidato = (src, el, altText) => {
      if (!src || !src.startsWith('http') || vistos.has(src) || ignorarUrl.test(src)) return;
      const rect = el.getBoundingClientRect();
      const w = el.naturalWidth || rect.width;
      const h = el.naturalHeight || rect.height;
      if (w > 0 && w < 200 && h > 0 && h < 200) return;

      vistos.add(src);

      let box = el.parentElement;
      for (let i = 0; i < 4 && box && box.parentElement; i++) {
        if (box.innerText && box.innerText.trim().length > 20 && box.innerText.trim().length < 950) break;
        box = box.parentElement;
      }

      const textoBox = (box && box.innerText ? box.innerText : '').trim();
      if (ignorarTexto.test(textoBox) || ignorarTexto.test(altText)) return;

      const linkEl = el.closest('a') || (box ? box.querySelector('a[href]') : null);
      const href = linkEl && linkEl.href && linkEl.href.startsWith('http') ? linkEl.href : '';

      itens.push({
        imgUrl: src,
        alt: altText,
        texto: textoBox.slice(0, 1200),
        linkDetalhes: href
      });
    };

    // 1. Captura tags <img> normais e lazy-load
    document.querySelectorAll('img').forEach((img) => {
      const src = img.currentSrc || img.getAttribute('src') || img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || '';
      registrarCandidato(src, img, (img.alt || '').trim());
    });

    // 2. Captura divs/banners que usam CSS background-image: url(...) (comum em React/Wix/Elementor)
    document.querySelectorAll('div, section, article, a, figure').forEach((el) => {
      const bg = window.getComputedStyle(el).backgroundImage;
      if (bg && bg.startsWith('url(')) {
        const match = bg.match(/url\(["']?(https?:\/\/[^"')]+)["']?\)/i);
        if (match && match[1]) {
          registrarCandidato(match[1], el, el.getAttribute('aria-label') || '');
        }
      }
    });

    // Descobre links internos de agenda/eventos/janeiro
    const linksAgenda = [];
    const urlsAgendaVistas = new Set();
    document.querySelectorAll('a[href]').forEach((a) => {
      const alvo = ((a.getAttribute('href') || '') + ' ' + (a.innerText || '')).toLowerCase();
      if (/\b(agenda|festas|eventos|programacao|programação|janeiro|calendario|calendário)\b/.test(alvo)) {
        if (a.href && a.href.startsWith('http') && a.href !== window.location.href && !urlsAgendaVistas.has(a.href)) {
          urlsAgendaVistas.add(a.href);
          linksAgenda.push(a.href);
        }
      }
    });

    return { itens: itens.slice(0, 15), linksAgenda: linksAgenda.slice(0, 3) };
  });
}

async function baixarFlyer(imgUrl, refererUrl, prefixoNome) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 18000);
  try {
    const res = await fetch(imgUrl, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Referer': refererUrl
      }
    });
    clearTimeout(timer);
    if (!res.ok) return null;

    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (!ctype.startsWith('image/')) return null;

    const buf = Buffer.from(await res.arrayBuffer());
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

  const casas = carregarCasasPublicadas();
  const idsJaCadastrados = listarIdsFestasExistentes(path.join(ROOT, 'dados/festas'));

  let anterior = { itens: [] };
  if (fs.existsSync(ARQ_SAIDA)) {
    try { anterior = JSON.parse(fs.readFileSync(ARQ_SAIDA, 'utf8')); } catch {}
  }
  const hashesAnteriores = new Set((anterior.itens || []).map((i) => i.flyer_hash).filter(Boolean));

  const browser = await chromium.launch({
    headless: true,
    args: ['--disable-blink-features=AutomationControlled', '--no-sandbox']
  });
  const context = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    ignoreHTTPSErrors: true
  });
  const page = await context.newPage();

  const capturadas = [];
  const hashesNestaRodada = new Set();

  console.log(`Varrendo ${casas.length} casas com navegador real (Playwright)...`);

  for (const c of casas) {
    let url = s(c.site);
    if (!new RegExp('^https?:\\/\\/', 'i').test(url)) url = 'https://' + url;

    const resHome = await extrairDaPagina(page, url);
    let todosItens = [...resHome.itens];

    for (const linkSub of resHome.linksAgenda.slice(0, 2)) {
      const resSub = await extrairDaPagina(page, linkSub);
      todosItens = todosItens.concat(resSub.itens);
    }

    for (const cand of todosItens) {
      const contexto = `${cand.alt}\n${cand.texto}`.trim();
      const dataFinal = detectarDataIso(contexto);
      const hrs = detectarHorarios(contexto);
      const tituloFinal = escolherMelhorTitulo(cand.alt, cand.texto, c.nome);

      const flyer = await baixarFlyer(cand.imgUrl, url, `${c.id}-${dataFinal}`);
      if (!flyer) continue;
      if (hashesNestaRodada.has(flyer.hash)) continue;
      hashesNestaRodada.add(flyer.hash);

      const idSugerido = slugify(`${c.id}-${dataFinal}-${tituloFinal}`);
      if (idsJaCadastrados.has(idSugerido)) continue;

      const urlFonte = cand.linkDetalhes || resHome.linksAgenda[0] || url;
      const ehPlataformaIngresso = new RegExp('(sympla|shotgun|eventbrite|ingresse|lets\\.events|ticket)', 'i').test(urlFonte);

      capturadas.push({
        uid: `${c.id}-${flyer.hash}`,
        novo_nesta_rodada: !hashesAnteriores.has(flyer.hash),
        capturado_em: new Date().toISOString(),
        casa_id: c.id,
        casa_nome: c.nome,
        uf: s(c.uf).toUpperCase(),
        cidade: s(c.cidade),
        regiao: s(c.regiao),
        site_casa: url,
        fonte_url: urlFonte,
        flyer_url_original: cand.imgUrl,
        flyer_arquivo: flyer.arquivo,
        flyer_caminho: flyer.caminhoRelativo,
        flyer_tamanho_kb: flyer.tamanhoKb,
        flyer_hash: flyer.hash,
        json_festa: {
          id: idSugerido,
          id_local: c.id,
          nome: tituloFinal,
          tematica: '',
          datas: [{ data: dataFinal, inicio: hrs.inicio, fim: hrs.fim }],
          repetir: { a_cada: '', ate: '' },
          valores: { casal: '', mulher: '', homem: '' },
          whatsapp: '',
          link_ingresso: ehPlataformaIngresso ? urlFonte : '',
          sobre: cand.texto,
          destaque: false,
          publicar: true
        }
      });

      console.log(`  [+] ${c.nome}: "${tituloFinal}" (${dataFinal}) -> ${flyer.arquivo}`);
    }
  }

  await browser.close();

  fs.writeFileSync(ARQ_SAIDA, JSON.stringify({
    atualizado_em: new Date().toISOString(),
    total: capturadas.length,
    itens: capturadas
  }, null, 2));

  console.log(`\nConcluído! ${capturadas.length} banners/festas capturados.`);
}

main();
