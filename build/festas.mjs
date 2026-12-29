// Festas: uma festa por arquivo em dados/festas/**/<id>.json (gerado por ferramentas/festa.html).
// Cada festa tem uma ou mais datas (avulsas e/ou repetidas toda semana, a cada 15 dias ou todo mês).
// Datas que já terminaram ficam de fora; quando não sobra nenhuma, a festa sai do site sozinha.
import fs from 'node:fs';
import path from 'node:path';
import { decodificarImagem, listarJson, sanitizarHtml, recuperarHtml, ehHtml } from './casas.mjs';

const s = (v) => String(v ?? '').trim();
export const slugFesta = (t) => s(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const DIA_MS = 86400000;
const HORIZONTE_DIAS = 120; // até quanto tempo à frente as repetições aparecem no calendário
const MAX_REPETICOES = 60;

/* Largura e altura da imagem (JPEG, PNG ou WebP), para a página da festa mostrar o banner no formato original */
export function medidas(buf) {
  try {
    if (buf[0] === 0x89 && buf[1] === 0x50) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i < buf.length - 9) {
        if (buf[i] !== 0xff) { i++; continue; }
        const m = buf[i + 1];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
        i += 2 + buf.readUInt16BE(i + 2);
      }
    }
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const t = buf.toString('ascii', 12, 16);
      if (t === 'VP8X') return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
      if (t === 'VP8L') { const b = buf.readUInt32LE(21); return { w: 1 + (b & 0x3fff), h: 1 + ((b >> 14) & 0x3fff) }; }
      if (t === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    }
  } catch { /* imagem estranha: segue sem medidas */ }
  return null;
}

const dataOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T12:00:00Z'));
const horaOk = (h) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(h);
const pad = (n) => String(n).padStart(2, '0');
// O Brasil não tem horário de verão desde 2019: horário de Brasília = UTC-3 o ano todo.
export const instante = (data, hora) => Date.parse(`${data}T${hora.length === 4 ? '0' + hora : hora}:00-03:00`);
const isoDia = (ms) => new Date(ms - 3 * 3600000).toISOString().slice(0, 10); // dia (Brasília) de um instante
const somaDias = (data, n) => new Date(Date.parse(data + 'T12:00:00Z') + n * DIA_MS).toISOString().slice(0, 10);
const diaSemana = (data) => new Date(data + 'T12:00:00Z').getUTCDay();

/* Mesma posição do dia da semana no mês (ex.: 2ª sexta). Retorna '' se o mês não tiver essa posição (5ª sexta). */
function mesmoDiaNoMes(data, meses) {
  const [a, m, d] = data.split('-').map(Number);
  const ord = Math.ceil(d / 7), dow = diaSemana(data);
  const alvo = new Date(Date.UTC(a, m - 1 + meses, 1, 12));
  const primeiro = alvo.getUTCDay();
  const dia = 1 + ((dow - primeiro + 7) % 7) + (ord - 1) * 7;
  const fim = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0, 12)).getUTCDate();
  if (dia > fim) return '';
  return `${alvo.getUTCFullYear()}-${pad(alvo.getUTCMonth() + 1)}-${pad(dia)}`;
}

/* Lista de datas de uma festa (AAAA-MM-DD + início + fim), já com as repetições. */
export function expandirDatas(j, agora = Date.now()) {
  const base = (Array.isArray(j.datas) ? j.datas : []).map((d) => ({ data: s(d.data), inicio: s(d.inicio), fim: s(d.fim), dataFim: s(d.data_fim) }))
    .map((d) => ({ ...d, dataFim: dataOk(d.dataFim) && dataOk(d.data) && d.dataFim > d.data ? d.dataFim : '' }))
    .filter((d) => dataOk(d.data) && horaOk(d.inicio));
  const todas = [...base];
  const r = j.repetir || {};
  const ate = s(r.ate);
  if (base.length && !base[0].dataFim && r.a_cada && dataOk(ate)) { // festa de vários dias não repete
    const limite = [ate, isoDia(agora + HORIZONTE_DIAS * DIA_MS)].sort()[0];
    const p = base[0];
    for (let i = 1; i <= MAX_REPETICOES; i++) {
      const data = r.a_cada === 'semana' ? somaDias(p.data, 7 * i)
        : r.a_cada === '15dias' ? somaDias(p.data, 14 * i)
        : r.a_cada === 'mes' ? mesmoDiaNoMes(p.data, i) : '';
      if (r.a_cada === 'mes' && !data) continue;
      if (!data || data > limite) break;
      todas.push({ ...p, data, dataFim: '' });
    }
  }
  const vistos = new Set();
  return todas.map((d) => {
    const ini = instante(d.data, d.inicio);
    let fim;
    if (d.dataFim) {
      fim = instante(d.dataFim, horaOk(d.fim) ? d.fim : '23:59'); // vários dias: termina no dia informado
    } else if (horaOk(d.fim)) {
      fim = instante(d.data, d.fim);
      if (fim <= ini) fim += DIA_MS; // termina de madrugada, no dia seguinte
    } else {
      fim = ini + 6 * 3600000; // sem hora de término: considera 6 horas de festa
    }
    return { data: d.data, inicio: d.inicio, fim: horaOk(d.fim) ? d.fim : '', ini, fimMs: fim, ...(d.dataFim && { dataFim: d.dataFim }) };
  }).filter((d) => !vistos.has(d.data + d.inicio) && vistos.add(d.data + d.inicio))
    .sort((a, b) => a.ini - b.ini);
}

/* Lê as festas. "casas" é um Map id -> casa já carregada, para puxar nome, logo, endereço, região e WhatsApp. */
export function lerFestas(dir, warn, { casas, estados, agora = Date.now() }) {
  const festas = [], imagens = [];
  let encerradas = 0;
  if (!fs.existsSync(dir)) return { festas, imagens, encerradas };
  const ids = new Set();
  for (const f of listarJson(dir)) {
    let j;
    try { j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); }
    catch (e) { warn(`dados/festas/${f}: arquivo inválido (${e.message}).`); continue; }
    if (j.publicar === false) continue;
    const nome = s(j.nome);
    const id = slugFesta(j.id || nome || path.basename(f, '.json'));
    const ref = `Festa "${nome || f}"`;
    if (!nome || !id) { warn(`dados/festas/${f}: sem nome — ignorada.`); continue; }
    if (ids.has(id)) { warn(`${ref}: código "${id}" repetido — ignorada.`); continue; }

    const datas = expandirDatas(j, agora);
    if (!datas.length) { warn(`${ref}: nenhuma data válida (use data AAAA-MM-DD e hora HH:MM) — ignorada.`); continue; }
    const futuras = datas.filter((d) => d.fimMs > agora);
    if (!futuras.length) { encerradas++; continue; } // já aconteceu: sai do site sozinha

    // Local: casa cadastrada (id_local) ou outro local
    const idLocal = s(j.id_local);
    const casa = idLocal ? casas.get(idLocal) : null;
    if (idLocal && !casa) warn(`${ref}: a casa "${idLocal}" não está publicada no site; usei os dados de "local" do arquivo.`);
    const lj = j.local || {};
    const uf = (casa ? casa.uf : s(lj.uf)).toUpperCase();
    if (!estados[uf]) { warn(`${ref}: estado "${uf || '(vazio)'}" desconhecido — ignorada.`); continue; }
    let regiaoNome = casa ? casa.regiaoNome : s(lj.regiao);
    let regiaoSlug = casa ? casa.regiaoSlug : slugFesta(regiaoNome);
    if (!casa && regiaoNome && !estados[uf].regioes.some((r) => r.slug === regiaoSlug)) {
      warn(`${ref}: a região "${regiaoNome}" não existe em ${uf}; a festa aparece só na página do estado.`);
      regiaoSlug = '';
    }
    const local = casa
      ? { nome: casa.nome, slug: casa.slug, id: casa.id, logo: casa.logo, bairro: casa.bairro, cidade: casa.cidade, endereco: casa.endereco, tipoNome: casa.tipoNome }
      : { nome: s(lj.nome) || 'Local a confirmar', slug: '', id: '', logo: '', bairro: s(lj.bairro), cidade: s(lj.cidade), endereco: s(lj.endereco), tipoNome: '' };
    if (!casa && !s(lj.nome)) warn(`${ref}: sem nome do local.`);

    // Banner
    let banner = '', bannerMed = null;
    if (j.banner_dados) {
      const img = decodificarImagem(j.banner_dados, 700 * 1024);
      if (img) { banner = `assets/festas/${id}.${img.ext}`; imagens.push({ rel: banner, buf: img.buf }); bannerMed = medidas(img.buf); }
      else warn(`${ref}: o banner é inválido ou grande demais — ignorado.`);
    } else if (s(j.banner)) banner = s(j.banner);
    if (!banner) warn(`${ref}: sem banner; o site mostra o logo da casa no lugar.`);

    let sobre = recuperarHtml(s(j.sobre));
    sobre = ehHtml(sobre) ? sanitizarHtml(sobre, (m) => warn(`${ref}: ${m}`)) : sobre.split(/\n+/).filter(Boolean).map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).join('');

    const valores = [['casal', 'Casal'], ['mulher', 'Mulher'], ['homem', 'Homem']]
      .map(([k, rot]) => ({ rot, txt: s((j.valores || {})[k]) })).filter((v) => v.txt);
    const zap = (s(j.whatsapp) || (casa ? casa.whatsapp : '')).replace(/\D/g, '');
    let ingresso = s(j.link_ingresso);
    if (ingresso && !/^https?:\/\//i.test(ingresso)) { warn(`${ref}: link de ingresso precisa começar com https:// — ignorado.`); ingresso = ''; }

    ids.add(id);
    festas.push({
      id, nome, uf, regiaoNome, regiaoSlug, local, banner, bannerMed, bannerAlt: s(j.banner_alt) || `Banner da festa ${nome}`,
      tematica: s(j.tematica), destaque: j.destaque === true, sensivel: !!banner && j.banner_sensivel === true, valores, whatsapp: zap, ingresso, sobre,
      datas: futuras, proxima: futuras[0]
    });
  }
  festas.sort((a, b) => a.proxima.ini - b.proxima.ini || a.nome.localeCompare(b.nome, 'pt-BR'));
  return { festas, imagens, encerradas };
}

/* Texto curto de horário: "23h às 5h", "22h30" */
const hCurta = (h) => { const [a, b] = h.split(':').map(Number); return `${a}h${b ? pad(b) : ''}`; };
const diaMes = (iso) => `${iso.slice(8)}/${iso.slice(5, 7)}`;
export const faixaFesta = (d) => (d.dataFim ? `${diaMes(d.data)} ${hCurta(d.inicio)} a ${diaMes(d.dataFim)}${d.fim ? ` ${hCurta(d.fim)}` : ''}`
  : d.fim ? `${hCurta(d.inicio)} às ${hCurta(d.fim)}` : `a partir das ${hCurta(d.inicio)}`);
