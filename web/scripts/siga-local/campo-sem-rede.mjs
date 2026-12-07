// O app de campo SEM INTERNET, de ponta a ponta, no build de produção com o service worker (vite preview na 5184,
// feito com VITE_SUPABASE_URL do stack local) → função siga-campo → cópia local do SIGA (MySQL sigateste).
//
// O que prova: depois de UMA entrada com rede, sem abrir nenhuma tela, o aparelho tem guardado o que precisa para
// lançar tudo sem sinal (a memória persistente de `campo/src/core/offline`), hoje, amanhã e na virada do mês; quando
// a rede volta, as filas sobem e as listas se renovam sozinhas.
//
// Cenários (o terceiro argumento escolhe; o padrão são todos):
//   hoje     entra com rede e espera a tela inicial dizer "Funciona sem sinal" (conta as chamadas à função que a
//            carga automática fez); NÃO abre módulo nenhum; corta a rede; reabre o app; monta até a fila de envio uma
//            sessão de produção, uma ficha do Carreteiro (com equipamento de carga) e uma parte diária (a linha de uma
//            máquina e o período de um pequeno porte), com os seletores preenchidos pelo aparelho; a rede volta: as
//            filas sobem sozinhas e o que ficou no InfraWork e no SIGA local é conferido, coluna por coluna.
//   amanha   o mesmo até a fila, com o relógio do aparelho um dia adiante e sem rede desde a véspera; depois a fila
//            do cenário é esvaziada (o servidor local não anda no tempo: recusaria a data futura) e a rede volta: as
//            listas se renovam sozinhas, porque o dia virou.
//   mes      o mesmo até a fila, com o relógio um mês adiante (virada do mês).
//   sem-siga obra que não é do SIGA (a de demonstração, BR-000), com o usuário local: sem abrir nada, sem rede e no
//            dia seguinte, Produção, Viagens e Fotos chegam à fila de envio. Nada é enviado.
//
// Capturas na pasta dada: a tela inicial baixando, pronta e sem rede, e a folha "Dados no aparelho".
// O roteiro põe o Carreteiro e a Parte Diária da obra em "ligada" enquanto roda e devolve o modo que encontrou; o que
// ele grava (InfraWork e SIGA local), ele apaga no fim.
//   node scripts/siga-local/campo-sem-rede.mjs <obra ligada ao projeto 174> <pasta das capturas> [hoje,amanha,mes,sem-siga]
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')

const [OBRA, S = 'capturas-sem-rede', QUAIS = 'hoje,amanha,mes,sem-siga'] = process.argv.slice(2)
if (!OBRA)
  throw new Error(
    'uso: node scripts/siga-local/campo-sem-rede.mjs <obra ligada ao projeto 174> <pasta das capturas> [hoje,amanha,mes,sem-siga]'
  )
const BASE = process.env.E2E_CAMPO_URL ?? 'http://localhost:5184'
const cenarios = QUAIS.split(',').map((c) => c.trim())
mkdirSync(S, { recursive: true })

const sql = (q) =>
  execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_infrawork-web', 'psql', '-U', 'postgres', '-At', '-F', '|', '-c', q],
    { encoding: 'utf8' }
  ).trim()
const mysql = (q) =>
  execFileSync(
    'docker',
    ['exec', 'sigateste', 'mysql', '-uroot', '-praiz-de-teste', 'siga', '-N', '-e', q],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
  ).trim()
let falhas = 0
const check = (nome, cond, info = '') => {
  console.log(`${cond ? 'ok    ' : 'FALHOU'} ${nome}${info ? ` — ${info}` : ''}`)
  if (!cond) falhas++
}
const curto = (v, n = 260) => (typeof v === 'string' ? v : (JSON.stringify(v) ?? '')).slice(0, n)

// datas, no fuso de São Paulo (o do app e o do conector)
const diaSP = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d)
const br = (iso) => iso.split('-').reverse().join('/')
const HOJE = diaSP(new Date())
const UM_DIA = 86_400_000
/** O mesmo dia no mês seguinte (ou o último dia dele), em milissegundos a partir de agora. */
const ateOMesSeguinte = () => {
  const [a, m, d] = HOJE.split('-').map(Number)
  const ultimo = new Date(Date.UTC(a, m + 1, 0)).getUTCDate()
  const alvo = Date.UTC(a, m, Math.min(d, ultimo))
  return alvo - Date.UTC(a, m - 1, d)
}

// equipamentos e cadastros do mvt-local.sql
const MOTONIVELADORA = 702 // MN-07: o SIGA sugere o início 520
const PLACA = 801 // PV-30, pequeno porte
const ESCAVADEIRA = 701 // ES-12: o equipamento que carregou o caminhão
const FILAS = ['out_producao', 'out_carreteiro_siga', 'out_parte_diaria_siga', 'out_ficha', 'out_foto']

// ── o servidor, antes ──
sql('delete from integracao_login_tentativa')
const modosAntes = sql(
  `select gravacao_carreteiro || '|' || gravacao_parte_diaria from integracao_obra where obra_id = '${OBRA}'`
).split('|')
const definirModos = (carreteiro, parteDiaria) =>
  sql(
    `update integracao_obra set gravacao_carreteiro = '${carreteiro}', gravacao_parte_diaria = '${parteDiaria}' where obra_id = '${OBRA}'`
  )
definirModos('ligada', 'ligada')
const docsAntes = new Set(
  sql(`select id from integracao_documento where obra_id = '${OBRA}'`).split('\n').filter(Boolean)
)
const maior = (tabela, coluna) => Number(mysql(`select coalesce(max(${coluna}), 0) from ${tabela}`))
const antes = {
  ficha: maior('mvt_carreteiro', 'carreteiro_id'),
  mve: maior('mvt_mve', 'mve_id'),
  epp: maior('mvt_equipamento_pequeno', 'equipamento_pequeno_id'),
  producao: sql(`select coalesce(max(created_at), now()) from acompanhamento_producao where obra_id = '${OBRA}'`)
}
const sobras = mysql(
  `select count(*) from mvt_mve where mve_deletado = 'N' and mve_mve_id = ${MOTONIVELADORA} and mve_dt_movimentacao >= '${HOJE.slice(0, 7)}-01'`
)
check(
  'preparo: a motoniveladora de teste está sem lançamento no mês',
  sobras === '0',
  `${sobras} linha(s) de outro teste: apague-as e rode de novo`
)

const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']
})

/** Um aparelho novo (sem nada guardado), com o service worker ligado. */
async function aparelho() {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    hasTouch: true,
    serviceWorkers: 'allow',
    permissions: ['geolocation', 'camera'],
    geolocation: { latitude: -16.6352, longitude: -49.0141, accuracy: 6 }
  })
  const page = await ctx.newPage()
  const erros = []
  /** as chamadas à função siga-campo, na ordem (a ação de cada uma) */
  const chamadas = []
  page.on('pageerror', (e) => erros.push(String(e).slice(0, 200)))
  page.on('dialog', (d) => d.accept())
  ctx.on('request', (r) => {
    if (r.method() !== 'POST' || !r.url().includes('/functions/v1/siga-campo')) return
    try {
      chamadas.push(JSON.parse(r.postData() ?? '{}').acao ?? '?')
    } catch {
      chamadas.push('?')
    }
  })
  page.setDefaultTimeout(15000)
  return { ctx, page, erros, chamadas }
}

/** O que está guardado no aparelho (IndexedDB), tabela por tabela. */
const guardado = (page, tabelas) =>
  page.evaluate(async (nomes) => {
    const banco = await new Promise((ok, erro) => {
      const r = indexedDB.open('infrawork_campo')
      r.onsuccess = () => ok(r.result)
      r.onerror = () => erro(r.error)
    })
    const saida = {}
    for (const nome of nomes) {
      if (!banco.objectStoreNames.contains(nome)) {
        saida[nome] = []
        continue
      }
      saida[nome] = await new Promise((ok) => {
        const c = banco.transaction(nome).objectStore(nome).getAll()
        c.onsuccess = () => ok(c.result)
      })
    }
    banco.close()
    return saida
  }, tabelas)
/** Esvazia tabelas do aparelho (só as filas dos cenários de data futura, que o servidor local recusaria). */
const esvaziar = (page, tabelas) =>
  page.evaluate(async (nomes) => {
    const banco = await new Promise((ok, erro) => {
      const r = indexedDB.open('infrawork_campo')
      r.onsuccess = () => ok(r.result)
      r.onerror = () => erro(r.error)
    })
    await new Promise((ok, erro) => {
      const t = banco.transaction(nomes, 'readwrite')
      for (const nome of nomes) t.objectStore(nome).clear()
      t.oncomplete = () => ok(null)
      t.onerror = () => erro(t.error)
    })
    banco.close()
  }, tabelas)

const tela = async (page, n = 400) =>
  (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, n)
const visivel = async (page, texto, timeout = 10000) => {
  try {
    await page.getByText(texto, { exact: false }).first().waitFor({ state: 'visible', timeout })
    return true
  } catch {
    return false
  }
}
const folha = (page) => page.getByRole('dialog').last()
/** Abre o seletor de um campo e devolve as opções que o aparelho oferece. */
async function abrirSeletor(page, campo, onde = page) {
  await onde.getByRole('button', { name: campo }).first().click()
  const f = folha(page)
  await f.waitFor()
  await page.waitForTimeout(350)
  const opcoes = []
  for (const b of await f.getByRole('button').all()) {
    const t = (await b.innerText()).replace(/\s+/g, ' ').trim()
    if (t && !/^(Fechar|Deixar em branco|Limpar)$/.test(t)) opcoes.push(t)
  }
  return { folha: f, opcoes }
}
/** Escolhe um item num seletor; devolve quantas opções o aparelho ofereceu. */
async function escolher(page, campo, item, onde = page) {
  const { folha: f, opcoes } = await abrirSeletor(page, campo, onde)
  await f.getByRole('button', { name: item }).first().click()
  await page.waitForTimeout(250)
  return opcoes.length
}
/** Espera um botão existir e ficar habilitado. */
async function habilitado(page, nome, timeout = 20000) {
  const b = page.getByRole('button', { name: nome }).first()
  await b.waitFor({ timeout })
  const fim = Date.now() + timeout
  while (Date.now() < fim) {
    if (await b.isEnabled()) return b
    await page.waitForTimeout(250)
  }
  return b
}

/**
 * Entra com rede e espera a tela inicial dizer que a obra funciona sem sinal. Não abre módulo nenhum.
 * Com `capturas`, atrasa a resposta da função para a tela "baixando" poder ser fotografada.
 */
async function entrar(a, { usuario, senha, obra, capturas = null }) {
  const { ctx, page } = a
  sql('delete from integracao_login_tentativa')
  if (capturas)
    await ctx.route('**/functions/v1/siga-campo', async (rota) => {
      await new Promise((ok) => setTimeout(ok, 1800))
      await rota.continue()
    })
  await page.goto(`${BASE}/login`)
  await page.fill('#email', usuario)
  await page.fill('#senha', senha)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL(`${BASE}/`)
  const situacao = page.getByTestId('situacao-sem-sinal')
  // mais de uma obra liberada: escolhe a do cenário
  const escolha = page.getByText('Selecionar obra').first()
  for (let i = 0; i < 40 && !(await situacao.count()); i++) {
    if (await escolha.count()) {
      await escolha.click()
      await page.getByRole('dialog').getByRole('button', { name: obra }).first().click()
    }
    await page.waitForTimeout(250)
  }
  await situacao.waitFor()
  let viuBaixando = false
  const fim = Date.now() + 90_000
  while (Date.now() < fim) {
    const s = await situacao.getAttribute('data-situacao')
    if (s === 'baixando' && !viuBaixando) {
      viuBaixando = true
      if (capturas) await page.screenshot({ path: `${S}/${capturas}_1_baixando.png` })
    }
    if (s === 'pronto') break
    await page.waitForTimeout(120)
  }
  if (capturas) await ctx.unroute('**/functions/v1/siga-campo')
  const texto = (await situacao.innerText()).replace(/\s+/g, ' ')
  return {
    pronto: (await situacao.getAttribute('data-situacao')) === 'pronto',
    viuBaixando,
    texto
  }
}

/** Corta a rede (o service worker já assumiu a página), adianta o relógio do aparelho e reabre o app. */
async function semRede(a, adiantar = 0) {
  const { ctx, page } = a
  await page.evaluate(async () => {
    await navigator.serviceWorker?.ready
  })
  await page.waitForTimeout(1500)
  await ctx.setOffline(true)
  if (adiantar > 0) await page.clock.install({ time: new Date(Date.now() + adiantar) })
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('situacao-sem-sinal').waitFor()
  await page.waitForTimeout(800)
}

/** Produção: uma sessão com um serviço, até a fila. Devolve o que o aparelho ofereceu. */
async function lancarProducao(page) {
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
  await page.getByText('Produção', { exact: true }).first().click()
  await page.waitForURL(`${BASE}/producao`)
  await page.getByRole('button', { name: /Nova sessão/ }).click()
  await page.waitForURL(`${BASE}/producao/setup`)
  const enc = await abrirSeletor(page, /^Encarregado/)
  await enc.folha.getByRole('button', { name: enc.opcoes[0] }).first().click()
  await (await habilitado(page, 'Continuar')).click()
  await page.waitForURL(`${BASE}/producao/session`)
  await page.getByRole('button', { name: /Adicionar serviço/ }).click()
  const f = folha(page)
  await f.waitFor()
  await page.waitForTimeout(350)
  const servicos = await f.getByRole('button').count()
  // um serviço que não pede local nem material, para o lançamento caber em uma quantidade
  const servico = f.getByRole('button', { name: /^S02 / }).first()
  const nome = (await servico.innerText()).replace(/\s+/g, ' ').trim()
  await servico.click()
  await page.getByLabel(/Quantidade executada/).fill('12,5')
  await page.getByRole('button', { name: 'Adicionar lançamento' }).click()
  await (await habilitado(page, /Finalizar sessão \(1\)/)).click()
  await page.waitForURL(`${BASE}/producao`)
  return { encarregados: enc.opcoes.length, encarregado: enc.opcoes[0], servicos, servico: nome }
}

/** Carreteiro: uma ficha de caminhão de terceiro, com o equipamento de carga, até a fila. */
async function lancarCarreteiro(page) {
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('card-carreteiro-siga').click()
  await page.waitForURL(`${BASE}/carreteiro-siga`)
  const listas = (await page.getByTestId('listas-do-siga').first().innerText()).replace(/\s+/g, ' ')
  await (await habilitado(page, 'Nova ficha')).click()
  await page.waitForURL(`${BASE}/carreteiro-siga/step0`)
  const obras = await escolher(page, /Obra do SIGA/, /6\.508(?!-)/)
  const caminhoes = await escolher(page, /Caminhão/, /CT-01/)
  await (await habilitado(page, 'Continuar para as viagens')).click()
  await page.waitForURL(`${BASE}/carreteiro-siga/step1`)
  const servicos = await escolher(page, /Serviço/, /Transporte de material de jazida/)
  const origens = await escolher(page, /Origem/, /Jazida/)
  const destinos = await escolher(page, /Destino padrão/, /Pista/)
  await page.getByLabel('DT fixo (km)').fill('2')
  await page.getByLabel('Estaca de origem').fill('100')
  await page.getByLabel('Quantidade padrão').fill('10')
  const equipamentos = await escolher(page, /Equipamento de carga/, /ES-12/)
  await page.getByRole('button', { name: 'Adicionar viagem' }).click()
  const rapida = page.getByRole('dialog')
  await rapida.waitFor()
  await page.getByLabel('Hora da carga').fill('06:10')
  await page.getByLabel('Hora da descarga').fill('06:40')
  await page.getByLabel('Estaca de descarga').fill('150')
  const naViagem = (await rapida.getByRole('button', { name: /Equipamento de carga/ }).innerText())
    .replace(/\s+/g, ' ')
    .trim()
  await rapida.getByRole('button', { name: 'Adicionar viagem' }).click()
  const valor = await visivel(page, '125,00')
  await page.getByRole('button', { name: /Revisar e salvar/ }).click()
  await page.waitForURL(`${BASE}/carreteiro-siga/step2`)
  await (await habilitado(page, /Salvar ficha \(1 viagem\)/, 30000)).click()
  await page.waitForURL(`${BASE}/carreteiro-siga/success`)
  await page.waitForTimeout(1200)
  return {
    listas,
    obras,
    caminhoes,
    servicos,
    origens,
    destinos,
    equipamentos,
    naViagem,
    valor,
    fim: await tela(page, 260)
  }
}

/** Parte Diária: a linha do dia de uma máquina e o período de um pequeno porte, até a fila. */
async function lancarParteDiaria(page) {
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('card-parte-diaria-siga').click()
  await page.waitForURL(`${BASE}/parte-diaria-siga`)
  const listas = (await page.getByTestId('listas-do-siga').first().innerText()).replace(/\s+/g, ' ')
  await (await habilitado(page, 'Nova parte diária')).click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/step0`)
  const equipamentos = await escolher(page, /^Equipamento/, /MN-07/)
  await (await habilitado(page, /^Continuar para/)).click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/step1`)
  await page.getByRole('button', { name: 'Adicionar linha' }).click()
  await folha(page).waitFor()
  const medicao = (await folha(page).innerText()).replace(/\s+/g, ' ')
  const obras = await escolher(page, /^Obra/, /6\.508(?!-)/, folha(page))
  const servicos = await escolher(page, /^Serviço/, /Escavacao de material/, folha(page))
  const equipes = await escolher(page, /^Equipe/, /Escavacao 01/, folha(page))
  await page.getByLabel('Término').fill('528')
  await page.getByLabel('Hora de início').fill('07:00')
  await page.getByLabel('Hora de fim').fill('16:00')
  await folha(page)
    .getByRole('button', { name: /^Adicionar linha$/ })
    .click()
  const diferenca = await visivel(page, '520 → 528')
  await page.getByRole('button', { name: /^Revisar e salvar/ }).click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/step2`)
  await (await habilitado(page, /^Salvar o (dia|período)/, 30000)).click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/success`)
  await page.waitForTimeout(1000)
  const fimDia = await tela(page, 260)

  await page.getByRole('button', { name: 'Lançar outro equipamento' }).click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/step0`)
  await escolher(page, /^Equipamento/, /PV-30/)
  await (await habilitado(page, /^Continuar para/)).click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/step1`)
  const obrasDoPeriodo = await escolher(page, /^Obra/, /6\.508(?!-)/)
  const servicosDoPeriodo = await escolher(page, /^Serviço/, /Compactacao manual/)
  await page.getByRole('button', { name: /^Revisar e salvar/ }).click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/step2`)
  await (await habilitado(page, /^Salvar o (dia|período)/, 30000)).click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/success`)
  await page.waitForTimeout(1000)
  return {
    listas,
    equipamentos,
    inicioSugerido: /Início 520 /i.test(medicao),
    medicao: medicao.slice(0, 200),
    obras,
    servicos,
    equipes,
    diferenca,
    obrasDoPeriodo,
    servicosDoPeriodo,
    fimDia,
    fimPeriodo: await tela(page, 260)
  }
}

/** O que os três lançamentos deixaram na fila do aparelho, para a data `dt`. */
async function conferirFila(page, nome, dt, r) {
  const g = await guardado(page, FILAS)
  const producao = g.out_producao
  const ficha = g.out_carreteiro_siga[0]
  const partes = g.out_parte_diaria_siga
  const viagem = ficha?.ficha?.viagens?.[0]
  check(
    `${nome} · produção: encarregado e serviço vieram do aparelho, e a sessão ficou na fila`,
    r.producao.encarregados > 0 &&
      r.producao.servicos > 1 &&
      producao.length === 1 &&
      producao[0].dt === dt &&
      Number(producao[0].quantidade ?? producao[0].qtd ?? producao[0].payload?.quantidade) === 12.5,
    `${r.producao.encarregados} encarregados, ${r.producao.servicos} serviços, ${r.producao.servico} · na fila: ${curto(producao.map((p) => ({ dt: p.dt, st: p.syncStatus, q: p.quantidade ?? p.qtd })))}`
  )
  check(
    `${nome} · Carreteiro: obra, caminhão, serviço, origem, destino e equipamento de carga vieram do aparelho`,
    r.carreteiro.obras >= 2 &&
      r.carreteiro.caminhoes >= 2 &&
      r.carreteiro.servicos >= 1 &&
      r.carreteiro.origens >= 1 &&
      r.carreteiro.destinos >= 1 &&
      r.carreteiro.equipamentos >= 10 &&
      /ES-12/.test(r.carreteiro.naViagem) &&
      r.carreteiro.valor,
    curto(r.carreteiro, 420)
  )
  check(
    `${nome} · Carreteiro: a ficha ficou na fila, com a data e o equipamento de carga (${ESCAVADEIRA}) na viagem`,
    g.out_carreteiro_siga.length === 1 &&
      ficha.dt === dt &&
      ficha.ficha?.dtMovimentacao === dt &&
      viagem?.equipamentoCargaId === ESCAVADEIRA,
    `${curto({ dt: ficha?.dt, st: ficha?.syncStatus, viagem }, 420)}`
  )
  const maquina = partes.find((p) => p.mveId === MOTONIVELADORA)
  const placa = partes.find((p) => p.mveId === PLACA)
  check(
    `${nome} · Parte Diária: equipamento, início sugerido (520), obra, serviço e equipe vieram do aparelho`,
    r.parteDiaria.equipamentos >= 10 &&
      r.parteDiaria.inicioSugerido &&
      r.parteDiaria.obras >= 2 &&
      r.parteDiaria.servicos >= 1 &&
      r.parteDiaria.equipes >= 1 &&
      r.parteDiaria.diferenca &&
      r.parteDiaria.obrasDoPeriodo >= 2 &&
      r.parteDiaria.servicosDoPeriodo >= 1,
    curto(r.parteDiaria, 420)
  )
  check(
    `${nome} · Parte Diária: a linha da máquina (dia novo, 520 → 528) e o período do pequeno porte (do dia 1º do mês até a data) ficaram na fila`,
    partes.length === 2 &&
      maquina?.mve?.dtMovimentacao === dt &&
      maquina.mve.modo === 'DIA_NOVO' &&
      maquina.mve.horimetroInicialEsperado === 520 &&
      maquina.mve.linhas?.[0]?.medicaoTermino === 528 &&
      placa?.epp?.dtInicial === `${dt.slice(0, 7)}-01` &&
      placa.epp.dtFinal === dt,
    curto(
      partes.map((p) => ({
        mve: p.mveId,
        dt: p.dt,
        st: p.syncStatus,
        dia: p.mve && [p.mve.dtMovimentacao, p.mve.modo, p.mve.horimetroInicialEsperado],
        periodo: p.epp && [p.epp.dtInicial, p.epp.dtFinal]
      })),
      400
    )
  )
  return g
}

const SIGA = { usuario: 'apontador01', senha: 'senha-certa', obra: /6\.508/ }

// ───────────────────────────── hoje: tudo sem rede, e a rede volta ─────────────────────────────
async function cenarioHoje() {
  const a = await aparelho()
  const { ctx, page, chamadas, erros } = a
  try {
    const e = await entrar(a, { ...SIGA, capturas: 'inicio' })
    await page.screenshot({ path: `${S}/inicio_2_pronto.png` })
    const carga = [...chamadas]
    check(
      'hoje · depois de entrar, sem abrir nenhum módulo, a tela inicial passa por "baixando" e chega a "Funciona sem sinal"',
      e.pronto && e.viuBaixando && /Funciona sem sinal · dados de/.test(e.texto),
      e.texto
    )
    check(
      'hoje · a carga automática fez UMA chamada por módulo à função (o pacote do Carreteiro e o da Parte Diária)',
      carga.slice().sort().join(',') === 'carreteiro_pacote,parte_diaria_pacote',
      `${carga.length} chamada(s): ${carga.join(', ')}`
    )
    const g0 = await guardado(page, ['pacote_estado', 'pacote_siga'])
    const estados = Object.fromEntries(g0.pacote_estado.map((x) => [x.modulo, x]))
    const bytes = (m) => estados[m]?.bytes ?? 0
    check(
      'hoje · os dois pacotes ficaram guardados no aparelho, com a data a que se referem e quando foram baixados',
      g0.pacote_estado.length === 2 &&
        estados.carreteiro?.dataRef === HOJE &&
        estados.parte_diaria?.dataRef === HOJE &&
        estados.carreteiro.baixadoEm > 0 &&
        estados.parte_diaria.erro == null &&
        g0.pacote_siga.length >= 6,
      `Carreteiro ${bytes('carreteiro')} bytes (${curto(estados.carreteiro?.itens)}), Parte Diária ${bytes('parte_diaria')} bytes (${curto(estados.parte_diaria?.itens)}), ${g0.pacote_siga.length} partes`
    )
    // o que está guardado, na folha da tela inicial
    await page.getByTestId('situacao-sem-sinal').click()
    await page.getByRole('dialog').waitFor()
    await page.waitForTimeout(700)
    const dados = (await page.getByRole('dialog').innerText()).replace(/\s+/g, ' ')
    await page.screenshot({ path: `${S}/inicio_4_dados_no_aparelho.png` })
    check(
      'hoje · "Dados no aparelho" mostra a obra, cada módulo com a data e a hora, o armazenamento e "Atualizar agora"',
      /6\.508/.test(dados) &&
        /Carreteiro/.test(dados) &&
        /Parte Diária/.test(dados) &&
        new RegExp(br(HOJE).slice(0, 5)).test(dados) &&
        (await page.getByTestId('armazenamento-protegido').count()) === 1 &&
        (await page.getByRole('dialog').getByRole('button', { name: /Atualizar agora/ }).count()) === 1,
      dados.slice(0, 420)
    )
    await page.getByRole('dialog').getByRole('button', { name: 'Fechar' }).first().click()

    // ── sem rede ──
    await semRede(a)
    const situacao = page.getByTestId('situacao-sem-sinal')
    await page.screenshot({ path: `${S}/inicio_3_sem_rede.png` })
    check(
      'hoje · sem rede, o app abre pelo service worker, diz que está sem conexão e continua "Funciona sem sinal"',
      (await situacao.getAttribute('data-situacao')) === 'pronto' &&
        (await visivel(page, 'Sem conexão', 3000)),
      await tela(page, 260)
    )
    const antesDeLancar = chamadas.length
    const r = {
      producao: await lancarProducao(page),
      carreteiro: await lancarCarreteiro(page),
      parteDiaria: await lancarParteDiaria(page)
    }
    console.log('       fim da ficha, sem rede:', r.carreteiro.fim)
    console.log('       fim da parte diária, sem rede:', r.parteDiaria.fimDia)
    check(
      'hoje · nas telas dos módulos, as listas são as guardadas ("Pronto para usar sem sinal")',
      /Pronto para usar sem sinal/.test(r.carreteiro.listas) &&
        /Pronto para usar sem sinal/.test(r.parteDiaria.listas),
      `${r.carreteiro.listas} | ${r.parteDiaria.listas}`
    )
    const fila = await conferirFila(page, 'hoje', HOJE, r)
    const pendentes = (g) =>
      FILAS.flatMap((t) => g[t].map((x) => `${t}:${x.syncStatus}`)).filter((x) => !/synced/i.test(x))
    console.log('       fila antes de a rede voltar:', pendentes(fila).join(', '))

    // ── a rede volta: as filas sobem sozinhas ──
    await ctx.setOffline(false)
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    let depois = fila
    const fim = Date.now() + 90_000
    while (Date.now() < fim) {
      depois = await guardado(page, FILAS)
      if (pendentes(depois).length === 0) break
      await page.waitForTimeout(1500)
    }
    check(
      'hoje · a rede volta e as três filas sobem sozinhas (nada pendente no aparelho)',
      pendentes(depois).length === 0,
      pendentes(depois).join(', ') || 'tudo enviado'
    )
    const envios = chamadas.slice(antesDeLancar)
    console.log('       chamadas à função desde que a rede caiu:', envios.join(', '))

    // ── o que ficou no servidor ──
    const novos = sql(
      `select id || '|' || tipo || '|' || estado || '|' || coalesce(rotulo, '') from integracao_documento where obra_id = '${OBRA}' order by created_at`
    )
      .split('\n')
      .filter(Boolean)
      .filter((l) => !docsAntes.has(l.split('|')[0]))
    const tipos = novos
      .map((l) => l.split('|').slice(1, 3).join(':'))
      .sort()
      .join(',')
    check(
      'InfraWork: a ficha, a linha da máquina e o período ficaram registrados como enviados',
      tipos === 'carreteiro:enviado,parte_diaria_epp:enviado,parte_diaria_mve:enviado',
      tipos
    )
    const viagem = mysql(
      `select concat_ws('|', c.carreteiro_mve_id, c.carreteiro_cadastrador_nome, cast(c.carreteiro_valor_ficha as double), r.carreteiro_rodoviario_mve_id, cast(r.carreteiro_rodoviario_volume as double), cast(r.carreteiro_rodoviario_vpgcar as double)) from mvt_carreteiro c join mvt_carreteiro_rodoviario r on r.carreteiro_rodoviario_carreteiro_id = c.carreteiro_id where c.carreteiro_id > ${antes.ficha}`
    )
    check(
      `SIGA: a ficha entrou com quem lançou, o valor (125) e o equipamento de carga na coluna carreteiro_rodoviario_mve_id (${ESCAVADEIRA})`,
      new RegExp(`^\\d+\\|Apontador01-6\\.508\\|125\\|${ESCAVADEIRA}\\|10\\|125$`).test(viagem),
      viagem
    )
    const linha = mysql(
      `select concat_ws('|', mve_mve_id, mve_obra_id, mve_servico_executado_id, mve_medicao_inicio, mve_medicao_termino, mve_dt_movimentacao, mve_h_inicio, mve_h_fim, mve_cadastrador_nome, mve_deletado) from mvt_mve where mve_id > ${antes.mve}`
    )
    check(
      'SIGA: a linha do dia da máquina entrou com a obra, o serviço, o início sugerido pelo aparelho (520), o término, a data e quem lançou',
      linha ===
        `${MOTONIVELADORA}|1|911|520|528|${HOJE}|07:00:00|16:00:00|Apontador01-6.508|N`,
      linha
    )
    const periodo = mysql(
      `select concat_ws('|', equipamento_pequeno_mve_id, equipamento_pequeno_obra_id, equipamento_pequeno_servico_executado_id, equipamento_pequeno_dt_inicial, equipamento_pequeno_dt_final, cast(equipamento_valor as double) > 0, equipamento_pequeno_cadastrador_nome) from mvt_equipamento_pequeno where equipamento_pequeno_id > ${antes.epp}`
    )
    check(
      'SIGA: o período do pequeno porte entrou com a obra, o serviço, as datas, o valor calculado e quem lançou',
      periodo === `${PLACA}|1|914|${HOJE.slice(0, 7)}-01|${HOJE}|1|Apontador01-6.508`,
      periodo
    )
    const producao = sql(
      `select data || '|' || quantidade || '|' || servico_nome || '|' || origem from acompanhamento_producao where obra_id = '${OBRA}' and created_at > '${antes.producao}'`
    )
    check(
      'InfraWork: a produção lançada sem rede entrou na obra, com a data e a quantidade',
      producao.split('\n').length === 1 && producao.startsWith(`${HOJE}|12.5`),
      producao
    )
    // o pacote guardado incorpora o que subiu, sem nova consulta: a próxima linha parte do término gravado
    const pacote = await guardado(page, ['pacote_siga'])
    const detalhe = pacote.pacote_siga.find(
      (x) => x.modulo === 'parte_diaria' && x.parte === `d:${MOTONIVELADORA}`
    )?.valor
    check(
      'hoje · depois do envio, o detalhe guardado da máquina já traz a linha gravada (a próxima parte do término 528), sem baixar o pacote de novo',
      detalhe?.linhas?.some((l) => l.termino === 528 || l.medicaoTermino === 528) &&
        !envios.includes('parte_diaria_pacote'),
      curto(detalhe?.linhas, 300)
    )
    check('hoje · nenhum erro de página', erros.length === 0, erros.slice(0, 3).join(' | '))
  } catch (e) {
    falhas++
    await page.screenshot({ path: `${S}/hoje_erro.png` }).catch(() => {})
    console.log('FALHOU (exceção em "hoje")', String(e?.message ?? e).split('\n')[0])
    console.log('tela:', await tela(page, 700).catch(() => '?'))
  }
  await ctx.close()
  limparServidor()
}

// ───────────────────────────── relógio adiante, sem rede desde a véspera ─────────────────────────────
async function cenarioAdiante(nome, adiantar, { voltar }) {
  const a = await aparelho()
  const { ctx, page, chamadas, erros } = a
  const dt = diaSP(new Date(Date.now() + adiantar))
  try {
    const e = await entrar(a, SIGA)
    check(`${nome} · entra com rede e a obra fica pronta para usar sem sinal`, e.pronto, e.texto)
    const carga = chamadas.length
    await semRede(a, adiantar)
    const situacao = page.getByTestId('situacao-sem-sinal')
    const texto = (await situacao.innerText()).replace(/\s+/g, ' ')
    await page.screenshot({ path: `${S}/${nome}_1_inicio_sem_rede.png` })
    check(
      `${nome} · no dia ${br(dt)}, sem rede desde a véspera, a tela inicial continua "Funciona sem sinal" e diz de quando são os dados (${br(HOJE).slice(0, 5)})`,
      (await situacao.getAttribute('data-situacao')) === 'pronto' &&
        texto.includes(`dados de ${br(HOJE).slice(0, 5)}`),
      texto
    )
    const r = {
      producao: await lancarProducao(page),
      carreteiro: await lancarCarreteiro(page),
      parteDiaria: await lancarParteDiaria(page)
    }
    check(
      `${nome} · as telas dizem de quando são as listas, sem travar`,
      new RegExp(`guardadas em ${br(HOJE).slice(0, 5)}`).test(r.carreteiro.listas) &&
        new RegExp(`guardadas em ${br(HOJE).slice(0, 5)}`).test(r.parteDiaria.listas),
      `${r.carreteiro.listas} | ${r.parteDiaria.listas}`
    )
    await conferirFila(page, nome, dt, r)
    check(
      `${nome} · nenhuma chamada à função foi atendida sem rede`,
      chamadas.length >= carga,
      `${chamadas.length - carga} tentativa(s) sem rede: ${chamadas.slice(carga).join(', ')}`
    )
    if (voltar) {
      // O servidor local não anda no tempo e recusaria a data futura: a fila deste cenário não sobe.
      await esvaziar(page, ['out_producao', 'out_carreteiro_siga', 'out_parte_diaria_siga'])
      const antesDeVoltar = (await guardado(page, ['pacote_estado'])).pacote_estado
      const marca = chamadas.length
      await ctx.setOffline(false)
      await page.evaluate(() => window.dispatchEvent(new Event('online')))
      let estados = antesDeVoltar
      const renovou = (lista) =>
        lista.length === 2 &&
        lista.every(
          (x) => x.baixadoEm > (antesDeVoltar.find((y) => y.modulo === x.modulo)?.baixadoEm ?? 0)
        )
      const fim = Date.now() + 60_000
      while (Date.now() < fim) {
        estados = (await guardado(page, ['pacote_estado'])).pacote_estado
        if (renovou(estados)) break
        await page.waitForTimeout(1000)
      }
      const novas = chamadas.slice(marca)
      check(
        `${nome} · a rede volta e as listas se renovam sozinhas (o dia virou): um pacote novo por módulo, sem abrir tela`,
        renovou(estados) &&
          novas.filter((x) => x === 'carreteiro_pacote').length === 1 &&
          novas.filter((x) => x === 'parte_diaria_pacote').length === 1,
        `chamadas: ${novas.join(', ')}`
      )
    }
    check(`${nome} · nenhum erro de página`, erros.length === 0, erros.slice(0, 3).join(' | '))
  } catch (e) {
    falhas++
    await page.screenshot({ path: `${S}/${nome}_erro.png` }).catch(() => {})
    console.log(`FALHOU (exceção em "${nome}")`, String(e?.message ?? e).split('\n')[0])
    console.log('tela:', await tela(page, 700).catch(() => '?'))
  }
  await ctx.close()
}

// ───────────────────────────── obra que não é do SIGA ─────────────────────────────
async function cenarioSemSiga() {
  const a = await aparelho()
  const { ctx, page, chamadas, erros } = a
  const dt = diaSP(new Date(Date.now() + UM_DIA))
  try {
    const e = await entrar(a, {
      usuario: 'god@infrawork.local',
      senha: process.env.E2E_SENHA_LOCAL ?? 'InfraWork-local-2026',
      obra: /BR-000/
    })
    check(
      'sem-siga · a obra de demonstração fica pronta para usar sem sinal, sem chamar a função do SIGA',
      e.pronto && chamadas.length === 0,
      `${e.texto} · ${chamadas.length} chamada(s)`
    )
    await semRede(a, UM_DIA)
    const situacao = page.getByTestId('situacao-sem-sinal')
    check(
      `sem-siga · no dia ${br(dt)}, sem rede, a tela inicial continua "Funciona sem sinal"`,
      (await situacao.getAttribute('data-situacao')) === 'pronto',
      (await situacao.innerText()).replace(/\s+/g, ' ')
    )
    // Produção
    await page.getByText('Produção', { exact: true }).first().click()
    await page.waitForURL(`${BASE}/producao`)
    await page.getByRole('button', { name: /Nova sessão/ }).click()
    await page.waitForURL(`${BASE}/producao/setup`)
    // a obra pode não ter encarregado cadastrado: aí a sessão segue sem ele
    const enc = await abrirSeletor(page, /^Encarregado/)
    if (enc.opcoes.length) await enc.folha.getByRole('button', { name: enc.opcoes[0] }).first().click()
    else await enc.folha.getByRole('button', { name: 'Fechar' }).first().click()
    await (await habilitado(page, 'Continuar')).click()
    await page.waitForURL(`${BASE}/producao/session`)
    await page.getByRole('button', { name: /Adicionar serviço/ }).click()
    await folha(page).waitFor()
    await page.waitForTimeout(350)
    const servicos = []
    for (const b of await folha(page).getByRole('button').all()) {
      const t = (await b.innerText()).replace(/\s+/g, ' ').trim()
      if (t && t !== 'Fechar') servicos.push(t)
    }
    // de preferência um serviço que não pede material; o local, quando o serviço exige, também vem do aparelho
    const simples = servicos.find((s) => !/material:/i.test(s)) ?? servicos[0]
    await folha(page).getByRole('button', { name: simples }).first().click()
    await page.getByLabel(/Quantidade executada/).fill('8')
    let locaisDaProducao = null
    if (await page.getByRole('button', { name: /^Local \*/ }).count()) {
      const local = await abrirSeletor(page, /^Local/)
      locaisDaProducao = local.opcoes.length
      await local.folha
        .getByRole('button', { name: local.opcoes.find((o) => /Trecho 1/.test(o)) ?? local.opcoes[0] })
        .first()
        .click()
      const inicial = page.getByLabel(/inicial \*/i).first()
      if (await inicial.count()) {
        await inicial.fill('458')
        await page
          .getByLabel(/final \*/i)
          .first()
          .fill('466')
      }
    }
    await page.getByRole('button', { name: 'Adicionar lançamento' }).click()
    await (await habilitado(page, /Finalizar sessão \(1\)/)).click()
    await page.waitForURL(`${BASE}/producao`)
    const g1 = await guardado(page, ['out_producao'])
    check(
      'sem-siga · Produção: serviço e local vieram do aparelho, e a sessão ficou na fila com a data do dia',
      servicos.length > 0 &&
        locaisDaProducao !== 0 &&
        g1.out_producao.length === 1 &&
        g1.out_producao[0].dt === dt,
      `${enc.opcoes.length} encarregados, ${servicos.length} serviços (${simples}), ${locaisDaProducao ?? 'sem'} locais · ${curto(g1.out_producao.map((p) => ({ dt: p.dt, st: p.syncStatus, local: p.localNome })))}`
    )

    // Viagens
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
    await page.getByText('Viagens', { exact: true }).first().click()
    await page.getByRole('button', { name: /Nova ficha/ }).click()
    await page.waitForTimeout(800)
    const caminhao = await abrirSeletor(page, /^(Caminhão|Veículo|Equipamento)/)
    await caminhao.folha.getByRole('button', { name: caminhao.opcoes[0] }).first().click()
    await page.getByLabel('Motorista').fill('Motorista do roteiro')
    await (await habilitado(page, 'Continuar para as viagens')).click()
    await page.waitForTimeout(800)
    await page.getByRole('button', { name: 'Nova viagem' }).click()
    await page.waitForTimeout(800)
    // origem e destino: os seletores que a viagem pede, com o que o aparelho tem (a hora é a do celular)
    const locais = []
    for (const [campo, preferido] of [
      [/^Origem/, /Pista — Trecho 1/],
      [/^Destino/, /Bota-fora/]
    ]) {
      const sel = await abrirSeletor(page, campo)
      locais.push(sel.opcoes.length)
      await sel.folha
        .getByRole('button', { name: sel.opcoes.find((o) => preferido.test(o)) ?? sel.opcoes[0] })
        .first()
        .click()
      await page.waitForTimeout(350)
    }
    const estaca = page.getByLabel(/Estaca de carga/)
    if (await estaca.count()) await estaca.fill('122+10')
    const km = page.getByLabel(/Km de carga/i)
    if (await km.count()) await km.fill('1')
    const quantidade = page.getByLabel(/^Quantidade/)
    if ((await quantidade.count()) && !(await quantidade.inputValue())) await quantidade.fill('12')
    await page.getByRole('button', { name: 'Adicionar viagem' }).click()
    await page.waitForTimeout(600)
    await (await habilitado(page, /^Revisar/)).click()
    await page.waitForTimeout(800)
    await (await habilitado(page, 'Gravar ficha')).click()
    await page.waitForTimeout(2500)
    const g2 = await guardado(page, ['out_ficha'])
    check(
      'sem-siga · Viagens: caminhão e locais vieram do aparelho, e a ficha ficou na fila com a data do dia',
      caminhao.opcoes.length > 0 &&
        locais.length === 2 &&
        locais.every((n) => n > 0) &&
        g2.out_ficha.length === 1 &&
        g2.out_ficha[0].dt === dt,
      `${caminhao.opcoes.length} caminhões, locais ${locais.join('/')} · ${curto(g2.out_ficha.map((p) => ({ dt: p.dt, st: p.syncStatus })))} · ${await tela(page, 160)}`
    )

    // Fotos
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
    await page.getByText('Fotos', { exact: true }).first().click()
    await page.getByRole('button', { name: /Tirar foto/ }).first().click()
    await page.waitForTimeout(3500)
    await page.getByRole('button', { name: 'Tirar foto', exact: true }).click()
    await page.getByAltText("Foto com marca d'água").waitFor({ timeout: 30000 })
    await (await habilitado(page, 'Salvar foto', 30000)).click()
    await page.waitForURL(`${BASE}/fotos`)
    await page.waitForTimeout(800)
    const g3 = await guardado(page, ['out_foto'])
    check(
      'sem-siga · Fotos: a foto tirada sem rede ficou guardada na fila do aparelho',
      g3.out_foto.length === 1,
      `${g3.out_foto.length} foto(s) · ${curto(g3.out_foto.map((p) => ({ st: p.syncStatus, obra: p.obraId })))}`
    )
    check('sem-siga · nenhum erro de página', erros.length === 0, erros.slice(0, 3).join(' | '))
  } catch (e) {
    falhas++
    await page.screenshot({ path: `${S}/sem_siga_erro.png` }).catch(() => {})
    console.log('FALHOU (exceção em "sem-siga")', String(e?.message ?? e).split('\n')[0])
    console.log('tela:', await tela(page, 700).catch(() => '?'))
  }
  // nada sobe: o aparelho do cenário é descartado ainda sem rede
  await ctx.close()
}

/** Apaga o que o cenário "hoje" gravou, no SIGA local e no InfraWork. */
function limparServidor() {
  try {
    mysql(
      `delete from mvt_carreteiro_rodoviario where carreteiro_rodoviario_carreteiro_id > ${antes.ficha};
       delete from mvt_carreteiro where carreteiro_id > ${antes.ficha};
       delete from mvt_mve where mve_id > ${antes.mve};
       delete from mvt_equipamento_pequeno where equipamento_pequeno_id > ${antes.epp}`
    )
    const docs = sql(`select id from integracao_documento where obra_id = '${OBRA}'`)
      .split('\n')
      .filter((id) => id && !docsAntes.has(id))
    if (docs.length)
      sql(`delete from integracao_documento where id in (${docs.map((d) => `'${d}'`).join(',')})`)
    const producao = sql(
      `select id from acompanhamento_producao where obra_id = '${OBRA}' and created_at > '${antes.producao}'`
    )
      .split('\n')
      .filter(Boolean)
    if (producao.length) {
      const ids = producao.map((d) => `'${d}'`).join(',')
      sql(`set infrawork.siga_sync = '1'; delete from acompanhamento_producao where id in (${ids})`)
      sql(`delete from integracao_saida where registro_id in (${ids})`)
    }
    console.log(
      `limpeza: ${docs.length} registro(s) de envio e ${producao.length} produção(ões) do roteiro apagados; SIGA local de volta ao que era`
    )
  } catch (e) {
    falhas++
    console.log(`FALHOU a limpeza: ${e?.message ?? e}`)
  }
}

try {
  if (cenarios.includes('hoje')) await cenarioHoje()
  if (cenarios.includes('amanha')) await cenarioAdiante('amanha', UM_DIA, { voltar: true })
  if (cenarios.includes('mes')) await cenarioAdiante('mes', ateOMesSeguinte(), { voltar: false })
  if (cenarios.includes('sem-siga')) await cenarioSemSiga()
} finally {
  await browser.close()
  definirModos(modosAntes[0], modosAntes[1])
  console.log(`módulos de volta a: Carreteiro "${modosAntes[0]}", Parte Diária "${modosAntes[1]}"`)
}
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
