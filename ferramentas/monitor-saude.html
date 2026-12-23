import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lerXlsx } from '../build/xlsx.mjs';
import { lerCasas } from '../build/casas.mjs';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARQ_SAIDA = path.join(ROOT, 'dados/saude-casas.json');

const s = (v) => String(v ?? '').trim();
const sim = (v) => new RegExp('^(sim|s|1|true|yes)$', 'i').test(s(v));

const TERMOS_ENCERRAMENTO = [
  'encerramos nossas atividades',
  'fechado permanentemente',
  'atividades encerradas',
  'domínio à venda',
  'dominio a venda',
  'domain for sale',
  'buy this domain',
  'conta suspensa',
  'account suspended'
];

const TERMOS_NOVIDADES = new RegExp('\\b(festa|evento|sábado|sabado|sexta|quinta|quarta|domingo|open bar|temática|tematica|dj|show|lista vip|ingresso|sympla|shotgun|r\\$\\s*\\d+|consumação|consumacao|casal|single|solteir[ao])\\b', 'i');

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

function extrairLinhasTexto(html) {
  const semScripts = html
    .replace(new RegExp('<script[\\s\\S]*?<\\/script>', 'gi'), '\n')
    .replace(new RegExp('<style[\\s\\S]*?<\\/style>', 'gi'), '\n')
    .replace(new RegExp('<[^>]+>', 'g'), '\n')
    .replace(new RegExp('&nbsp;', 'gi'), ' ')
    .replace(new RegExp('&amp;', 'gi'), '&')
    .replace(new RegExp('&quot;', 'gi'), '"')
    .replace(new RegExp('&#(\\d+);', 'g'), (_, d) => String.fromCodePoint(+d));

  const linhas = [];
  const vistas = new Set();
  for (const bruta of semScripts.split(new RegExp('\\r?\\n'))) {
    const t = bruta.replace(new RegExp('\\s+', 'g'), ' ').trim();
    if (t.length < 12 || t.length > 180) continue;
    if (new RegExp('^(menu|home|contato|sobre|política|privacidade|cookies|copyright|todos os direitos)', 'i').test(t)) continue;
    const chave = t.toLowerCase();
    if (!vistas.has(chave)) {
      vistas.add(chave);
      linhas.push(t);
    }
  }
  return linhas.slice(0, 120);
}

async function tentarFetch(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7'
      }
    });
    clearTimeout(timer);
    return res;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

async function verificarUrl(urlRaw) {
  let url = s(urlRaw);
  if (!url) return { ok: false, motivo: 'Sem site cadastrado' };
  if (!new RegExp('^https?:\\/\\/', 'i').test(url)) url = 'https://' + url;

  let res;
  try {
    res = await tentarFetch(url);
  } catch (err1) {
    const altUrl = url.includes('://www.') ? url.replace('://www.', '://') : url.replace('://', '://www.');
    try {
      res = await tentarFetch(altUrl);
    } catch (err2) {
      const code = err2.cause?.code || err1.cause?.code || err2.name;
      if (code === 'ENOTFOUND') {
        return { ok: false, tipo: 'erro', http: 0, motivo: 'Domínio não existe mais (DNS ENOTFOUND)' };
      }
      return { ok: false, tipo: 'bloqueio', http: 0, motivo: 'Servidor bloqueou acesso externo ou demorou a responder (Timeout)' };
    }
  }

  if (res.status === 403 || res.status === 406 || res.status === 429) {
    return { ok: false, tipo: 'bloqueio', http: res.status, motivo: `Site no ar, mas protegido por firewall (HTTP ${res.status})` };
  }

  if (!res.ok) {
    return { ok: false, tipo: 'erro', http: res.status, motivo: `Erro HTTP ${res.status} (${res.statusText || 'Página indisponível'})` };
  }

  const html = await res.text();
  const textoLower = html.toLowerCase();

  for (const termo of TERMOS_ENCERRAMENTO) {
    if (textoLower.includes(termo)) {
      return { ok: false, tipo: 'erro', http: res.status, motivo: `Aviso suspeito no site: "${termo}"` };
    }
  }

  const linhas = extrairLinhasTexto(html);
  if (linhas.length < 3) {
    return { ok: false, tipo: 'bloqueio', http: res.status, motivo: 'Site em React/JS puro ou protegido por desafio anti-bot' };
  }

  return { ok: true, http: res.status, linhas };
}

async function main() {
  const casas = carregarCasasPublicadas();
  let anterior = { casas: {} };
  if (fs.existsSync(ARQ_SAIDA)) {
    try { anterior = JSON.parse(fs.readFileSync(ARQ_SAIDA, 'utf8')); } catch {}
  }

  const agoraIso = new Date().toISOString();
  const resultado = {
    atualizado_em: agoraIso,
    resumo: { total: casas.length, saudaveis: 0, mudancas: 0, erros: 0 },
    casas: {}
  };

  console.log(`Iniciando varredura em ${casas.length} casas publicadas...`);

  for (const c of casas) {
    const prev = (anterior.casas && anterior.casas[c.id]) || null;
    if (!s(c.site)) {
      resultado.resumo.saudaveis++;
      resultado.casas[c.id] = {
        id: c.id,
        nome: c.nome,
        uf: s(c.uf).toUpperCase(),
        cidade: s(c.cidade),
        bairro: s(c.bairro),
        site: '',
        instagram: s(c.instagram),
        status: 'sem_site',
        detalhe: 'Casa cadastrada apenas com Instagram/WhatsApp (sem site próprio).',
        checagem: agoraIso,
        novidades: [],
        linhas_base: []
      };
      continue;
    }

    const check = await verificarUrl(c.site);

    if (!check.ok) {
      if (check.tipo === 'bloqueio') {
        resultado.resumo.saudaveis++;
        resultado.casas[c.id] = {
          id: c.id,
          nome: c.nome,
          uf: s(c.uf).toUpperCase(),
          cidade: s(c.cidade),
          bairro: s(c.bairro),
          site: s(c.site),
          instagram: s(c.instagram),
          status: 'ok',
          detalhe: `${check.motivo}.`,
          checagem: agoraIso,
          novidades: [],
          linhas_base: prev ? prev.linhas_base : []
        };
        console.log(`  [WAF/OK] ${c.nome}: ${check.motivo}`);
      } else {
        resultado.resumo.erros++;
        resultado.casas[c.id] = {
          id: c.id,
          nome: c.nome,
          uf: s(c.uf).toUpperCase(),
          cidade: s(c.cidade),
          bairro: s(c.bairro),
          site: s(c.site),
          instagram: s(c.instagram),
          status: 'erro',
          detalhe: check.motivo,
          checagem: agoraIso,
          novidades: [],
          linhas_base: prev ? prev.linhas_base : []
        };
        console.log(`  [ERRO] ${c.nome}: ${check.motivo}`);
      }
      continue;
    }

    const baseAnterior = new Set((prev?.linhas_base || []).map((x) => x.toLowerCase()));
    const linhasNovas = baseAnterior.size
      ? check.linhas.filter((l) => !baseAnterior.has(l.toLowerCase()))
      : [];

    const novidadesRelevantes = linhasNovas.filter((l) => TERMOS_NOVIDADES.test(l)).slice(0, 6);

    if (novidadesRelevantes.length > 0) {
      resultado.resumo.mudancas++;
      resultado.casas[c.id] = {
        id: c.id,
        nome: c.nome,
        uf: s(c.uf).toUpperCase(),
        cidade: s(c.cidade),
        bairro: s(c.bairro),
        site: s(c.site),
        instagram: s(c.instagram),
        status: 'mudanca',
        detalhe: `${novidadesRelevantes.length} trecho(s) novo(s) de festa, evento ou preço detectado(s) no site.`,
        checagem: agoraIso,
        novidades: novidadesRelevantes,
        linhas_base: check.linhas
      };
      console.log(`  [MUDANÇA] ${c.nome}: ${novidadesRelevantes[0]}`);
    } else {
      resultado.resumo.saudaveis++;
      resultado.casas[c.id] = {
        id: c.id,
        nome: c.nome,
        uf: s(c.uf).toUpperCase(),
        cidade: s(c.cidade),
        bairro: s(c.bairro),
        site: s(c.site),
        instagram: s(c.instagram),
        status: 'ok',
        detalhe: baseAnterior.size
          ? `Site online (HTTP ${check.http}) e sem alterações relevantes desde a última checagem.`
          : `Site online (HTTP ${check.http}). Base inicial registrada para futuras comparações.`,
        checagem: agoraIso,
        novidades: [],
        linhas_base: check.linhas
      };
      console.log(`  [OK] ${c.nome}`);
    }
  }

  fs.writeFileSync(ARQ_SAIDA, JSON.stringify(resultado, null, 2));
  console.log(`\nConcluído! Saudáveis: ${resultado.resumo.saudaveis} | Mudanças: ${resultado.resumo.mudancas} | Erros: ${resultado.resumo.erros}`);
}

main();
