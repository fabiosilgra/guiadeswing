// node tests/festas.test.mjs — datas das festas: madrugada, repetições e sumiço depois que acabam
import assert from 'node:assert/strict';
import { expandirDatas, instante, faixaFesta, lerFestas } from '../build/festas.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const agora = instante('2026-12-10', '20:00');
let ok = 0;
const t = (nome, fn) => { fn(); ok++; };

t('festa que vira a madrugada termina no dia seguinte', () => {
  const [d] = expandirDatas({ datas: [{ data: '2026-12-11', inicio: '23:00', fim: '05:00' }] }, agora);
  assert.equal(d.fimMs - d.ini, 6 * 3600000);
  assert.equal(faixaFesta(d), '23h às 5h');
});
t('sem hora de término conta 6 horas', () => {
  const [d] = expandirDatas({ datas: [{ data: '2026-12-11', inicio: '22:30' }] }, agora);
  assert.equal(d.fimMs - d.ini, 6 * 3600000);
  assert.equal(faixaFesta(d), 'a partir das 22h30');
});
t('repete toda semana até a data final', () => {
  const ds = expandirDatas({ datas: [{ data: '2026-12-11', inicio: '23:00', fim: '05:00' }], repetir: { a_cada: 'semana', ate: '2027-01-08' } }, agora);
  assert.deepEqual(ds.map((d) => d.data), ['2026-12-11', '2026-12-18', '2026-12-25', '2027-01-01', '2027-01-08']);
});
t('a cada 15 dias', () => {
  const ds = expandirDatas({ datas: [{ data: '2026-12-12', inicio: '22:00' }], repetir: { a_cada: '15dias', ate: '2027-01-10' } }, agora);
  assert.deepEqual(ds.map((d) => d.data), ['2026-12-12', '2026-12-26', '2027-01-09']);
});
t('todo mês na mesma semana (2º sábado)', () => {
  const ds = expandirDatas({ datas: [{ data: '2026-12-12', inicio: '22:00' }], repetir: { a_cada: 'mes', ate: '2027-03-31' } }, agora);
  assert.deepEqual(ds.map((d) => d.data), ['2026-12-12', '2027-01-09', '2027-02-13', '2027-03-13']);
});
t('5ª sexta pula os meses que não têm', () => {
  const ds = expandirDatas({ datas: [{ data: '2027-01-29', inicio: '23:00' }], repetir: { a_cada: 'mes', ate: '2027-05-31' } }, instante('2027-01-20', '20:00'));
  assert.deepEqual(ds.map((d) => d.data), ['2027-01-29', '2027-04-30']);
});

t('festa de vários dias termina no último dia e não repete', () => {
  const j = { datas: [{ data: '2027-01-02', inicio: '13:00', fim: '15:00', data_fim: '2027-01-04' }], repetir: { a_cada: 'semana', ate: '2027-02-01' } };
  const ds = expandirDatas(j, agora);
  assert.equal(ds.length, 1);
  assert.equal(ds[0].fimMs, instante('2027-01-04', '15:00'));
  assert.equal(faixaFesta(ds[0]), '02/01 13h a 04/01 15h');
});

// lerFestas: some sozinha depois que acaba
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'festas-'));
const casa = { id: 'casa-x', slug: 'casa-x', nome: 'Casa X', uf: 'SP', regiaoNome: 'Zona Sul', regiaoSlug: 'zona-sul', bairro: 'Moema', cidade: 'São Paulo', whatsapp: '5511999999999', logo: '', endereco: '', tipoNome: 'Casa de swing' };
const estados = { SP: { nome: 'São Paulo', regioes: [{ nome: 'Zona Sul', slug: 'zona-sul' }] } };
const grava = (n, j) => fs.writeFileSync(path.join(dir, n + '.json'), JSON.stringify(j));
grava('passou', { nome: 'Passou', id_local: 'casa-x', datas: [{ data: '2026-12-05', inicio: '22:00', fim: '04:00' }] });
grava('hoje', { nome: 'Hoje à noite', id_local: 'casa-x', datas: [{ data: '2026-12-09', inicio: '23:00', fim: '05:00' }, { data: '2026-12-10', inicio: '22:00', fim: '04:00' }] });
grava('_modelo', { nome: 'Ignorada', id_local: 'casa-x', datas: [{ data: '2027-01-01', inicio: '22:00' }] });
grava('fora', { nome: 'Desligada', publicar: false, id_local: 'casa-x', datas: [{ data: '2027-01-01', inicio: '22:00' }] });
const avisos = [];
const r = lerFestas(dir, (m) => avisos.push(m), { casas: new Map([['casa-x', casa]]), estados, agora });
t('festa que já acabou sai; arquivos com _ e publicar=false ficam de fora', () => {
  assert.deepEqual(r.festas.map((f) => f.nome), ['Hoje à noite']);
  assert.equal(r.encerradas, 1);
});
t('só sobram as datas que ainda não terminaram; WhatsApp vem da casa', () => {
  const f = r.festas[0];
  assert.deepEqual(f.datas.map((d) => d.data), ['2026-12-10']);
  assert.equal(f.whatsapp, '5511999999999');
  assert.equal(f.regiaoSlug, 'zona-sul');
});
fs.rmSync(dir, { recursive: true, force: true });

// limpeza automática dos arquivos antigos
const { festasParaApagar } = await import('../build/limpar-festas.mjs');
const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'limpar-'));
const g2 = (n, j) => fs.writeFileSync(path.join(dir2, n + '.json'), JSON.stringify(j));
g2('velha', { nome: 'Velha', datas: [{ data: '2026-11-20', inicio: '22:00', fim: '04:00' }] });
g2('recente', { nome: 'Recente', datas: [{ data: '2026-12-06', inicio: '22:00', fim: '04:00' }] });
g2('repete', { nome: 'Repete', datas: [{ data: '2026-10-02', inicio: '23:00' }], repetir: { a_cada: 'semana', ate: '2027-02-01' } });
g2('repete-acabou', { nome: 'Acabou', datas: [{ data: '2026-10-02', inicio: '23:00' }], repetir: { a_cada: 'semana', ate: '2026-11-01' } });
g2('_modelo', { nome: 'Modelo', datas: [{ data: '2020-01-01', inicio: '22:00' }] });
t('limpeza apaga só o que terminou há mais de 7 dias', () => {
  assert.deepEqual(festasParaApagar(dir2, agora).sort(), ['repete-acabou.json', 'velha.json']);
});
fs.rmSync(dir2, { recursive: true, force: true });
console.log(`festas: ${ok} testes ok`);
