// Guia de Swing · Classificados · Edge Function "classificados" (Supabase) · v3
//
// O que ela faz:
//   • enviar       → grava o anúncio (status "aguardando"), até 5 fotos (pasta privada) e manda o email de confirmação
//   • reenviar     → manda de novo o email de confirmação (máx. 3 vezes)
//   • fotos_edicao → devolve links temporários das fotos do anúncio recusado (para a página de edição mostrar)
//   • editar       → salva a edição feita pelo link do email de recusa (manter/remover/adicionar fotos)
//   • remover      → apaga o anúncio pelo código (e todas as fotos dele)
//   • moderar      → só para o moderador logado: aprovar, recusar com motivo, tirar do ar, apagar (manda os emails)
//
// Planos (categorias comerciais: Festas & Eventos e Serviços & Produtos):
//   padrão R$ 5,90 por 30 dias · destaque R$ 14,90 por 15 dias (topo das pesquisas).
//   Os valores e as regras ficam no SQL (04-classificados-fotos-destaque.sql); aqui só mostramos o que o banco devolve.
//
// Segredos (Edge Functions → Secrets):
//   RESEND_API_KEY    chave do Resend (resend.com, plano grátis)
//   EMAIL_REMETENTE   ex.: Guia de Swing <nao-responda@guiadeswing.com.br>   (domínio verificado no Resend)
//   SITE_URL          ex.: https://guiadeswing.com.br
//   PIX_CHAVE         chave Pix que aparece nos emails das categorias comerciais
//   PIX_FAVORECIDO    (opcional) nome de quem recebe, para a pessoa conferir antes de pagar
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já existem automaticamente em toda Edge Function.
//
// IMPORTANTE: ao criar a função, DESLIGUE "Verify JWT" (Enforce JWT verification). A própria função
// confere quem é o moderador.
//
// Contrato com o site (o que o front-end precisa mandar):
//   enviar:  { acao, email, dados: {..., destaque: true|false}, fotos: ["data:image/jpeg;base64,...", ...até 5], site, segundos }
//   editar:  { acao, token, dados, fotos: [novas], manter: [índices das fotos atuais a manter] (omitido = mantém todas) }
//   moderar: { acao, id, decisao: 'aprovar'|'recusar'|'tirar'|'apagar',
//              pago: true (obrigatório para aprovar categoria comercial ainda não paga),
//              fotos_aprovadas: [índices das fotos pendentes a publicar] (omitido = todas),
//              motivo, remover_fotos }
import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPA_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const RESEND_KEY = Deno.env.get('RESEND_API_KEY') || '';
const REMETENTE = Deno.env.get('EMAIL_REMETENTE') || 'Guia de Swing <nao-responda@guiadeswing.com.br>';
const SITE = (Deno.env.get('SITE_URL') || 'https://guiadeswing.com.br').replace(/\/+$/, '');
const PIX_CHAVE = Deno.env.get('PIX_CHAVE') || '';
const PIX_FAVORECIDO = Deno.env.get('PIX_FAVORECIDO') || '';

const PRIV = 'classificados-pendentes';
const PUB = 'classificados-fotos';
const MAX_FOTOS = 5;
const COMERCIAIS = ['Festas & Eventos', 'Serviços & Produtos'];
const db = createClient(SUPA_URL, SERVICE_KEY, { auth: { persistSession: false } });

const ORIGENS = [SITE, SITE.replace('://', '://www.'), 'http://localhost', 'http://127.0.0.1', 'null'];
function cors(req: Request) {
  const o = req.headers.get('origin') || '';
  const ok = ORIGENS.some((x) => o === x || o.startsWith(x + ':')) || /\.github\.io$/.test(o);
  return {
    'Access-Control-Allow-Origin': ok ? o : SITE,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, prefer',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}
const resp = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });
class Erro extends Error {}

async function ipHash(req: Request) {
  const ip = (req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  if (!ip) return null;
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('gds-sal:' + ip));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

async function rpc(fn: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Erro(error.message || 'Erro no banco de dados.');
  return data;
}

// ---------- Fotos: chegam como JPEG em base64 (o site já reduz e tira os dados do celular, como GPS) ----------
function lerFoto(dataUrl: unknown): Uint8Array {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl));
  if (!m) throw new Erro('A foto precisa ser uma imagem JPG, PNG ou WebP.');
  const bin = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
  if (bin.length > 2.5 * 1024 * 1024) throw new Erro('Uma das fotos ficou grande demais. Escolha outra imagem.');
  if (bin[0] !== 0xff || bin[1] !== 0xd8) throw new Erro('Arquivo de foto inválido.');
  return bin;
}
// Aceita uma lista (ou uma foto só, formato antigo). Devolve os binários, validados.
function lerFotos(entrada: unknown): Uint8Array[] {
  if (entrada == null || entrada === '') return [];
  const itens = (Array.isArray(entrada) ? entrada : [entrada]).filter(Boolean);
  if (itens.length > MAX_FOTOS) throw new Erro(`Envie no máximo ${MAX_FOTOS} fotos.`);
  const bins = itens.map(lerFoto);
  if (bins.reduce((s, x) => s + x.length, 0) > 10 * 1024 * 1024) throw new Erro('As fotos somam mais de 10 MB. Escolha imagens menores.');
  return bins;
}
const nomeFoto = (id: string) => `${id}-${crypto.randomUUID().slice(0, 8)}.jpg`;

async function subir(bucket: string, caminho: string, bin: Uint8Array) {
  const { error } = await db.storage.from(bucket).upload(caminho, bin, { contentType: 'image/jpeg', upsert: true });
  if (error) throw new Erro('Não foi possível salvar a foto. Tente de novo.');
}
async function apagarVarias(bucket: string, caminhos?: (string | null | undefined)[] | null) {
  const lista = [...new Set((caminhos || []).filter(Boolean))] as string[];
  if (lista.length) await db.storage.from(bucket).remove(lista);
}
// Sobe várias fotos; se alguma falhar, apaga as que já subiram.
async function subirVarias(bucket: string, id: string, bins: Uint8Array[]) {
  const nomes: string[] = [];
  try {
    for (const bin of bins) { const n = nomeFoto(id); await subir(bucket, n, bin); nomes.push(n); }
  } catch (e) { await apagarVarias(bucket, nomes); throw e; }
  return nomes;
}
// Grava a lista de fotos pendentes (foto_pendente continua sendo a primeira, por compatibilidade)
async function gravarPrivadas(id: string, nomes: string[]) {
  const { error } = await db.from('classificados').update({ fotos_privadas: nomes, foto_pendente: nomes[0] ?? null }).eq('id', id);
  if (error) throw new Erro('Não foi possível salvar as fotos. Tente de novo.');
}

// ---------- Plano e Pix ----------
type Plano = { id: string; comercial: boolean; destaque: boolean; valor_centavos: number; pago?: boolean };
const reais = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const refPix = (id: string) => 'GDS-' + id.replace(/-/g, '').slice(0, 8).toUpperCase();
const dataBR = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' });
const nomePlano = (destaque: boolean) => destaque ? 'Anúncio em Destaque (topo das pesquisas por 15 dias)' : 'Publicação padrão (30 dias)';

// ---------- Emails ----------
const escH = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
function modelo(titulo: string, blocos: string) {
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#E6E1E0;font-family:Arial,Helvetica,sans-serif;color:#1C1C20">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#E6E1E0;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="height:6px;background:#DD0210"></td></tr>
<tr><td style="padding:26px 28px 8px;font-size:22px;font-weight:bold">guia de <span style="color:#DD0210">swing</span></td></tr>
<tr><td style="padding:6px 28px 4px;font-size:20px;font-weight:bold">${escH(titulo)}</td></tr>
<tr><td style="padding:8px 28px 28px;font-size:15px;line-height:1.55">${blocos}</td></tr>
<tr><td style="padding:16px 28px;background:#F6F4F3;font-size:12px;color:#5E5B5C">Você recebeu este email porque um anúncio foi enviado aos classificados do Guia de Swing com este endereço. Conteúdo para maiores de 18 anos. Não responda: esta caixa não é lida.</td></tr>
</table></td></tr></table></body></html>`;
}
const botao = (href: string, txt: string) =>
  `<p style="margin:22px 0"><a href="${escH(href)}" style="display:inline-block;background:#DD0210;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 22px;border-radius:10px">${escH(txt)}</a></p>`;
const p = (html: string, extra = '') => `<p style="margin:0 0 12px${extra}">${html}</p>`;
const nota = (html: string) => p(html, ';font-size:13px;color:#5E5B5C');

// Bloco de pagamento Pix (só para categorias comerciais)
function pixHtml(pl: Plano) {
  if (!PIX_CHAVE) console.error('PIX_CHAVE não configurada: o email sairá sem a chave Pix.');
  return `<div style="border:1px solid #E6E1E0;background:#F6F4F3;padding:14px 16px;border-radius:10px;margin:0 0 14px">
<strong>Pagamento via Pix</strong><br>
Plano: ${escH(nomePlano(pl.destaque))}<br>
Valor: <strong>${escH(reais(pl.valor_centavos))}</strong><br>
${PIX_CHAVE ? `Chave Pix: <strong>${escH(PIX_CHAVE)}</strong>${PIX_FAVORECIDO ? ` (${escH(PIX_FAVORECIDO)})` : ''}<br>` : ''}
Na mensagem do Pix, escreva o código <strong>${escH(refPix(pl.id))}</strong> para identificarmos seu pagamento. Não precisa enviar comprovante.<br>
<span style="font-size:13px;color:#5E5B5C">O anúncio só vai ao ar depois da aprovação da moderação e do recebimento do Pix. Os dias do plano começam a contar quando o anúncio é publicado.</span></div>`;
}
const pixTexto = (pl: Plano) =>
  `\n\nPAGAMENTO VIA PIX\nPlano: ${nomePlano(pl.destaque)}\nValor: ${reais(pl.valor_centavos)}\n${PIX_CHAVE ? `Chave Pix: ${PIX_CHAVE}${PIX_FAVORECIDO ? ` (${PIX_FAVORECIDO})` : ''}\n` : ''}Na mensagem do Pix, escreva o código ${refPix(pl.id)}. Não precisa enviar comprovante.\nO anúncio só vai ao ar depois da aprovação da moderação e do recebimento do Pix. Os dias do plano começam a contar quando ele é publicado.`;

async function enviarEmail(para: string, assunto: string, html: string, texto: string) {
  if (!RESEND_KEY) throw new Erro('Envio de email não configurado (falta RESEND_API_KEY).');
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: REMETENTE, to: [para], subject: assunto, html, text: texto }),
  });
  if (!r.ok) { console.error('Resend', r.status, await r.text()); throw new Erro('Não foi possível enviar o email agora.'); }
}

function emailConfirmacao(email: string, titulo: string, token: string, pl: Plano) {
  const link = `${SITE}/classificados/confirmar/?t=${token}`;
  const importante = pl.comercial
    ? '<strong>Importante:</strong> a confirmação não garante a publicação. Nossa equipe confere se o anúncio segue as regras e se o Pix foi recebido, e você recebe a resposta neste email, normalmente em até 24 horas.'
    : '<strong>Importante:</strong> a confirmação não garante a publicação. Nossa equipe confere se o anúncio segue as regras e você recebe a resposta neste email, normalmente em até 24 horas.';
  const importanteTxt = pl.comercial
    ? 'A confirmação não garante a publicação: o anúncio ainda passa pela moderação e depende do recebimento do Pix.'
    : 'A confirmação não garante a publicação: o anúncio ainda passa pela moderação.';
  return enviarEmail(email, 'Confirme seu anúncio no Guia de Swing', modelo('Confirme seu email', [
    p(`Recebemos o anúncio <strong>“${escH(titulo)}”</strong>. Para enviá-lo para a moderação, confirme que este email é seu:`),
    botao(link, 'Confirmar meu anúncio'),
    pl.comercial ? p('Como este anúncio é de uma categoria comercial, ele tem uma taxa de publicação:') + pixHtml(pl) : '',
    nota(importante),
    nota('Não foi você? Ignore esta mensagem e nada será publicado. O link vale por 48 horas.'),
  ].join('')), `Recebemos o anúncio "${titulo}". Confirme seu email para enviá-lo à moderação: ${link}${pl.comercial ? pixTexto(pl) : ''}\n\n${importanteTxt} O link vale por 48 horas.`);
}

type Aprovado = { id: string; comercial: boolean; destaque: boolean; expira_em: string; dias: number };
function emailAprovado(email: string, titulo: string, codigo: string, i: Aprovado) {
  const ver = `${SITE}/classificados/anuncio/?id=${i.id}`, lista = `${SITE}/classificados/`;
  const rem = `${SITE}/classificados/anunciar/?remover=${codigo}`;
  const ate = dataBR(i.expira_em);
  const duracao = i.destaque
    ? `Ele aparece <strong>em destaque</strong>, no topo das pesquisas, por ${i.dias} dias (até ${ate}).`
    : `Ele fica no ar por ${i.dias} dias (até ${ate}).`;
  const duracaoTxt = i.destaque
    ? `Ele aparece em destaque, no topo das pesquisas, por ${i.dias} dias (até ${ate}).`
    : `Ele fica no ar por ${i.dias} dias (até ${ate}).`;
  return enviarEmail(email, 'Seu anúncio está no ar', modelo('Seu anúncio foi aprovado', [
    p(`O anúncio <strong>“${escH(titulo)}”</strong> foi aprovado e já aparece nos classificados. ${duracao}`),
    i.comercial ? p('Recebemos o seu Pix. Obrigado!') : '',
    botao(ver, 'Ver meu anúncio'),
    p(`Ou veja todos os <a href="${escH(lista)}" style="color:#B50009">classificados</a>.`),
    p('Quando quiser tirar o anúncio do ar, use este link:'),
    p(`<a href="${escH(rem)}" style="color:#B50009">Remover meu anúncio</a> &nbsp;·&nbsp; código: <strong>${escH(codigo)}</strong>`),
    nota('Dica de segurança: converse com calma, nunca envie dinheiro e combine o primeiro encontro em local público.'),
  ].join('')), `O anúncio "${titulo}" foi aprovado e está no ar. ${duracaoTxt}${i.comercial ? '\nRecebemos o seu Pix. Obrigado!' : ''}\n\nVer o anúncio: ${ver}\nClassificados: ${lista}\n\nPara remover: ${rem} (código ${codigo})`);
}

function emailRecusado(email: string, titulo: string, motivo: string, token: string, pl: Plano) {
  const link = `${SITE}/classificados/anunciar/?editar=${token}`;
  const pagoHtml = pl.pago
    ? p(`O seu Pix (código <strong>${escH(refPix(pl.id))}</strong>) já foi recebido e continua valendo para o reenvio deste anúncio. Não pague de novo.`)
    : pixHtml(pl);
  const pagoTxt = pl.pago
    ? `\n\nO seu Pix (código ${refPix(pl.id)}) já foi recebido e continua valendo para o reenvio deste anúncio. Não pague de novo.`
    : pixTexto(pl);
  return enviarEmail(email, 'Seu anúncio precisa de ajustes', modelo('Seu anúncio não foi publicado', [
    p(`O anúncio <strong>“${escH(titulo)}”</strong> não foi aprovado pela moderação.`),
    `<div style="border-left:4px solid #DD0210;background:#FDECEE;padding:12px 16px;border-radius:0 10px 10px 0;margin:0 0 14px"><strong>Motivo:</strong> ${escH(motivo)}</div>`,
    p('Você pode corrigir e reenviar. Não precisa confirmar o email de novo.'),
    botao(link, 'Editar meu anúncio'),
    pl.comercial ? pagoHtml : '',
    nota('O link de edição vale por 7 dias. Se não quiser mais anunciar, é só ignorar este email.'),
  ].join('')), `O anúncio "${titulo}" não foi aprovado.\nMotivo: ${motivo}\n\nEdite e reenvie em até 7 dias: ${link}${pl.comercial ? pagoTxt : ''}`);
}
const mascarar = (e: string) => e.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + '•'.repeat(Math.min(b.length, 6)) + c);

// ---------- Ações ----------
async function enviar(req: Request, b: any) {
  // armadilha para robôs: finge sucesso e não grava nada
  if (b.site || Number(b.segundos || 0) < 3) return { ok: true, id: crypto.randomUUID(), email: '' };
  const fotos = lerFotos(b.fotos ?? b.foto); // "foto" (uma só) continua aceito
  const r = await rpc('cls_criar', { p_dados: b.dados || {}, p_email: b.email, p_ip_hash: await ipHash(req) });
  let nomes: string[] = [];
  try {
    if (fotos.length) { nomes = await subirVarias(PRIV, r.id, fotos); await gravarPrivadas(r.id, nomes); }
  } catch (e) {
    await apagarVarias(PRIV, nomes);
    await db.from('classificados').delete().eq('id', r.id); // não deixa anúncio pela metade
    throw e;
  }
  const plano: Plano = { id: r.id, comercial: r.comercial, destaque: r.destaque, valor_centavos: r.valor_centavos };
  let aviso = '';
  try { await emailConfirmacao(r.email, r.titulo, r.token, plano); } catch (e) { aviso = (e as Error).message + ' Use o botão “Reenviar email”.'; }
  return {
    ok: true, id: r.id, email: mascarar(r.email), aviso,
    comercial: r.comercial, destaque: r.destaque, valor_centavos: r.valor_centavos,
    referencia_pix: r.comercial ? refPix(r.id) : null,
  };
}

async function reenviar(b: any) {
  const r = await rpc('cls_reenviar', { p_id: b.id });
  await emailConfirmacao(r.email, r.titulo, r.token, { id: r.id, comercial: r.comercial, destaque: r.destaque, valor_centavos: r.valor_centavos });
  return { ok: true };
}

async function fotosDaEdicao(token: string) {
  const r = await rpc('cls_fotos_edicao', { p_token: token });
  if (!r) throw new Erro('Este link de edição expirou ou já foi usado.');
  return { id: r.id as string, fotos: (r.fotos || []) as string[] };
}

// Links temporários (1 hora) das fotos do anúncio recusado, para a página de edição mostrar as miniaturas
async function fotosEdicao(b: any) {
  const { fotos } = await fotosDaEdicao(String(b.token || ''));
  if (!fotos.length) return { ok: true, fotos: [] };
  const { data, error } = await db.storage.from(PRIV).createSignedUrls(fotos, 3600);
  if (error) throw new Erro('Não foi possível carregar as fotos.');
  return { ok: true, fotos: (data || []).map((d, indice) => ({ indice, url: d.signedUrl })) };
}

async function editar(req: Request, b: any) {
  const token = String(b.token || '');
  const { id, fotos: atuais } = await fotosDaEdicao(token);

  let manter = atuais;
  if (Array.isArray(b.manter)) { const idx = b.manter.map(Number); manter = atuais.filter((_, i) => idx.includes(i)); }
  else if (b.remover_fotos || b.remover_foto) manter = [];

  const novas = lerFotos(b.fotos ?? b.foto);
  if (manter.length + novas.length > MAX_FOTOS) throw new Erro(`Um anúncio pode ter no máximo ${MAX_FOTOS} fotos.`);

  const enviadas = await subirVarias(PRIV, id, novas);
  try {
    await rpc('cls_editar', { p_token: token, p_dados: b.dados || {}, p_ip_hash: await ipHash(req) });
  } catch (e) { await apagarVarias(PRIV, enviadas); throw e; }

  await apagarVarias(PRIV, atuais.filter((x) => !manter.includes(x)));
  await gravarPrivadas(id, [...manter, ...enviadas]);
  return { ok: true };
}

async function remover(req: Request, b: any) {
  const r = await rpc('cls_remover', { p_codigo: String(b.codigo || ''), p_ip_hash: await ipHash(req) });
  if (!r) return { ok: false };
  await apagarVarias(PRIV, [...(r.fotos_privadas || []), r.foto_pendente]);
  await apagarVarias(PUB, [...(r.fotos_publicas || []), r.foto_publica]);
  return { ok: true };
}

async function moderar(req: Request, b: any) {
  const auth = req.headers.get('authorization') || '';
  const { data: u } = await db.auth.getUser(auth.replace(/^Bearer\s+/i, ''));
  if (!u?.user) throw new Erro('Faça login de novo.');
  const userDb = createClient(SUPA_URL, Deno.env.get('SUPABASE_ANON_KEY') || SERVICE_KEY, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: ehMod } = await userDb.rpc('eh_moderador');
  if (ehMod !== true) throw new Erro('Acesso só para moderadores.');

  const { data: a, error } = await db.from('classificados').select('*').eq('id', b.id).maybeSingle();
  if (error || !a) throw new Erro('Anúncio não encontrado.');
  let emailOk = true;
  const tentar = async (f: () => Promise<void>) => { if (!a.email) return; try { await f(); } catch (e) { emailOk = false; console.error(e); } };
  const priv: string[] = a.fotos_privadas || [];
  const pubs: string[] = a.fotos_publicas || [];

  if (b.decisao === 'aprovar') {
    const comercial = COMERCIAIS.includes(a.categoria);
    if (comercial && b.pago !== true && !a.pago_em) throw new Erro('Confirme o recebimento do Pix antes de aprovar este anúncio.');

    // fotos pendentes escolhidas pelo moderador (por padrão, todas) viram públicas
    let publicar = pubs;
    let novas: string[] = [];
    if (priv.length) {
      const idx = Array.isArray(b.fotos_aprovadas) ? b.fotos_aprovadas.map(Number) : null;
      const escolhidas = idx ? priv.filter((_, i) => idx.includes(i)) : priv;
      try {
        for (const caminho of escolhidas) {
          const { data: arq, error: e2 } = await db.storage.from(PRIV).download(caminho);
          if (e2 || !arq) throw new Erro('Não foi possível ler uma das fotos pendentes.');
          const n = nomeFoto(a.id);
          await subir(PUB, n, new Uint8Array(await arq.arrayBuffer()));
          novas.push(n);
        }
      } catch (e) { await apagarVarias(PUB, novas); throw e; }
      publicar = novas;
    }
    let r;
    try { r = await rpc('cls_aprovar', { p_id: a.id, p_fotos_publicas: publicar, p_pago: b.pago === true }); }
    catch (e) { await apagarVarias(PUB, novas); throw e; }
    if (priv.length) {
      await apagarVarias(PUB, pubs); // versões públicas antigas, se havia
      await apagarVarias(PRIV, priv); // todas as pendentes (aprovadas ou descartadas) saem da pasta privada
    }
    await tentar(() => emailAprovado(a.email, r.titulo, r.codigo, { id: a.id, comercial: r.comercial, destaque: r.destaque, expira_em: r.expira_em, dias: r.dias }));
  } else if (b.decisao === 'recusar') {
    const motivo = String(b.motivo || '').trim();
    if (motivo.length < 5) throw new Erro('Escreva o motivo da recusa.');
    // fotos que estavam públicas voltam para a pasta privada (para a pessoa poder mantê-las na edição)
    let fica = [...priv];
    const copiadas: string[] = [];
    for (const caminho of pubs) {
      const { data: arq } = await db.storage.from(PUB).download(caminho);
      if (arq) { const n = nomeFoto(a.id); await subir(PRIV, n, new Uint8Array(await arq.arrayBuffer())); copiadas.push(n); }
    }
    fica = [...fica, ...copiadas];
    let r;
    try { r = await rpc('cls_recusar', { p_id: a.id, p_motivo: motivo }); }
    catch (e) { await apagarVarias(PRIV, copiadas); throw e; }
    await apagarVarias(PUB, pubs);
    if (b.remover_fotos || b.remover_foto) { await apagarVarias(PRIV, fica); fica = []; }
    await gravarPrivadas(a.id, fica);
    await tentar(() => emailRecusado(a.email, r.titulo, r.motivo, r.token, { id: a.id, comercial: r.comercial, destaque: r.destaque, valor_centavos: r.valor_centavos, pago: r.pago }));
  } else if (b.decisao === 'tirar') {
    await db.from('classificados').update({ status: 'pendente' }).eq('id', a.id);
  } else if (b.decisao === 'apagar') {
    await apagarVarias(PRIV, [...priv, a.foto_pendente]);
    await apagarVarias(PUB, [...pubs, a.foto_publica]);
    await db.from('classificados').delete().eq('id', a.id);
  } else {
    throw new Erro('Ação inválida.');
  }
  return { ok: true, email: a.email ? emailOk : null };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return resp(req, { erro: 'Use POST.' }, 405);
  try {
    const b = await req.json();
    switch (b.acao) {
      case 'enviar': return resp(req, await enviar(req, b));
      case 'reenviar': return resp(req, await reenviar(b));
      case 'fotos_edicao': return resp(req, await fotosEdicao(b));
      case 'editar': return resp(req, await editar(req, b));
      case 'remover': return resp(req, await remover(req, b));
      case 'moderar': return resp(req, await moderar(req, b));
      default: return resp(req, { erro: 'Ação inválida.' }, 400);
    }
  } catch (e) {
    const msg = e instanceof Erro ? e.message : 'Erro inesperado. Tente de novo em instantes.';
    if (!(e instanceof Erro)) console.error(e);
    return resp(req, { erro: msg }, 400);
  }
});
