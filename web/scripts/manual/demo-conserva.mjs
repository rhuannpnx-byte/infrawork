// Obra de demonstração de CONSERVA para as capturas do manual, só no stack local. Cria uma empresa própria com a
// capacidade `conserva` (a obra do seed-cronograma e as demais empresas não mudam), a obra "Conserva de exemplo"
// (CONS-01) na modalidade conserva, as rodovias BR-060 e BR-452 com o traçado, os lados e os marcos de km (do arquivo
// de teste do app de campo, src/lib/__fixtures__/eixos-br060-br452.json), os contratos 10 e 11, as frentes de serviço,
// os serviços com a forma de medir, as equipes EQ.01 a EQ.06, os tratores TP 01 a TP 04, a usuária das capturas do
// web (adm) e o apontador do app, e os lançamentos de novembro de 2026 como se viessem do campo (com e sem a posição
// do celular, para o selo "Conferir"). Para os capítulos de demandas, programação, diário, mapa e medição: os tipos
// de demanda e as demandas com as fotos do pedido e da correção, a planilha de demandas para a importação
// (saida/demandas-exemplo.xlsx), as fotos de alguns lançamentos, a programação da semana passada (enviada) e da
// atual, os diários de 26 e 27/11 aprovados e o de 30/11 em rascunho, a memória de quantidades e a meta por dia, os
// preços dos contratos e as medições de novembro do contrato 10 (a primeira quinzena fechada). As fotos são desenhos
// gerados aqui, nada de foto real. `apagar` remove tudo o que `montar` criou.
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
import { chromium } from 'playwright'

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
async function q(table, build, c = sb) {
  const { data, error } = await build(c.from(table))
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
  for (const f of ['demandas-exemplo.xlsx', 'correcao-exemplo.jpg', 'camera-correcao.y4m'])
    rmSync(join(AQUI, 'saida', f), { force: true })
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
// o que o escritório faz (demandas, programação, diário, preços e medição) sai em nome da administradora
const admCli = cliente()
const { error: eAdm } = await admCli.auth.signInWithPassword({ email: 'mariana.costa@conserva.exemplo.local', password: SENHA_DEMO })
if (eAdm) throw eAdm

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

// ── fotos desenhadas: a beira da rodovia com o defeito do pedido ou o serviço feito ──────────────────────────
/** Desenho de 960 × 720: céu, pista em perspectiva, sarjeta e o que a cena pede no lado direito. */
function cenaSvg(cena, n) {
  const r = (k) => {
    const x = Math.sin(n * 91.7 + k * 12.9898) * 43758.5453
    return x - Math.floor(x)
  }
  const HZ = 290 + Math.round(r(1) * 30)
  const VX = 470 + Math.round(r(2) * 20)
  const y = (t) => HZ + (720 - HZ) * t
  const dir = (t) => VX + 24 + t * (900 - VX - 24) // borda direita da pista
  const esq = (t) => VX - 24 + t * (60 - VX + 24)
  const s = []
  s.push(`<defs><linearGradient id="ceu" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fb0dc"/><stop offset="1" stop-color="#e6eff5"/></linearGradient>
<linearGradient id="asf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#777c80"/><stop offset="1" stop-color="#44494e"/></linearGradient>
<linearGradient id="campo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#93ab68"/><stop offset="1" stop-color="#5d873a"/></linearGradient></defs>`)
  s.push(`<rect width="960" height="${HZ}" fill="url(#ceu)"/>`)
  for (let i = 0; i < 3; i++) {
    const cx = 100 + r(10 + i) * 760
    const cy = 40 + r(20 + i) * 140
    s.push(`<g fill="#fff" opacity=".8"><ellipse cx="${cx}" cy="${cy}" rx="78" ry="17"/><ellipse cx="${cx + 38}" cy="${cy - 11}" rx="44" ry="15"/></g>`)
  }
  s.push(`<path d="M0 ${HZ} L0 ${HZ - 20} Q 230 ${HZ - 45 - r(3) * 45} 470 ${HZ - 25} T 960 ${HZ - 30 - r(4) * 50} L960 ${HZ} Z" fill="#7b9873"/>`)
  s.push(`<rect y="${HZ}" width="960" height="${720 - HZ}" fill="url(#campo)"/>`)
  for (let i = 0; i < 16; i++) {
    const x = r(30 + i) * 960
    if (Math.abs(x - VX) < 90) continue
    s.push(`<circle cx="${x.toFixed(0)}" cy="${HZ - 5}" r="${(7 + r(50 + i) * 11).toFixed(0)}" fill="#4d6c3a"/>`)
  }
  // pista, faixas de borda, eixo tracejado e sarjeta de concreto
  s.push(`<polygon points="${VX - 24},${HZ} ${VX + 24},${HZ} 900,720 60,720" fill="url(#asf)"/>`)
  s.push(`<polygon points="${VX + 25},${HZ} ${VX + 29},${HZ} 950,720 905,720" fill="#bdbcb3"/>`)
  for (const lado of [-1, 1]) {
    const b0 = VX + lado * 20
    const b1 = lado > 0 ? 872 : 88
    s.push(`<polygon points="${b0 - 1},${HZ} ${b0 + 1},${HZ} ${b1 + 7},720 ${b1 - 7},720" fill="#f2f2ee"/>`)
  }
  for (let k = 0; k < 10; k += 2) {
    const t0 = (k / 10) ** 2
    const t1 = ((k + 1) / 10) ** 2
    const w0 = 1 + 9 * t0
    const w1 = 1 + 9 * t1
    s.push(`<polygon points="${VX - w0 / 2},${y(t0)} ${VX + w0 / 2},${y(t0)} ${VX + w1 / 2},${y(t1)} ${VX - w1 / 2},${y(t1)}" fill="#e8c547"/>`)
  }
  /** Capim no lado direito, de t0 a t1 (profundidade), com a altura que a cena pede. */
  const capim = (t0, t1, altura, cores, qtd, invade = 0) => {
    for (let i = 0; i < qtd; i++) {
      const t = t0 + (t1 - t0) * r(100 + i)
      const x = dir(t) + 30 * t - invade * t * r(300 + i) + r(200 + i) * 520 * t
      const h = altura(t, r(400 + i))
      const dx = (r(500 + i) - 0.5) * h * 0.6
      const cor = cores[Math.floor(r(600 + i) * cores.length)]
      s.push(`<path d="M${x.toFixed(1)} ${y(t).toFixed(1)} Q${(x + dx / 2).toFixed(1)} ${(y(t) - h * 0.6).toFixed(1)} ${(x + dx).toFixed(1)} ${(y(t) - h).toFixed(1)}" stroke="${cor}" stroke-width="${(0.8 + 2.4 * t).toFixed(1)}" fill="none" stroke-linecap="round"/>`)
    }
  }
  const verde = ['#3e6a26', '#567f2e', '#6f9640', '#4a7a2c']
  const cortado = ['#9bb85f', '#aec46e', '#8aa955']
  // lado esquerdo: capim comum
  for (let i = 0; i < 160; i++) {
    const t = 0.05 + 0.95 * r(700 + i)
    const x = esq(t) - 30 * t - r(800 + i) * 420 * t
    const h = (10 + r(900 + i) * 22) * t
    s.push(`<path d="M${x.toFixed(1)} ${y(t).toFixed(1)} l${((r(950 + i) - 0.5) * h * 0.5).toFixed(1)} ${(-h).toFixed(1)}" stroke="${verde[i % 4]}" stroke-width="${(0.8 + 2 * t).toFixed(1)}"/>`)
  }
  const alto = (t, v) => (55 + v * 110) * t
  const baixo = (t, v) => (6 + v * 12) * t
  const comum = (t, v) => (12 + v * 26) * t
  if (cena === 'mato') capim(0.08, 1, alto, verde, 420, 70)
  else if (cena === 'rocado' || cena === 'galho-removido') {
    capim(0.05, 1, baixo, cortado, 320)
    for (const off of [90, 210]) s.push(`<polyline points="${dir(0.1) + off * 0.1},${y(0.1)} ${dir(1) + off},720" stroke="#c4b878" stroke-width="7" stroke-dasharray="40 18" fill="none" opacity=".8"/>`)
  } else if (cena === 'rocada') {
    capim(0.05, 0.36, alto, verde, 200, 30)
    capim(0.36, 1, baixo, cortado, 220)
    const t = 0.34
    const x = dir(t) + 40
    const yy = y(t)
    s.push(`<g><rect x="${x}" y="${yy - 62}" width="74" height="40" rx="4" fill="#d9822b"/><rect x="${x + 40}" y="${yy - 98}" width="32" height="38" rx="3" fill="#2f3a44" opacity=".85"/><circle cx="${x + 14}" cy="${yy - 18}" r="16" fill="#222"/><circle cx="${x + 60}" cy="${yy - 14}" r="22" fill="#222"/><rect x="${x + 74}" y="${yy - 34}" width="70" height="8" fill="#9a5a1f"/><rect x="${x + 138}" y="${yy - 30}" width="40" height="14" fill="#c8c8c0"/></g>`)
  } else capim(0.05, 1, comum, verde, 260)
  const tb = 0.74
  const bx = VX + (dir(tb) - VX) * 0.48
  if (cena === 'buraco') {
    s.push(`<ellipse cx="${bx}" cy="${y(tb)}" rx="${92 * tb}" ry="${30 * tb}" fill="#5f6468"/>`)
    s.push(`<ellipse cx="${bx + 4}" cy="${y(tb) + 2}" rx="${78 * tb}" ry="${23 * tb}" fill="#1f2225"/>`)
    s.push(`<ellipse cx="${bx + 10}" cy="${y(tb) + 6}" rx="${40 * tb}" ry="${9 * tb}" fill="#4b5d6b" opacity=".7"/>`)
    for (let i = 0; i < 6; i++) s.push(`<polyline points="${bx + (r(1000 + i) - 0.5) * 140},${y(tb) + (r(1100 + i) - 0.5) * 40} ${bx + (r(1200 + i) - 0.5) * 260},${y(tb) + (r(1300 + i) - 0.5) * 90}" stroke="#2a2d30" stroke-width="2" fill="none"/>`)
  } else if (cena === 'remendo') {
    const w = 120 * tb
    const h = 42 * tb
    s.push(`<polygon points="${bx - w},${y(tb) - h} ${bx + w},${y(tb) - h} ${bx + w * 1.12},${y(tb) + h} ${bx - w * 1.12},${y(tb) + h}" fill="#2c3033" stroke="#202326" stroke-width="2"/>`)
  } else if (cena === 'sarjeta') {
    s.push(`<polygon points="${VX + 26},${HZ + 4} ${VX + 30},${HZ + 4} 950,720 905,720" fill="#7d5f3e"/>`)
    for (let i = 0; i < 40; i++) {
      const t = 0.15 + 0.85 * r(1400 + i)
      const x = dir(t) + 8 + 30 * t * r(1500 + i)
      s.push(`<ellipse cx="${x}" cy="${y(t)}" rx="${(4 + r(1600 + i) * 9) * t}" ry="${(2 + r(1700 + i) * 4) * t}" fill="${i % 3 ? '#6b5034' : '#5e8a34'}"/>`)
    }
  } else if (cena === 'placa' || cena === 'placa-nova') {
    const t = 0.52
    const x = dir(t) + 70
    const h = 250 * t
    const ang = cena === 'placa' ? 17 : 0
    s.push(`<g transform="rotate(${ang} ${x} ${y(t)})"><rect x="${x - 3}" y="${y(t) - h}" width="6" height="${h}" fill="#8d9196"/><circle cx="${x}" cy="${y(t) - h}" r="${48 * t * 1.4}" fill="#fafafa" stroke="#c62b2b" stroke-width="${11 * t * 1.4}"/><text x="${x}" y="${y(t) - h + 14 * t * 1.4}" font-family="Arial" font-weight="700" font-size="${40 * t * 1.4}" text-anchor="middle" fill="#111">60</text>${cena === 'placa' ? `<rect x="${x - 40 * t}" y="${y(t) - h - 30 * t}" width="${70 * t}" height="${60 * t}" fill="#8a7a5a" opacity=".45"/>` : ''}</g>`)
  } else if (cena === 'galho') {
    const t = 0.66
    const x = VX + (dir(t) - VX) * 0.15
    s.push(`<path d="M${x} ${y(t)} q120 -14 260 12 t200 -6" stroke="#5a3d22" stroke-width="13" fill="none" stroke-linecap="round"/>`)
    for (let i = 0; i < 9; i++) {
      const gx = x + 40 + i * 45
      s.push(`<path d="M${gx} ${y(t)} l${(r(1800 + i) - 0.5) * 50} -${30 + r(1900 + i) * 40}" stroke="#5a3d22" stroke-width="5"/><circle cx="${gx + (r(2000 + i) - 0.5) * 60}" cy="${y(t) - 40 - r(2100 + i) * 30}" r="${16 + r(2200 + i) * 14}" fill="#3f6b2a" opacity=".9"/>`)
    }
  } else if (cena === 'lixo') {
    for (let i = 0; i < 9; i++) {
      const t = 0.45 + 0.5 * r(2300 + i)
      const x = dir(t) + 10 + r(2400 + i) * 90 * t
      const cor = ['#1d1d1f', '#e8e8e4', '#3b5f8a'][i % 3]
      s.push(`<ellipse cx="${x}" cy="${y(t) - 10 * t}" rx="${(14 + r(2500 + i) * 12) * t}" ry="${(10 + r(2600 + i) * 8) * t}" fill="${cor}"/>`)
    }
  }
  if (cena === 'galho-removido') {
    const t = 0.55
    const x = dir(t) + 150
    for (let i = 0; i < 7; i++) s.push(`<path d="M${x + i * 8} ${y(t)} l${60 + i * 6} -${8 + i * 3}" stroke="#6a4a2a" stroke-width="6"/>`)
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="720" viewBox="0 0 960 720">${s.join('')}</svg>`
}
const navegador = await chromium.launch()
const tela = await navegador.newPage({ viewport: { width: 960, height: 720 } })
let nFoto = 0
async function desenhar(cena) {
  nFoto++
  await tela.setContent(`<!doctype html><body style="margin:0">${cenaSvg(cena, nFoto)}</body>`)
  return tela.screenshot({ type: 'jpeg', quality: 82 })
}
/** Sobe a foto desenhada para o bucket das fotos da obra; devolve a foto como as funções do banco pedem. */
async function subirFoto(cena, pasta, extra = {}, c = admCli) {
  const buf = await desenhar(cena)
  const key = `${empresa.id}/${OBRA}/${pasta}/${randomUUID()}.jpg`
  const { error } = await c.storage
    .from('acompanhamento-fotos')
    .upload(key, new Blob([buf], { type: 'image/jpeg' }), { contentType: 'image/jpeg' })
  if (error) throw new Error(`foto ${cena}: ${error.message}`)
  return { storage_key: key, mime: 'image/jpeg', size_bytes: buf.length, width: 960, height: 720, ...extra }
}

// ── os lançamentos gravados (para ligar fotos, demandas e a programação a eles) ──────────────────────────────
const prods = await q('acompanhamento_producao', (t) =>
  t
    .select('id, app_uuid, data, item_orcamentario_id, equipe_id, equipamento_id, trecho_id, posicao_inicio_m, posicao_fim_m, lado')
    .eq('obra_id', OBRA)
    .order('id')
)
const regDe = new Map(reg.map((x) => [x.app_uuid, x]))
const kmDe = (loc, p) => Math.round((loc.inicial + Number(p) / 1000) * 1000) / 1000
const doDia = (dia, item, filtro = () => true) =>
  prods
    .filter((p) => p.data === dia && p.item_orcamentario_id === item && filtro(p))
    .sort((a, b) => Number(a.posicao_inicio_m) - Number(b.posicao_inicio_m))
const LOCAL = { [BR060.id]: BR060, [BR452.id]: BR452 }
const horaLocal = (dia, hora) => `${dia}T${hora}:00-03:00`

// fotos de alguns lançamentos (a da roçada, da drenagem e do remendo), com a posição do celular
const CENA_DO_SERVICO = { [S.rocMec]: 'rocada', [S.rocMan]: 'rocado', [S.dren]: 'sarjeta-limpa', [S.remendo]: 'remendo' }
for (const dia of ['2026-11-26', '2026-11-27', '2026-11-30']) {
  const escolhidos = [
    doDia(dia, S.rocMec, (p) => p.equipamento_id === TP['TP 01'])[0],
    doDia(dia, S.rocMan, (p) => p.lado === 'LD')[0],
    doDia(dia, S.dren)[0],
    doDia(dia, S.remendo)[0]
  ].filter(Boolean)
  for (const [i, p] of escolhidos.entries()) {
    const gps = regDe.get(p.app_uuid)?.medida?.gps?.inicio
    const f = await subirFoto(CENA_DO_SERVICO[p.item_orcamentario_id], 'producao')
    await q('acompanhamento_foto', (t) =>
      t
        .insert({
          obra_id: OBRA,
          producao_id: p.id,
          item_orcamentario_id: p.item_orcamentario_id,
          storage_key: f.storage_key,
          mime: f.mime,
          size_bytes: f.size_bytes,
          width: f.width,
          height: f.height,
          captured_at: horaLocal(dia, ['09:40', '10:15', '11:05', '14:30'][i]),
          lat: gps?.lat ?? null,
          lng: gps?.lng ?? null
        })
        .select('id'),
      admCli
    )
  }
}
console.log('fotos dos lançamentos: ok')

// ── demandas do cliente: os tipos com o prazo e os pedidos com a foto ────────────────────────────────────────
const rpcAdm = (nome, args) => rpc(nome, args, admCli)
const rpcAp = (nome, args) => rpc(nome, args, ap)
const agora = Date.now()
const haHoras = (h) => new Date(agora - h * 3600 * 1000).toISOString()
const tipos = await rpcAdm('demanda_tipos_salvar', {
  _obra_id: OBRA,
  _tipos: [
    { nome: 'Ocorrência', descricao: 'Termo de ocorrência do fiscal', prazo_horas: 24, ordem: 1 },
    { nome: 'Levantamento', descricao: 'Levantamento de pontos a corrigir', prazo_horas: 168, ordem: 2 },
    { nome: 'Urgência', descricao: 'Pedido urgente do centro de operação', prazo_horas: 4, ordem: 3 }
  ]
})
console.log(`tipos de demanda: ${tipos.map((t) => t.nome).join(', ')}`)
/** A foto do pedido, com a hora em que a demanda chegou. */
const evid = async (cena, quando) => [await subirFoto(cena, 'demanda', quando ? { captured_at: quando } : {})]
const itensDe = (demandaId) => q('demanda_item', (t) => t.select('id, ordem').eq('demanda_id', demandaId).order('ordem'))

// 1. ocorrência já atendida (26 e 27/11): a roçada e o remendo do dia 27 atendem os dois itens
const rocada27 = doDia('2026-11-27', S.rocMec, (p) => p.equipamento_id === TP['TP 01'])[0]
const remendo27 = doDia('2026-11-27', S.remendo)[0]
const dOc981 = await rpcAdm('demanda_salvar', {
  _obra_id: OBRA,
  _dados: {
    tipo: 'Ocorrência',
    numero: '0981/2026',
    origem: 'Fiscal do contrato',
    recebida_em: '2026-11-26T09:10:00-03:00',
    itens: [
      {
        grupo: 'Equipe de roçada',
        trecho_id: BR060.id,
        lado: rocada27.lado,
        km_inicial: kmDe(BR060, rocada27.posicao_inicio_m),
        km_final: kmDe(BR060, rocada27.posicao_fim_m),
        elemento: 'VEGETAÇÃO ALTA',
        acao: 'ROÇAR',
        evidencias: await evid('mato', '2026-11-26T09:10:00-03:00')
      },
      {
        grupo: 'Equipe de pavimento',
        trecho_id: BR060.id,
        lado: remendo27.lado,
        km_inicial: kmDe(BR060, remendo27.posicao_inicio_m),
        elemento: 'BURACO NA PISTA',
        acao: 'TAPAR',
        evidencias: await evid('buraco', '2026-11-26T09:10:00-03:00')
      }
    ]
  }
})
const [i981a, i981b] = await itensDe(dOc981)
await rpcAp('demanda_item_atender', {
  _item_id: i981a.id,
  _dados: {
    atendido_em: horaLocal('2026-11-27', '14:20'),
    producao_id: rocada27.id,
    obs: 'Roçado o trecho todo, nos dois sentidos da faixa de domínio.',
    fotos: [await subirFoto('rocado', 'demanda', { captured_at: horaLocal('2026-11-27', '14:10') }, ap)]
  }
})
await rpcAp('demanda_item_atender', {
  _item_id: i981b.id,
  _dados: {
    atendido_em: horaLocal('2026-11-27', '08:50'),
    producao_id: remendo27.id,
    obs: 'Remendo profundo feito.',
    fotos: [await subirFoto('remendo', 'demanda', { captured_at: horaLocal('2026-11-27', '08:40') }, ap)]
  }
})

// 2. levantamento de 30/11 (prazo de 7 dias): cinco pontos, um em atendimento e um atendido
const dLev = await rpcAdm('demanda_salvar', {
  _obra_id: OBRA,
  _dados: {
    tipo: 'Levantamento',
    numero: '12/2026',
    origem: 'Fiscal do contrato',
    descricao: 'Pontos a corrigir na vistoria mensal',
    recebida_em: '2026-11-30T08:00:00-03:00',
    itens: [
      { grupo: 'Equipe de drenagem', equipe_id: EQ['EQ.04'], frente_id: F['Limpeza de drenagem'], trecho_id: BR452.id, lado: 'LD', km_inicial: 57.2, elemento: 'SARJETA OBSTRUÍDA', acao: 'LIMPAR', evidencias: await evid('sarjeta', '2026-11-30T08:00:00-03:00') },
      { grupo: 'Equipe de roçada', equipe_id: EQ['EQ.03'], frente_id: F['Roçada manual'], trecho_id: BR452.id, lado: 'CC', km_inicial: 58, km_final: 58.4, elemento: 'VEGETAÇÃO ALTA', acao: 'ROÇAR', evidencias: await evid('mato', '2026-11-30T08:00:00-03:00') },
      { grupo: 'Equipe de sinalização', trecho_id: BR060.id, lado: 'LE', km_inicial: 281.7, elemento: 'PLACA DANIFICADA', acao: 'SUBSTITUIR', detalhe: 'Placa de velocidade máxima 60 km/h', evidencias: await evid('placa', '2026-11-30T08:00:00-03:00') },
      { grupo: 'Equipe de drenagem', equipe_id: EQ['EQ.04'], frente_id: F['Limpeza de drenagem'], trecho_id: BR060.id, lado: 'LD', km_inicial: 284, elemento: "DESCIDA D'ÁGUA", acao: 'LIMPAR', evidencias: await evid('sarjeta', '2026-11-30T08:00:00-03:00') },
      { grupo: 'Equipe de roçada', trecho_id: BR060.id, lado: 'LD', km_inicial: 286.5, elemento: 'LIXO NO ACOSTAMENTO', acao: 'RECOLHER', evidencias: await evid('lixo', '2026-11-30T08:00:00-03:00') }
    ]
  }
})
const itensLev = await itensDe(dLev)
await rpcAp('demanda_item_atender', {
  _item_id: itensLev[0].id,
  _dados: { situacao: 'em_atendimento', obs: 'Equipe a caminho.' }
})
await rpcAp('demanda_item_atender', {
  _item_id: itensLev[4].id,
  _dados: {
    atendido_em: haHoras(20),
    obs: 'Lixo recolhido.',
    fotos: [await subirFoto('limpo', 'demanda', { captured_at: haHoras(20.2) }, ap)]
  }
})

// 3. ocorrências vencidas e 4. urgência vencendo (os prazos contam de agora)
const dOc994 = await rpcAdm('demanda_salvar', {
  _obra_id: OBRA,
  _dados: {
    tipo: 'Ocorrência',
    numero: '0994/2026',
    origem: 'Fiscal do contrato',
    recebida_em: haHoras(30),
    itens: [
      { grupo: 'Equipe de pavimento', equipe_id: EQ['EQ.05'], frente_id: F['Remendos'], trecho_id: BR060.id, lado: 'LD', km_inicial: 270.2, elemento: 'BURACO NA PISTA', acao: 'TAPAR', detalhe: 'Faixa 1', evidencias: await evid('buraco', haHoras(30)) }
    ]
  }
})
await rpcAdm('demanda_salvar', {
  _obra_id: OBRA,
  _dados: {
    tipo: 'Ocorrência',
    numero: '0990/2026',
    origem: 'Fiscal do contrato',
    recebida_em: '2026-11-30T10:00:00-03:00',
    itens: [
      { grupo: 'Equipe de drenagem', trecho_id: BR452.id, lado: 'LE', km_inicial: 61.4, elemento: 'MATO NA SARJETA', acao: 'CAPINAR', evidencias: await evid('sarjeta', '2026-11-30T10:00:00-03:00') }
    ]
  }
})
await rpcAdm('demanda_salvar', {
  _obra_id: OBRA,
  _dados: {
    tipo: 'Urgência',
    numero: '07/2026',
    origem: 'Centro de operação',
    recebida_em: haHoras(1.5),
    itens: [
      { grupo: 'Equipe de roçada', trecho_id: BR060.id, lado: 'LE', km_inicial: 300.6, elemento: 'GALHO NA PISTA', acao: 'REMOVER', evidencias: await evid('galho', haHoras(1.5)) }
    ]
  }
})
const [i994] = await itensDe(dOc994)
console.log('demandas: 5, com as fotos do pedido e da correção')

// a planilha de demandas para a importação: uma aba por equipe, a foto do pedido na coluna EVIDÊNCIA
{
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  const abas = {
    'Equipe de roçada': [
      ['1003/2026', 'BR-060', 'NORTE', 288.4, 288.9, 'VEGETAÇÃO ALTA', 'ROÇAR', '', 'mato'],
      ['1003/2026', 'BR-060', 'SUL', 289.2, null, 'GALHO NA PISTA', 'REMOVER', '', 'galho']
    ],
    'Equipe de drenagem': [
      ['1003/2026', 'BR-452', 'LESTE', 63.1, null, 'SARJETA OBSTRUÍDA', 'LIMPAR', '', 'sarjeta'],
      ['1003/2026', 'BR-452', 'NÃO CONSTA', 64.8, null, 'LIXO NO ACOSTAMENTO', 'RECOLHER', '', 'lixo']
    ],
    'Equipe de sinalização': [['1003/2026', 'BR-060', 'NORTE', 290.05, null, 'PLACA DANIFICADA', 'SUBSTITUIR', '0,60 m', 'placa']]
  }
  for (const [nome, linhas] of Object.entries(abas)) {
    const ws = wb.addWorksheet(nome)
    ws.getCell('A1').value = 'LEVANTAMENTO DE PONTOS A CORRIGIR'
    ws.getCell('A1').font = { bold: true, size: 13 }
    ws.getRow(3).values = ['Nº', 'RODOVIA', 'SENTIDO', 'KM INICIAL', 'KM FINAL', 'ELEMENTO', 'AÇÃO', 'DIMENSÃO', 'DATA LIMITE', 'EVIDÊNCIA']
    ws.getRow(3).font = { bold: true }
    for (const [i, w] of [12, 10, 12, 11, 11, 24, 14, 11, 13, 26].entries()) ws.getColumn(i + 1).width = w
    for (const [k, l] of linhas.entries()) {
      const linha = 4 + k
      ws.getRow(linha).values = [...l.slice(0, 8), new Date(Date.UTC(2026, 11, 9))]
      ws.getCell(linha, 9).numFmt = 'dd/mm/yyyy'
      ws.getRow(linha).height = 100
      const buf = await desenhar(l[8])
      const img = wb.addImage({ buffer: buf, extension: 'jpeg' })
      ws.addImage(img, { tl: { col: 9.05, row: linha - 1 + 0.05 }, ext: { width: 170, height: 128 } })
    }
  }
  await wb.xlsx.writeFile(join(AQUI, 'saida/demandas-exemplo.xlsx'))
  console.log('planilha de demandas: saida/demandas-exemplo.xlsx')
}
// a foto da correção para o "Atender" do web e o quadro da câmera simulada do app (a placa trocada)
writeFileSync(join(AQUI, 'saida/correcao-exemplo.jpg'), await desenhar('placa-nova'))
{
  await tela.setContent(`<!doctype html><body style="margin:0">${cenaSvg('placa-nova', 7)}</body>`)
  const W = 640
  const H = 480
  const yuv = await tela.evaluate(
    async ([w, h]) => {
      const svg = document.querySelector('svg').outerHTML
      const img = new Image()
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
      await img.decode()
      const cv = document.createElement('canvas')
      cv.width = w
      cv.height = h
      const g = cv.getContext('2d')
      g.drawImage(img, 0, 0, w, h)
      const px = g.getImageData(0, 0, w, h).data
      const Y = new Uint8Array(w * h)
      const U = new Uint8Array((w / 2) * (h / 2))
      const V = new Uint8Array((w / 2) * (h / 2))
      for (let i = 0; i < w * h; i++) {
        const [r, gg, b] = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]]
        Y[i] = Math.round(0.299 * r + 0.587 * gg + 0.114 * b)
      }
      for (let y = 0; y < h / 2; y++)
        for (let x = 0; x < w / 2; x++) {
          const i = (y * 2 * w + x * 2) * 4
          const [r, gg, b] = [px[i], px[i + 1], px[i + 2]]
          U[y * (w / 2) + x] = Math.round(128 - 0.168736 * r - 0.331264 * gg + 0.5 * b)
          V[y * (w / 2) + x] = Math.round(128 + 0.5 * r - 0.418688 * gg - 0.081312 * b)
        }
      const b64 = (a) => btoa(Array.from(a, (c) => String.fromCharCode(c)).join(''))
      return [b64(Y), b64(U), b64(V)]
    },
    [W, H]
  )
  const quadro = Buffer.concat([
    Buffer.from('FRAME\n'),
    ...yuv.map((p) => Buffer.from(p, 'base64'))
  ])
  writeFileSync(
    join(AQUI, 'saida/camera-correcao.y4m'),
    Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F30:1 Ip A1:1 C420jpeg\n`), quadro, quadro])
  )
  console.log('foto e quadro da câmera para as capturas: saida/correcao-exemplo.jpg, saida/camera-correcao.y4m')
}
await navegador.close()

// ── programação semanal: a semana de 23/11 enviada (com o executado) e a atual pela sugestão ─────────────────
/** Um item por executor da semana, da faixa que ele lançou até um pouco além (o programado passa do executado). */
function itensDaSemana(de, ate) {
  const grupos = new Map()
  for (const p of prods) {
    if (p.data < de || p.data > ate) continue
    const x = regDe.get(p.app_uuid)
    const frente = x?.medida?.frente_id
    if (!frente) continue
    const exec = p.equipamento_id ? `q${p.equipamento_id}` : `e${p.equipe_id}`
    const porLado = frente === F['Roçada manual'] ? '' : (p.lado ?? '')
    const chave = `${frente}|${exec}|${p.trecho_id}|${porLado}`
    const g = grupos.get(chave) ?? { frente, p, ini: Infinity, fim: -Infinity, lados: new Set() }
    g.ini = Math.min(g.ini, Number(p.posicao_inicio_m))
    g.fim = Math.max(g.fim, Number(p.posicao_fim_m ?? p.posicao_inicio_m))
    if (p.lado) g.lados.add(p.lado)
    grupos.set(chave, g)
  }
  return [...grupos.values()].map((g) => {
    const loc = LOCAL[g.p.trecho_id]
    const porEquipamento = !!g.p.equipamento_id
    return {
      frente_id: g.frente,
      ...(porEquipamento ? { equipamento_id: g.p.equipamento_id } : { equipe_id: g.p.equipe_id }),
      trecho_id: g.p.trecho_id,
      lados: [...g.lados].sort(),
      km_inicial: kmDe(loc, g.ini),
      km_final: kmDe(loc, g.fim + 1200),
      dias: [1, 2, 3, 4, 5],
      interdicao: porEquipamento ? 'Acostamento' : null
    }
  })
}
const semPassada = await rpcAdm('programacao_salvar', {
  _obra_id: OBRA,
  _dados: { inicio: '2026-11-23', obs: 'Semana de vistoria do fiscal.', itens: itensDaSemana('2026-11-23', '2026-11-29') }
})
await rpcAdm('programacao_enviar', { _semana_id: semPassada })
const sug = await rpcAdm('programacao_sugerir', { _obra_id: OBRA, _inicio: '2026-11-30' })
const propostas = (sug.sugestoes ?? []).filter((x) => x.proposta).map((x) => x.proposta)
const semAtual = await rpcAdm('programacao_salvar', {
  _obra_id: OBRA,
  _dados: {
    inicio: '2026-11-30',
    itens: [...propostas, { demanda_item_id: i994.id, dias: [3, 4], obs: 'Atende a ocorrência 0994/2026' }]
  }
})
await rpcAdm('programacao_enviar', { _semana_id: semAtual })
console.log(`programação: 23/11 e 30/11 enviadas (${propostas.length} propostas da sugestão na semana atual)`)

// ── diário de obra: 26 e 27/11 aprovados, 30/11 em rascunho ─────────────────────────────────────────────────
const EFETIVO = [
  { funcao: 'Encarregado', quantidade: 3 },
  { funcao: 'Operador de trator', quantidade: 2 },
  { funcao: 'Motorista', quantidade: 3 },
  { funcao: 'Rasteleiro', quantidade: 4 },
  { funcao: 'Ajudante', quantidade: 16 }
]
for (const [dia, aprovar] of [['2026-11-26', true], ['2026-11-27', true], ['2026-11-30', false]]) {
  const m = await rpcAdm('diario_montar', { _obra_id: OBRA, _data: dia })
  const id = await rpcAdm('diario_salvar', {
    _obra_id: OBRA,
    _dados: {
      data: dia,
      clima: m.clima,
      chuva_mm: Object.values(m.clima ?? {}).includes('chuva') ? 8 : 0,
      expediente_inicio: '07:00',
      expediente_fim: '17:00',
      efetivo: EFETIVO,
      equipamentos: (m.equipamentos ?? []).map((e) => ({ ...e, horas: 8 })),
      atividades: m.atividades,
      ocorrencias: dia === '2026-11-27' ? 'Vistoria do fiscal no trecho da BR-060 pela manhã.' : null,
      comentarios: null,
      fotos: (m.fotos ?? []).slice(0, 6).map((f) => ({ foto_id: f.foto_id, legenda: f.legenda_sugerida }))
    }
  })
  if (aprovar) await rpcAdm('diario_aprovar', { _diario_id: id })
}
console.log('diário: 26 e 27/11 aprovados, 30/11 em rascunho')

// ── memória de quantidades (área por km e lado) e a meta por dia das frentes de roçada ─────────────────────
const memoria = []
for (let km = 245; km < 335; km++) {
  memoria.push({ lado: 'LD', km, area_m2: Math.round(entre(4200, 6400, 0)), origem: 'importacao' })
  memoria.push({ lado: 'CC', km, area_m2: Math.round(entre(8500, 12500, 0)), origem: 'importacao' })
  memoria.push({ lado: 'LE', km, area_m2: Math.round(entre(4200, 6400, 0)), origem: 'importacao' })
}
await rpcAdm('trecho_memoria_salvar', { _trecho_id: BR060.id, _linhas: memoria })
const memoria452 = []
for (let km = 95; km < 125; km++)
  for (const lado of ['LD', 'CC', 'LE']) memoria452.push({ lado, km, largura_m: lado === 'CC' ? 6 : 4, origem: 'importacao' })
await rpcAdm('trecho_memoria_salvar', { _trecho_id: BR452.id, _linhas: memoria452 })
await q('obra_frente', (t) => t.update({ meta_diaria: { LD: 9600, LE: 9600 } }).eq('id', F['Roçada mecanizada']).select('id'))
await q('obra_frente', (t) => t.update({ meta_diaria: { LD: 1600, CC: 2000, LE: 1600 } }).eq('id', F['Roçada manual']).select('id'))
console.log(`memória de quantidades: ${memoria.length + memoria452.length} faixas`)

// ── preços dos contratos (o do remendo muda em 16/11) e as medições de novembro do contrato 10 ─────────────
await rpcAdm('contrato_precos_salvar', {
  _contrato_id: C['10'],
  _itens: [
    { item_orcamentario_id: S.rocMec, preco_unitario: 1850 },
    { item_orcamentario_id: S.rocMan, preco_unitario: 4200 },
    { item_orcamentario_id: S.dren, preco_unitario: 960 },
    { item_orcamentario_id: S.poda, preco_unitario: 85 },
    { item_orcamentario_id: S.remendo, preco_unitario: 1450 },
    { item_orcamentario_id: S.remendo, preco_unitario: 1520, vigencia_inicio: '2026-11-16' },
    { item_orcamentario_id: S.recomp, preco_unitario: 1380 }
  ]
})
await rpcAdm('contrato_precos_salvar', { _contrato_id: C['11'], _itens: [{ item_orcamentario_id: S.cerca, preco_unitario: 2.1 }] })
const med1 = await rpcAdm('medicao_salvar', {
  _obra_id: OBRA,
  _dados: { contrato_id: C['10'], periodo_inicio: '2026-11-01', periodo_fim: '2026-11-15', obs: 'Primeira quinzena de novembro' }
})
await rpcAdm('medicao_fechar', { _medicao_id: med1 })
await rpcAdm('medicao_salvar', { _obra_id: OBRA, _dados: { contrato_id: C['10'], periodo_fim: '2026-11-30', obs: 'Segunda quinzena de novembro' } })
console.log('medição: 1ª quinzena fechada, 2ª aberta')
await fn('acompanhamento-alertas-recalcular', { obra_id: OBRA }).catch((e) => console.log(`  (alertas: ${e.message.slice(0, 80)})`))

console.log(`
Obra de demonstração montada (estado em ${ESTADO}). Para as capturas:
  MANUAL_EMAIL=mariana.costa@conserva.exemplo.local MANUAL_SENHA=${SENHA_DEMO}
  MANUAL_EMPRESA=${empresa.id} MANUAL_OBRA=${OBRA}
  CAMPO_EMAIL=carlos.lima@conserva.exemplo.local CAMPO_SENHA=${SENHA_DEMO}
  CAMPO_VIDEO=scripts/manual/saida/camera-correcao.y4m (etapa "demandas" do capturar-campo.mjs)
Depois: node scripts/manual/demo-conserva.mjs apagar`)
