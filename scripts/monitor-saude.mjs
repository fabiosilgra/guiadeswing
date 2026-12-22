// Monitor de Saúde das Casas + Detector de Mudanças e Novas Festas
// Roda sem dependências externas usando Node.js nativo e os leitores já existentes no projeto.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lerXlsx } from '../build/xlsx.mjs';
import { lerCasas } from '../build/casas.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARQ_SAIDA = path.join(ROOT, 'dados/saude-casas.json');

const s = (v) => String(v ?? '').trim();
const sim = (v) => /^(sim|s|1|true|yes)$/i.test(s(v));

// Termos que indicam encerramento ou problema grave no site
const TERMOS_ENCERRAMENTO = [
  'encerramos nossas atividades',
  'fechado permanentemente',
  'atividades encerradas',
  'domínio à venda',
  'dominio a venda',
  'domain for sale',
  'buy this domain',
  'conta suspensa',
  'account suspended',
  'site em construção',
  'em breve um novo site'
];

// Termos que indicam divulgação de festas, eventos ou alteração de valores
const TERMOS_NOVIDADES = /\b(festa|evento|sábado|sabado|sexta|quinta|quarta|domingo|open bar|temática|tematica|dj|show|lista vip|ingresso|sympla|shotgun|r\$\s*\d+|consumação|consumacao|casal|single|solteir[ao])\b/i;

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

// Extrai linhas limpas de texto visível do HTML (ignorando scripts e estilos)
function extrairLinhasTexto(html) {
  const semScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '\n')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d));

  const linhas = [];
  const vistas = new Set();
  for (const bruta of semScripts.split(/\r?\n/)) {
    const t = bruta.replace(/\s+/g, ' ').trim();
    if (t.length < 12 || t.length > 180) continue;
    if (/^(menu|home|contato|sobre|política|privacidade|cookies|copyright|todos os direitos)/i.test(t)) continue;
    const chave = t.toLowerCase();
    if (!vistas.has(chave)) {
      vistas.add(chave);
      linhas.push(t);
    }
  }
  return linhas.slice(0, 120);
}

async function verificarUrl(urlRaw) {
  let url = s(urlRaw);
  if (!url) return { ok: false, motivo: 'Sem site cadastrado' };
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);

  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; GuiaDeSwingMonitor/1.0; +https://guiadeswing.com.br)',
        'Accept': 'text/html,application/xhtml+xml'
      }
    });
    clearTimeout(timer);

    if (!res.ok) {
      return { ok: false, http: res.status, motivo: `Erro HTTP ${res.status} (${res.statusText || 'Falha no servidor'})` };
    }

    const html = await res.text();
    const textoLower = html.toLowerCase();

    for (const termo of TERMOS_ENCERRAMENTO) {
      if (textoLower.includes(termo)) {
        return { ok: false, http: res.status, motivo: `Aviso suspeito no site: "${termo}"` };
      }
    }

    const linhas = extrairLinhasTexto(html);
    if (linhas.length < 3) {
      return { ok: false, http: res.status, motivo: 'Página abriu em branco ou bloqueada por firewall' };
    }

    return { ok: true, http: res.status, linhas };
  } catch (err) {
    clearTimeout(timer);
    const msg = err.name === 'AbortError' ? 'Tempo esgotado (site demorou mais de 15s)' : (err.cause?.code || err.message);
    return { ok: false, http: 0, motivo: `Fora do ar: ${msg}` };
  }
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
      continue;
    }

    // Compara textos atuais com a varredura anterior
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
