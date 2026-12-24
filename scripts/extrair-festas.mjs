import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { lerXlsx } from '../build/xlsx.mjs';
import { lerCasas } from '../build/casas.mjs';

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
    const raw = await res.text();
    const limpo = raw
      .replace(new RegExp('<script[\\s\\S]*?<\\/script>', 'gi'), ' ')
      .replace(new RegExp('<style[\\s\\S]*?<\\/style>', 'gi'), ' ')
      .replace(new RegExp('<svg[\\s\\S]*?<\\/svg>', 'gi'), ' ')
      .replace(new RegExp('<!--[\\s\\S]*?-->', 'g'), ' ');
    return { html: limpo, finalUrl: res.url || url };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

function resolverUrl(base, rel) {
  try {
    if (!rel || rel.startsWith('data:') || rel.startsWith('javascript:')) return '';
    return new URL(rel, base).href;
  } catch {
    return '';
  }
}

function limparHtmlParaTexto(htmlBruto) {
  return htmlBruto
    .replace(new RegExp('<br\\s*\\/?>', 'gi'), '\n')
    .replace(new RegExp('<\\/(p|div|li|h1|h2|h3|h4|tr|section|article)>', 'gi'), '\n')
    .replace(new RegExp('<[^>]*>', 'g'), ' ')
    .replace(new RegExp('&nbsp;', 'gi'), ' ')
    .replace(new RegExp('&amp;', 'gi'), '&')
    .replace(new RegExp('&quot;', 'gi'), '"')
    .replace(new RegExp('&#(\\d+);', 'g'), (_, d) => String.fromCodePoint(+d))
    .split('\n')
    .map((l) => l.replace(new RegExp('\\s+', 'g'), ' ').trim())
    .filter((l) => l.length > 1 && !new RegExp('(data-height=|data-width=|loading=|src=|href=|document\\.getElementById|function\\s*\\(|\\{\\s*$|\\}\\s*$)', 'i').test(l))
    .join('\n');
}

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
    const ini = `${String(mIntervalo[1]).padStart(2, '0')}:${mIntervalo[2] || '00'}`;
    const fim = `${String(mIntervalo[3]).padStart(2, '0')}:${mIntervalo[4] || '00'}`;
    return { inicio: ini, fim };
  }
  const mUnico = texto.match(new RegExp('\\b([01]?\\d|2[0-3])(?:[:h]([0-5]\\d)|h)\\b', 'i'));
  if (mUnico) {
    return { inicio: `${String(mUnico[1]).padStart(2, '0')}:${mUnico[2] || '00'}`, fim: '' };
  }
  return { inicio: '22:00', fim: '' };
}

function ehLinhaInvalidaParaTitulo(t) {
  const limpo = t.trim();
  if (limpo.length < 4 || limpo.length > 85) return true;
  if (new RegExp('(=|<|>)').test(limpo)) return true;
  // Bloqueia horários isolados ("22:00", "22h", "22:00 - 04:00")
  if (new RegExp('^\\d{1,2}[:h]\\d{0,2}(\\s*[-–aà]s?\\s*\\d{1,2}[:h]\\d{0,2})?$', 'i').test(limpo)) return true;
  // Bloqueia datas isoladas ("25/12", "25/12/2026", "25 dez")
  if (new RegExp('^[0-3]?\\d[\\/\\-][01]?\\d([\\/\\-]20\\d{2})?$', 'i').test(limpo)) return true;
  if (new RegExp('^\\d{1,2}\\s*(qua|qui|sex|sab|sáb|dom|seg|ter|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\\.?$', 'i').test(limpo)) return true;
  // Bloqueia rótulos genéricos de botões ou seções
  if (new RegExp('^(saiba mais|comprar|ver mais|clique|home|menu|normal|valores|mais informa[cç][oõ]es|data|hor[aá]rio|local|descri[cç][aã]o|ingressos)$', 'i').test(limpo)) return true;
  return false;
}

function escolherMelhorTitulo(alt, textoLimpo) {
  if (alt && !ehLinhaInvalidaParaTitulo(alt)) {
    return alt.trim();
  }

  for (const linha of textoLimpo.split('\n')) {
    const partePrincipal = linha.split(new RegExp('\\s+[-–|]\\s+'))[0].trim();
    if (!ehLinhaInvalidaParaTitulo(partePrincipal)) {
      return partePrincipal;
    }
  }
  return '';
}

function extrairDetalhesPaginaFesta(htmlInterno, baseUrl) {
  const mainMatch = htmlInterno.match(new RegExp('<(?:main|article)\\b[^>]*>([\\s\\S]*?)<\\/(?:main|article)>', 'i'));
  const miolo = mainMatch ? mainMatch[1] : htmlInterno;
  const h1Match = miolo.match(new RegExp('<h1\\b[^>]*>([\\s\\S]*?)<\\/h1>', 'i'));
  const tituloH1 = h1Match ? limparHtmlParaTexto(h1Match[1]).replace(/\n+/g, ' ').trim() : '';
  const textoLimpo = limparHtmlParaTexto(miolo);

  let flyerInterno = '';
  const reImg = new RegExp('<img\\b[^>]*>', 'gi');
  let m;
  while ((m = reImg.exec(miolo)) !== null) {
    const srcM = m[0].match(new RegExp('\\b(?:data-src|src)=["\']([^"\']+)["\']', 'i'));
    if (!srcM) continue;
    const u = resolverUrl(baseUrl, srcM[1]);
    if (u && !new RegExp('(logo|icon|avatar|1x1|\\.svg)', 'i').test(u)) {
      flyerInterno = u;
      break;
    }
  }

  return { tituloH1, textoLimpo, flyerInterno };
}

function extrairCandidatos(html, pageUrl) {
  const candidatos = [];
  const urlsVistas = new Set();

  const reImg = new RegExp('<img\\b(?:[^>"\']|"[^"]*"|\'[^\']*\')*>', 'gi');
  let m;
  while ((m = reImg.exec(html)) !== null) {
    const tag = m[0];
    const srcMatch = tag.match(new RegExp('\\b(?:data-src|data-lazy-src|src)=["\']([^"\']+)["\']', 'i'));
    const altMatch = tag.match(new RegExp('\\balt=["\']([^"\']*)["\']', 'i'));
    if (!srcMatch) continue;

    const imgUrl = resolverUrl(pageUrl, srcMatch[1]);
    if (!imgUrl || urlsVistas.has(imgUrl)) continue;
    if (new RegExp('(logo|icon|favicon|avatar|pixel|spinner|whatsapp|instagram|facebook|banner-fixo|1x1|\\.svg)', 'i').test(imgUrl)) continue;

    urlsVistas.add(imgUrl);

    let ini = Math.max(0, m.index - 400);
    const nextGtAntes = html.indexOf('>', ini);
    if (nextGtAntes !== -1 && nextGtAntes < m.index) ini = nextGtAntes + 1;

    let fim = Math.min(html.length, m.index + tag.length + 700);
    const prevLtDepois = html.lastIndexOf('<', fim);
    if (prevLtDepois !== -1 && prevLtDepois > m.index + tag.length) fim = prevLtDepois;

    const trechoLimpo = limparHtmlParaTexto(html.slice(ini, fim));
    const alt = s(altMatch ? altMatch[1] : '');
    const contexto = `${alt}\n${trechoLimpo}`.trim();

    if (new RegExp('\\b(encerrado|encerrada|n[aã]o estaremos funcionando|dias que a casa estar[aá] fechada|fechado nesta|comunicado de natal|recesso|anfitri[oõ]es do|conhe[cç]a os ambientes|nossa hist[oó]ria)\\b', 'i').test(contexto)) {
      continue;
    }

    const temDataOuDia = new RegExp('\\b([0-3]?\\d\\/[01]?\\d|segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo)\\b', 'i').test(contexto);
    const temPalavraFesta = new RegExp('\\b(festa|evento|open bar|tem[aá]tica|dj|show|lista vip|ingresso|balada)\\b', 'i').test(contexto);
    if (!temDataOuDia && !temPalavraFesta) continue;

    let linkDetalhes = '';
    const antesImg = html.slice(Math.max(0, m.index - 350), m.index);
    const depoisImg = html.slice(m.index, Math.min(html.length, m.index + tag.length + 350));
    const openA = antesImg.match(new RegExp('<a\\b[^>]*href=["\']([^"\'#]+)["\'][^>]*>(?![\\s\\S]*<\\/a>)', 'i'));
    if (openA && depoisImg.includes('</a>')) {
      const possivelUrl = resolverUrl(pageUrl, openA[1]);
      if (possivelUrl && possivelUrl.startsWith('http') && possivelUrl !== pageUrl && !new RegExp('\\.(jpg|jpeg|png|webp|gif)$', 'i').test(possivelUrl)) {
        linkDetalhes = possivelUrl;
      }
    }

    const horarios = detectarHorarios(contexto);

    candidatos.push({
      imgUrl,
      linkDetalhes,
      titulo: escolherMelhorTitulo(alt, trechoLimpo),
      dataIso: detectarDataIso(contexto),
      horarioInicio: horarios.inicio,
      horarioFim: horarios.fim,
      descricao: trechoLimpo.slice(0, 1000)
    });
  }

  return candidatos.slice(0, 8);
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

  const capturadas = [];
  const hashesNestaRodada = new Set();

  console.log(`Varrendo sites de ${casas.length} casas em busca de festas e flyers...`);

  for (const c of casas) {
    let url = s(c.site);
    if (!new RegExp('^https?:\\/\\/', 'i').test(url)) url = 'https://' + url;

    const home = await fetchHtml(url);
    if (!home) continue;

    let candidatos = extrairCandidatos(home.html, home.finalUrl);

    const urlAgenda = descobrirLinkAgenda(home.html, home.finalUrl);
    if (urlAgenda) {
      const pagAgenda = await fetchHtml(urlAgenda);
      if (pagAgenda) {
        candidatos = candidatos.concat(extrairCandidatos(pagAgenda.html, pagAgenda.finalUrl));
      }
    }

    for (const cand of candidatos) {
      let tituloFinal = cand.titulo || `Festa Especial — ${c.nome}`;
      let dataFinal = cand.dataIso;
      let inicioFinal = cand.horarioInicio;
      let fimFinal = cand.horarioFim;
      let descFinal = cand.descricao;
      let imgFinalUrl = cand.imgUrl;

      if (cand.linkDetalhes) {
        const pagDet = await fetchHtml(cand.linkDetalhes);
        if (pagDet) {
          const det = extrairDetalhesPaginaFesta(pagDet.html, pagDet.finalUrl);
          if (det.textoLimpo && new RegExp('\\b(encerrado|encerrada|n[aã]o estaremos funcionando|dias que a casa estar[aá] fechada)\\b', 'i').test(det.textoLimpo)) {
            continue;
          }
          if (det.flyerInterno) imgFinalUrl = det.flyerInterno;
          if (det.tituloH1 && !ehLinhaInvalidaParaTitulo(det.tituloH1)) {
            tituloFinal = det.tituloH1;
          } else if (det.textoLimpo) {
            const titTexto = escolherMelhorTitulo('', det.textoLimpo);
            if (titTexto) tituloFinal = titTexto;
          }
          if (det.textoLimpo.length > 40) {
            dataFinal = detectarDataIso(det.textoLimpo);
            const hrs = detectarHorarios(det.textoLimpo);
            inicioFinal = hrs.inicio;
            fimFinal = hrs.fim;
            descFinal = det.textoLimpo.slice(0, 1200);
          }
        }
      }

      const flyer = await baixarFlyer(imgFinalUrl, `${c.id}-${dataFinal}`);
      if (!flyer) continue;
      if (hashesNestaRodada.has(flyer.hash)) continue;
      hashesNestaRodada.add(flyer.hash);

      const idSugerido = slugify(`${c.id}-${dataFinal}-${tituloFinal}`);
      if (idsJaCadastrados.has(idSugerido)) continue;

      const urlFonte = cand.linkDetalhes || urlAgenda || url;
      const ehPlataformaIngresso = new RegExp('(sympla|shotgun|eventbrite|ingresse|lets\\.events|ticket)', 'i').test(urlFonte);

      // Formato exato esperado pelo ferramentas/festa.html
      const jsonPronto = {
        id: idSugerido,
        id_local: c.id,
        nome: tituloFinal,
        tematica: '',
        datas: [
          {
            data: dataFinal,
            inicio: inicioFinal,
            fim: fimFinal
          }
        ],
        repetir: { a_cada: '', ate: '' },
        valores: { casal: '', mulher: '', homem: '' },
        whatsapp: '',
        link_ingresso: ehPlataformaIngresso ? urlFonte : '',
        sobre: descFinal,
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
        site_casa: url,
        fonte_url: urlFonte,
        flyer_url_original: imgFinalUrl,
        flyer_arquivo: flyer.arquivo,
        flyer_caminho: flyer.caminhoRelativo,
        flyer_tamanho_kb: flyer.tamanhoKb,
        flyer_hash: flyer.hash,
        json_festa: jsonPronto
      });

      console.log(`  [+] ${c.nome}: "${tituloFinal}" (${dataFinal} ${inicioFinal}-${fimFinal})`);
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
