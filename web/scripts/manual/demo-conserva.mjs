// Obra de demonstração de CONSERVA para as capturas do manual, só no stack local. Cria uma empresa própria com a
// capacidade `conserva` (a obra do seed-cronograma e as demais empresas não mudam), a obra "Conserva de exemplo"
// (CONS-01) na modalidade conserva, as rodovias BR-060 e BR-452 com o traçado, os lados e os marcos de km (do arquivo
// de teste do app de campo, src/lib/__fixtures__/eixos-br060-br452.json), os contratos 10 e 11, as frentes de serviço,
// os serviços com a forma de medir, as equipes EQ.01 a EQ.06, os tratores TP 01 a TP 04, a usuária das capturas do
// web (adm) e o apontador do app, e os lançamentos de novembro de 2026 como se viessem do campo (com e sem a posição
// do celular, para o selo "Conferir"). `apagar` remove tudo o que `montar` criou.
//
//   SUPABASE_URL=http://127.0.0.1:56421 SUPABASE_ANON_KEY=<anon> E2E_PASSWORD=<senha do god> \
//     node scripts/manual/demo-conserva.mjs montar     (escreve saida/demo-conserva.json e mostra as variáveis)
//   SUPABASE_URL=… SUPABASE_ANON_KEY=… E2E_PASSWORD=… node scripts/manual/demo-conserva.mjs apagar
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const AQUI = dirname(fileURLToPath(import.meta.url))
const ESTADO = join(AQUI, 'saida/demo-conserva.json')
const FIXTURE = resolve(AQUI, '../../../campo/src/lib/__fixtures__/eixos-br060-br452.json')
const URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:55321'
const ANON = process.env.SUPABASE_ANON_KEY
const EMAIL = process.env.E2E_EMAIL ?? 'god@infrawork.local'
const PASSWORD = process.env.E2E_PASSWORD
const SENHA_DEMO = process.env.MANUAL_SENHA ?? 'Exemplo-conserva-2026'
if (!ANON || !PASSWORD) throw new Error('SUPABASE_ANON_KEY e E2E_PASSWORD são obrigatórios')
if (!/127\.0\.0\.1|localhost/.test(URL)) throw new Error('Este script só roda contra o stack local')
const acao = process.argv[2] ?? 'montar'

const cliente = () => createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
const sb = cliente()
const { data: auth, error: authErr } = await sb.auth.signInWithPassword({ email: EMAIL, password: PASSWORD })
if (authErr) throw authErr
const token = auth.session.access_token

async function fn(name, body) {
  const r = await fetch(`${URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  const text = await r.text()
  if (!r.ok) throw new Error(`${name} ${r.status}: ${text.slice(0, 400)}`)
  return JSON.parse(text)
}
async function rpc(name, args, c = sb) {
  const { data, error } = await c.rpc(name, args)
  if (error) throw new Error(`${name}: ${error.message}`)
  return data
}
async function q(table, build) {
  const { data, error } = await build(sb.from(table))
  if (error) throw new Error(`${table}: ${error.message}`)
  return data
}
/** A empresa e a capacidade saem pelo banco local (não há função de excluir empresa). */
const psql = (sql) =>
  execFileSync('docker', ['exec', '-i', 'supabase_db_infrawork-web', 'psql', '-U', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1'], {
    input: sql,
    encoding: 'utf8'
  }).trim()

if (acao === 'apagar') {
  if (!existsSync(ESTADO)) throw new Error(`sem ${ESTADO}: nada a apagar`)
  const e = JSON.parse(readFileSync(ESTADO, 'utf8'))
  const feito = []
  if (e.obra) {
    await fn('delete-obra', { obra_id: e.obra })
    feito.push('obra (lançamentos, fotos, cadastro)')
  }
  for (const id of e.usuarios ?? []) {
    await fn('delete-usuario', { id })
    feito.push(`usuário ${id.slice(0, 8)}`)
  }
  if (e.veiculos?.length) {
    await q('frota_veiculo', (t) => t.delete().in('id', e.veiculos).select('id'))
    feito.push('tratores')
  }
  if (e.empresa) {
    psql(`delete from empresa_capacidade where empresa_id = '${e.empresa}'; delete from empresas where id = '${e.empresa}';`)
    feito.push('capacidade e empresa')
  }
  rmSync(ESTADO)
  console.log(`apagado: ${feito.join(', ')}`)
  process.exit(0)
}

// ── montar ──────────────────────────────────────────────────────────────────────────────────────────────────
if (existsSync(ESTADO)) throw new Error(`${ESTADO} já existe: rode "apagar" antes`)
mkdirSync(dirname(ESTADO), { recursive: true })
const estado = { usuarios: [], veiculos: [] }
const guardar = () => writeFileSync(ESTADO, JSON.stringify(estado, null, 1))

const empresa = await fn('create-empresa', { nome: 'Conserva Exemplo' })
estado.empresa = empresa.id
guardar()
await q('empresa_capacidade', (t) => t.upsert({ empresa_id: empresa.id, chave: 'conserva', valor: true }).select())

const obra = await fn('create-obra', { empresa_id: empresa.id, nome: 'Conserva de exemplo', codigo: 'CONS-01' })
const OBRA = obra.id
estado.obra = OBRA
guardar()
await q('obras', (t) =>
  t
    .update({
      status: 'em_andamento',
      rodovia: 'BR-060 e BR-452',
      trecho: 'Conserva rotineira',
      data_inicio_planejada: '2026-05-01',
      data_fim_planejada: '2027-04-30',
      aponta_encarregado: false
    })
    .eq('id', OBRA)
    .select('id')
)
await rpc('obra_definir_modalidade', { _obra_id: OBRA, _modalidade: 'conserva' })

// usuários: a administradora das capturas do web e o apontador do app
const adm = await fn('create-usuario', {
  email: 'mariana.costa@conserva.exemplo.local',
  nome: 'Mariana Costa',
  role: 'adm',
  empresa_id: empresa.id,
  password: SENHA_DEMO
})
estado.usuarios.push(adm.id)
const apontador = await fn('create-usuario', {
  email: 'carlos.lima@conserva.exemplo.local',
  nome: 'Carlos Lima',
  role: 'apontador',
  empresa_id: empresa.id,
  password: SENHA_DEMO
})
estado.usuarios.push(apontador.id)
guardar()
await fn('grant-obra-permissao', { obra_id: OBRA, user_id: apontador.id })

// rodovias: traçado (a cada 50 m), numeração e marcos de km das placas, do arquivo de teste do app
const eixos = JSON.parse(readFileSync(FIXTURE, 'utf8'))
const LADOS = {
  'BR-060': { LD: 'Sul', CC: 'Canteiro central', LE: 'Norte' },
  'BR-452': { LD: 'Leste', CC: 'Canteiro central', LE: 'Oeste' }
}
const COR = { 'BR-060': '#3b82f6', 'BR-452': '#22c55e' }
const locais = {}
for (const [i, e] of eixos.entries()) {
  const coords = e.pontos.map(([lat, lng]) => [lng, lat])
  const lats = e.pontos.map((p) => p[0])
  const lngs = e.pontos.map((p) => p[1])
  const [t] = await q('obra_trecho', (x) =>
    x
      .insert({
        obra_id: OBRA,
        nome: e.nome,
        ordem: i,
        cor: COR[e.nome],
        tipo: 'eixo',
        unidade_espaco_padrao: e.unidade_espaco_padrao,
        marcador_valor_inicial: e.marcador_valor_inicial,
        comprimento_m: e.comprimento_m,
        geometry_geojson: { type: 'LineString', coordinates: coords },
        geometry_bounds: {
          north: Math.max(...lats),
          south: Math.min(...lats),
          east: Math.max(...lngs),
          west: Math.min(...lngs)
        },
        geometry_comprimento_m: e.geometry_comprimento_m,
        geometry_sentido: e.geometry_sentido,
        geometry_importado_em: new Date().toISOString(),
        lado_rotulos: LADOS[e.nome]
      })
      .select('id, nome')
  )
  const n = await rpc('trecho_marcos_salvar', {
    _trecho_id: t.id,
    _marcos: e.placas.map(([km, lat, lng]) => ({ km, lat, lng }))
  })
  locais[e.nome] = { id: t.id, inicial: e.marcador_valor_inicial, pontos: e.pontos }
  console.log(`local ${e.nome}: ${coords.length} vértices, ${n} marcos de km`)
}

// equipes (a obra não aponta o encarregado: o lançamento pede só a equipe)
const NOMES_EQ = ['EQ.01', 'EQ.02', 'EQ.03', 'EQ.04', 'EQ.05', 'EQ.06']
const CORES_EQ = ['#16a34a', '#15803d', '#2563eb', '#0369a1', '#b45309', '#0f766e']
const equipes = await q('equipe', (t) =>
  t
    .insert(NOMES_EQ.map((nome, i) => ({ obra_id: OBRA, nome, tipo: 'Conserva', ordem: i + 1, cor: CORES_EQ[i] })))
    .select('id, nome')
)
const EQ = Object.fromEntries(equipes.map((e) => [e.nome, e.id]))

// tratores da frota da empresa e os equipamentos da obra com o apelido do campo
const tratores = await q('frota_veiculo', (t) =>
  t
    .insert(
      [1, 2, 3, 4].map((i) => ({
        empresa_id: empresa.id,
        prefixo: `TR-10${i}`,
        tipo: 'trator',
        modelo: i <= 2 ? 'Trator com roçadeira lateral' : 'Trator articulado com roçadeira',
        proprietario: 'proprio'
      }))
    )
    .select('id, prefixo')
    .order('prefixo')
)
estado.veiculos = tratores.map((t) => t.id)
guardar()
const equipamentos = await q('obra_equipamento', (t) =>
  t
    .insert(
      tratores.map((v, i) => ({
        obra_id: OBRA,
        veiculo_id: v.id,
        apelido: `TP 0${i + 1}`,
        equipe_id: i <= 1 ? EQ['EQ.01'] : EQ['EQ.02']
      }))
    )
    .select('id, apelido')
)
const TP = Object.fromEntries(equipamentos.map((e) => [e.apelido, e.id]))

// contratos
const contratos = await q('obra_contrato', (t) =>
  t
    .insert([
      { obra_id: OBRA, numero: '10', nome: 'Conserva rotineira', vigencia_inicio: '2026-05-01', vigencia_fim: '2027-04-30', ordem: 1 },
      { obra_id: OBRA, numero: '11', nome: 'Serviços complementares', vigencia_inicio: '2026-05-01', vigencia_fim: '2027-04-30', ordem: 2 }
    ])
    .select('id, numero')
)
const C = Object.fromEntries(contratos.map((c) => [c.numero, c.id]))

// serviços com a forma de medir
const sv = (s) => rpc('conserva_servico_salvar', { _obra_id: OBRA, _servico: s })
const S = {
  rocMec: await sv({ descricao: 'Roçada mecanizada', unidade: 'ha', quantidade: 1800, modo_medicao: 'extensao_largura', medida_fator: 0.0001, pede_lado: true, pede_chuva: true, pede_gps: true }),
  rocMan: await sv({ descricao: 'Roçada manual', unidade: 'ha', quantidade: 240, modo_medicao: 'extensao_largura', medida_fator: 0.0001, pede_lado: true, pede_chuva: true, pede_gps: true }),
  dren: await sv({ descricao: 'Limpeza de sarjeta e valeta', unidade: 'km', quantidade: 400, modo_medicao: 'extensao', medida_fator: 0.001, pede_lado: true, pede_chuva: true, pede_gps: true }),
  poda: await sv({ descricao: 'Poda de árvores', unidade: 'un', quantidade: 600, modo_medicao: 'contagem', medida_fator: 1, pede_lado: true, pede_gps: true }),
  remendo: await sv({ descricao: 'Remendo profundo', unidade: 't', quantidade: 900, modo_medicao: 'dimensoes', medida_fator: 2.4, pede_lado: true, pede_faixa: true, pede_chuva: true, pede_gps: true }),
  recomp: await sv({ descricao: 'Recomposição de revestimento', unidade: 't', quantidade: 500, modo_medicao: 'dimensoes', medida_fator: 2.4, pede_lado: true, pede_faixa: true, pede_chuva: true, pede_gps: true }),
  cerca: await sv({ descricao: 'Roçada cerca a cerca', unidade: 'm', quantidade: 60000, modo_medicao: 'extensao', medida_fator: 1, pede_lado: true, pede_gps: true })
}

// frentes de serviço (cada uma é uma aba da planilha de produção do contrato)
const FRENTES = [
  { nome: 'Roçada mecanizada', contrato: '10', layout: 'area_lado', executor: 'equipamento', servicos: [S.rocMec] },
  { nome: 'Roçada manual', contrato: '10', layout: 'area_tres_lados', executor: 'equipe', servicos: [S.rocMan] },
  { nome: 'Limpeza de drenagem', contrato: '10', layout: 'extensao', executor: 'equipe', servicos: [S.dren] },
  { nome: 'Remendos', contrato: '10', layout: 'dimensoes', executor: 'equipe', servicos: [S.remendo, S.recomp] },
  { nome: 'Poda de árvores', contrato: '10', layout: 'contagem', executor: 'equipe', servicos: [S.poda] },
  { nome: 'Cerca a cerca', contrato: '11', layout: 'extensao_lados', executor: 'equipe', servicos: [S.cerca] }
]
const F = {}
for (const [i, f] of FRENTES.entries()) {
  const [fr] = await q('obra_frente', (t) =>
    t
      .insert({ obra_id: OBRA, contrato_id: C[f.contrato], nome: f.nome, layout: f.layout, executor: f.executor, ordem: i + 1 })
      .select('id')
  )
  await rpc('conserva_frente_servicos_salvar', {
    _frente_id: fr.id,
    _servicos: f.servicos.map((id) => ({ item_orcamentario_id: id, rotulo: null }))
  })
  F[f.nome] = fr.id
}

// ── lançamentos de novembro de 2026, como o app de campo manda ─────────────────────────────────────────────
// gerador fixo: a demonstração sai igual a cada montagem
let semente = 20261101
const sorte = () => ((semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648)
const entre = (a, b, casas = 2) => Math.round((a + sorte() * (b - a)) * 10 ** casas) / 10 ** casas
/** "250+000" a partir da posição no local (km = valor inicial + metros / 1000). */
const estaca = (loc, pos) => {
  const m = Math.round(loc.inicial * 1000 + pos)
  return `${Math.floor(m / 1000)}+${String(m % 1000).padStart(3, '0')}`
}
const pos = (loc, km) => Math.round((km - loc.inicial) * 1000)
/** A leitura do GPS num ponto do eixo (lat e lng entre os pontos de 50 em 50 m). */
function leitura(loc, p, dia, hora) {
  const i = Math.max(0, Math.min(loc.pontos.length - 2, Math.floor(p / 50)))
  const [la, ga] = loc.pontos[i]
  const [lb, gb] = loc.pontos[i + 1]
  const t = (p - i * 50) / 50
  return {
    lat: Math.round((la + (lb - la) * t) * 1e7) / 1e7,
    lng: Math.round((ga + (gb - ga) * t) * 1e7) / 1e7,
    precisao_m: entre(4, 9, 1),
    posicao_m: p,
    em: `${dia}T${hora}:00-03:00`
  }
}
const dias = []
for (let d = 3; d <= 30; d++) {
  const dia = `2026-11-${String(d).padStart(2, '0')}`
  const sem = new Date(`${dia}T12:00:00Z`).getUTCDay()
  if (sem === 0 || sem === 6 || d === 20) continue
  dias.push(dia)
}
const BR060 = locais['BR-060']
const BR452 = locais['BR-452']
const reg = []
function lancar(dia, item, equipe, loc, pIni, pFim, medida, extra = {}) {
  const gps =
    extra.semGps
      ? null
      : {
          inicio: leitura(loc, pIni + (extra.desvio ?? 0) + entre(-6, 6, 1), dia, '08:10'),
          ...(pFim != null ? { fim: leitura(loc, pFim + (extra.desvio ?? 0) + entre(-6, 6, 1), dia, '15:40') } : {})
        }
  reg.push({
    app_uuid: randomUUID(),
    obra_id: OBRA,
    data: dia,
    item_orcamentario_id: item,
    equipe_id: equipe,
    encarregado_id: null,
    quantidade: medida.quantidade ?? 0,
    estaca_inicial: estaca(loc, pIni),
    estaca_final: pFim != null ? estaca(loc, pFim) : null,
    trecho_id: loc.id,
    posicao_inicio_m: pIni,
    posicao_fim_m: pFim,
    obs: extra.obs ?? null,
    medida: { ...medida, quantidade: undefined, gps }
  })
}
let kmTp1 = 250
let kmTp3 = 301.5
let kmMan = 100
let kmDren = 50
let kmRem = 210
let kmCerca = 180
for (const [n, dia] of dias.entries()) {
  const chuva = n === 6 || n === 13
  const obsChuva = chuva ? 'Chuva à tarde, serviço interrompido às 15h.' : null
  // roçada mecanizada: os dois tratores, um lado por lançamento
  const e1 = entre(1.8, 2.9, 3)
  lancar(dia, S.rocMec, EQ['EQ.01'], BR060, pos(BR060, kmTp1), pos(BR060, kmTp1 + e1),
    { frente_id: F['Roçada mecanizada'], equipamento_id: TP['TP 01'], lado: n % 4 < 2 ? 'LE' : 'LD', largura_m: 4, chuva },
    { desvio: n === 0 ? 460 : 0, obs: obsChuva })
  kmTp1 = Math.round((kmTp1 + e1) * 1000) / 1000
  const e3 = entre(1.6, 2.6, 3)
  lancar(dia, S.rocMec, EQ['EQ.02'], BR060, pos(BR060, kmTp3), pos(BR060, kmTp3 + e3),
    { frente_id: F['Roçada mecanizada'], equipamento_id: TP['TP 03'], lado: n % 4 < 2 ? 'LD' : 'LE', largura_m: 4, chuva },
    { obs: obsChuva })
  kmTp3 = Math.round((kmTp3 + e3) * 1000) / 1000
  // roçada manual: os três lados na mesma passada (um lançamento por lado)
  const em = entre(0.45, 0.8, 3)
  for (const [lado, larg] of [['LD', 2.5], ['CC', 3], ['LE', 2.5]])
    lancar(dia, S.rocMan, EQ['EQ.03'], BR452, pos(BR452, kmMan), pos(BR452, kmMan + em),
      { frente_id: F['Roçada manual'], lado, largura_m: larg, chuva },
      { semGps: n === 1 })
  kmMan = Math.round((kmMan + em) * 1000) / 1000
  // limpeza de drenagem e poda
  const ed = entre(0.6, 1.1, 3)
  lancar(dia, S.dren, EQ['EQ.04'], BR452, pos(BR452, kmDren), pos(BR452, kmDren + ed),
    { frente_id: F['Limpeza de drenagem'], lado: n % 2 ? 'LE' : 'LD', chuva }, { obs: obsChuva })
  if (n % 3 === 1)
    lancar(dia, S.poda, EQ['EQ.04'], BR452, pos(BR452, kmDren + ed / 2), null,
      { frente_id: F['Poda de árvores'], lado: 'LD', quantidade: Math.round(entre(3, 9, 0)) })
  kmDren = Math.round((kmDren + ed) * 1000) / 1000
  // remendos: três a cinco por dia, cada um com comprimento × largura × espessura
  const nr = 3 + (n % 3)
  for (let k = 0; k < nr; k++) {
    kmRem = Math.round((kmRem + entre(0.3, 1.4, 3)) * 1000) / 1000
    lancar(dia, k % 4 === 3 ? S.recomp : S.remendo, EQ['EQ.05'], BR060, pos(BR060, kmRem), null,
      { frente_id: F['Remendos'], lado: k % 2 ? 'LE' : 'LD', faixa: k % 2 ? 'F2' : 'F1',
        comprimento_m: entre(1.5, 4, 1), largura_m: entre(0.8, 1.6, 1), espessura_m: k % 4 === 3 ? 0.04 : 0.06, chuva })
  }
  // cerca a cerca (contrato 11), em dias alternados
  if (n % 2 === 0) {
    const ec = entre(0.9, 1.6, 3)
    lancar(dia, S.cerca, EQ['EQ.06'], BR060, pos(BR060, kmCerca), pos(BR060, kmCerca + ec),
      { frente_id: F['Cerca a cerca'], lado: n % 4 ? 'LE' : 'LD' })
    kmCerca = Math.round((kmCerca + ec) * 1000) / 1000
  }
}
const ap = cliente()
const { error: eAp } = await ap.auth.signInWithPassword({
  email: 'carlos.lima@conserva.exemplo.local',
  password: SENHA_DEMO
})
if (eAp) throw eAp
let aceitos = 0
for (let i = 0; i < reg.length; i += 150) {
  const r = await rpc('campo_sync_producao', { _registros: reg.slice(i, i + 150) }, ap)
  aceitos += r.aceitos.length
  if (r.rejeitados.length) throw new Error(`lançamentos recusados: ${JSON.stringify(r.rejeitados.slice(0, 3))}`)
}
console.log(`lançamentos de novembro: ${aceitos}`)
guardar()

console.log(`
Obra de demonstração montada (estado em ${ESTADO}). Para as capturas:
  MANUAL_EMAIL=mariana.costa@conserva.exemplo.local MANUAL_SENHA=${SENHA_DEMO}
  MANUAL_EMPRESA=${empresa.id} MANUAL_OBRA=${OBRA}
  CAMPO_EMAIL=carlos.lima@conserva.exemplo.local CAMPO_SENHA=${SENHA_DEMO}
Depois: node scripts/manual/demo-conserva.mjs apagar`)
