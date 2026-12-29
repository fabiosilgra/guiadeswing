import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { lerXlsx } from '../build/xlsx.mjs';
import { lerCasas } from '../build/casas.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARQ_SAIDA = path.join(ROOT, 'dados/festas-capturadas.json');

const s = (v) => String(v ?? '').trim();
const sim = (v) => new RegExp('^(sim|s|1|true|yes)$', 'i').test(s(v));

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
  return rowsL.filter((r) => sim(r.publicar) && r.id && r.nome);
}

async function inspecionarPagina(page, url) {
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 14000 });
  } catch {
    return null;
  }

    await page.waitForTimeout(1000);
  try {
    await page.evaluate(async () => {
      if (!document.body) return;
      const h = document.body.scrollHeight || 0;
      window.scrollTo(0, h / 2);
      await new Promise((r) => setTimeout(r, 200));
      window.scrollTo(0, h);
      await new Promise((r) => setTimeout(r, 200));
      window.scrollTo(0, 0);
    });
  } catch {
    return null;
  }
  await page.waitForTimeout(300);

  return await page.evaluate(() => {
    if (!document.body) return null;

  await page.waitForTimeout(400);

  return await page.evaluate(() => {
    const ignorarUrl = /(logo|icon|favicon|avatar|pixel|spinner|whatsapp|instagram|facebook|1x1|\.svg)/i;
    const banners = [];
    const urlsVistas = new Set();

    document.querySelectorAll('img').forEach((img) => {
      const src = img.currentSrc || img.getAttribute('src') || img.getAttribute('data-src') || '';
      if (!src || !src.startsWith('http') || urlsVistas.has(src) || ignorarUrl.test(src)) return;
      const rect = img.getBoundingClientRect();
      const w = img.naturalWidth || rect.width;
      const h = img.naturalHeight || rect.height;
      if (w > 0 && w < 200 && h > 0 && h < 200) return;
      urlsVistas.add(src);
      banners.push(src);
    });

    // Extrai linhas limpas de texto visível (ignorando menus/rodapés curtos)
    const linhas = (document.body.innerText || '')
      .split('\n')
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter((l) => l.length >= 10 && l.length <= 160);

    // Descobre link interno de agenda/programação caso exista
    let linkAgenda = '';
    for (const a of document.querySelectorAll('a[href]')) {
      const alvo = ((a.getAttribute('href') || '') + ' ' + (a.innerText || '')).toLowerCase();
      if (/\b(agenda|festas|eventos|programacao|programação)\b/.test(alvo) && a.href.startsWith('http') && a.href !== window.location.href) {
        linkAgenda = a.href;
        break;
      }
    }

    return {
      banners: banners.slice(0, 25),
      linhas: [...new Set(linhas)].slice(0, 150),
      linkAgenda
    };
  });
}

async function main() {
  const casas = carregarCasasPublicadas();
  let anterior = { casas: {} };
  if (fs.existsSync(ARQ_SAIDA)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(ARQ_SAIDA, 'utf8'));
      if (parsed && parsed.casas) anterior = parsed;
    } catch {}
  }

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

  const agoraIso = new Date().toISOString();
  const mapaCasas = {};
  let totalAtualizadas = 0;

  console.log(`Verificando atualizações em ${casas.length} casas...`);

  for (const c of casas) {
    const prev = anterior.casas[c.id] || null;
    let url = s(c.site);

    if (!url) {
      mapaCasas[c.id] = {
        id: c.id,
        nome: c.nome,
        uf: s(c.uf).toUpperCase(),
        cidade: s(c.cidade),
        bairro: s(c.bairro),
        site: '',
        instagram: s(c.instagram),
        status: 'sem_site',
        motivo: 'Sem site cadastrado (conferir Instagram)',
        ultima_alteracao: prev?.ultima_alteracao || null,
        checagem: agoraIso,
        banners_novos: [],
        textos_novos: [],
        assinatura: '',
        banners_base: [],
        linhas_base: []
      };
      continue;
    }

    if (!new RegExp('^https?:\\/\\/', 'i').test(url)) url = 'https://' + url;

    const dadosHome = await inspecionarPagina(page, url);
    if (!dadosHome) {
      mapaCasas[c.id] = {
        id: c.id,
        nome: c.nome,
        uf: s(c.uf).toUpperCase(),
        cidade: s(c.cidade),
        bairro: s(c.bairro),
        site: url,
        instagram: s(c.instagram),
        status: 'bloqueado',
        motivo: 'Site bloqueou leitura automática (abrir manualmente)',
        ultima_alteracao: prev?.ultima_alteracao || null,
        checagem: agoraIso,
        banners_novos: [],
        textos_novos: [],
        assinatura: prev?.assinatura || '',
        banners_base: prev?.banners_base || [],
        linhas_base: prev?.linhas_base || []
      };
      continue;
    }

    let todosBanners = [...dadosHome.banners];
    let todasLinhas = [...dadosHome.linhas];
    const urlAgenda = dadosHome.linkAgenda || '';

    if (urlAgenda) {
      const dadosAgenda = await inspecionarPagina(page, urlAgenda);
      if (dadosAgenda) {
        todosBanners = [...new Set([...todosBanners, ...dadosAgenda.banners])];
        todasLinhas = [...new Set([...todasLinhas, ...dadosAgenda.linhas])];
      }
    }

    // Remove parâmetros dinâmicos de query string das URLs das imagens para comparação limpa
    const normImg = (u) => u.split('?')[0].toLowerCase();
    const bannersAntSet = new Set((prev?.banners_base || []).map(normImg));
    const linhasAntSet = new Set((prev?.linhas_base || []).map((x) => x.toLowerCase()));

    const bannersNovos = bannersAntSet.size
      ? todosBanners.filter((b) => !bannersAntSet.has(normImg(b))).slice(0, 6)
      : [];

    const textosNovos = linhasAntSet.size
      ? todasLinhas.filter((l) => !linhasAntSet.has(l.toLowerCase())).slice(0, 6)
      : [];

    const assinaturaAtual = crypto
      .createHash('md5')
      .update(JSON.stringify({ b: todosBanners.map(normImg).sort(), l: todasLinhas.slice(0, 60) }))
      .digest('hex')
      .slice(0, 12);

    const houveMudanca = Boolean(prev && prev.assinatura && prev.assinatura !== assinaturaAtual && (bannersNovos.length > 0 || textosNovos.length > 0));

    if (houveMudanca) totalAtualizadas++;

    let motivo = 'Sem alterações desde a última checagem.';
    if (!prev || !prev.assinatura) {
      motivo = 'Base inicial registrada. Próximas alterações aparecerão aqui.';
    } else if (houveMudanca) {
      const partes = [];
      if (bannersNovos.length) partes.push(`${bannersNovos.length} banner(s) novo(s)`);
      if (textosNovos.length) partes.push(`${textosNovos.length} texto(s) alterado(s)`);
      motivo = `Atualização detectada: ${partes.join(' e ')}.`;
    }

    mapaCasas[c.id] = {
      id: c.id,
      nome: c.nome,
      uf: s(c.uf).toUpperCase(),
      cidade: s(c.cidade),
      bairro: s(c.bairro),
      site: url,
      url_agenda: urlAgenda,
      instagram: s(c.instagram),
      status: houveMudanca ? 'atualizado' : 'igual',
      motivo,
      ultima_alteracao: houveMudanca ? agoraIso : (prev?.ultima_alteracao || null),
      checagem: agoraIso,
      banners_novos: houveMudanca ? bannersNovos : (prev?.banners_novos || []),
      textos_novos: houveMudanca ? textosNovos : (prev?.textos_novos || []),
      assinatura: assinaturaAtual,
      banners_base: todosBanners.slice(0, 35),
      linhas_base: todasLinhas.slice(0, 180)
    };

    if (houveMudanca) console.log(`  [ATUALIZADO] ${c.nome}: ${motivo}`);
  }

  await browser.close();

  fs.writeFileSync(ARQ_SAIDA, JSON.stringify({
    atualizado_em: agoraIso,
    total_casas: casas.length,
    total_atualizadas: totalAtualizadas,
    casas: mapaCasas
  }, null, 2));

  console.log(`\nConcluído! ${totalAtualizadas} casas com atualização detectada.`);
}

main();
