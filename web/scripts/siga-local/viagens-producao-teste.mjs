// Viagens do carreteiro do SIGA que viram produção: serviço do carreteiro ligado a um serviço do orçamento marcado
// como "lançado por viagens". Usa as fichas que o carreteiro-teste.mjs deixou na cópia local (roda depois dele).
import { execFileSync } from 'node:child_process'

const URL = 'http://127.0.0.1:56421'
const ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
const OBRA = process.argv[2]
let falhas = 0
const check = (nome, cond, info = '') => {
  console.log(`${cond ? '✓' : '✗'} ${nome}${info ? ` — ${info}` : ''}`)
  if (!cond) falhas++
}
const sql = (q) =>
  execFileSync('docker', ['exec', '-i', 'supabase_db_infrawork-web', 'psql', '-U', 'postgres', '-At', '-F', '|', '-c', q], { encoding: 'utf8' }).trim()
const mysql = (q) =>
  execFileSync('docker', ['exec', 'sigateste', 'mysql', '-uroot', '-praiz-de-teste', 'siga', '-N', '-e', q], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
const god = (
  await (
    await fetch(`${URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'god@infrawork.local', password: 'InfraWork-local-2026' })
    })
  ).json()
).access_token
const chamar = async (caminho, corpo) => {
  const r = await fetch(`${URL}${caminho}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${god}` },
    body: JSON.stringify(corpo)
  })
  return { status: r.status, j: await r.json().catch(() => ({})) }
}
const sincronizar = () => chamar('/functions/v1/siga', { acao: 'sincronizar', obra_id: OBRA })
const producao = () =>
  sql(`select quantidade, obs, externo->>'viagens' from acompanhamento_producao where obra_id = '${OBRA}' and origem = 'viagens' and externo->>'fonte' = 'siga-carreteiro'`)

const viagensNoSiga = Number(mysql("select count(*) from mvt_carreteiro_rodoviario r join mvt_carreteiro c on c.carreteiro_id = r.carreteiro_rodoviario_carreteiro_id where c.carreteiro_deletado = 'N'"))
if (viagensNoSiga === 0) throw new Error('rode antes o carreteiro-teste.mjs: a cópia local está sem fichas')
const item = sql(`select i.id from item_orcamentario i where i.obra_id = '${OBRA}' and i.tipo = 'servico_grupo' and i.servico_id is not null and not exists (select 1 from integracao_de_para d where d.obra_id = i.obra_id and d.tipo = 'servico' and d.interno_id = i.id) limit 1`)

const cad = await chamar('/functions/v1/siga', { acao: 'cadastros', obra_id: OBRA })
const doCarreteiro = (cad.j.servicos ?? []).filter((s) => s.carreteiro)
check('cadastros: os serviços do carreteiro aparecem marcados, com as viagens contadas',
  cad.status === 200 && doCarreteiro.some((s) => s.id === 901 && s.lancamentos >= 4) && doCarreteiro.some((s) => s.id === 902),
  `${cad.status} ${JSON.stringify(doCarreteiro).slice(0, 300)}`)

const semMarca = await chamar('/rest/v1/rpc/siga_de_para_salvar', { _obra_id: OBRA, _linhas: [{ tipo: 'servico', externo_id: 901, externo_nome: 'Transporte de material de jazida', interno_id: item, fator_conversao: 1 }] })
const s0 = await sincronizar()
check('serviço ligado mas não marcado como viagem: nada vira produção', semMarca.status < 300 && s0.status === 200 && producao() === '', `${semMarca.status} ${JSON.stringify(semMarca.j).slice(0, 100)} ${JSON.stringify(s0.j).slice(0, 160)} | ${producao()}`)

sql(`insert into servico_parametro (item_orcamentario_id, obra_id, modo_lancamento) values ('${item}', '${OBRA}', 'viagens') on conflict (item_orcamentario_id) do update set modo_lancamento = 'viagens'`)
const s1 = await sincronizar()
check('marcado como lançado por viagens: as viagens do dia viram uma linha de produção (soma dos volumes)',
  s1.status === 200 && s1.j.resumo?.viagens?.novos === 1 && producao() === '40.5000|4 viagens (carreteiro do SIGA)|4', `${JSON.stringify(s1.j).slice(0, 200)} | ${producao()}`)
const s1b = await sincronizar()
check('ler de novo não repete nem muda', s1b.j.resumo?.viagens?.novos === 0 && s1b.j.resumo?.viagens?.alterados === 0 && producao().startsWith('40.5000|'), JSON.stringify(s1b.j.resumo?.viagens))

await chamar('/rest/v1/rpc/siga_de_para_salvar', { _obra_id: OBRA, _linhas: [{ tipo: 'servico', externo_id: 901, externo_nome: 'Transporte de material de jazida', interno_id: item, fator_conversao: 1.6 }] })
const s2 = await sincronizar()
check('o fator do vínculo converte o volume (40,5 × 1,6 = 64,8)', producao().startsWith('64.8000|'), `${JSON.stringify(s2.j.resumo?.viagens)} | ${producao()}`)

const umaFicha = mysql("select carreteiro_id from mvt_carreteiro where carreteiro_mve_id = 502 limit 1")
mysql(`update mvt_carreteiro set carreteiro_deletado = 'S' where carreteiro_id = ${umaFicha}`)
const s3 = await sincronizar()
check('ficha excluída no SIGA deixa de contar na próxima leitura (30,5 × 1,6 = 48,8; 3 viagens)', producao() === '48.8000|3 viagens (carreteiro do SIGA)|3', `${JSON.stringify(s3.j.resumo?.viagens)} | ${producao()}`)

const manual = await chamar('/rest/v1/rpc/producao_salvar', { _registros: [{ obra_id: OBRA, data: '2026-11-20', item_orcamentario_id: item, quantidade: 1 }] })
check('o serviço alimentado por viagens não aceita lançamento manual', manual.status >= 400, `${manual.status} ${manual.j.message ?? ''}`)

sql(`update servico_parametro set modo_lancamento = 'quantidade' where item_orcamentario_id = '${item}'`)
const s4 = await sincronizar()
check('desmarcado: a produção das viagens sai', s4.j.resumo?.viagens?.removidos === 1 && producao() === '', `${JSON.stringify(s4.j.resumo?.viagens)} | ${producao()}`)

// limpeza
mysql(`update mvt_carreteiro set carreteiro_deletado = 'N' where carreteiro_id = ${umaFicha}`)
await chamar('/rest/v1/rpc/siga_de_para_salvar', { _obra_id: OBRA, _linhas: [{ tipo: 'servico', externo_id: 901, remover: true }] })
sql(`delete from servico_parametro where item_orcamentario_id = '${item}'`)
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
