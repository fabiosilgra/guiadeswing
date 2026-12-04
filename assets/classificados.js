/* Guia de Swing — Classificados Liberais (Supabase). Só roda onde existir [data-cls]. */
(function () {
  'use strict';
  var C = window.GDS_CLS;
  if (!C || !C.url || !C.key) return;
  var BASE = C.url.replace(/^(https?:\/\/[^\/]+).*$/, '$1') + '/rest/v1/';
  var H = { apikey: C.key, 'Content-Type': 'application/json' };
  if (/^eyJ/.test(C.key)) H.Authorization = 'Bearer ' + C.key; /* chaves novas (sb_publishable_...) não vão como Bearer */
  var ROOT = document.body.getAttribute('data-root') || '/';
  var UFS = C.ufs || {};

  function api(path, opts) {
    opts = opts || {};
    opts.headers = H;
    return fetch(BASE + path, opts).then(function (r) {
      return r.text().then(function (t) {
        var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
        if (!r.ok) { var err = new Error((j && j.message) || 'Erro ao falar com o servidor.'); err.status = r.status; throw err; }
        return j;
      });
    });
  }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function dataBR(iso) { var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('pt-BR'); }
  function linkContato(tipo, v) {
    if (tipo === 'Telegram') return 'https://t.me/' + encodeURIComponent(v);
    if (tipo === 'WhatsApp') return 'https://wa.me/' + encodeURIComponent(v);
    if (tipo === 'Instagram') return 'https://www.instagram.com/' + encodeURIComponent(v);
    if (tipo === 'E-mail') return 'mailto:' + v;
    return null;
  }
  function rotuloContato(tipo, v) { return (tipo === 'Telegram' || tipo === 'Instagram') ? '@' + v : v; }

  function card(a) {
    var c = el('article', 'cls-card');
    var top = el('div', 'cls-badges');
    top.appendChild(el('span', 'cls-cat', a.categoria));
    top.appendChild(el('span', 'cls-perfil', a.perfil));
    c.appendChild(top);
    c.appendChild(el('h3', 'cls-titulo', a.titulo));
    var uf = UFS[a.estado] || a.estado;
    c.appendChild(el('p', 'cls-loc', a.cidade + (a.bairro ? ' · ' + a.bairro : '') + ' · ' + a.estado));
    c.appendChild(el('p', 'cls-desc', a.descricao));
    c.appendChild(el('small', 'cls-data', 'Publicado em ' + dataBR(a.created_at) + ' · contato via ' + a.contato_tipo));
    var acoes = el('div', 'cls-acoes');
    var ver = el('button', 'btn', 'Ver contato'); ver.type = 'button';
    var den = el('button', 'cls-den', 'Denunciar'); den.type = 'button';
    var saida = el('div', 'cls-saida'); saida.setAttribute('aria-live', 'polite');
    ver.addEventListener('click', function () {
      ver.disabled = true; ver.textContent = 'Carregando…';
      api('rpc/ver_contato', { method: 'POST', body: JSON.stringify({ p_id: a.id }) }).then(function (r) {
        saida.textContent = '';
        if (!r || !r.length) { saida.textContent = 'Este anúncio não está mais disponível.'; ver.remove(); return; }
        var x = r[0], href = linkContato(x.contato_tipo, x.contato_valor);
        saida.appendChild(document.createTextNode(x.contato_tipo + ': '));
        if (href) { var l = el('a', '', rotuloContato(x.contato_tipo, x.contato_valor)); l.href = href; l.target = '_blank'; l.rel = 'noopener nofollow ugc'; saida.appendChild(l); }
        saida.appendChild(el('small', '', 'Converse com respeito, sem pressa, e nunca envie dinheiro. Combine o primeiro encontro em local público.'));
        ver.remove();
      }).catch(function (e) { ver.disabled = false; ver.textContent = 'Ver contato'; saida.textContent = e.message; });
    });
    den.addEventListener('click', function () {
      if (!window.confirm('Denunciar este anúncio por conteúdo inadequado, golpe ou menor de idade?')) return;
      den.disabled = true;
      api('rpc/denunciar', { method: 'POST', body: JSON.stringify({ p_id: a.id }) }).then(function () {
        den.textContent = 'Denúncia enviada'; saida.textContent = 'Obrigado. Vamos analisar este anúncio.';
      }).catch(function (e) { den.disabled = false; saida.textContent = e.message; });
    });
    acoes.appendChild(ver); acoes.appendChild(den);
    c.appendChild(acoes); c.appendChild(saida);
    return c;
  }

  function consulta(f, limite) {
    var q = 'classificados_publicos?select=id,created_at,titulo,categoria,perfil,estado,cidade,bairro,descricao,contato_tipo&order=created_at.desc&limit=' + limite;
    if (f.uf) q += '&estado=eq.' + encodeURIComponent(f.uf);
    if (f.cat) q += '&categoria=eq.' + encodeURIComponent(f.cat);
    if (f.cidade) q += '&cidade=ilike.' + encodeURIComponent('*' + f.cidade.replace(/[*%,()]/g, ' ').trim() + '*');
    return api(q);
  }

  function preencher(box, lista, vazio) {
    box.textContent = '';
    if (!lista.length) { box.appendChild(el('p', 'cls-vazio', vazio)); return; }
    lista.forEach(function (a) { box.appendChild(card(a)); });
  }

  /* ---- Listagem (/classificados/ e /classificados/<uf>/) ---- */
  var lst = document.querySelector('[data-cls="lista"]');
  if (lst) {
    var box = lst.querySelector('.cls-grid');
    var fUf = lst.querySelector('[name=uf]'), fCat = lst.querySelector('[name=cat]'), fCid = lst.querySelector('[name=cidade]');
    var fixo = lst.getAttribute('data-uf') || '';
    var buscar = function () {
      box.setAttribute('aria-busy', 'true'); box.textContent = ''; box.appendChild(el('p', 'cls-vazio', 'Carregando anúncios…'));
      consulta({ uf: fixo || (fUf && fUf.value), cat: fCat && fCat.value, cidade: fCid && fCid.value }, 60)
        .then(function (l) { preencher(box, l, 'Nenhum anúncio encontrado com esses filtros. Que tal ser o primeiro a anunciar?'); })
        .catch(function () { box.textContent = ''; box.appendChild(el('p', 'cls-vazio', 'Não foi possível carregar os anúncios agora. Tente de novo em instantes.')); })
        .then(function () { box.removeAttribute('aria-busy'); });
    };
    if (fUf) fUf.addEventListener('change', function () { if (!fixo && fUf.value) { /* filtra aqui mesmo */ } buscar(); });
    if (fCat) fCat.addEventListener('change', buscar);
    var t; if (fCid) fCid.addEventListener('input', function () { clearTimeout(t); t = setTimeout(buscar, 400); });
    buscar();
  }

  /* ---- Home: 4 últimos ---- */
  var home = document.querySelector('[data-cls="home"]');
  if (home) {
    var hb = home.querySelector('.cls-grid');
    consulta({}, 4).then(function (l) { preencher(hb, l, 'Ainda não há anúncios publicados. Seja o primeiro a anunciar, é grátis.'); })
      .catch(function () { hb.textContent = ''; });
  }

  /* ---- Formulário ---- */
  var form = document.querySelector('[data-cls="form"]');
  if (form) {
    var aberto = Date.now(), msg = form.querySelector('.cls-msg'), ok = document.querySelector('[data-cls="ok"]');
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      var g = function (n) { var e = form.elements[n]; return e ? e.value : ''; };
      msg.textContent = ''; msg.className = 'cls-msg';
      var b = form.querySelector('button[type=submit]'); b.disabled = true; b.textContent = 'Enviando…';
      api('rpc/publicar_classificado', { method: 'POST', body: JSON.stringify({
        p_titulo: g('titulo'), p_categoria: g('categoria'), p_perfil: g('perfil'), p_estado: g('estado'), p_cidade: g('cidade'), p_bairro: g('bairro'),
        p_descricao: g('descricao'), p_contato_tipo: g('contato_tipo'), p_contato_valor: g('contato_valor'),
        p_site: g('site'), p_segundos: Math.round((Date.now() - aberto) / 1000)
      }) }).then(function (codigo) {
        form.hidden = true; ok.hidden = false;
        ok.querySelector('.cls-codigo').textContent = codigo;
        ok.scrollIntoView({ block: 'start' });
      }).catch(function (e) {
        msg.className = 'cls-msg erro'; msg.textContent = e.message; b.disabled = false; b.textContent = 'Enviar para análise';
      });
    });
    var ct = form.elements.contato_tipo, cv = form.elements.contato_valor;
    var dica = { Telegram: '@seu_usuario', WhatsApp: 'DDD + número, só números', Instagram: '@seu_usuario', 'E-mail': 'voce@exemplo.com' };
    var atual = function () { cv.placeholder = dica[ct.value] || ''; };
    ct.addEventListener('change', atual); atual();
    var cont = form.elements.descricao, n = form.querySelector('.cls-cont');
    cont.addEventListener('input', function () { n.textContent = cont.value.length + '/500'; });
  }

  /* ---- Remover o próprio anúncio ---- */
  var rem = document.querySelector('[data-cls="remover"]');
  if (rem) rem.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var m = rem.querySelector('.cls-msg'); m.className = 'cls-msg'; m.textContent = '';
    api('rpc/remover_classificado', { method: 'POST', body: JSON.stringify({ p_codigo: rem.elements.codigo.value }) })
      .then(function (r) { m.className = 'cls-msg ' + (r ? 'ok' : 'erro'); m.textContent = r ? 'Anúncio removido.' : 'Código não encontrado.'; })
      .catch(function (e) { m.className = 'cls-msg erro'; m.textContent = e.message; });
  });
})();
