// A PROGRAMAÇÃO SEMANAL no app de campo (conserva, etapa 3), de ponta a ponta, no build de produção com o service
// worker (vite preview na 5184, feito com VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY do stack local) e o banco local
// (migrações 0078–0083).
//
// O que prova:
//   - a obra de conserva com a BR-060 (eixo copiado da 6.508 local), a frente de roçada por equipamento com dois
//     tratores (TP 01 e TP 03), a de drenagem por equipe e uma demanda TRO; a semana atual ENVIADA com 3 itens (um
//     ligado ao item da demanda) e a próxima em rascunho com 1; antes, um trecho lançado pelo TP 03 (outro aparelho)
//     para o item ter executado;
//   - a tela inicial: o cartão Programação (trechos e o % executado da semana) e "funciona sem sinal" contando a
//     programação; "Dados no aparelho" com a programação guardada;
//   - a semana: os itens por frente, com o executor, a rodovia, o km de → até, os lados pelo nome, os dias, a
//     interdição, a observação, a demanda (com o atalho para o item) e a barra do executado; o selo "programado para
//     hoje"; a próxima semana (rascunho; "Lançar aqui" só quando ela começar); o filtro por quem executa numa folha,
//     lembrado depois de recarregar o app (e o cartão já com ele);
//   - SEM REDE (o app reaberto pelo service worker): a semana do aparelho e o "Lançar aqui" — a sessão com a frente, o
//     trator, a equipe e o encarregado do item; o formulário com o local, o primeiro lado (Sul) e o km onde a execução
//     parou (378+400); trocar para o Norte troca o km (380+000, o lado ainda não começou); ao finalizar, volta para a
//     semana com o lançamento aguardando envio;
//   - a rede volta: o lançamento sobe, e o banco tem a frente, o trator, o lado e a faixa; o executado do item sobe na
//     tela (10% → 16%) e na view do banco;
//   - capturas em 390 px nos dois temas (cartão, semana, próxima semana, filtro, setup e formulário do "Lançar aqui",
//     semana depois do envio) e o axe nelas.
// Cria a empresa, a obra, o local, os tratores, o apontador, a demanda e a programação no banco local; apaga tudo no
// fim (E2E_MANTER=1 mantém).
//
//   npm --prefix ../campo run build   (com VITE_SUPABASE_URL=http://127.0.0.1:56421 e VITE_SUPABASE_ANON_KEY do local)
//   VITE_SUPABASE_ANON_KEY=… node scripts/siga-local/campo-programacao.mjs <pasta das capturas>
// O vite preview na 5184 é aberto pelo roteiro se não houver nada nela (e fechado no fim); E2E_CAMPO_URL muda o
// endereço. A senha do god local vem de E2E_SENHA_LOCAL (padrão: a do stack local).
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { createClient } = require('@supabase/supabase-js')
const { AxeBuilder } = require('@axe-core/playwright')

const [S = 'capturas-programacao'] = process.argv.slice(2)
const URL_API = process.env.SUPABASE_URL_LOCAL ?? 'http://127.0.0.1:56421'
const ANON = process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY
const SENHA_GOD = process.env.E2E_SENHA_LOCAL ?? 'InfraWork-local-2026'
const BASE = process.env.E2E_CAMPO_URL ?? 'http://localhost:5184'
if (!ANON) throw new Error('VITE_SUPABASE_ANON_KEY (a chave anon do stack local) é obrigatória')
if (!/127\.0\.0\.1|localhost/.test(URL_API)) throw new Error(`só contra o stack local (${URL_API})`)
mkdirSync(S, { recursive: true })
const CAMPO = fileURLToPath(new URL('../../../campo/', import.meta.url))
const STAMP = Date.now().toString(36)
const NUMERO = `P${STAMP.slice(-6).toUpperCase()}`

let falhas = 0
const check = (nome, cond, info = '') => {
  console.log(`${cond ? '✓' : '✗'} ${nome}${info ? ` — ${info}` : ''}`)
  if (!cond) falhas++
}
const curto = (v, n = 300) => (typeof v === 'string' ? v : (JSON.stringify(v) ?? '')).slice(0, n)
const sql = (q) =>
  execFileSync('docker', ['exec', '-i', 'supabase_db_infrawork-web', 'psql', '-U', 'postgres', '-At', '-F', '|', '-v', 'ON_ERROR_STOP=1'], {
    input: q,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024
  }).trim()
const sqlJson = (q) => JSON.parse(sql(q) || 'null')
const diaSP = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d)
const HOJE = diaSP(new Date())
/** A segunda-feira da semana de um dia AAAA-MM-DD, e o dia + n. */
const somar = (dia, n) => {
  const d = new Date(`${dia}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const isodow = (dia) => new Date(`${dia}T00:00:00Z`).getUTCDay() || 7
const SEGUNDA = somar(HOJE, 1 - isodow(HOJE))
/** Um dia da semana que não é hoje (sábado; no sábado, a sexta): o item programado só nele não ganha o selo de hoje. */
const OUTRO_DIA = isodow(HOJE) === 6 ? { n: 5, nome: 'sex' } : { n: 6, nome: 'sáb' }
const PROXIMA = somar(SEGUNDA, 7)

// ── o build e o servidor do app ─────────────────────────────────────────────────────────────────────────────────
const bundle = readdirSync(`${CAMPO}dist/assets`).filter((f) => f.endsWith('.js'))
const feitoParaOLocal = bundle.some((f) => readFileSync(`${CAMPO}dist/assets/${f}`, 'utf8').includes(URL_API))
if (!feitoParaOLocal) throw new Error(`o build em campo/dist não aponta para ${URL_API}: rode o build com VITE_SUPABASE_URL=${URL_API}`)
let preview = null
async function noAr() {
  try {
    return (await fetch(BASE)).ok
  } catch {
    return false
  }
}
if (!(await noAr())) {
  const porta = new globalThis.URL(BASE).port || '5184'
  preview = spawn(process.execPath, [`${CAMPO}node_modules/vite/bin/vite.js`, 'preview', '--port', porta, '--strictPort'], {
    cwd: CAMPO,
    stdio: 'ignore'
  })
  for (let i = 0; i < 60 && !(await noAr()); i++) await new Promise((ok) => setTimeout(ok, 250))
  console.log(`vite preview aberto pelo roteiro (pid ${preview.pid}) em ${BASE}`)
}

// ── o cadastro, como o web faz (god do stack local) ─────────────────────────────────────────────────────────────
const sb = createClient(URL_API, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
const { data: entrada, error: erroGod } = await sb.auth.signInWithPassword({ email: 'god@infrawork.local', password: SENHA_GOD })
if (erroGod) throw erroGod
const TOKEN = entrada.session.access_token
async function fn(nome, corpo) {
  const r = await fetch(`${URL_API}/functions/v1/${nome}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo)
  })
  const t = await r.text()
  if (!r.ok) throw new Error(`${nome} ${r.status}: ${t.slice(0, 300)}`)
  return JSON.parse(t)
}
async function rpc(nome, args, cliente = sb) {
  const { data, error } = await cliente.rpc(nome, args)
  if (error) throw new Error(`${nome}: ${error.message}`)
  return data
}
async function q(tabela, montar) {
  const { data, error } = await montar(sb.from(tabela))
  if (error) throw new Error(`${tabela}: ${error.message}`)
  return data
}

const cad = { empresa: null, obra: null, apontador: null, veiculos: [] }
/** As placas de km do KMZ do cliente guardadas no arquivo de teste do app: [km, lat, lng]. */
const FIXTURE = JSON.parse(readFileSync(`${CAMPO}src/lib/__fixtures__/eixos-br060-br452.json`, 'utf8'))
const PLACAS = Object.fromEntries(FIXTURE.map((e) => [e.nome, e.placas]))

async function cadastrar() {
  cad.empresa = await fn('create-empresa', { nome: `Programação E2E ${STAMP}` })
  await q('empresa_capacidade', (t) => t.upsert({ empresa_id: cad.empresa.id, chave: 'conserva', valor: true }).select())
  cad.obra = await fn('create-obra', { empresa_id: cad.empresa.id, nome: `Conserva com programação (teste ${STAMP})`, codigo: `PRG-${STAMP}` })
  const OC = cad.obra.id
  await rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'conserva' })

  // a rodovia: o mesmo eixo da 6.508 local (traçado, comprimento, numeração do km 164), com os lados e os marcos
  const origem = sqlJson(`select json_build_object('nome', t.nome, 'geometry_geojson', t.geometry_geojson,
      'comprimento_m', t.comprimento_m, 'geometry_comprimento_m', t.geometry_comprimento_m,
      'unidade_espaco_padrao', t.unidade_espaco_padrao, 'marcador_valor_inicial', t.marcador_valor_inicial,
      'geometry_sentido', t.geometry_sentido)
    from obra_trecho t join obras o on o.id = t.obra_id where o.codigo = '6.508' and t.nome = 'BR-060'`)
  if (!origem) throw new Error('a cópia local da 6.508 não tem o local BR-060')
  const [br] = await q('obra_trecho', (x) =>
    x.insert({ obra_id: OC, ordem: 0, ...origem, lado_rotulos: { LD: 'Sul', CC: 'Canteiro central', LE: 'Norte' } }).select('id')
  )
  cad.br060 = br.id
  const n = await rpc('trecho_marcos_salvar', { _trecho_id: br.id, _marcos: PLACAS['BR-060'].map(([km, lat, lng]) => ({ km, lat, lng })) })
  check(`cadastro: BR-060 com o traçado da 6.508 e ${n} marcos de km das placas`, n === PLACAS['BR-060'].length)

  // equipes (com encarregado), os dois tratores da roçada, contrato, serviços e frentes
  const [enc] = await q('encarregado', (t) => t.insert({ obra_id: OC, nome: 'José da Roçada' }).select())
  const [encDren] = await q('encarregado', (t) => t.insert({ obra_id: OC, nome: 'Paulo da Drenagem' }).select())
  const equipes = await q('equipe', (t) =>
    t.insert([
      { obra_id: OC, nome: 'Roçada 1', tipo: 'Conserva', encarregado_id: enc.id, ordem: 1 },
      { obra_id: OC, nome: 'Drenagem 1', tipo: 'Conserva', encarregado_id: encDren.id, ordem: 2 }
    ]).select().order('ordem')
  )
  cad.equipes = Object.fromEntries(equipes.map((e) => [e.nome, e.id]))
  cad.enc = enc.id
  const tratores = await q('frota_veiculo', (t) =>
    t.insert([
      { empresa_id: cad.empresa.id, prefixo: `TR-${STAMP}-1`, tipo: 'trator', modelo: 'Trator com roçadeira' },
      { empresa_id: cad.empresa.id, prefixo: `TR-${STAMP}-3`, tipo: 'trator', modelo: 'Trator com roçadeira articulada' }
    ]).select().order('prefixo')
  )
  cad.veiculos = tratores.map((t) => t.id)
  const equipamentos = await q('obra_equipamento', (t) =>
    t.insert([
      { obra_id: OC, veiculo_id: tratores[0].id, apelido: 'TP 01', equipe_id: cad.equipes['Roçada 1'] },
      { obra_id: OC, veiculo_id: tratores[1].id, apelido: 'TP 03', equipe_id: cad.equipes['Roçada 1'] }
    ]).select().order('apelido')
  )
  cad.equipamentos = Object.fromEntries(equipamentos.map((e) => [e.apelido, e.id]))
  const [contrato] = await q('obra_contrato', (t) => t.insert({ obra_id: OC, numero: '10', nome: 'Conserva BR-060' }).select())
  const sv = (s) => rpc('conserva_servico_salvar', { _obra_id: OC, _servico: s })
  cad.servicos = {
    rocada: await sv({ descricao: 'Roçada mecanizada', unidade: 'ha', modo_medicao: 'extensao_largura', medida_fator: 0.0001, pede_lado: true, pede_gps: true }),
    drenagem: await sv({ descricao: 'Limpeza de drenagem', unidade: 'm', modo_medicao: 'extensao', pede_lado: true })
  }
  const frentes = await q('obra_frente', (t) =>
    t.insert([
      { obra_id: OC, contrato_id: contrato.id, nome: 'Roçada mecanizada', layout: 'area_lado', executor: 'equipamento', ordem: 1 },
      { obra_id: OC, contrato_id: contrato.id, nome: 'Limpeza de drenagem', layout: 'extensao_lados', executor: 'equipe', ordem: 2 }
    ]).select().order('ordem')
  )
  cad.frentes = Object.fromEntries(frentes.map((f) => [f.nome, f.id]))
  await rpc('conserva_frente_servicos_salvar', { _frente_id: frentes[0].id, _servicos: [cad.servicos.rocada] })
  await rpc('conserva_frente_servicos_salvar', { _frente_id: frentes[1].id, _servicos: [cad.servicos.drenagem] })

  // a demanda do cliente que um item da programação vai atender
  await rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ nome: 'TRO', descricao: 'Termo de registro de ocorrência', prazo_horas: 72 }] })
  cad.demanda = await rpc('demanda_salvar', {
    _obra_id: OC,
    _dados: {
      tipo: 'TRO',
      numero: NUMERO,
      descricao: 'Drenagem obstruída',
      origem: 'Centro de operação',
      itens: [
        { ordem: 1, grupo: 'Drenagem', equipe_id: cad.equipes['Drenagem 1'], trecho_id: br.id, lado: 'LE', km_inicial: 300, km_final: 302,
          local_texto: 'BR 060', lado_texto: 'NORTE', km_texto: '300 a 302', elemento: 'SARJETA', acao: 'LIMPAR' }
      ]
    }
  })
  cad.itemDemanda = sql(`select id from demanda_item where demanda_id = '${cad.demanda}'`)

  // a semana atual (3 itens, enviada) e a próxima (1 item, rascunho)
  const R = cad.frentes['Roçada mecanizada']
  const D = cad.frentes['Limpeza de drenagem']
  cad.semana = await rpc('programacao_salvar', {
    _obra_id: OC,
    _dados: {
      inicio: SEGUNDA,
      obs: 'Chuva prevista na quinta',
      itens: [
        { frente_id: R, equipamento_id: cad.equipamentos['TP 03'], trecho_id: br.id, lados: ['LD', 'LE'], km_inicial: 380, km_final: 372,
          dias: [], interdicao: 'Acostamento', obs: 'Começar pelo lado Sul' },
        { frente_id: R, equipamento_id: cad.equipamentos['TP 01'], trecho_id: br.id, lados: ['LD'], km_inicial: 360, km_final: 364,
          dias: [OUTRO_DIA.n], interdicao: 'Sem interdição' },
        { frente_id: D, equipe_id: cad.equipes['Drenagem 1'], demanda_item_id: cad.itemDemanda, trecho_id: br.id, lados: ['LE'],
          km_inicial: 300, km_final: 302, dias: [1, 2, 3, 4, 5], interdicao: 'Faixa' }
      ]
    }
  })
  await rpc('programacao_enviar', { _semana_id: cad.semana })
  cad.proxima = await rpc('programacao_salvar', {
    _obra_id: OC,
    _dados: {
      inicio: PROXIMA,
      itens: [{ frente_id: R, equipamento_id: cad.equipamentos['TP 03'], trecho_id: br.id, lados: ['LD', 'LE'], km_inicial: 372, km_final: 364 }]
    }
  })
  const itens = sqlJson(`select json_agg(json_build_object('id', id, 'ordem', ordem, 'ini', posicao_inicio_m, 'fim', posicao_fim_m) order by ordem)
    from programacao_item where semana_id = '${cad.semana}'`)
  cad.itens = itens
  cad.item1 = itens[0]
  check(
    `cadastro: a semana de ${SEGUNDA} enviada com 3 itens (o 3º ligado à demanda TRO ${NUMERO}) e a de ${PROXIMA} em rascunho`,
    itens.length === 3 && sql(`select situacao from programacao_semana where id = '${cad.semana}'`) === 'enviada' &&
      sql(`select situacao from programacao_semana where id = '${cad.proxima}'`) === 'rascunho' &&
      sql(`select count(*) from programacao_item where semana_id = '${cad.semana}' and demanda_item_id = '${cad.itemDemanda}'`) === '1',
    itens.map((i) => `${i.ini}→${i.fim} m`).join(' · ')
  )

  // o apontador, só com esta obra
  const email = `apontador.programacao.${STAMP}@e2e.local`
  const senha = `Campo-${STAMP}-123`
  cad.apontador = await fn('create-usuario', { email, nome: 'Apontador da Programação', role: 'apontador', empresa_id: cad.empresa.id, password: senha })
  await fn('grant-obra-permissao', { obra_id: OC, user_id: cad.apontador.id })
  // a conta nasce com senha provisória (0092): a de teste entra direto, sem a tela de definir a senha
  sql(`update profiles set trocar_senha = false where id = '${cad.apontador.id}'`)
  cad.login = { email, senha }

  // antes de o app entrar: o TP 03 já roçou 1,6 km do lado Sul hoje (lançado por outro aparelho)
  const ap = createClient(URL_API, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error: erroAp } = await ap.auth.signInWithPassword({ email, password: senha })
  if (erroAp) throw erroAp
  const ini = Number(cad.item1.ini)
  const r = await rpc('campo_sync_producao', {
    _registros: [{
      app_uuid: randomUUID(), obra_id: OC, data: HOJE, item_orcamentario_id: cad.servicos.rocada, equipe_id: cad.equipes['Roçada 1'],
      encarregado_id: enc.id, quantidade: 0.48, trecho_id: br.id, posicao_inicio_m: ini, posicao_fim_m: ini - 1600,
      estaca_inicial: '380+000', estaca_final: '378+400', frente: null, obs: null, material_qtd: null,
      medida: { frente_id: R, equipamento_id: cad.equipamentos['TP 03'], lado: 'LD', faixa: null, comprimento_m: null, largura_m: 3,
        espessura_m: null, chuva: false, gps: null }
    }]
  }, ap)
  const ex = sqlJson(`select json_build_object('exec', extensao_executada_m, 'prog', extensao_programada_m, 'pct', percentual_executado)
    from vw_programacao_item_execucao where id = '${cad.item1.id}'`)
  check('antes do app: o TP 03 lançou 1,6 km do Sul por outro aparelho; o item 1 tem 1.600 de 16.000 m (10%)',
    r.aceitos?.length === 1 && Number(ex.exec) === 1600 && Number(ex.prog) === 16000 && Number(ex.pct) === 10, `${curto(r)} · ${curto(ex)}`)
}

// ── ajudas do navegador ─────────────────────────────────────────────────────────────────────────────────────────
const guardado = (page, tabelas) =>
  page.evaluate(async (nomes) => {
    const banco = await new Promise((ok, erro) => {
      const r = indexedDB.open('infrawork_campo')
      r.onsuccess = () => ok(r.result)
      r.onerror = () => erro(r.error)
    })
    const saida = {}
    for (const nome of nomes)
      saida[nome] = banco.objectStoreNames.contains(nome)
        ? await new Promise((ok) => {
            const c = banco.transaction(nome).objectStore(nome).getAll()
            c.onsuccess = () => ok(c.result)
          })
        : []
    banco.close()
    return saida
  }, tabelas)
const folha = (page) => page.getByRole('dialog').last()
const achadosAxe = []
async function rodarAxe(page, nome) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  for (const v of r.violations) achadosAxe.push(`${nome}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target?.join(' ')}`)
}
const temas = async (page, nome, { axe = true, pagina = false } = {}) => {
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'))
  await page.waitForTimeout(200)
  await page.screenshot({ path: `${S}/${nome}_claro.png`, fullPage: pagina })
  if (axe) await rodarAxe(page, `${nome} (claro)`)
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await page.waitForTimeout(200)
  await page.screenshot({ path: `${S}/${nome}_escuro.png`, fullPage: pagina })
  if (axe) await rodarAxe(page, `${nome} (escuro)`)
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'))
}
const texto = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim()
async function esperar(cond, ms = 20000, passo = 250) {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (await cond()) return true
    await new Promise((ok) => setTimeout(ok, passo))
  }
  return false
}
const item = (page, id) => page.locator(`[data-testid=item-programado][data-item="${id}"]`)

// ── o roteiro ───────────────────────────────────────────────────────────────────────────────────────────────────
const browser = await chromium.launch()
let page = null
try {
  await cadastrar()
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    hasTouch: true,
    serviceWorkers: 'allow'
  })
  page = await ctx.newPage()
  const erros = []
  page.on('pageerror', (e) => erros.push(String(e).slice(0, 200)))
  page.on('dialog', (d) => d.accept())
  page.setDefaultTimeout(15000)
  const [i1, i2, i3] = cad.itens.map((i) => i.id)

  // ── entrada: o cartão Programação e "funciona sem sinal" com a programação ──
  await page.goto(`${BASE}/login`)
  await page.fill('#email', cad.login.email)
  await page.fill('#senha', cad.login.senha)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL(`${BASE}/`)
  const cartao = page.getByTestId('card-programacao')
  await cartao.waitFor({ timeout: 30000 })
  const situacao = page.getByTestId('situacao-sem-sinal')
  await esperar(async () => (await situacao.getAttribute('data-situacao')) === 'pronto', 30000)
  const g0 = await guardado(page, ['cat_programacao'])
  check(
    'entrada: o cartão Programação com os 3 trechos e o % executado da semana; "funciona sem sinal" com a programação guardada',
    /Programação/.test(await texto(cartao)) && /3 trechos · 7% executado/.test(await texto(cartao)) &&
      (await situacao.getAttribute('data-situacao')) === 'pronto' && g0.cat_programacao[0]?.semanas?.length === 2,
    `${await texto(cartao)} · ${await texto(situacao)}`
  )
  await temas(page, '01_inicio_cartao')
  await situacao.click()
  await folha(page).waitFor()
  await esperar(async () => /Programação da semana/.test(await texto(folha(page))), 5000)
  const dados = await texto(folha(page))
  await temas(page, '01b_dados_no_aparelho')
  check('"Dados no aparelho" mostra a programação guardada: 3 trechos na semana atual e 1 na próxima', /Programação da semana/.test(dados) && /semana atual: 3 trechos · próxima: 1 trecho/.test(dados), dados.slice(0, 300))
  await folha(page).getByRole('button', { name: 'Fechar' }).click()

  // ── a semana ──
  await cartao.click()
  await page.waitForURL(`${BASE}/programacao`)
  await page.getByTestId('item-programado').first().waitFor()
  const ordem = await page.getByTestId('item-programado').evaluateAll((els) => els.map((e) => e.getAttribute('data-item')))
  const grupos = (await page.getByTestId('frente-programada').locator('h2').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '))
  check('semana: os 3 itens por frente (roçada com os dois tratores, depois a drenagem)', ordem.join() === [i1, i2, i3].join() &&
    grupos.join(' | ').toLowerCase() === 'roçada mecanizada · 2 trechos | limpeza de drenagem · 1 trecho', grupos.join(' | '))
  const c1 = await texto(item(page, i1))
  check(
    'item 1: o TP 03, a rodovia e o km de → até no sentido do trabalho, os lados pelo nome, a semana toda, a interdição, a observação e "programado para hoje"',
    /^TP 03/.test(c1) && /BR-060 · km 380 → 372/.test(c1) && /Sul \/ Norte · a semana toda/.test(c1) && /Interdição Acostamento/.test(c1) &&
      /Observação Começar pelo lado Sul/.test(c1) && (await item(page, i1).getAttribute('data-hoje')) === 'true',
    c1.slice(0, 220)
  )
  check('item 1: a barra do executado com o lançado pelo outro aparelho (10% · 1,6 de 16 km)', /10% · 1,6 de 16 km/.test(c1) &&
    (await item(page, i1).getByTestId('executado-do-item').getAttribute('data-percentual')) === '10', c1.match(/\d+% · [^·]+/)?.[0])
  const c2 = await texto(item(page, i2))
  const c3 = await texto(item(page, i3))
  check(`item 2: o TP 01 só num dia que não é hoje (${OUTRO_DIA.nome}), sem o selo de hoje, um lado`, /^TP 01/.test(c2) && /km 360 → 364/.test(c2) && c2.includes(`Sul · ${OUTRO_DIA.nome}`) &&
    (await item(page, i2).getAttribute('data-hoje')) == null, c2.slice(0, 160))
  check('item 3: a equipe da drenagem, seg a sex, e a demanda ligada (tipo e número)', /^Drenagem 1/.test(c3) && /Norte · seg a sex/.test(c3) &&
    new RegExp(`Demanda TRO ${NUMERO}`).test(c3) && /0% · 0 de 2 km/.test(c3), c3.slice(0, 220))
  const resumo = await texto(page.getByTestId('resumo-da-semana'))
  const sit = await texto(page.getByTestId('situacao-da-semana'))
  check('o resumo da semana (7% executado, 3 trechos) e a situação (enviada, com a observação da semana)', /7% executado/.test(resumo) && /3 trechos/.test(resumo) &&
    /Enviada ao cliente em/.test(sit) && /Chuva prevista na quinta/.test(sit), `${resumo} · ${sit}`)
  await temas(page, '02_semana', { pagina: true })

  // o atalho para o item da demanda
  await item(page, i3).getByTestId('demanda-do-item').click()
  await page.waitForURL(`${BASE}/demandas/${cad.itemDemanda}`)
  await page.getByTestId('o-que-fazer').waitFor()
  check('o atalho da demanda abre o item dela', /SARJETA/.test(await texto(page.getByTestId('o-que-fazer'))))
  await page.goBack()
  await page.waitForURL(`${BASE}/programacao`)
  await page.getByTestId('item-programado').first().waitFor()

  // a próxima semana, numa folha: rascunho, e o "Lançar aqui" só quando ela começar
  await page.getByRole('button', { name: /^Semana/ }).click()
  await folha(page).waitFor()
  await page.waitForTimeout(250)
  await folha(page).getByRole('button', { name: /^Próxima semana/ }).click()
  await page.waitForTimeout(250)
  const proxima = await texto(page.locator('main'))
  await temas(page, '02b_proxima_semana')
  check(
    'a próxima semana: 1 trecho, rascunho, e o "Lançar aqui" desligado com o motivo',
    (await page.getByTestId('item-programado').count()) === 1 && /Rascunho/i.test(proxima) &&
      (await page.getByRole('button', { name: 'Lançar aqui' }).isDisabled()) && /A semana ainda não começou/.test(proxima),
    proxima.slice(0, 200)
  )
  await page.getByRole('button', { name: /^Semana/ }).click()
  await folha(page).waitFor()
  await page.waitForTimeout(250)
  await folha(page).getByRole('button', { name: /^Semana atual/ }).click()
  await page.getByTestId('item-programado').nth(2).waitFor()

  // o filtro por quem executa (folha), lembrado depois de recarregar o app
  await page.getByRole('button', { name: /^Quem executa/ }).click()
  await folha(page).waitFor()
  await page.waitForTimeout(250)
  const opcoes = (await folha(page).getByRole('button').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).filter((t) => t && t !== 'Fechar')
  await temas(page, '03a_folha_quem_executa')
  await folha(page).getByRole('button', { name: /^TP 03/ }).click()
  await page.waitForTimeout(250)
  const filtrado = (await page.getByTestId('item-programado').evaluateAll((els) => els.map((e) => e.getAttribute('data-item')))).join()
  check('filtro: a folha tem Todos, os tratores e a equipe; TP 03 deixa só o item dele', opcoes[0]?.startsWith('Todos') &&
    opcoes.some((o) => o.startsWith('TP 01')) && opcoes.some((o) => o.startsWith('Drenagem 1')) && filtrado === i1, opcoes.join(' | '))
  await temas(page, '03_filtro_tp03')
  await page.reload()
  await page.getByTestId('item-programado').first().waitFor()
  const lembrado = (await page.getByTestId('item-programado').evaluateAll((els) => els.map((e) => e.getAttribute('data-item')))).join()
  const valorFiltro = await texto(page.getByRole('button', { name: /^Quem executa/ }))
  await page.getByRole('button', { name: 'Voltar' }).click()
  await page.waitForURL(`${BASE}/`)
  await cartao.waitFor()
  const cartaoFiltrado = await texto(cartao)
  check('o filtro é lembrado ao recarregar o app; o cartão da tela inicial já vem com ele', lembrado === i1 && /TP 03/.test(valorFiltro) &&
    /TP 03 · 1 trecho · 10% executado/.test(cartaoFiltrado), `${valorFiltro} · ${cartaoFiltrado}`)

  // ── sem rede: o app reaberto pelo service worker, a semana e o "Lançar aqui" ──
  await page.evaluate(async () => {
    await navigator.serviceWorker?.ready
  })
  await page.waitForTimeout(1200)
  await ctx.setOffline(true)
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
  await cartao.waitFor()
  await cartao.click()
  await page.waitForURL(`${BASE}/programacao`)
  await item(page, i1).waitFor()
  const semRede = await texto(page.getByTestId('programacao-de-quando'))
  check('sem rede: o app reabre e a semana vem do aparelho', /sem internet/.test(semRede) && (await page.getByTestId('item-programado').count()) === 1, semRede)
  await item(page, i1).getByRole('button', { name: 'Lançar aqui' }).click()
  await page.waitForURL(`${BASE}/producao/setup`)
  await page.getByTestId('sessao-da-programacao').waitFor()
  // o catálogo é lido do aparelho logo depois de a tela abrir
  await esperar(async () => /Equipamento TP 03/i.test(await texto(page.locator('main'))), 8000)
  const setup = await texto(page.locator('main'))
  await temas(page, '04_lancar_aqui_sessao')
  check(
    '"Lançar aqui" sem rede: a sessão com a frente, o TP 03, a equipe do trator e o encarregado dela, e o item no aviso',
    /Lançamento da programação/i.test(setup) && /Roçada mecanizada · TP 03/.test(setup) && /BR-060 · km 380 → 372 · Sul \/ Norte/.test(setup) &&
      /Frente de serviço Roçada mecanizada/i.test(setup) && /Equipamento TP 03/i.test(setup) && /Roçada 1/.test(setup) && /José da Roçada/.test(setup),
    setup.slice(0, 320)
  )
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.waitForURL(`${BASE}/producao/session`)
  await page.getByTestId('sessao-da-programacao').waitFor()
  await page.getByRole('button', { name: /Adicionar serviço/ }).click()
  await folha(page).getByRole('button', { name: /Roçada mecanizada/ }).click()
  await page.getByLabel('Km inicial *', { exact: true }).waitFor()
  const kmIni = () => page.getByLabel('Km inicial *', { exact: true }).inputValue()
  const form = {
    local: await texto(page.getByRole('button', { name: /^Local/ }).first()),
    kmIni: await kmIni(),
    kmFim: await page.getByLabel('Km final *', { exact: true }).inputValue(),
    sul: await folha(page).getByRole('radio', { name: 'Sul' }).getAttribute('aria-checked')
  }
  check('o formulário vem com o local, o primeiro lado (Sul) e o km onde a execução parou (378+400); o km final em branco',
    /BR-060/.test(form.local) && form.kmIni === '378+400' && form.kmFim === '' && form.sul === 'true', curto(form))
  await folha(page).getByRole('radio', { name: 'Norte' }).click()
  const kmNorte = await kmIni()
  await folha(page).getByRole('radio', { name: 'Sul' }).click()
  const kmSulDeNovo = await kmIni()
  check('trocar o lado troca o km: o Norte ainda não começou (380+000); voltar ao Sul volta ao 378+400', kmNorte === '380+000' && kmSulDeNovo === '378+400', `${kmNorte} / ${kmSulDeNovo}`)
  await page.getByLabel('Km final *', { exact: true }).fill('377+400')
  await page.getByLabel('Largura (m) *').fill('3')
  await page.waitForTimeout(200)
  await temas(page, '05_lancar_aqui_formulario', { axe: false })
  await folha(page).getByRole('button', { name: 'Adicionar lançamento' }).click()
  await page.getByRole('button', { name: /Finalizar sessão \(1\)/ }).click()
  await page.waitForURL(`${BASE}/programacao`)
  await item(page, i1).getByTestId('aguardando-no-item').waitFor()
  const aguardando = await texto(item(page, i1).getByTestId('aguardando-no-item'))
  const g1 = await guardado(page, ['out_producao'])
  await temas(page, '06_semana_aguardando_envio')
  check(
    'ao finalizar, volta para a semana: o item mostra o lançamento deste aparelho aguardando envio',
    /\+ 1 lançamento deste aparelho aguardando envio/.test(aguardando) && g1.out_producao.length === 1 && g1.out_producao[0].syncStatus === 'PENDING' &&
      g1.out_producao[0].frenteId === cad.frentes['Roçada mecanizada'] && g1.out_producao[0].equipamentoId === cad.equipamentos['TP 03'] && g1.out_producao[0].lado === 'LD',
    `${aguardando} · ${curto(g1.out_producao.map((p) => ({ s: p.syncStatus, ini: p.posicaoInicioM, fim: p.posicaoFimM, lado: p.lado })))}`
  )

  // ── a rede volta: o lançamento sobe e o executado anda na tela ──
  await ctx.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  let g2 = await guardado(page, ['out_producao'])
  for (let i = 0; i < 60 && g2.out_producao.some((p) => p.syncStatus !== 'SYNCED'); i++) {
    await page.waitForTimeout(1000)
    if (i % 10 === 9) await page.evaluate(() => window.dispatchEvent(new Event('online')))
    g2 = await guardado(page, ['out_producao'])
  }
  check('a rede volta e o lançamento sobe sozinho', g2.out_producao.every((p) => p.syncStatus === 'SYNCED'), curto(g2.out_producao.map((p) => `${p.syncStatus}:${p.failureReason ?? ''}`)))
  const subiu = await esperar(async () => (await item(page, i1).getByTestId('executado-do-item').getAttribute('data-percentual')) === '16.3', 30000, 500)
  const c1depois = await texto(item(page, i1))
  check('o executado do item sobe na tela (10% → 16% · 2,6 de 16 km), sem o "aguardando envio"', subiu && /16% · 2,6 de 16 km/.test(c1depois) &&
    !(await item(page, i1).getByTestId('aguardando-no-item').count()), c1depois.match(/\d+% · [^·]+/)?.[0])
  await temas(page, '07_semana_executado_subiu')

  // ── o banco ──
  const prod = sqlJson(`select json_agg(json_build_object('app_uuid', app_uuid, 'frente', frente_id, 'equipamento', equipamento_id, 'equipe', equipe_id,
      'encarregado', encarregado_id, 'lado', lado, 'trecho', trecho_id, 'ini', posicao_inicio_m, 'fim', posicao_fim_m, 'data', data, 'qtd', quantidade))
    from acompanhamento_producao where obra_id = '${cad.obra.id}' and app_uuid = '${g2.out_producao[0]?.id}'`) ?? []
  const ini = Number(cad.item1.ini)
  check(
    'banco: o lançamento do "Lançar aqui" com a frente, o TP 03, a equipe e o encarregado, o lado Sul e a faixa 378,4 → 377,4 (0,3 ha)',
    prod.length === 1 && prod[0].frente === cad.frentes['Roçada mecanizada'] && prod[0].equipamento === cad.equipamentos['TP 03'] &&
      prod[0].equipe === cad.equipes['Roçada 1'] && prod[0].encarregado === cad.enc && prod[0].lado === 'LD' && prod[0].trecho === cad.br060 &&
      // a faixa vai do menor para o maior km (como o formulário grava sempre)
      Math.abs(Math.min(prod[0].ini, prod[0].fim) - (ini - 2600)) < 0.01 && Math.abs(Math.max(prod[0].ini, prod[0].fim) - (ini - 1600)) < 0.01 &&
      Number(prod[0].qtd) === 0.3 && prod[0].data === HOJE,
    curto(prod)
  )
  const ex = sqlJson(`select json_build_object('exec', extensao_executada_m, 'pct', percentual_executado, 'lanc', lancamentos)
    from vw_programacao_item_execucao where id = '${i1}'`)
  check('banco: o item 1 com 2.600 m executados (16,3%) em 2 lançamentos', Number(ex.exec) === 2600 && Number(ex.pct) === 16.3 && Number(ex.lanc) === 2, curto(ex))

  check('nenhum erro de página', erros.length === 0, erros.slice(0, 3).join(' | '))
  check('axe: nenhum achado nas telas novas (cartão, dados no aparelho, semana, próxima semana, filtro, sessão, semana depois do envio)', achadosAxe.length === 0, achadosAxe.slice(0, 6).join(' | '))
  await ctx.close()
} catch (e) {
  falhas++
  console.log('✗ exceção no roteiro:', String(e?.message ?? e).split('\n')[0])
  if (page) {
    try {
      await page.screenshot({ path: `${S}/erro.png` })
      console.log(`  tela: ${page.url()} · ${(await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 400)}`)
    } catch {
      /* a página já fechou */
    }
  }
} finally {
  await browser.close()
  if (!process.env.E2E_MANTER) await limpar()
  else console.log(`E2E_MANTER: obra ${cad.obra?.codigo} mantida no banco local`)
  if (preview) {
    preview.kill()
    console.log(`vite preview (pid ${preview.pid}) fechado`)
  }
}

console.log(achadosAxe.length ? `axe: ${achadosAxe.length} achado(s)\n  ${achadosAxe.join('\n  ')}` : 'axe: nenhum achado nas telas capturadas')
console.log(`capturas em ${S}`)
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)

/** Apaga o que o roteiro criou no banco local: obra (com programação, demanda e lançamentos), apontador, tratores e empresa. */
async function limpar() {
  const feito = []
  try {
    if (cad.obra) {
      await fn('delete-obra', { obra_id: cad.obra.id })
      feito.push('obra (programação, demanda e lançamentos)')
    }
    if (cad.apontador) {
      await fn('delete-usuario', { id: cad.apontador.id })
      feito.push('apontador')
    }
    if (cad.veiculos.length) {
      await q('frota_veiculo', (t) => t.delete().in('id', cad.veiculos).select('id'))
      feito.push('tratores')
    }
    if (cad.empresa) {
      sql(`delete from empresa_capacidade where empresa_id = '${cad.empresa.id}'; delete from empresas where id = '${cad.empresa.id}'`)
      feito.push('empresa')
    }
    console.log(`limpeza: ${feito.join(', ') || 'nada a apagar'}`)
  } catch (e) {
    falhas++
    console.log(`✗ limpeza (feito: ${feito.join(', ') || 'nada'}): ${e?.message ?? e}`)
  }
}
