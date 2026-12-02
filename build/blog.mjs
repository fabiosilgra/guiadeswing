// Blog: um artigo por arquivo em dados/blog/**/<slug>.json (gerado por ferramentas/post.html)
import fs from 'node:fs';
import path from 'node:path';
import { decodificarImagem, listarJson, sanitizarHtml, textoPuro, recuperarHtml, ehHtml } from './casas.mjs';

const s = (v) => String(v ?? '').trim();
export const slugBlog = (t) => s(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const RESERVADOS = new Set(['categoria', 'pagina', 'feed']);
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const dataBR = (iso) => { const [a, m, d] = String(iso).split('-'); return `${+d} de ${MESES[+m - 1]} de ${a}`; };
const dataOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));

/* Acrescenta id aos títulos (para o índice "Neste artigo" e links diretos) */
export function prepararCorpo(html) {
  const toc = [], usados = new Set();
  const out = html.replace(/<(h2|h3)>([\s\S]*?)<\/\1>/g, (m, tag, inner) => {
    const txt = textoPuro(inner);
    let id = slugBlog(txt).slice(0, 60) || 'secao', k = 2;
    while (usados.has(id)) id = `${id.slice(0, 56)}-${k++}`;
    usados.add(id);
    if (tag === 'h2') toc.push({ id, txt });
    return `<${tag} id="${id}">${inner}</${tag}>`;
  });
  return { html: out, toc };
}

export function lerPosts(dir, warn, hoje) {
  const posts = [], imagens = []; let agendados = 0;
  if (!fs.existsSync(dir)) return { posts, imagens, categorias: [], agendados };
  const slugs = new Set();
  for (const f of listarJson(dir)) {
    let j;
    try { j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); }
    catch (e) { warn(`dados/blog/${f}: arquivo inválido (${e.message}).`); continue; }
    if (j.publicar === false) continue;
    const titulo = s(j.titulo);
    const slug = slugBlog(j.slug || titulo);
    const ref = `Blog "${titulo || f}"`;
    if (!titulo || !slug) { warn(`dados/blog/${f}: sem título — ignorado.`); continue; }
    if (RESERVADOS.has(slug)) { warn(`${ref}: o endereço "${slug}" é reservado; troque o slug.`); continue; }
    if (slugs.has(slug)) { warn(`${ref}: endereço "${slug}" repetido — ignorado.`); continue; }
    const data = s(j.data);
    if (!dataOk(data)) { warn(`${ref}: data de publicação inválida (use AAAA-MM-DD) — ignorado.`); continue; }
    if (data > hoje) { agendados++; continue; } // publicação agendada: entra quando a data chegar
    slugs.add(slug);
    let conteudo = recuperarHtml(s(j.conteudo));
    conteudo = ehHtml(conteudo) ? sanitizarHtml(conteudo, (m) => warn(`${ref}: ${m}`)) : conteudo.split(/\n+/).filter(Boolean).map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).join('');
    if (!conteudo) { warn(`${ref}: sem conteúdo — ignorado.`); continue; }
    const texto = textoPuro(conteudo);
    const palavras = texto ? texto.split(/\s+/).length : 0;
    const corpo = prepararCorpo(conteudo);
    let capa = s(j.capa);
    if (j.capa_dados) {
      const img = decodificarImagem(j.capa_dados, 700 * 1024);
      if (img) { capa = `assets/blog/${slug}/capa.${img.ext}`; imagens.push({ rel: capa, buf: img.buf }); }
      else warn(`${ref}: a imagem de capa é inválida ou grande demais — ignorada.`);
    }
    const categoria = s(j.categoria) || 'Geral';
    const desc = s(j.descricao_seo) || s(j.resumo);
    if (titulo.length > 65) warn(`${ref}: título com ${titulo.length} letras; o Google corta perto de 60.`);
    if (!s(j.descricao_seo)) warn(`${ref}: sem "descrição para o Google"; usei o resumo.`);
    else if (desc.length > 160 || desc.length < 70) warn(`${ref}: descrição para o Google com ${desc.length} letras (ideal 120 a 155).`);
    if (palavras < 600) warn(`${ref}: texto curto (${palavras} palavras). Artigos de 1.000 a 1.800 palavras costumam ranquear melhor.`);
    if (!/<h2/i.test(conteudo)) warn(`${ref}: sem subtítulos H2.`);
    if (capa && !s(j.capa_alt)) warn(`${ref}: capa sem texto alternativo (capa_alt).`);
    const faq = (Array.isArray(j.faq) ? j.faq : []).map((q) => ({ p: s(q.p), r: s(q.r) })).filter((q) => q.p && q.r);
    posts.push({
      slug, titulo, resumo: s(j.resumo) || texto.slice(0, 160), desc, categoria, catSlug: slugBlog(categoria), palavraChave: s(j.palavra_chave),
      autor: s(j.autor) || 'Equipe Guia de Swing', data, atualizado: dataOk(s(j.atualizado_em)) ? s(j.atualizado_em) : data,
      capa, capaAlt: s(j.capa_alt) || titulo, html: corpo.html, toc: corpo.toc, palavras, minutos: Math.max(1, Math.round(palavras / 200)),
      faq, casas: (Array.isArray(j.casas) ? j.casas : []).map(s).filter(Boolean), tags: (Array.isArray(j.tags) ? j.tags : []).map(s).filter(Boolean)
    });
  }
  posts.sort((a, b) => b.data.localeCompare(a.data) || a.slug.localeCompare(b.slug));
  const cat = new Map();
  for (const p of posts) { const c = cat.get(p.catSlug) || { slug: p.catSlug, nome: p.categoria, n: 0 }; c.n++; cat.set(p.catSlug, c); }
  return { posts, imagens, categorias: [...cat.values()].sort((a, b) => b.n - a.n || a.nome.localeCompare(b.nome)), agendados };
}
