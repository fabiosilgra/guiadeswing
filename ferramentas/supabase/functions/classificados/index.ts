// Guia de Swing · Classificados · Edge Function "classificados" (Supabase)
//
// O que ela faz:
//   • enviar   → grava o anúncio (status "aguardando"), a foto (pasta privada) e manda o email de confirmação
//   • reenviar → manda de novo o email de confirmação (máx. 3 vezes)
//   • editar   → salva a edição feita pelo link do email de recusa e devolve o anúncio para a moderação
//   • remover  → apaga o anúncio pelo código (e as fotos dele)
//   • moderar  → só para o moderador logado: aprovar, recusar com motivo, tirar do ar, apagar (manda os emails)
//
// Segredos (Edge Functions → Secrets):
//   RESEND_API_KEY   chave do Resend (resend.com, plano grátis)
//   EMAIL_REMETENTE  ex.: Guia de Swing <nao-responda@guiadeswing.com.br>   (domínio verificado no Resend)
//   SITE_URL         ex.: https://guiadeswing.com.br
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já existem automaticamente em toda Edge Function.
//
// IMPORTANTE: ao criar a função, DESLIGUE "Verify JWT" (Enforce JWT verification). A própria função
// confere quem é o moderador.
import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPA_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const RESEND_KEY = Deno.env.get('RESEND_API_KEY') || '';
const REMETENTE = Deno.env.get('EMAIL_REMETENTE') || 'Guia de Swing <nao-responda@guiadeswing.com.br>';
const SITE = (Deno.env.get('SITE_URL') || 'https://guiadeswing.com.br').replace(/\/+$/, '');

const PRIV = 'classificados-pendentes';
const PUB = 'classificados-fotos';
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

// ---------- Foto: chega como JPEG em base64 (o site já reduz e tira os dados do celular, como GPS) ----------
function lerFoto(dataUrl: unknown): Uint8Array | null {
  if (!dataUrl) return null;
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl));
  if (!m) throw new Erro('A foto precisa ser uma imagem JPG, PNG ou WebP.');
  const bin = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
  if (bin.length > 2.5 * 1024 * 1024) throw new Erro('A foto ficou grande demais. Escolha outra imagem.');
  if (bin[0] !== 0xff || bin[1] !== 0xd8) throw new Erro('Arquivo de foto inválido.');
  return bin;
}
async function subir(bucket: string, caminho: string, bin: Uint8Array) {
  const { error } = await db.storage.from(bucket).upload(caminho, bin, { contentType: 'image/jpeg', upsert: true });
  if (error) throw new Erro('Não foi possível salvar a foto. Tente de novo.');
}
async function apagar(bucket: string, caminho?: string | null) {
  if (caminho) await db.storage.from(bucket).remove([caminho]);
}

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

async function enviarEmail(para: string, assunto: string, html: string, texto: string) {
  if (!RESEND_KEY) throw new Erro('Envio de email não configurado (falta RESEND_API_KEY).');
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: REMETENTE, to: [para], subject: assunto, html, text: texto }),
  });
  if (!r.ok) { console.error('Resend', r.status, await r.text()); throw new Erro('Não foi possível enviar o email agora.'); }
}

function emailConfirmacao(email: string, titulo: string, token: string) {
  const link = `${SITE}/classificados/confirmar/?t=${token}`;
  return enviarEmail(email, 'Confirme seu anúncio no Guia de Swing', modelo('Confirme seu email', [
    p(`Recebemos o anúncio <strong>“${escH(titulo)}”</strong>. Para enviá-lo para a moderação, confirme que este email é seu:`),
    botao(link, 'Confirmar meu anúncio'),
    nota('<strong>Importante:</strong> a confirmação não garante a publicação. Nossa equipe confere se o anúncio segue as regras e você recebe a resposta neste email, normalmente em até 24 horas.'),
    nota('Não foi você? Ignore esta mensagem e nada será publicado. O link vale por 48 horas.'),
  ].join('')), `Recebemos o anúncio "${titulo}". Confirme seu email para enviá-lo à moderação: ${link}\n\nA confirmação não garante a publicação: o anúncio ainda passa pela moderação. O link vale por 48 horas.`);
}
function emailAprovado(email: string, titulo: string, codigo: string) {
  const ver = `${SITE}/classificados/`, rem = `${SITE}/classificados/anunciar/?remover=${codigo}`;
  return enviarEmail(email, 'Seu anúncio está no ar', modelo('Seu anúncio foi aprovado', [
    p(`O anúncio <strong>“${escH(titulo)}”</strong> foi aprovado e já aparece nos classificados. Ele fica no ar por 30 dias.`),
    botao(ver, 'Ver os classificados'),
    p('Quando quiser tirar o anúncio do ar, use este link:'),
    p(`<a href="${escH(rem)}" style="color:#B50009">Remover meu anúncio</a> &nbsp;·&nbsp; código: <strong>${escH(codigo)}</strong>`),
    nota('Dica de segurança: converse com calma, nunca envie dinheiro e combine o primeiro encontro em local público.'),
  ].join('')), `O anúncio "${titulo}" foi aprovado e está no ar por 30 dias: ${ver}\n\nPara remover: ${rem} (código ${codigo})`);
}
function emailRecusado(email: string, titulo: string, motivo: string, token: string) {
  const link = `${SITE}/classificados/anunciar/?editar=${token}`;
  return enviarEmail(email, 'Seu anúncio precisa de ajustes', modelo('Seu anúncio não foi publicado', [
    p(`O anúncio <strong>“${escH(titulo)}”</strong> não foi aprovado pela moderação.`),
    `<div style="border-left:4px solid #DD0210;background:#FDECEE;padding:12px 16px;border-radius:0 10px 10px 0;margin:0 0 14px"><strong>Motivo:</strong> ${escH(motivo)}</div>`,
    p('Você pode corrigir e reenviar. Não precisa confirmar o email de novo.'),
    botao(link, 'Editar meu anúncio'),
    nota('O link de edição vale por 7 dias. Se não quiser mais anunciar, é só ignorar este email.'),
  ].join('')), `O anúncio "${titulo}" não foi aprovado.\nMotivo: ${motivo}\n\nEdite e reenvie em até 7 dias: ${link}`);
}
const mascarar = (e: string) => e.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + '•'.repeat(Math.min(b.length, 6)) + c);

// ---------- Ações ----------
async function enviar(req: Request, b: any) {
  // armadilha para robôs: finge sucesso e não grava nada
  if (b.site || Number(b.segundos || 0) < 3) return { ok: true, id: crypto.randomUUID(), email: '' };
  const foto = lerFoto(b.foto);
  const r = await rpc('cls_criar', { p_dados: b.dados || {}, p_email: b.email, p_ip_hash: await ipHash(req) });
  if (foto) {
    const caminho = `${r.id}.jpg`;
    await subir(PRIV, caminho, foto);
    await db.from('classificados').update({ foto_pendente: caminho }).eq('id', r.id);
  }
  let aviso = '';
  try { await emailConfirmacao(r.email, r.titulo, r.token); } catch (e) { aviso = (e as Error).message + ' Use o botão “Reenviar email”.'; }
  return { ok: true, id: r.id, email: mascarar(r.email), aviso };
}

async function reenviar(b: any) {
  const r = await rpc('cls_reenviar', { p_id: b.id });
  await emailConfirmacao(r.email, r.titulo, r.token);
  return { ok: true };
}

async function editar(req: Request, b: any) {
  const foto = lerFoto(b.foto);
  const r = await rpc('cls_editar', { p_token: String(b.token || ''), p_dados: b.dados || {}, p_ip_hash: await ipHash(req) });
  if (foto) {
    const caminho = `${r.id}.jpg`;
    await subir(PRIV, caminho, foto);
    await db.from('classificados').update({ foto_pendente: caminho }).eq('id', r.id);
  } else if (b.remover_foto && r.foto_pendente) {
    await apagar(PRIV, r.foto_pendente);
    await db.from('classificados').update({ foto_pendente: null }).eq('id', r.id);
  }
  return { ok: true };
}

async function remover(req: Request, b: any) {
  const r = await rpc('cls_remover', { p_codigo: String(b.codigo || ''), p_ip_hash: await ipHash(req) });
  if (!r) return { ok: false };
  await apagar(PRIV, r.foto_pendente);
  await apagar(PUB, r.foto_publica);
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

  if (b.decisao === 'aprovar') {
    let pub: string | null = a.foto_publica;
    if (a.foto_pendente) {
      const { data: arq, error: e2 } = await db.storage.from(PRIV).download(a.foto_pendente);
      if (e2 || !arq) throw new Erro('Não foi possível ler a foto pendente.');
      pub = `${a.id}-${crypto.randomUUID().slice(0, 8)}.jpg`;
      await subir(PUB, pub, new Uint8Array(await arq.arrayBuffer()));
      if (a.foto_publica && a.foto_publica !== pub) await apagar(PUB, a.foto_publica);
      await apagar(PRIV, a.foto_pendente);
      await db.from('classificados').update({ foto_pendente: null }).eq('id', a.id);
    }
    const r = await rpc('cls_aprovar', { p_id: a.id, p_foto_publica: pub });
    await tentar(() => emailAprovado(a.email, r.titulo, r.codigo));
  } else if (b.decisao === 'recusar') {
    // se a foto já estava pública, ela volta para a pasta privada (para a pessoa poder manter na edição)
    if (a.foto_publica) {
      if (!a.foto_pendente) {
        const { data: arq } = await db.storage.from(PUB).download(a.foto_publica);
        if (arq) { await subir(PRIV, `${a.id}.jpg`, new Uint8Array(await arq.arrayBuffer())); await db.from('classificados').update({ foto_pendente: `${a.id}.jpg` }).eq('id', a.id); }
      }
      await apagar(PUB, a.foto_publica);
    }
    if (b.remover_foto) {
      await apagar(PRIV, a.foto_pendente || `${a.id}.jpg`);
      await db.from('classificados').update({ foto_pendente: null }).eq('id', a.id);
    }
    const r = await rpc('cls_recusar', { p_id: a.id, p_motivo: String(b.motivo || '') });
    await tentar(() => emailRecusado(a.email, r.titulo, r.motivo, r.token));
  } else if (b.decisao === 'tirar') {
    await db.from('classificados').update({ status: 'pendente' }).eq('id', a.id);
  } else if (b.decisao === 'apagar') {
    await apagar(PRIV, a.foto_pendente);
    await apagar(PUB, a.foto_publica);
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
