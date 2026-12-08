// Seção "Valores" da página de cada casa: botões por dia + uma linha por público (casal, mulher, homem...).
// Os valores continuam em texto livre na planilha/JSON ("$150 Cons. $50", "$100 Cons.", "VIP"):
// aqui eles são interpretados para mostrar o preço em destaque e a consumação ao lado.
import { esc, DIAS, jsDia } from './lib.mjs';

const CURTO = { seg: 'Seg', ter: 'Ter', qua: 'Qua', qui: 'Qui', sex: 'Sex', sab: 'Sáb', dom: 'Dom' };
const NUM = '(\\d{1,5}(?:[.,]\\d{1,2})?)';
const RE_VALOR = new RegExp(`^(?:r?\\$)?\\s*${NUM}\\s*(?:(cons(?:\\.|umíve(?:l|is)|umivel|umiveis|umação|umacao)?)\\s*\\.?\\s*(?:(?:r?\\$)?\\s*${NUM})?)?\\s*\\.?$`, 'i');

const dinheiro = (n) => {
  const v = String(n).replace(',', '.');
  const num = Number(v);
  if (!Number.isFinite(num)) return `R$ ${n}`;
  return 'R$ ' + (Number.isInteger(num) ? num.toLocaleString('pt-BR') : num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
};

/* "$150 Cons. $50" → { preco: 150, consumacao: 50 }; "$100 Cons." → { preco: 100, consumivel: true }; "VIP" → { vip: true } */
export function interpretarValor(texto) {
  const t = String(texto || '').trim();
  if (!t) return null;
  if (/^(vip|free|gr[aá]tis|0800)$/i.test(t)) return { vip: true };
  const m = RE_VALOR.exec(t);
  if (!m) return { texto: t };
  const cons = !!m[2];
  return { preco: m[1], consumivel: cons && !m[3], consumacao: cons && m[3] ? m[3] : '' };
}

/* "Até 00H" → "até 0h"; "Após 23:30h" → "após 23h30" */
export function fmtCondicao(c) {
  let t = String(c || '').trim();
  if (!t) return '';
  t = t.replace(/(\d{1,2}):(\d{2})\s*h?/gi, (_, h, m) => `${+h}h${m === '00' ? '' : m}`)
    .replace(/\b(\d{1,2})\s*h\b/gi, (_, h) => `${+h}h`);
  return t.charAt(0).toLowerCase() + t.slice(1).replace(/\b(Lista|Sem|Com|Após|Até)\b/g, (w) => w.toLowerCase());
}

/* "Seg", "Sex e Sáb", "Ter a Qui", "Todos os dias" */
export function rotuloCurto(dias) {
  const idx = dias.map((d) => DIAS.indexOf(d)).sort((a, b) => a - b);
  if (idx.length === 7) return 'Todos os dias';
  const nomes = idx.map((i) => CURTO[DIAS[i]]);
  if (nomes.length === 1) return nomes[0];
  const contiguo = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  if (contiguo && nomes.length > 2) return `${nomes[0]} a ${nomes.at(-1)}`;
  return `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}`;
}

function linhaValor(v, cond, principal) {
  const cls = `vl ${principal ? 'p' : 's'}`;
  if (v.vip) return `<div class="${cls}"><span class="vip">VIP</span><span class="cond">${esc(cond || 'entrada grátis')}</span></div>`;
  if (v.texto) return `<div class="${cls}"><span class="txt">${esc(v.texto)}</span>${cond && cond.toLowerCase() !== v.texto.toLowerCase() ? `<span class="cond">${esc(cond)}</span>` : ''}</div>`;
  const extra = [cond, v.consumivel ? 'consumível' : v.consumacao ? `${dinheiro(v.consumacao)} de consumação` : ''].filter(Boolean).join(' · ');
  return `<div class="${cls}"><strong>${dinheiro(v.preco)}</strong>${extra ? `<span class="cond">${esc(extra)}</span>` : ''}</div>`;
}

const chave = (v) => JSON.stringify(v);

/* Linhas de um dia: uma por público. Se o valor é igual em todas as condições, mostra uma vez só. */
function corpoDia(rows) {
  const publicos = [['casal', 'Casal'], ['mulher', 'Mulher solteira'], ['homem', 'Homem solteiro']].map(([k, rot]) => ({ rot, pega: (r) => r[k] }));
  const extras = [];
  for (const r of rows) for (const o of r.outros || []) { const rot = o.rotulo || 'Outros'; if (!extras.includes(rot)) extras.push(rot); }
  for (const rot of extras) publicos.push({ rot, pega: (r) => (r.outros || []).filter((o) => (o.rotulo || 'Outros') === rot).map((o) => o.valor).join(' / ') });

  return publicos.map(({ rot, pega }) => {
    const itens = rows.map((r) => ({ cond: [fmtCondicao(r.condicao), r.obs].filter(Boolean).join(' · '), v: interpretarValor(pega(r)) })).filter((x) => x.v);
    if (!itens.length) return '';
    const iguais = itens.every((x) => chave(x.v) === chave(itens[0].v));
    const html = iguais ? linhaValor(itens[0].v, '', true) : itens.map((x, i) => linhaValor(x.v, x.cond, i === 0)).join('');
    return `<div class="vrow"><span class="pub">${esc(rot)}</span><div class="vals">${html}</div></div>`;
  }).join('');
}

export const AVISO_VALORES = '<div class="v-aviso"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2 1 21h22L12 2zm-1 7h2v6h-2V9zm0 8h2v2h-2v-2z"/></svg><p><strong>Podem mudar em festas e datas especiais.</strong> Valores informados pela casa: confirme antes de ir.</p></div>';
const LEGENDA = '<p class="v-legenda"><b>Consumível</b>: o valor pago vira consumo na casa. <b>Consumação</b>: parte do valor que vira consumo.</p>';

/* rows: [{ dias: ['qua'], rotulo, condicao, obs, casal, mulher, homem, outros }] (na ordem da planilha/JSON) */
export function secaoValores(rows, idCasa) {
  if (!rows.length) return '';
  // 1) separa por dia (uma linha "sex-sab" entra nos dois dias); dias especiais (Véspera de feriado) ficam à parte
  const porDia = new Map();
  const especiais = new Map();
  for (const r of rows) {
    if (r.dias.length) for (const d of r.dias) { if (!porDia.has(d)) porDia.set(d, []); porDia.get(d).push(r); }
    else { const k = r.rotulo || 'Outros dias'; if (!especiais.has(k)) especiais.set(k, []); especiais.get(k).push(r); }
  }
  // 2) junta dias da semana com valores idênticos ("Sex e Sáb")
  const grupos = [];
  for (const d of DIAS.filter((x) => porDia.has(x))) {
    const corpo = corpoDia(porDia.get(d));
    const g = grupos.find((x) => x.corpo === corpo);
    if (g) g.dias.push(d); else grupos.push({ dias: [d], corpo });
  }
  for (const g of grupos) g.rotulo = rotuloCurto(g.dias);
  for (const [rotulo, rs] of especiais) grupos.push({ dias: [], rotulo, corpo: corpoDia(rs) });
  const validos = grupos.filter((g) => g.corpo);
  if (!validos.length) return '';

  const base = `val-${String(idCasa).replace(/[^a-z0-9-]/gi, '')}`;
  const so1 = validos.length === 1;
  const tabs = so1 && !validos[0].dias.length ? '' : `<div class="v-dias" role="tablist" aria-label="Dia da semana">${validos.map((g, i) =>
    `<button type="button" role="tab" id="${base}-t${i}" aria-controls="${base}-p${i}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}"${g.dias.length ? ` data-dias="${g.dias.map(jsDia).join(',')}"` : ''}>${esc(g.rotulo)}</button>`).join('')}</div>`;
  const paineis = validos.map((g, i) =>
    (tabs ? `<div class="vpainel" role="tabpanel" id="${base}-p${i}" aria-labelledby="${base}-t${i}"${i === 0 ? '' : ' hidden'}>${g.corpo}</div>` : `<div class="vpainel">${g.corpo}</div>`)).join('');
  return `<section class="secao valores-dia"><div class="v-cab"><h2>Valores</h2>${AVISO_VALORES}</div>${tabs}${paineis}${LEGENDA}</section>`;
}
