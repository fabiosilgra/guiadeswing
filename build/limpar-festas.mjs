// Apaga de dados/festas os arquivos das festas que terminaram há mais de 7 dias.
// Roda sozinho toda segunda-feira pelo GitHub (.github/workflows/limpar-festas.yml).
// Para testar no computador sem apagar nada: node build/limpar-festas.mjs --simular
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listarJson } from './casas.mjs';
import { expandirDatas } from './festas.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'dados/festas');
const DIAS_DE_FOLGA = 7;
const simular = process.argv.includes('--simular');

export function festasParaApagar(dir, agora = Date.now(), folgaDias = DIAS_DE_FOLGA) {
  if (!fs.existsSync(dir)) return [];
  const limite = agora - folgaDias * 86400000;
  const apagar = [];
  for (const f of listarJson(dir)) {
    let j;
    try { j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; } // arquivo com erro: deixa para você ver
    const datas = expandirDatas(j, agora); // datas avulsas + repetições até a data final
    if (!datas.length) continue; // sem data válida: deixa para você corrigir
    const ultimaFim = Math.max(...datas.map((d) => d.fimMs));
    if (ultimaFim < limite) apagar.push(f);
  }
  return apagar;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const lista = festasParaApagar(DIR);
  for (const f of lista) {
    if (!simular) fs.rmSync(path.join(DIR, f));
    console.log(`${simular ? 'Apagaria' : 'Apagado'}: dados/festas/${f}`);
  }
  console.log(lista.length ? `${lista.length} festa(s) antiga(s).` : 'Nenhuma festa antiga para apagar.');
}
