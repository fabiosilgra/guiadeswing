/* Guia de Swing — Classificados Liberais (Supabase). Só roda onde existir [data-cls]. · v3 */
(function () {
  'use strict';
  var C = window.GDS_CLS;
  if (!C || !C.url || !C.key) return;
  var ORIGEM = C.url.replace(/^(https?:\/\/[^\/]+).*$/, '$1');
  var BASE = ORIGEM + '/rest/v1/';
  var FN = C.fn || ORIGEM + '/functions/v1/classificados';
  var FOTOS = ORIGEM + '/storage/v1/object/public/classificados-fotos/';
  var POR_PAGINA = C.porPagina || 12;
  var MAX_FOTOS = 5;
  var COMERCIAIS = ['Festas & Eventos', 'Serviços & Produtos'];
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var H = { apikey: C.key, 'Content-Type': 'application/json' };
  if (/^eyJ/.test(C.key)) H.Authorization = 'Bearer ' + C.key;
  var params = new URLSearchParams(location.search);

  function lerResposta(r) {
    return r.text().then(function (t) {
      var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
      if (!r.ok) { var err = new Error((j && (j.message || j.erro)) || 'Erro ao falar com o servidor.'); err.status = r.status; throw err; }
      return { dados: j, r: r };
    });
  }
  function api(path, opts, extra) {
    opts = opts || {};
    var h = {}; for (var k in H) h[k] = H[k];
    if (extra) for (var x in extra) h[x] = extra[x];
    opts.headers = h;
    return fetch(BASE + path, opts).then(lerResposta).then(function (o) { return extra ? o : o.dados; });
  }
  function funcao(corpo) {
    return fetch(FN, { method: 'POST', headers: H, body: JSON.stringify(corpo) }).then(lerResposta).then(function (o) { return o.dados; });
  }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function dataBR(iso) { var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('pt-BR'); }
  function reais(c) { return (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
  function resumo(t, n) {
    t = String(t || '').replace(/\s+/g, ' ').trim();
    return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t;
  }
  function linkContato(tipo, v) {
    if (tipo === 'Telegram') return 'https://t.me' + '/' + encodeURIComponent(v);
    if (tipo === 'WhatsApp') {
      var num = String(v || '').replace(/\D/g, '');
      if (num && !/^55/.test(num) && num.length <= 11) num = '55' + num;
      var msg = encodeURIComponent('Olá! Vi seu anúncio nos Classificados do Guia de Swing e gostaria de mais informações.');
      return 'https://wa.me' + '/' + num + '?text=' + msg;
    }
    if (tipo === 'Instagram') return 'https://instagram.com' + '/' + encodeURIComponent(String(v || '').replace(/^@/, ''));
    if (tipo === 'E-mail') return 'mailto:' + v;
    return null;
  }
  function rotuloContato(tipo, v) { return (tipo === 'Telegram' || tipo === 'Instagram') ? '@' + v : v; }
  function iniciais(perfil) {
    var p = String(perfil || '').replace(/[\/]/g, ' ').split(/\s+/).filter(Boolean);
    return ((p[0] || '?')[0] + ((p[1] || '')[0] || '')).toUpperCase();
  }
  function fotosDe(a) { return (a.fotos_publicas && a.fotos_publicas.length) ? a.fotos_publicas : (a.foto_publica ? [a.foto_publica] : []); }
  function urlAnuncio(a) { return '/classificados/anuncio/?id=' + encodeURIComponent(a.id); }

  function revelarContato(a, ver, saida) {
    ver.disabled = true; ver.textContent = 'Carregando…';
    api('rpc/ver_contato', { method: 'POST', body: JSON.stringify({ p_id: a.id }) }).then(function (r) {
      saida.textContent = ''; saida.hidden = false;
      if (!r || !r.length) { saida.textContent = 'Este anúncio não está mais disponível.'; ver.remove(); return; }
      var x = r[0], href = linkContato(x.contato_tipo, x.contato_valor);
      saida.appendChild(document.createTextNode(x.contato_tipo + ': '));
      if (href) { var l = el('a', '', rotuloContato(x.contato_tipo, x.contato_valor)); l.href = href; l.target = '_blank'; l.rel = 'noopener nofollow ugc'; saida.appendChild(l); }
      saida.appendChild(el('small', '', 'Converse com respeito, sem pressa, e nunca envie dinheiro. Combine o primeiro encontro em local público.'));
      saida.classList.add('on');
      ver.remove();
    }).catch(function (e) { ver.disabled = false; ver.textContent = 'Ver contato'; saida.hidden = false; saida.textContent = e.message; });
  }
  function denunciarAnuncio(a, den, saida) {
    if (!window.confirm('Denunciar este anúncio por conteúdo inadequado, golpe ou menor de idade?')) return;
    den.disabled = true;
    api('rpc/denunciar', { method: 'POST', body: JSON.stringify({ p_id: a.id }) }).then(function () {
      den.textContent = 'Denúncia enviada'; saida.hidden = false; saida.textContent = 'Obrigado. Vamos analisar este anúncio.';
    }).catch(function (e) { den.disabled = false; saida.hidden = false; saida.textContent = e.message; });
  }

  function card(a) {
    var fotos = fotosDe(a), capa = fotos[0] || null, href = urlAnuncio(a);
    var c = el('article', 'cls-card' + (capa ? ' com-foto' : ' sem-foto') + (a.destaque ? ' destaque' : ''));
    var thumb = el('div', 'cls-thumb cls-clicavel');
    thumb.addEventListener('click', function () { location.href = href; });
    if (capa) {
      var img = el('img');
      img.src = FOTOS + encodeURIComponent(capa);
      img.alt = 'Foto do anúncio: ' + a.titulo;
      img.loading = 'lazy';
      thumb.appendChild(img);
      var selo = el('span', 'cls-selo', 'Revisada');
      selo.title = 'Foto revisada pela moderação';
      thumb.appendChild(selo);
      if (fotos.length > 1) thumb.appendChild(el('span', 'cls-fotos-n', fotos.length + ' fotos'));
    } else {
      thumb.classList.add('cls-thumb-av');
      thumb.appendChild(el('span', 'cls-av', iniciais(a.perfil)));
    }
    c.appendChild(thumb);

    var corpo = el('div', 'cls-corpo');
    var badges = el('div', 'cls-badges');
    if (a.destaque) badges.appendChild(el('span', 'cls-dest', '★ Destaque'));
    var criado = new Date(a.created_at);
    if (!isNaN(criado) && Date.now() - criado.getTime() < 48 * 3600 * 1000) {
      badges.appendChild(el('span', 'cls-novo', 'Novo'));
    }
    badges.appendChild(el('span', 'cls-cat', a.categoria));
    badges.appendChild(el('span', 'cls-perfil', a.perfil));
    corpo.appendChild(badges);

    var h = el('h3', 'cls-titulo');
    var lt = el('a', 'cls-titulo-link', a.titulo); lt.href = href;
    h.appendChild(lt);
    corpo.appendChild(h);
    corpo.appendChild(el('p', 'cls-loc', (a.bairro ? a.bairro + ' • ' : '') + a.cidade + ' - ' + a.estado));
    corpo.appendChild(el('p', 'cls-desc', resumo(a.descricao, 220)));
    corpo.appendChild(el('small', 'cls-data', 'Publicado em ' + dataBR(a.created_at) + ' · contato via ' + a.contato_tipo));

    var pe = el('div', 'cls-pe');
    var ver = el('button', 'btn cls-ver', 'Ver contato'); ver.type = 'button';
    var den = el('button', 'cls-den', 'Denunciar'); den.type = 'button';
    var saida = el('div', 'cls-saida'); saida.setAttribute('aria-live', 'polite');
    ver.addEventListener('click', function () { revelarContato(a, ver, saida); });
    den.addEventListener('click', function () { denunciarAnuncio(a, den, saida); });

    pe.appendChild(ver); pe.appendChild(den);
    corpo.appendChild(pe); corpo.appendChild(saida);
    c.appendChild(corpo);
    return c;
  }

  var CAMPOS = 'id,created_at,titulo,categoria,perfil,estado,cidade,bairro,descricao,contato_tipo,foto_publica,fotos_publicas,destaque,expira_em';
  function consulta(f, limite, offset) {
    var q = 'classificados_publicos?select=' + CAMPOS + '&order=destaque.desc,created_at.desc&limit=' + limite + '&offset=' + (offset || 0);
    if (f.uf) q += '&estado=eq.' + encodeURIComponent(f.uf);
    if (f.cat) q += '&categoria=eq.' + encodeURIComponent(f.cat);
    if (f.cidade) q += '&cidade=ilike.' + encodeURIComponent('*' + f.cidade.replace(/[*%,()]/g, ' ').trim() + '*');
    return api(q, {}, { Prefer: 'count=exact' }).then(function (o) {
      var m = /\/(\d+)$/.exec(o.r.headers.get('content-range') || '');
      return { lista: o.dados || [], total: m ? +m[1] : (o.dados || []).length };
    });
  }

  var lst = document.querySelector('[data-cls="lista"]');
  if (lst) {
    var box = lst.querySelector('.cls-grid'), pag = lst.querySelector('.cls-pag');
    var tpl = lst.querySelector('.cls-promo-tpl');
    var fUf = lst.querySelector('[name=uf]'), fCat = lst.querySelector('[name=cat]'), fCid = lst.querySelector('[name=cidade]');
    var fixo = lst.getAttribute('data-uf') || '';
    var pagina = Math.max(1, parseInt(params.get('p'), 10) || 1);
    var primeira = true;

    var promo = function () { return tpl && tpl.content ? tpl.content.firstElementChild.cloneNode(true) : null; };
    var marcarUrl = function () {
      var u = new URL(location.href);
      if (pagina > 1) u.searchParams.set('p', pagina); else u.searchParams.delete('p');
      history.replaceState(null, '', u.pathname + u.search + u.hash);
    };
    var desenharPag = function (total) {
      var n = Math.ceil(total / POR_PAGINA);
      pag.textContent = '';
      pag.hidden = n < 2;
      if (n < 2) return;
      var ir = function (p) { pagina = p; buscar(); };
      var bt = function (txt, p, atual, rot) {
        var b = el('button', 'cls-pg' + (atual ? ' sel' : ''), txt); b.type = 'button';
        if (rot) b.setAttribute('aria-label', rot);
        if (atual) b.setAttribute('aria-current', 'page');
        if (p == null) b.disabled = true; else if (!atual) b.addEventListener('click', function () { ir(p); });
        pag.appendChild(b);
      };
      bt('‹', pagina > 1 ? pagina - 1 : null, false, 'Página anterior');
      var mostra = {}; [1, n, pagina - 1, pagina, pagina + 1].forEach(function (p) { if (p >= 1 && p <= n) mostra[p] = 1; });
      var ant = 0;
      Object.keys(mostra).map(Number).sort(function (a, b) { return a - b; }).forEach(function (p) {
        if (p - ant > 1) pag.appendChild(el('span', 'cls-pg-gap', '…'));
        bt(String(p), p, p === pagina, 'Página ' + p); ant = p;
      });
      bt('›', pagina < n ? pagina + 1 : null, false, 'Próxima página');
      pag.appendChild(el('span', 'cls-pg-info', 'Página ' + pagina + ' de ' + n + ' · ' + total + ' anúncios'));
    };
    var buscar = function () {
      box.setAttribute('aria-busy', 'true'); box.textContent = ''; box.appendChild(el('p', 'cls-vazio', 'Carregando anúncios…'));
      consulta({ uf: fixo || (fUf && fUf.value), cat: fCat && fCat.value, cidade: fCid && fCid.value }, POR_PAGINA, (pagina - 1) * POR_PAGINA)
        .then(function (r) {
          if (!r.lista.length && pagina > 1 && r.total) { pagina = Math.ceil(r.total / POR_PAGINA); return buscar(); }
          box.textContent = '';
          if (!r.lista.length) box.appendChild(el('p', 'cls-vazio', 'Nenhum anúncio encontrado com esses filtros. Que tal ser o primeiro a anunciar?'));
          var meio = Math.ceil(r.lista.length / 2);
          r.lista.forEach(function (a, i) {
            box.appendChild(card(a));
            if (i === meio - 1) { var p = promo(); if (p) box.appendChild(p); }
          });
          desenharPag(r.total);
          marcarUrl();
          if (!primeira) lst.scrollIntoView({ block: 'start', behavior: 'smooth' });
          primeira = false;
        })
        .catch(function () { box.textContent = ''; box.appendChild(el('p', 'cls-vazio', 'Não foi possível carregar os anúncios agora. Tente de novo em instantes.')); })
        .then(function () { box.removeAttribute('aria-busy'); });
    };
    var filtrar = function () { pagina = 1; buscar(); };
    if (fUf) fUf.addEventListener('change', filtrar);
    var chips = lst.querySelectorAll('[data-cat]');
    var marcarChips = function () {
      var atual = fCat ? fCat.value : '';
      Array.prototype.forEach.call(chips, function (b) {
        b.setAttribute('aria-pressed', b.getAttribute('data-cat') === atual ? 'true' : 'false');
      });
    };
    Array.prototype.forEach.call(chips, function (b) {
      b.addEventListener('click', function () {
        if (fCat) fCat.value = b.getAttribute('data-cat');
        marcarChips(); filtrar();
      });
    });
    if (fCat) fCat.addEventListener('change', function () { marcarChips(); filtrar(); });
    var t; if (fCid) fCid.addEventListener('input', function () { clearTimeout(t); t = setTimeout(filtrar, 400); });
    if (fCid) fCid.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); clearTimeout(t); filtrar(); } });
    var btnBusca = lst.querySelector('[data-cls="buscar"]');
    if (btnBusca) btnBusca.addEventListener('click', function () { clearTimeout(t); filtrar(); });
    marcarChips();
    buscar();
  }

  var home = document.querySelector('[data-cls="home"]');
  if (home) {
    var hb = home.querySelector('.cls-grid');
    consulta({}, 4, 0).then(function (r) {
      hb.textContent = '';
      if (!r.lista.length) { hb.appendChild(el('p', 'cls-vazio', 'Ainda não há anúncios publicados. Seja o primeiro a anunciar, é grátis.')); return; }
      r.lista.forEach(function (a) { hb.appendChild(card(a)); });
    }).catch(function () { hb.textContent = ''; });
  }

  // ---------- Página individual: /classificados/anuncio/?id=UUID ----------
  var an = document.querySelector('[data-cls="anuncio"]');
  if (an) {
    var q = function (n) { return an.querySelector('[data-cls="' + n + '"]'); };
    var idAn = params.get('id') || '';
    var falhou = function (texto) {
      q('an-status').hidden = true;
      var e = q('an-erro'); if (texto) e.firstChild.textContent = texto + ' '; e.hidden = false;
    };
    var galeria = function (fotos, titulo) {
      if (!fotos.length) return;
      var sec = q('an-galeria'), principal = q('an-principal'), foto = q('an-foto'), minis = q('an-minis');
      sec.hidden = false;
      var mostrar = function (i) {
        var u = FOTOS + encodeURIComponent(fotos[i]);
        foto.src = u; foto.alt = 'Foto ' + (i + 1) + ' de ' + fotos.length + ': ' + titulo; principal.href = u;
        Array.prototype.forEach.call(minis.children, function (li, k) { li.firstChild.setAttribute('aria-current', k === i ? 'true' : 'false'); });
      };
      if (fotos.length > 1) fotos.forEach(function (f, i) {
        var li = el('li'), b = el('button'), im = el('img');
        b.type = 'button'; b.setAttribute('aria-label', 'Ver foto ' + (i + 1));
        im.src = FOTOS + encodeURIComponent(f); im.alt = ''; im.loading = 'lazy';
        b.appendChild(im); b.addEventListener('click', function () { mostrar(i); });
        li.appendChild(b); minis.appendChild(li);
      });
      mostrar(0);
    };
    if (!UUID.test(idAn)) falhou();
    else api('classificados_publicos?select=' + CAMPOS + '&id=eq.' + idAn + '&limit=1').then(function (r) {
      if (!r || !r.length) { falhou(); return; }
      var a = r[0];
      document.title = a.titulo + ' · Classificados liberais';
      q('an-titulo').textContent = a.titulo;
      q('an-meta').textContent = a.categoria + ' · ' + a.perfil + ' · ' + (a.bairro ? a.bairro + ' • ' : '') + a.cidade + ' - ' + a.estado + ' · Publicado em ' + dataBR(a.created_at);
      if (a.destaque) q('an-destaque').hidden = false;
      q('an-descricao').textContent = a.descricao;
      if (a.expira_em) q('an-validade').textContent = 'No ar até ' + dataBR(a.expira_em) + '.';
      galeria(fotosDe(a), a.titulo);
      var ver = q('an-contato-btn'), saida = q('an-contato'), den = q('an-denunciar');
      ver.addEventListener('click', function () { revelarContato(a, ver, saida); });
      den.addEventListener('click', function () { denunciarAnuncio(a, den, saida); });
      q('an-status').hidden = true; q('an-conteudo').hidden = false;
    }).catch(function () { falhou('Não foi possível carregar o anúncio agora. Tente de novo em instantes.'); });
  }

  function prepararFoto(arquivo) {
    return new Promise(function (ok, erro) {
      if (!arquivo) return ok(null);
      if (!/^image\/(jpeg|png|webp)$/.test(arquivo.type)) return erro(new Error('A foto precisa ser JPG, PNG ou WebP.'));
      if (arquivo.size > 15 * 1024 * 1024) return erro(new Error('Essa foto é muito grande (máx. 15 MB).'));
      var url = URL.createObjectURL(arquivo), img = new Image();
      img.onload = function () {
        var max = 1280, w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
        var cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
        var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
        cx.drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        ok(cv.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = function () { URL.revokeObjectURL(url); erro(new Error('Não foi possível ler essa imagem. Tente outra.')); };
      img.src = url;
    });
  }

  var form = document.querySelector('[data-cls="form"]');
  if (form) {
    var aberto = Date.now(), msg = form.querySelector('.cls-msg');
    var ok = document.querySelector('[data-cls="ok"]'), okEd = document.querySelector('[data-cls="ok-edicao"]');
    var tokenEd = params.get('editar') || '';
    var idCriado = null;
    var g = function (n) { var e = form.elements[n]; return e ? e.value : ''; };
    var erro = function (t) { msg.className = 'cls-msg erro'; msg.textContent = t; msg.scrollIntoView({ block: 'center', behavior: 'smooth' }); };

    var F = (function () {
      var inFotos = form.elements.fotos, grade = form.querySelector('[data-cls="fotos-grade"]');
      var itens = [];
      var ocupado = false, aviso = null;
      ['.cls-prev', '.cls-ok-foto', '.cls-tira-foto'].forEach(function (s) { var e = form.querySelector(s); if (e) e.hidden = true; });

      function dizer(t) {
        if (!grade) return;
        if (!aviso) { aviso = el('p', 'cls-ajuda'); aviso.setAttribute('role', 'status'); grade.parentNode.insertBefore(aviso, grade.nextSibling); }
        aviso.textContent = t || '';
      }
      function desenhar() {
        if (!grade) return;
        grade.textContent = '';
        var ordem = itens.filter(function (i) { return i.atual; }).concat(itens.filter(function (i) { return !i.atual; }));
        itens = ordem;
        itens.forEach(function (it, n) {
          var li = el('li'), im = el('img'), b = el('button', '', '×');
          im.src = it.atual ? it.url : it.dataUrl; im.alt = 'Foto ' + (n + 1) + (n === 0 ? ' (capa)' : '');
          b.type = 'button'; b.setAttribute('aria-label', 'Remover foto ' + (n + 1));
          b.addEventListener('click', function () { itens.splice(itens.indexOf(it), 1); dizer(''); desenhar(); });
          li.appendChild(im); li.appendChild(b); grade.appendChild(li);
        });
      }
      if (inFotos) inFotos.addEventListener('change', function () {
        var arqs = Array.prototype.slice.call(inFotos.files || []);
        inFotos.value = '';
        if (!arqs.length) return;
        var livre = MAX_FOTOS - itens.length;
        dizer('');
        if (arqs.length > livre) { dizer('O máximo é de ' + MAX_FOTOS + ' fotos. Usamos só as que couberam.'); arqs = arqs.slice(0, Math.max(livre, 0)); }
        ocupado = true;
        var cadeia = Promise.resolve();
        arqs.forEach(function (f) {
          cadeia = cadeia.then(function () {
            return prepararFoto(f).then(function (d) { if (d) itens.push({ atual: false, dataUrl: d }); }).catch(function (e) { dizer(e.message); });
          });
        });
        cadeia.then(function () { ocupado = false; desenhar(); });
      });

      var txt = form.elements.descricao, cont = form.querySelector('[data-cls="descricao-cont"]');
      var contar = function () { if (cont && txt) cont.textContent = txt.value.length; };
      if (txt) { txt.addEventListener('input', contar); contar(); }

      return {
        ocupado: function () { return ocupado; },
        novas: function () { return itens.filter(function (i) { return !i.atual; }).map(function (i) { return i.dataUrl; }); },
        manter: function () { return itens.filter(function (i) { return i.atual; }).map(function (i) { return i.indice; }); },
        destaque: function () {
          if (COMERCIAIS.indexOf(g('categoria')) < 0) return false;
          var r = form.querySelector('input[name="plano"]:checked');
          return !!r && r.value === 'destaque';
        },
        definirPlano: function (destaque) {
          var r = form.querySelector('input[name="plano"][value="' + (destaque ? 'destaque' : 'padrao') + '"]'); if (r) r.checked = true;
        },
        carregarAtuais: function (token) {
          return funcao({ acao: 'fotos_edicao', token: token }).then(function (r) {
            (r.fotos || []).forEach(function (f) { itens.push({ atual: true, indice: f.indice, url: f.url }); });
            desenhar();
          }).catch(function () {});
        },
        mostrarPix: function (r) {
          var pos = document.querySelector('[data-cls="pos-pago"]');
          if (!pos || !r || !r.comercial) return;
          var p = el('p', 'cls-ajuda');
          p.textContent = 'Plano: ' + (r.destaque ? 'Anúncio em Destaque (15 dias no topo)' : 'Publicação padrão (30 dias)') + ' · Valor: ' + reais(r.valor_centavos) + ' · Código para o Pix: ' + r.referencia_pix;
          pos.appendChild(p);
        }
      };
    })();

    var selCat = form.elements.categoria;
    var boxPago = form.querySelector('[data-cls="aviso-pago"]');
    var boxSwingr = form.querySelector('[data-cls="aviso-swingr"]');
    var posPago = ok ? ok.querySelector('[data-cls="pos-pago"]') : null;
    var posSwingr = ok ? ok.querySelector('[data-cls="pos-swingr"]') : null;
    var atualizarCat = function () {
      var v = selCat ? selCat.value : '';
      var ehComercial = (COMERCIAIS.indexOf(v) >= 0);
      var ehComunidade = (v === 'Casais Procuram' || v === 'Singles Procuram');
      if (boxPago) boxPago.hidden = !ehComercial;
      if (boxSwingr) boxSwingr.hidden = !ehComunidade;
      if (posPago) posPago.hidden = !ehComercial;
      if (posSwingr) posSwingr.hidden = !ehComunidade;
    };
    if (selCat) { selCat.addEventListener('change', atualizarCat); atualizarCat(); }

    if (tokenEd) {
      document.querySelector('[data-cls="titulo-form"]').textContent = 'Editar anúncio';
      var fl = document.querySelector('[data-cls="fluxo"]'); if (fl) fl.hidden = true;
      var em = form.querySelector('.cls-email'); em.hidden = true; form.elements.email.required = false;
      form.querySelector('button[type=submit]').textContent = 'Reenviar para moderação';
      form.querySelector('.cls-enviar small').textContent = 'O anúncio volta para a moderação. Você recebe a resposta por email.';
      api('rpc/carregar_edicao', { method: 'POST', body: JSON.stringify({ p_token: tokenEd }) }).then(function (r) {
        if (!r || !r.length) { form.hidden = true; erroGeral('Este link de edição expirou ou já foi usado. Faça um novo anúncio.'); return; }
        var a = r[0];
        ['titulo', 'categoria', 'perfil', 'estado', 'cidade', 'bairro', 'descricao', 'contato_tipo', 'contato_valor'].forEach(function (k) { if (form.elements[k]) form.elements[k].value = a[k] || ''; });
        var b = document.querySelector('[data-cls="editando"]'); b.hidden = false; b.querySelector('.cls-motivo').textContent = a.motivo_recusa || '';
        F.definirPlano(a.destaque);
        F.carregarAtuais(tokenEd);
        form.elements.descricao.dispatchEvent(new Event('input'));
        form.elements.contato_tipo.dispatchEvent(new Event('change'));
        atualizarCat();
      }).catch(function (e) { erroGeral(e.message); });
    }
    function erroGeral(t) { var p = el('p', 'cls-msg erro', t); form.parentNode.insertBefore(p, form); }

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      if (F.ocupado()) { erro('Aguarde as fotos terminarem de carregar.'); return; }
      msg.textContent = ''; msg.className = 'cls-msg';
      var b = form.querySelector('button[type=submit]'), txt = b.textContent; b.disabled = true; b.textContent = 'Enviando…';
      var dados = { destaque: F.destaque() };
      ['titulo', 'categoria', 'perfil', 'estado', 'cidade', 'bairro', 'descricao', 'contato_tipo', 'contato_valor'].forEach(function (k) { dados[k] = g(k); });
      var corpo = tokenEd
        ? { acao: 'editar', token: tokenEd, dados: dados, fotos: F.novas(), manter: F.manter() }
        : { acao: 'enviar', dados: dados, email: g('email'), fotos: F.novas(), site: g('site'), segundos: Math.round((Date.now() - aberto) / 1000) };
      funcao(corpo).then(function (r) {
        form.hidden = true;
        var rem = document.querySelector('[data-cls="rem-box"]'); if (rem) rem.hidden = true;
        var alvo = tokenEd ? okEd : ok;
        if (!tokenEd) {
          idCriado = r.id;
          ok.querySelector('.cls-ok-email').textContent = r.email || g('email');
          if (r.aviso) { var m = ok.querySelector('.cls-msg'); m.className = 'cls-msg erro'; m.textContent = r.aviso; }
          F.mostrarPix(r);
        }
        var ed = document.querySelector('[data-cls="editando"]'); if (ed) ed.hidden = true;
        alvo.hidden = false; alvo.scrollIntoView({ block: 'start' });
      }).catch(function (e) { b.disabled = false; b.textContent = txt; erro(e.message); });
    });

    var reenv = document.querySelector('[data-cls="reenviar"]');
    if (reenv) reenv.addEventListener('click', function () {
      var m = ok.querySelector('.cls-msg'); m.className = 'cls-msg'; m.textContent = 'Enviando…';
      reenv.disabled = true;
      funcao({ acao: 'reenviar', id: idCriado }).then(function () { m.className = 'cls-msg ok'; m.textContent = 'Pronto, enviamos de novo. Confira também o spam.'; })
        .catch(function (e) { m.className = 'cls-msg erro'; m.textContent = e.message; })
        .then(function () { setTimeout(function () { reenv.disabled = false; }, 120000); });
    });

    var ct = form.elements.contato_tipo, cv = form.elements.contato_valor;
    var dica = { Telegram: '@seu_usuario', WhatsApp: 'DDD + número, só números', Instagram: '@seu_usuario', 'E-mail': 'voce@exemplo.com' };
    var atual = function () { cv.placeholder = dica[ct.value] || ''; };
    ct.addEventListener('change', atual); atual();
  }

  /* ---------- Confirmar email (/classificados/confirmar/?t=...) ---------- */
  var conf = document.querySelector('[data-cls="confirmar"]');
  if (conf) {
    var h1 = conf.querySelector('h1'), p = conf.querySelector('p');
    var fim = function (titulo, texto, classe) { h1.textContent = titulo; p.textContent = texto; conf.classList.add(classe); };
    var tk = params.get('t') || '';
    if (!tk) fim('Link incompleto', 'Abra o link exatamente como veio no email.', 'erro');
    else api('rpc/confirmar_email', { method: 'POST', body: JSON.stringify({ p_token: tk }) }).then(function (r) {
      if (r === 'ok') fim('Email confirmado!', 'Seu anúncio foi para a moderação. Confirmar o email não garante a publicação: se o anúncio seguir as regras, ele entra no ar e você recebe um email. Se não, você recebe o motivo e um link para corrigir.', 'ok');
      else if (r === 'ja') fim('Este email já foi confirmado', 'Seu anúncio já está na moderação ou já foi analisado. A resposta chega por email.', 'ok');
      else fim('Link inválido ou expirado', 'O link vale por 48 horas. Se passou do prazo, faça o anúncio de novo.', 'erro');
    }).catch(function (e) { fim('Não foi possível confirmar agora', e.message, 'erro'); });
  }

  /* ---------- Remover o próprio anúncio ---------- */
  var rem = document.querySelector('[data-cls="remover"]');
  if (rem) {
    var cod = params.get('remover');
    if (cod) { rem.elements.codigo.value = cod; var box2 = document.querySelector('[data-cls="rem-box"]'); if (box2) { box2.open = true; box2.scrollIntoView({ block: 'center' }); } }
    rem.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var m = rem.querySelector('.cls-msg'); m.className = 'cls-msg'; m.textContent = '';
      funcao({ acao: 'remover', codigo: rem.elements.codigo.value })
        .then(function (r) { m.className = 'cls-msg ' + (r && r.ok ? 'ok' : 'erro'); m.textContent = r && r.ok ? 'Anúncio removido.' : 'Código não encontrado.'; })
        .catch(function (e) { m.className = 'cls-msg erro'; m.textContent = e.message; });
    });
  }
})();
