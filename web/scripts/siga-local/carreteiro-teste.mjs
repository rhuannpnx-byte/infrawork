// Carreteiro de terceiros pela função siga-campo, no stack local (cópia local do SIGA + login falso na 5599):
// catálogos, conferência, modo desligado, simulação, envio com os cálculos conferidos, reenvio e recusas.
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
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'supabase_db_infrawork-web',
      'psql',
      '-U',
      'postgres',
      '-At',
      '-F',
      '|',
      '-c',
      q
    ],
    { encoding: 'utf8' }
  ).trim()
const mysql = (q) =>
  execFileSync(
    'docker',
    ['exec', 'sigateste', 'mysql', '-uroot', '-praiz-de-teste', 'siga', '-N', '-e', q],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
  ).trim()
const pedir = async (token, corpo, funcao = 'siga-campo') => {
  const r = await fetch(`${URL}/functions/v1/${funcao}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${token}` },
    body: JSON.stringify(corpo)
  })
  return { status: r.status, j: await r.json().catch(() => ({})) }
}
const campo = (token, acao, extra = {}) => pedir(token, { acao, obra_id: OBRA, ...extra })
const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())

// preparação
for (let i = 0; i < 20; i++) {
  const r = await fetch(`${URL}/functions/v1/siga-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  }).catch(() => null)
  if (r?.status === 400) break
  await new Promise((r) => setTimeout(r, 3000))
}
sql('delete from integracao_login_tentativa')
sql(`delete from integracao_documento where obra_id = '${OBRA}'`)
mysql(
  "delete from mvt_carreteiro_rodoviario; delete from mvt_carreteiro_urbana; delete from mvt_carreteiro; update sys_usuario set usuario_inativo = 'N' where usuario_id = 1"
)
const god = (
  await (
    await fetch(`${URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'god@infrawork.local', password: 'InfraWork-local-2026' })
    })
  ).json()
).access_token
const apt = (
  await (
    await fetch(`${URL}/functions/v1/siga-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: ANON },
      body: JSON.stringify({ usuario: 'apontador01', senha: 'senha-certa' })
    })
  ).json()
).access_token
check('preparo: god e apontador com sessão', !!god && !!apt)
const modo = async (m) =>
  (
    await fetch(`${URL}/rest/v1/rpc/siga_gravacao_definir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${god}` },
      body: JSON.stringify({ _obra_id: OBRA, _modo: m, _modulo: 'carreteiro' })
    })
  ).status

// ── catálogos ──
const cat = await campo(apt, 'carreteiro_catalogo')
check(
  'catálogo: obras do projeto (rodoviária e urbana), locais de carga e destinos, sem nada de outro projeto',
  cat.status === 200 &&
    cat.j.obras?.length === 2 &&
    cat.j.obras.some((o) => o.tipo === 'R') &&
    cat.j.obras.some((o) => o.tipo === 'U') &&
    cat.j.locais_carga?.length === 3 &&
    cat.j.destinos_rodoviario?.length === 2 &&
    cat.j.destinos_urbana?.length >= 1,
  `${cat.status} ${JSON.stringify(cat.j).slice(0, 420)}`
)
const obraR = cat.j.obras?.find((o) => o.tipo === 'R')?.id
const obraU = cat.j.obras?.find((o) => o.tipo === 'U')?.id
const cam = await campo(apt, 'carreteiro_caminhoes', { obra_siga_id: obraR, dt: hoje })
check(
  'caminhões: o chefe da obra, os terceiros dele com contrato na data (sem o de contrato vencido) e o caminhão da frota própria, marcado',
  cam.status === 200 &&
    cam.j.chefe?.id === 2 &&
    cam.j.caminhoes?.map((c) => `${c.id}:${c.proprio}`).join(',') ===
      '501:false,502:false,601:true' &&
    cam.j.caminhoes[0].placa === 'ABC1D23',
  `${cam.status} ${JSON.stringify(cam.j).slice(0, 300)}`
)
const srv = await campo(apt, 'carreteiro_servicos', { mve_id: 501, dt: hoje })
check(
  'serviços do caminhão pelos itens de contrato vigentes',
  srv.status === 200 &&
    srv.j.servicos
      ?.map((s) => s.id)
      .sort()
      .join(',') === '901,902' &&
    srv.j.servicos.find((s) => s.id === 901)?.contratoPreco === 2.5,
  `${srv.status} ${JSON.stringify(srv.j).slice(0, 300)}`
)
const pre = await campo(apt, 'carreteiro_precheck', { obra_siga_id: obraR, mve_id: 501, dt: hoje })
check(
  'conferência do cabeçalho passa',
  pre.status === 200 && pre.j.ok === true && pre.j.chefe?.id === 2,
  JSON.stringify(pre.j).slice(0, 200)
)
const preFora = await campo(apt, 'carreteiro_precheck', { obra_siga_id: 3, mve_id: 501, dt: hoje })
const semVinculo = await campo(god, 'carreteiro_catalogo')
check(
  'obra de outro projeto e usuário sem vínculo com o SIGA são recusados',
  preFora.status === 403 &&
    preFora.j.error?.code === 'PROJETO_NAO_AUTORIZADO' &&
    semVinculo.status === 403 &&
    semVinculo.j.error?.code === 'USUARIO_SEM_VINCULO',
  `${preFora.status} ${preFora.j.error?.code} / ${semVinculo.status} ${semVinculo.j.error?.code}`
)

// ── ficha ──
const viagem = (extra = {}) => ({
  id: crypto.randomUUID(),
  servicoExecutadoId: 901,
  servicoExecutadoNome: 'Transporte de material de jazida',
  mveId: 501,
  localCargaId: 301,
  cargaHora: '07:10',
  cargaEstacaOrigem: '100',
  cargaDtFixo: 2,
  localDescargaId: 401,
  descargaHora: '07:40',
  descargaEstacaDescarga: '150',
  concreto: 'N',
  volume: 10,
  ...extra
})
const fichaR = (extra = {}) => ({
  id: crypto.randomUUID(),
  tipo: 'R',
  mveId: 501,
  obraId: obraR,
  dtMovimentacao: hoje,
  capturedAt: new Date().toISOString(),
  viagens: [viagem(), viagem({ cargaHora: '08:20', descargaHora: '08:55', volume: 12.5 })],
  ...extra
})
const enviar = (token, ficha) => campo(token, 'carreteiro_enviar', { ficha })
const fichas = () => Number(mysql('select count(*) from mvt_carreteiro'))

await modo('desligada')
const desl = await enviar(apt, fichaR())
check(
  'módulo desligado: a ficha é recusada',
  desl.status === 403 && desl.j.error?.code === 'MODULO_DESLIGADO',
  `${desl.status} ${desl.j.error?.code}`
)

check('o god põe o Carreteiro em simulação', (await modo('simulacao')) < 300)
const f1 = fichaR()
const sim = await enviar(apt, f1)
const docSim = sql(
  `select estado, enviado->'cabecalho'->>'ficha', jsonb_array_length(enviado->'viagens'), enviado->'viagens'->0->'calc'->>'vpgcar' from integracao_documento where id = '${f1.id}'`
)
check(
  'simulação: confere e calcula contra o SIGA, guarda as linhas e não grava',
  sim.status === 200 &&
    sim.j.simulado === true &&
    sim.j.valorFicha === 281.25 &&
    docSim === 'simulado|00001|2|125' &&
    fichas() === 0,
  `${sim.status} ${JSON.stringify(sim.j).slice(0, 220)} | ${docSim}`
)

await modo('ligada')
const f2 = fichaR()
const env = await enviar(apt, f2)
const cab = mysql(
  `select carreteiro_obra_id, carreteiro_mve_id, carreteiro_chefe_equipe_id, carreteiro_chefe_equipe_nome, carreteiro_transferencia_id, carreteiro_ficha, carreteiro_valor_ficha, carreteiro_ficha_concreto, carreteiro_medicao_gerada, carreteiro_cadastrador_nome, carreteiro_deletado from mvt_carreteiro where carreteiro_id = ${env.j.carreteiroId ?? 0}`
).split('\t')
const v1 = mysql(
  `select carreteiro_rodoviario_servico_executado_id, carreteiro_rodoviario_contrato_item_id, carreteiro_rodoviario_volume, carreteiro_rodoviario_carga_hora, carreteiro_rodoviario_qde_vg, carreteiro_rodoviario_producao, carreteiro_rodoviario_dtcalc, carreteiro_rodoviario_dtpg, carreteiro_rodoviario_vpgcar, carreteiro_rodoviario_mtransp, carreteiro_rodoviario_cadastrador_nome, timestampdiff(second, carreteiro_rodoviario_cadastrador_dh, now()) < 120 from mvt_carreteiro_rodoviario where carreteiro_rodoviario_carreteiro_id = ${env.j.carreteiroId ?? 0} order by carreteiro_rodoviario_id limit 1`
).split('\t')
check(
  'ligado: cabeçalho gravado com chefe da obra, transferência, número e valor da ficha, e o nome de quem lançou',
  env.status === 200 &&
    cab.join('|') === `${obraR}|501|2|Chefe Administrativo|10|00001|281.25|N|N|Apontador01-6.508|N`,
  `${env.status} ${JSON.stringify(env.j).slice(0, 160)} | ${cab.join('|')}`
)
check(
  'viagem gravada com o item de contrato e os cálculos do SIGA (DT calculado 3, pago 5 pela garantia, valor 125,00)',
  v1.join('|') ===
    '901|1001|10.00|07:10:00|1|50.00|3.0000|5.0000|125.00|13.0000|Apontador01-6.508|1',
  v1.join('|')
)
const de = await enviar(apt, f2)
check(
  'reenvio do mesmo id: devolve a resposta guardada e não grava de novo',
  de.status === 200 &&
    de.j.jaGravado === true &&
    de.j.carreteiroId === env.j.carreteiroId &&
    fichas() === 1,
  `${de.status} ${JSON.stringify(de.j).slice(0, 120)}`
)
const mesmoConteudo = await enviar(apt, { ...f2, id: crypto.randomUUID() })
check(
  'mesma ficha com outro id: reconhecida pelo conteúdo, não duplica',
  mesmoConteudo.status === 200 && mesmoConteudo.j.jaGravado === true && fichas() === 1,
  `${mesmoConteudo.status} ${JSON.stringify(mesmoConteudo.j).slice(0, 120)}`
)
const segunda = await enviar(
  apt,
  fichaR({
    mveId: 502,
    viagens: [viagem({ mveId: 502, cargaHora: '09:00', descargaHora: '09:30' })]
  })
)
check(
  'segunda ficha da obra no ano recebe o número seguinte',
  segunda.status === 200 && segunda.j.numeroFicha === '00002',
  `${segunda.status} ${JSON.stringify(segunda.j).slice(0, 140)}`
)

// urbana
const fU = {
  id: crypto.randomUUID(),
  tipo: 'U',
  mveId: 501,
  obraId: obraU,
  dtMovimentacao: hoje,
  capturedAt: new Date().toISOString(),
  viagens: [
    {
      id: crypto.randomUUID(),
      servicoExecutadoId: 901,
      servicoExecutadoNome: 'Transporte de material de jazida',
      mveId: 501,
      localCargaId: 301,
      cargaHora: '10:00',
      cargaDtFixo: 4,
      localDescargaId: 451,
      descargaHora: '10:30',
      descargaBairro: 'Centro',
      descargaRua: 'Rua das Acácias',
      concreto: 'N',
      volume: 8
    }
  ]
}
const urb = await enviar(apt, fU)
const vu = mysql(
  `select carreteiro_urbana_dtcalc, carreteiro_urbana_dtpg, carreteiro_urbana_vpgcar, carreteiro_urbana_descarga_bairro, carreteiro_urbana_descarga_chapa_apontador from mvt_carreteiro_urbana where carreteiro_urbana_carreteiro_id = ${urb.j.carreteiroId ?? 0}`
).split('\t')
check(
  'ficha urbana: viagem em mvt_carreteiro_urbana, DT calculado = DT fixo',
  urb.status === 200 && vu.join('|') === '4.0000|5.0000|100.00|Centro|000000',
  `${urb.status} ${JSON.stringify(urb.j).slice(0, 140)} | ${vu.join('|')}`
)

// recusas
const r1 = await enviar(apt, fichaR({ mveId: 503, viagens: [viagem({ mveId: 503 })] }))
const r3 = await enviar(apt, fichaR({ obraId: obraU }))
const vRuim = viagem({ volume: 0 })
const r4 = await enviar(apt, fichaR({ viagens: [vRuim] }))
const r5 = await enviar(
  apt,
  fichaR({
    viagens: [
      viagem({
        servicoExecutadoId: 903,
        servicoExecutadoNome: 'Transporte de brita',
        cargaHora: '11:00',
        descargaHora: '11:20'
      })
    ]
  })
)
const r6 = await enviar(apt, { id: 'x' })
check(
  'recusas com o código do SIGA: caminhão sem contrato, tipo diferente da obra, viagem inválida (com o campo), serviço sem contrato e ficha malformada',
  r1.j.error?.code === 'MVE_SEM_CONTRATO_OU_PERMISSAO' &&
    r3.j.error?.code === 'TIPO_DIFERENTE_DA_OBRA' &&
    r4.status === 422 &&
    r4.j.error?.code === 'VIAGEM_INVALIDA' &&
    r4.j.error?.viagemId === vRuim.id &&
    !!r4.j.error?.campo &&
    r5.j.error?.code === 'SEM_CONTRATO_VIGENTE' &&
    r6.status === 400 &&
    r6.j.error?.code === 'VALIDATION_ERROR',
  `${r1.j.error?.code} / ${r3.j.error?.code} / ${r4.status} ${r4.j.error?.code} ${r4.j.error?.campo} / ${r5.j.error?.code} / ${r6.status} ${r6.j.error?.code}`
)
check('nenhuma recusa gravou nada', fichas() === 3, String(fichas()))

// frota própria: a ficha do CB-10 não vira ficha em mvt_carreteiro; sem a parte diária do dia, fica esperando
// (o roteiro da frota própria é o frota-propria-teste.mjs)
const fProprio = fichaR({
  mveId: 601,
  viagens: [viagem({ mveId: 601, cargaHora: '12:10', descargaHora: '12:40' })]
})
const proprio = await enviar(apt, fProprio)
const docProprio = sql(`select estado from integracao_documento where id = '${fProprio.id}'`)
check(
  'caminhão de frota própria: a ficha é aceita e espera a parte diária do dia, sem criar ficha em mvt_carreteiro',
  proprio.status === 200 &&
    proprio.j.proprio === true &&
    proprio.j.aguardandoParteDiaria === true &&
    proprio.j.carreteiroId === undefined &&
    docProprio === 'aguardando' &&
    fichas() === 3,
  `${proprio.status} ${JSON.stringify(proprio.j).slice(0, 200)} | ${docProprio} | ${fichas()}`
)
// a ficha de teste não fica esperando: a próxima parte diária do CB-10 a levaria para o SIGA
sql(`delete from integracao_documento where id = '${fProprio.id}'`)

const docs = sql(
  `select estado, count(*) from integracao_documento where obra_id = '${OBRA}' group by 1 order by 1`
).replace(/\n/g, ' ')
check(
  'registro no InfraWork: o que foi enviado e o que foi simulado',
  docs === 'enviado|4 simulado|1',
  docs
)

await modo('desligada')
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
