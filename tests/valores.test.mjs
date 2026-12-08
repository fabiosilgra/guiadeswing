import assert from 'node:assert/strict';
import { interpretarValor, fmtCondicao, rotuloCurto, secaoValores } from '../build/valores.mjs';

// --- leitura dos valores em texto livre ---
assert.deepEqual(interpretarValor('$150 Cons. $50'), { preco: '150', consumivel: false, consumacao: '50' });
assert.deepEqual(interpretarValor('$100 Cons.'), { preco: '100', consumivel: true, consumacao: '' });
assert.deepEqual(interpretarValor('$120Cons. $80'), { preco: '120', consumivel: false, consumacao: '80' });
assert.deepEqual(interpretarValor('$315 Cons. 100'), { preco: '315', consumivel: false, consumacao: '100' });
assert.deepEqual(interpretarValor('R$ 80 consumíveis'), { preco: '80', consumivel: true, consumacao: '' });
assert.deepEqual(interpretarValor('$550'), { preco: '550', consumivel: false, consumacao: '' });
assert.deepEqual(interpretarValor('VIP'), { vip: true });
assert.deepEqual(interpretarValor('Consulte a casa'), { texto: 'Consulte a casa' });
assert.equal(interpretarValor(''), null);

// --- condição e dias ---
assert.equal(fmtCondicao('Até 00H'), 'até 0h');
assert.equal(fmtCondicao('Após 23:30h'), 'após 23h30');
assert.equal(fmtCondicao('Sem Lista'), 'sem lista');
assert.equal(rotuloCurto(['sex', 'sab']), 'Sex e Sáb');
assert.equal(rotuloCurto(['ter', 'qua', 'qui']), 'Ter a Qui');
assert.equal(rotuloCurto(['ter', 'dom']), 'Ter e Dom');

// --- seção: dias iguais se juntam, véspera de feriado fica separada ---
const r = (dias, rotulo, condicao, casal, mulher, homem) => ({ dias, rotulo, condicao, obs: '', casal, mulher, homem, outros: [] });
const html = secaoValores([
  r(['qua'], 'Quarta', '', '$100 Cons.', '$30 Cons.', '$550'),
  r(['sex'], 'Sexta', 'Até 23h', '$200 Cons. $50', 'VIP', '$650'),
  r(['sex'], 'Sexta', 'Após 23h', '$200', '$80 Cons.', '$650'),
  r(['sab'], 'Sábado', 'Até 23h', '$200 Cons. $50', 'VIP', '$650'),
  r(['sab'], 'Sábado', 'Após 23h', '$200', '$80 Cons.', '$650'),
  r([], 'Véspera de feriado', '', '$300', 'VIP', '$700'),
], 'teste');
assert.match(html, />Sex e Sáb</);
assert.match(html, />Véspera de feriado</);
assert.match(html, /R\$ 200<\/strong><span class="cond">até 23h · R\$ 50 de consumação/);
assert.match(html, /R\$ 650<\/strong><\/div>/); // igual nas duas condições: aparece uma vez, sem condição
assert.match(html, /Podem mudar em festas e datas especiais/);
assert.equal(secaoValores([], 'x'), '');
console.log('valores: todos os testes passaram');
