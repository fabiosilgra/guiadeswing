/* Guia de Swing — festas: calendário, filtro por dia, "Hoje" e sumiço automático de festas que já terminaram.
   Os cartões vêm prontos do gerador (um por data de cada festa); aqui só escolhemos quais mostrar. */
(function () {
  'use strict';

  /* Banner +18 desfocado: o primeiro toque só mostra a imagem (não abre o link do cartão) */
  function revela(ev) {
    var av = ev.target.closest ? ev.target.closest('.sens-aviso') : null;
    if (!av) return;
    if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
    ev.preventDefault(); ev.stopPropagation();
    av.parentNode.classList.add('visto');
  }
  document.addEventListener('click', revela, true);
  document.addEventListener('keydown', revela, true);
  var SEM = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  var SEML = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  var MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  var agora = Date.now();

  /* AAAA-MM-DD no horário de São Paulo */
  function hojeSP(ms) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms || agora));
  }
  function soma(iso, n) { var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function ds(iso) { return new Date(iso + 'T12:00:00Z').getUTCDay(); }
  function $all(el, sel) { return Array.prototype.slice.call(el.querySelectorAll(sel)); }
  var HOJE = hojeSP();
  // "Hoje" vale até as 6h do dia seguinte (festas que viram a madrugada)
  var HOJE_NOITE = hojeSP(agora - 6 * 3600000);

  var MES_C = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  var POR_VEZ = 24, MAX_CARROSSEL = 12;

  /* 1. Tira o que já terminou (página da festa e da casa) */
  $all(document, '[data-fx="festa"] [data-fim], .fx-mini [data-fim]').forEach(function (el) {
    if (+el.getAttribute('data-fim') < agora) el.parentNode.removeChild(el);
  });

  /* Cartões da agenda: cada um traz as próximas datas da festa em data-datas.
     Datas que já terminaram saem; o cartão passa a mostrar a seguinte. */
  /* todos os dias de uma data (festa de vários dias ocupa mais de um no calendário) */
  function diasDe(d) { var out = [d[0]]; while (d[4] && out[out.length - 1] < d[4] && out.length < 31) out.push(soma(out[out.length - 1], 1)); return out; }
  function poeData(card, d) { // d = [dia, ini, fim, "23h às 5h", último dia (só em festa de vários dias)]
    card.setAttribute('data-dia', d[0]); card.setAttribute('data-ini', d[1]); card.setAttribute('data-fim', d[2]);
    var sd = card.querySelector('.festa-data');
    var ate = d[4], mes = MES_C[+d[0].slice(5, 7) - 1], mesAte = ate ? MES_C[+ate.slice(5, 7) - 1] : mes;
    if (sd) sd.innerHTML = '<small>' + SEM[ds(d[0])] + (ate ? '–' + SEM[ds(ate)] : '') + '</small><b>' + +d[0].slice(8) + (ate ? '–' + +ate.slice(8) : '') + '</b><span>' + mes + (mesAte !== mes ? '/' + mesAte : '') + '</span>';
    var h = card.querySelector('.js-hora'); if (h) h.textContent = d[3];
    var selo = card.querySelector('.festa-selo'); if (selo) selo.parentNode.removeChild(selo);
    if (diasDe(d).indexOf(HOJE_NOITE) >= 0) {
      var s = document.createElement('span'); s.className = 'festa-selo';
      s.textContent = +d[1] <= agora ? 'Acontecendo' : 'Hoje';
      card.querySelector('.festa-img').appendChild(s);
    }
  }
  function prepara(card) {
    var lista;
    try { lista = JSON.parse(card.getAttribute('data-datas')); } catch (e) { lista = null; }
    if (!lista) lista = [[card.getAttribute('data-dia'), +card.getAttribute('data-ini'), +card.getAttribute('data-fim'), (card.querySelector('.js-hora') || {}).textContent || '', card.getAttribute('data-dia-fim') || '']];
    card._datas = lista.filter(function (d) { return +d[2] > agora; });
    if (!card._datas.length) { card.parentNode.removeChild(card); return null; }
    poeData(card, card._datas[0]);
    return card;
  }
  function preparaTodos(el) { return $all(el, '.festa[data-festa]').map(prepara).filter(Boolean); }
  function ocorrencias(cards, filtro) {
    var out = [];
    cards.forEach(function (c) { c._datas.forEach(function (d) { if (diasDe(d).some(filtro)) out.push({ c: c, d: d }); }); });
    return out.sort(function (a, b) { return a.d[0] < b.d[0] ? -1 : a.d[0] > b.d[0] ? 1 : (b.c.hasAttribute('data-dest') - a.c.hasAttribute('data-dest')) || a.d[1] - b.d[1]; });
  }
  /* Primeira data de cada festa usa o próprio cartão; as seguintes, uma cópia com a data trocada */
  function cartoes(ocs) {
    var usados = [];
    return ocs.map(function (o) {
      var el = usados.indexOf(o.c) < 0 ? o.c : o.c.cloneNode(true);
      if (el === o.c) usados.push(o.c); else el.setAttribute('data-copia', '1');
      poeData(el, o.d); return el;
    });
  }
  function contarDias(cards) { var o = {}; cards.forEach(function (c) { c._datas.forEach(function (d) { diasDe(d).forEach(function (x) { o[x] = (o[x] || 0) + 1; }); }); }); return o; }
  function mostrar(box, cards, visiveis, fim) {
    $all(box, '[data-copia]').forEach(function (e) { e.parentNode.removeChild(e); });
    cards.forEach(function (c) { c.hidden = true; });
    visiveis.forEach(function (c) { c.hidden = false; box.appendChild(c); });
    if (fim) box.appendChild(fim);
  }

  /* Calendário de um mês. dias: { 'AAAA-MM-DD': n } */
  function calendario(el, st) {
    var meses = Object.keys(st.dias).map(function (d) { return d.slice(0, 7); }).sort();
    var primeiro = HOJE_NOITE.slice(0, 7), ultimo = meses.length ? meses[meses.length - 1] : primeiro;
    if (!st.mes) st.mes = (st.sel || primeiro).slice(0, 7);
    var a = +st.mes.slice(0, 4), m = +st.mes.slice(5, 7);
    var h = '<div class="cal-cab"><button type="button" data-m="-1" aria-label="Mês anterior"' + (st.mes <= primeiro ? ' disabled' : '') + '>‹</button><b>' + MESES[m - 1] + ' ' + a +
      '</b><button type="button" data-m="1" aria-label="Próximo mês"' + (st.mes >= ultimo ? ' disabled' : '') + '>›</button></div><div class="cal-sem">' +
      SEM.map(function (s) { return '<span>' + s[0] + '</span>'; }).join('') + '</div><div class="cal-dias">';
    var ini = st.mes + '-01', fimMes = new Date(Date.UTC(a, m, 0)).getUTCDate();
    for (var i = 0; i < ds(ini); i++) h += '<span></span>';
    for (var d = 1; d <= fimMes; d++) {
      var iso = st.mes + '-' + (d < 10 ? '0' : '') + d, n = st.dias[iso] || 0, passou = iso < HOJE_NOITE;
      var pontos = ''; for (var k = 0; k < Math.min(n, 4); k++) pontos += '<i></i>';
      h += '<button type="button" data-d="' + iso + '"' + (passou ? ' disabled' : '') + ' class="' + (n && !passou ? 'tem ' : '') + (iso === HOJE_NOITE ? 'hoje ' : '') + (st.sel === iso ? 'sel' : '') +
        '" aria-label="' + d + ' de ' + MESES[m - 1].toLowerCase() + (n ? ', ' + n + (n > 1 ? ' festas' : ' festa') : ', sem festas') + '"' + (st.sel === iso ? ' aria-pressed="true"' : '') + '>' + d + '<em>' + pontos + '</em></button>';
    }
    el.innerHTML = h + '</div>';
    $all(el, '[data-m]').forEach(function (b) {
      b.onclick = function () { var x = new Date(Date.UTC(a, m - 1 + +b.getAttribute('data-m'), 1)); st.mes = x.toISOString().slice(0, 7); calendario(el, st); };
    });
    $all(el, '[data-d]').forEach(function (b) { b.onclick = function () { st.pick(b.getAttribute('data-d')); }; });
  }
  /* Faixa de dias para o celular (próximos 21 dias) */
  function faixa(el, st) {
    var h = '';
    for (var i = 0; i < 21; i++) {
      var iso = soma(HOJE_NOITE, i);
      h += '<button type="button" data-d="' + iso + '" class="' + (st.sel === iso ? 'sel' : '') + '"><small>' + (i ? SEM[ds(iso)] : 'Hoje') + '</small><b>' + +iso.slice(8) + '</b><i class="' + (st.dias[iso] ? '' : 'v') + '"></i></button>';
    }
    el.innerHTML = h;
    $all(el, '[data-d]').forEach(function (b) { b.onclick = function () { st.pick(b.getAttribute('data-d')); }; });
  }
  function nomeDia(iso) { var t = SEML[ds(iso)]; return t.charAt(0).toUpperCase() + t.slice(1) + ', ' + +iso.slice(8) + '/' + iso.slice(5, 7); }

  /* 3. Bloco da página do estado: até 12 festas (destaques primeiro, depois as mais próximas) */
  $all(document, '[data-fx="home"]').forEach(function (box) {
    var track = box.querySelector('.fx-home-track'), cards = preparaTodos(track), cta = track.querySelector('.festa-cta');
    if (!cards.length) { box.parentNode.removeChild(box); return; }
    var tit = box.querySelector('.fx-home-tit'), cal = box.querySelector('.cal'), fx = box.querySelector('.fx-faixa');
    var todasUrl = box.querySelector('.fx-todas').getAttribute('href');
    var vazio = document.createElement('p'); vazio.className = 'fx-home-vazio';
    var st = { sel: null, dias: contarDias(cards) };
    var setas = $all(box, '.fx-seta');
    function arrumaSetas() {
      setas[0].hidden = track.scrollLeft < 5;
      setas[1].hidden = track.scrollLeft + track.clientWidth >= track.scrollWidth - 5;
    }
    setas.forEach(function (b) { b.onclick = function () { track.scrollBy({ left: (b.getAttribute('data-dir') === 'n' ? 1 : -1) * track.clientWidth * 0.9, behavior: 'smooth' }); }; });
    track.addEventListener('scroll', arrumaSetas, { passive: true });
    window.addEventListener('resize', arrumaSetas);
    st.pick = function (d) { st.sel = st.sel === d ? null : d; if (st.sel) st.mes = st.sel.slice(0, 7); pinta(); };
    function pinta() {
      var vis;
      if (st.sel) vis = cartoes(ocorrencias(cards, function (d) { return d === st.sel; }));
      else {
        vis = cards.slice().sort(function (a, b) { return (b.hasAttribute('data-dest') - a.hasAttribute('data-dest')) || +a._datas[0][1] - +b._datas[0][1]; }).slice(0, MAX_CARROSSEL);
        vis.forEach(function (c) { poeData(c, c._datas[0]); });
      }
      mostrar(track, cards, vis, vis.length ? cta : null);
      if (cta) cta.hidden = !vis.length;
      if (vazio.parentNode) vazio.parentNode.removeChild(vazio);
      if (!vis.length) { vazio.innerHTML = 'Nenhuma festa cadastrada em ' + nomeDia(st.sel).toLowerCase() + '.<br><a href="' + todasUrl + '">Ver todas as festas ›</a>'; track.appendChild(vazio); }
      var n = cards.length;
      tit.innerHTML = st.sel
        ? '<h2 class="sec">' + nomeDia(st.sel) + '</h2><button type="button" class="fx-limpa">× ver próximas</button>'
        : '<h2 class="sec">Próximas festas</h2><span>' + n + (n > 1 ? ' festas na agenda' : ' festa na agenda') + '</span>';
      var l = tit.querySelector('.fx-limpa'); if (l) l.onclick = function () { st.pick(st.sel); };
      calendario(cal, st); faixa(fx, st);
      track.scrollLeft = 0; arrumaSetas();
    }
    pinta();
  });

  /* 4. Página "Todas as festas": em ordem de data, 24 por vez com "Mostrar mais" */
  $all(document, '[data-fx="agenda"]').forEach(function (pag) {
    var grade = pag.querySelector('.fx-cards'), cards = preparaTodos(grade), cta = grade.querySelector('.festa-cta');
    var res = pag.querySelector('.fx-res'), vazio = pag.querySelector('.fx-vazio'), mais = pag.querySelector('.fx-mais');
    var st = { sel: null, atalho: 'todas', reg: '', limite: POR_VEZ };
    var doFiltro = function () { return cards.filter(function (c) { return !st.reg || c.getAttribute('data-reg') === st.reg; }); };
    st.pick = function (d) { st.sel = st.sel === d ? null : d; st.limite = POR_VEZ; if (st.sel) { st.atalho = ''; st.mes = st.sel.slice(0, 7); } else st.atalho = 'todas'; pinta(); };
    $all(pag, '.fx-atalhos button').forEach(function (b) { b.onclick = function () { st.atalho = b.getAttribute('data-a'); st.sel = null; st.limite = POR_VEZ; pinta(); }; });
    $all(pag, '.fx-regs button').forEach(function (b) { b.onclick = function () { st.reg = b.getAttribute('data-reg'); st.limite = POR_VEZ; $all(pag, '.fx-regs button').forEach(function (x) { x.classList.toggle('sel', x === b); }); pinta(); }; });
    var vt = pag.querySelector('.fx-ver-todas'); if (vt) vt.onclick = function () { st.sel = null; st.atalho = 'todas'; st.limite = POR_VEZ; pinta(); };
    mais.onclick = function () { st.limite += POR_VEZ; pinta(); };
    function pinta() {
      var base = doFiltro(), vis, titulo;
      if (st.sel) { vis = cartoes(ocorrencias(base, function (d) { return d === st.sel; })); titulo = nomeDia(st.sel); }
      else if (st.atalho === 'hoje') { vis = cartoes(ocorrencias(base, function (d) { return d === HOJE_NOITE; })); titulo = 'Hoje'; }
      else if (st.atalho === 'fds') {
        var w = ds(HOJE_NOITE), sex = soma(HOJE_NOITE, w === 6 ? -1 : w === 0 ? -2 : 5 - w), dom = soma(sex, 2);
        vis = cartoes(ocorrencias(base, function (d) { return d >= sex && d <= dom; })); titulo = 'Este fim de semana';
      } else {
        vis = base.slice().sort(function (a, b) { return +a._datas[0][1] - +b._datas[0][1]; });
        vis.forEach(function (c) { poeData(c, c._datas[0]); });
        titulo = 'Todas as próximas festas';
      }
      var total = vis.length, poucas = total < 4;
      mostrar(grade, cards, vis.slice(0, st.limite), poucas ? cta : null);
      if (cta) cta.hidden = !poucas;
      mais.hidden = total <= st.limite;
      mais.textContent = 'Mostrar mais festas (' + Math.max(0, total - st.limite) + ')';
      res.innerHTML = titulo + ' <small>· ' + total + (total === 1 ? ' festa' : ' festas') + '</small>';
      vazio.hidden = !!total;
      $all(pag, '.fx-atalhos button').forEach(function (b) { b.setAttribute('aria-pressed', String(!st.sel && b.getAttribute('data-a') === st.atalho)); });
      st.dias = contarDias(base);
      calendario(pag.querySelector('.cal'), st); faixa(pag.querySelector('.fx-faixa'), st);
    }
    pinta();
  });

  /* 5. Página da festa: próxima data, WhatsApp e "Salvar na agenda" (.ics) */
  $all(document, '[data-fx="festa"]').forEach(function (pag) {
    var datas = $all(pag, 'li[data-ini]');
    if (!datas.length) { pag.querySelector('.pf-acabou').hidden = false; $all(pag, '.pf-quando, .pf-btns, .pf-datas').forEach(function (e) { e.hidden = true; }); return; }
    var d = datas[0];
    var sel = pag.querySelector('.pf-quando .festa-data');
    sel.outerHTML = d.querySelector('.festa-data').outerHTML;
    var cap = function (t) { return t.charAt(0).toUpperCase() + t.slice(1); };
    pag.querySelector('.js-quando').textContent = cap(d.getAttribute('data-quando'));
    pag.querySelector('.js-hora').textContent = cap(d.getAttribute('data-hora'));
    var zap = pag.querySelector('.js-zap');
    if (zap) zap.href = 'https://wa.me/' + zap.getAttribute('data-zap') + '?text=' + encodeURIComponent(d.getAttribute('data-msg'));
    var box = pag.querySelector('.pf-datas'); if (box && datas.length < 2) box.hidden = true;
    var ics = pag.querySelector('.js-ics');
    if (ics) ics.onclick = function () {
      var f = function (ms) { return new Date(+ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, ''); };
      var limpa = function (t) { return String(t).replace(/[\\;,]/g, function (c) { return '\\' + c; }).replace(/\n/g, ' '); };
      var txt = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Guia de Swing//Festas//PT', 'BEGIN:VEVENT',
        'UID:' + f(d.getAttribute('data-ini')) + '-' + location.pathname.replace(/\W/g, '') + '@guiadeswing',
        'DTSTAMP:' + f(Date.now()), 'DTSTART:' + f(d.getAttribute('data-ini')), 'DTEND:' + f(d.getAttribute('data-fim')),
        'SUMMARY:' + limpa(pag.getAttribute('data-nome')), 'LOCATION:' + limpa(pag.getAttribute('data-local')),
        'URL:' + pag.getAttribute('data-url'), 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([txt], { type: 'text/calendar' }));
      a.download = 'festa.ics'; document.body.appendChild(a); a.click(); a.remove();
    };
  });
})();
