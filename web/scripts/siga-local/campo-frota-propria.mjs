// Carreteiro de frota própria no app de campo, de ponta a ponta no stack local: app (vite na 5183, com
// VITE_SUPABASE_URL do stack local) → função siga-campo → cópia local do SIGA (MySQL sigateste). Entra com o usuário
// do SIGA (login falso na 5599) e faz o dia de um caminhão próprio (CB-10):
//   1. a ficha de viagens pelo Carreteiro, antes da parte diária: o app mostra "Aguardando a Parte Diária" e nada
//      vai para o SIGA;
//   2. a Parte Diária do CB-10, pelo app: a linha do dia nasce e a ficha entra sozinha;
//   3. as viagens estão no SIGA, filhas da linha do dia, e a ficha sai das que esperam na lista do Carreteiro.
// Para se o CB-10 já tiver linha no dia. O que o roteiro grava, ele apaga no fim, pelo número de cada linha.
//   node scripts/siga-local/campo-frota-propria.mjs <obra> <pasta das capturas>
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')

const [OBRA, S] = process.argv.slice(2)
if (!OBRA || !S)
  throw new Error(
    'uso: node scripts/siga-local/campo-frota-propria.mjs <obra> <pasta das capturas>'
  )
const BASE = process.env.E2E_CAMPO_URL ?? 'http://localhost:5183'
const CAMINHAO = 601 // CB-10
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
let falhas = 0
const check = (nome, cond, info = '') => {
  console.log(`${cond ? 'ok    ' : 'FALHOU'} ${nome}${info ? ` — ${info}` : ''}`)
  if (!cond) falhas++
}
const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
const br = hoje.split('-').reverse().join('/')
const linhasDoDia = () =>
  mysql(
    `select mve_id from mvt_mve where mve_deletado = 'N' and mve_mve_id = ${CAMINHAO} and mve_dt_movimentacao = '${hoje}' order by mve_id`
  )
    .split('\n')
    .filter(Boolean)
    .map(Number)
const viagensProprias = () =>
  Number(
    mysql(
      'select (select count(*) from mvt_carreteiro_rodoviario where carreteiro_rodoviario_mvt_mve_id is not null) + (select count(*) from mvt_carreteiro_urbana where carreteiro_urbana_mvt_mve_id is not null)'
    )
  )
const fichas = () => Number(mysql('select count(*) from mvt_carreteiro'))

if (linhasDoDia().length > 0)
  throw new Error(
    `o CB-10 já tem parte diária em ${br} na cópia local do SIGA: apague as linhas de teste e rode de novo`
  )
sql('delete from integracao_login_tentativa')
const [modoCarreteiro, modoParteDiaria] = sql(
  `select gravacao_carreteiro, gravacao_parte_diaria from integracao_obra where obra_id = '${OBRA}'`
).split('|')
const modos = (carreteiro, parteDiaria) =>
  sql(
    `update integracao_obra set gravacao_carreteiro = '${carreteiro}', gravacao_parte_diaria = '${parteDiaria}' where obra_id = '${OBRA}'`
  )
modos('ligada', 'ligada')
const docsAntes = new Set(
  sql(`select id from integracao_documento where obra_id = '${OBRA}'`).split('\n').filter(Boolean)
)
const novos = () =>
  sql(
    `select id || '|' || tipo || '|' || estado || '|' || coalesce(resposta->>'numeroFicha','') || '|' || coalesce(resposta->>'sigaMveId','') || '|' || coalesce(rotulo,'') from integracao_documento where obra_id = '${OBRA}' order by created_at`
  )
    .split('\n')
    .filter(Boolean)
    .filter((l) => !docsAntes.has(l.split('|')[0]))
const viagensAntes = viagensProprias()
const fichasAntes = fichas()

const browser = await chromium.launch()
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  locale: 'pt-BR',
  timezoneId: 'America/Sao_Paulo',
  hasTouch: true
})
const page = await ctx.newPage()
const erros = []
page.on('pageerror', (e) => erros.push(String(e)))
page.on('dialog', (d) => d.accept())
page.setDefaultTimeout(15000)
const foto = (nome) => page.screenshot({ path: `${S}/proprio_${nome}.png` })
const visivel = async (texto, timeout = 15000) => {
  try {
    await page.getByText(texto, { exact: false }).first().waitFor({ state: 'visible', timeout })
    return true
  } catch {
    return false
  }
}
const tela = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ')
const seletor = () => page.getByRole('dialog').last()
async function escolher(campo, item, raiz = page) {
  await raiz.getByRole('button', { name: campo }).first().click()
  await seletor().getByRole('button', { name: item }).first().click()
}
const semBotaoTravado = (inicio) =>
  page.waitForFunction(
    (inicio) =>
      ![...document.querySelectorAll('button')].some(
        (b) => (b.textContent ?? '').startsWith(inicio) && b.disabled
      ),
    inicio,
    { timeout: 30000 }
  )
const axe = async (nome) => {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  const graves = r.violations.filter((v) => ['serious', 'critical'].includes(v.impact))
  check(
    `axe: ${nome}`,
    graves.length === 0,
    graves.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0]?.target}`).join('; ')
  )
}
/** A ficha como está guardada no aparelho (IndexedDB do app). */
const fichaNoAparelho = (id) =>
  page.evaluate(
    (id) =>
      new Promise((ok, erro) => {
        const pedido = indexedDB.open('infrawork_campo')
        pedido.onerror = () => erro(pedido.error)
        pedido.onsuccess = () => {
          const leitura = pedido.result
            .transaction('out_carreteiro_siga')
            .objectStore('out_carreteiro_siga')
            .get(id)
          leitura.onerror = () => erro(leitura.error)
          leitura.onsuccess = () => ok(leitura.result ?? null)
        }
      }),
    id
  )

let fichaId = null
try {
  await page.goto(`${BASE}/login`)
  await page.fill('#email', 'apontador01')
  await page.fill('#senha', 'senha-certa')
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL(`${BASE}/`)
  if (!(await visivel('Funciona sem sinal', 4000))) {
    await page.getByText('Selecionar obra').first().click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /6\.508/ })
      .first()
      .click()
  }

  // ── 1. a ficha do CB-10 pelo Carreteiro, antes da parte diária ──
  const cartao = page.getByTestId('card-carreteiro-siga')
  await cartao.waitFor()
  await cartao.click()
  await page.waitForURL(`${BASE}/carreteiro-siga`)
  await page.getByRole('button', { name: 'Nova ficha' }).click()
  await page.waitForURL(`${BASE}/carreteiro-siga/step0`)
  await escolher(/Obra do SIGA/, /6\.508(?!-)/)
  await page.getByRole('button', { name: /Caminhão/ }).click()
  const proprio = seletor().getByRole('button', { name: /CB-10/ })
  await proprio.waitFor()
  check(
    'ficha: o caminhão da frota própria aparece na lista, marcado, junto dos de terceiro',
    /Frota própria/.test(await proprio.innerText()) &&
      (await seletor().getByRole('button', { name: /CT-01/ }).count()) === 1 &&
      !/Frota própria/.test(await seletor().getByRole('button', { name: /CT-01/ }).innerText()),
    (await proprio.innerText()).replace(/\s+/g, ' ')
  )
  await foto('1_caminhoes')
  await proprio.click()
  const continuar = page.getByRole('button', { name: 'Continuar para as viagens' })
  await continuar.waitFor()
  await page
    .waitForFunction(
      () => !document.querySelector('button[disabled]')?.textContent?.includes('Conferindo'),
      null,
      { timeout: 20000 }
    )
    .catch(() => {})
  check(
    'ficha: avisa que as viagens entram na parte diária do caminhão e que ela ainda não foi lançada',
    (await visivel('Caminhão da frota própria')) &&
      (await visivel('frota própria')) &&
      (await visivel(`a parte diária deste caminhão em ${br} ainda não foi lançada`)),
    (await tela()).slice(0, 500)
  )
  await foto('2_ficha')
  await axe('ficha do caminhão próprio')
  await continuar.click()
  await page.waitForURL(`${BASE}/carreteiro-siga/step1`)

  await escolher(/Serviço/, /Transporte de material de jazida/)
  await escolher(/Origem/, /Jazida/)
  await escolher(/Destino padrão/, /Pista/)
  await page.getByLabel('DT fixo (km)').fill('2')
  await page.getByLabel('Estaca de origem').fill('100')
  await page.getByLabel('Quantidade padrão').fill('10')
  check(
    'viagens: a ficha do caminhão próprio não pede quilometragem',
    (await page.getByLabel('KM inicial').count()) === 0
  )
  await page.getByRole('button', { name: 'Adicionar viagem' }).click()
  await page.getByRole('dialog').waitFor()
  await page.getByLabel('Hora da carga').fill('14:10')
  await page.getByLabel('Hora da descarga').fill('14:40')
  await page.getByLabel('Estaca de descarga').fill('150')
  await page.getByRole('dialog').getByRole('button', { name: 'Adicionar viagem' }).click()
  check(
    'viagens: valor estimado pelo contrato de produção do caminhão (10 × DT 3 × 2,40 = 72,00, sem garantia)',
    (await visivel('#1 · 14:10')) && (await visivel('72,00'))
  )
  await page.evaluate(() => window.scrollTo(0, 0))
  await foto('3_viagens')
  await page.getByRole('button', { name: /Revisar e salvar/ }).click()
  await page.waitForURL(`${BASE}/carreteiro-siga/step2`)
  await page
    .getByText('Conferindo as regras do SIGA')
    .waitFor({ state: 'hidden' })
    .catch(() => {})
  check(
    'revisão: diz que a frota é própria e que o número da ficha é dado pelo servidor',
    (await visivel('Própria: as viagens entram na parte diária do dia')) &&
      (await visivel('Dado pelo servidor')),
    (await tela()).slice(0, 400)
  )
  await foto('4_revisao')
  await axe('revisão')
  await page.getByRole('button', { name: /Salvar ficha \(1 viagem\)/ }).click()
  await page.waitForURL(`${BASE}/carreteiro-siga/success`)
  const situacao = page.getByTestId('ficha-carreteiro-situacao')
  check(
    'sucesso: "Aguardando a Parte Diária", com o envio aceito e o que falta',
    (await visivel('Aguardando a Parte Diária', 30000)) &&
      (await situacao.getAttribute('data-status')) === 'SYNCED' &&
      (await situacao.getAttribute('data-aguardando')) === 'true' &&
      (await visivel('1 viagem aceita pelo servidor')) &&
      (await visivel('O que falta')) &&
      (await visivel(`A parte diária deste caminhão em ${br} ainda não foi lançada.`)) &&
      (await page.getByText('Ficha recusada').count()) === 0,
    (await tela()).slice(0, 420)
  )
  await foto('5_aguardando')
  await axe('sucesso (aguardando a parte diária)')
  const aposFicha = novos()
  fichaId = aposFicha[0]?.split('|')[0] ?? null
  check(
    'servidor: a ficha está guardada (aguardando) e nada foi para o SIGA',
    aposFicha.length === 1 &&
      aposFicha[0].split('|').slice(1, 3).join(':') === 'carreteiro:aguardando' &&
      aposFicha[0].includes('CB-10 (frota própria)') &&
      viagensProprias() === viagensAntes &&
      fichas() === fichasAntes &&
      linhasDoDia().length === 0,
    `${aposFicha.join(' ; ')} | viagens ${viagensAntes} → ${viagensProprias()}`
  )
  await page.getByRole('button', { name: 'Ver fichas' }).click()
  await page.waitForURL(`${BASE}/carreteiro-siga`)
  const esperando = page.getByTestId('fichas-aguardando-parte-diaria')
  await esperando.waitFor()
  const textoDaLista = (await esperando.innerText()).replace(/\s+/g, ' ')
  check(
    'lista: a ficha aparece em "Aguardando a Parte Diária", com o caminhão, o que falta e a explicação; não está nas recusadas nem na fila',
    /Aguardando a Parte Diária \(1\)/i.test(textoDaLista) &&
      textoDaLista.includes('CB-10') &&
      textoDaLista.includes('ainda não foi lançada') &&
      textoDaLista.includes('entram sozinhas no SIGA') &&
      (await page.getByText('Recusadas pelo servidor').count()) === 0 &&
      (await page.getByText('aguardando o envio').count()) === 0,
    textoDaLista.slice(0, 400)
  )
  await page.evaluate(() => window.scrollTo(0, 0))
  await foto('6_lista_aguardando')
  await axe('lista com ficha aguardando a parte diária')

  // ── 2. a Parte Diária do CB-10 pelo app ──
  await page.getByRole('button', { name: 'Voltar' }).click()
  await page.waitForURL(`${BASE}/`)
  await page.getByTestId('card-parte-diaria-siga').click()
  await page.waitForURL(`${BASE}/parte-diaria-siga`)
  await page.getByRole('button', { name: 'Nova parte diária' }).click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/step0`)
  await page.getByRole('button', { name: /^Equipamento/ }).click()
  await seletor().getByRole('button', { name: /CB-10/ }).click()
  await page.getByRole('button', { name: /^Continuar para/ }).waitFor()
  await semBotaoTravado('Continuar')
  await page.getByRole('button', { name: /^Continuar para/ }).click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/step1`)
  await page.getByRole('button', { name: 'Adicionar linha' }).click()
  const folha = page.getByRole('dialog').first()
  await folha.waitFor()
  const textoDaFolha = (await folha.innerText()).replace(/\s+/g, ' ')
  check(
    'parte diária: a linha do caminhão com viagens avisa que a ficha é lançada no Carreteiro, e não pede o número',
    /Caminhão com viagens/.test(textoDaFolha) &&
      /Lance a ficha no módulo Carreteiro/.test(textoDaFolha) &&
      /entram nesta linha automaticamente/.test(textoDaFolha) &&
      (await folha.getByLabel(/ficha/i).count()) === 0,
    textoDaFolha.slice(-320)
  )
  await escolher(/^Obra/, /6\.508(?!-)/, folha)
  await escolher(/^Serviço/, /Transporte com caminhao proprio/, folha)
  if (await folha.getByRole('button', { name: /^Equipe/ }).count())
    await escolher(/^Equipe/, /Escavacao 01/, folha)
  await page.getByLabel('Término').fill('45120')
  await page.getByLabel('Hora de início').fill('07:00')
  await page.getByLabel('Hora de fim').fill('16:00')
  await folha.getByText('Caminhão com viagens').scrollIntoViewIfNeeded()
  await foto('7_linha_parte_diaria')
  await axe('linha da parte diária do caminhão com viagens')
  await folha.getByRole('button', { name: /^Adicionar linha$/ }).click()
  await page.getByRole('button', { name: /^Revisar e salvar/ }).click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/step2`)
  const salvar = page.getByRole('button', { name: /^Salvar o (dia|período)/ })
  await salvar.waitFor()
  await semBotaoTravado('Salvar o')
  await salvar.click()
  await page.waitForURL(`${BASE}/parte-diaria-siga/success`)
  check(
    'parte diária: "Parte diária gravada"',
    await visivel('Parte diária gravada', 30000),
    (await tela()).slice(0, 220)
  )
  await foto('8_parte_diaria_gravada')

  // ── 3. as viagens entraram no SIGA, na linha do dia ──
  const linhas = linhasDoDia()
  const linha = linhas[0] ?? 0
  const noSiga = mysql(
    `select concat_ws('|', ifnull(v.carreteiro_rodoviario_carreteiro_id, 'sem'), v.carreteiro_rodoviario_mvt_mve_id, v.carreteiro_rodoviario_contrato_item_id, v.carreteiro_rodoviario_volume, time_format(v.carreteiro_rodoviario_carga_hora, '%H:%i'), v.carreteiro_rodoviario_dtcalc, v.carreteiro_rodoviario_dtpg, v.carreteiro_rodoviario_vpgcar, v.carreteiro_rodoviario_cadastrador_nome, m.mve_ficha, m.mve_ficha_concreto, m.mve_servico_executado_id, m.mve_medicao_termino) from mvt_carreteiro_rodoviario v join mvt_mve m on m.mve_id = v.carreteiro_rodoviario_mvt_mve_id where v.carreteiro_rodoviario_mvt_mve_id = ${linha}`
  )
  console.log('viagem no SIGA:', noSiga)
  const p = noSiga.split('|')
  check(
    'SIGA: a parte diária criou a linha do dia e a viagem da ficha entrou nela (pai mvt_mve, sem ficha em mvt_carreteiro), com o contrato de produção, o valor 72,00, quem lançou e o número da ficha na linha',
    linhas.length === 1 &&
      viagensProprias() === viagensAntes + 1 &&
      fichas() === fichasAntes &&
      p[0] === 'sem' &&
      Number(p[1]) === linha &&
      p[2] === '1006' &&
      Number(p[3]) === 10 &&
      p[4] === '14:10' &&
      Number(p[5]) === 3 &&
      Number(p[6]) === 3 &&
      Number(p[7]) === 72 &&
      p[8] === 'Apontador01-6.508' &&
      /^\d{5}$/.test(p[9] ?? '') &&
      p[10] === 'N' &&
      p[11] === '913' &&
      Number(p[12]) === 45120,
    `linhas ${linhas.join(',')} | ${noSiga}`
  )
  const depois = novos()
  const daFicha = depois.find((l) => l.startsWith(`${fichaId}|`))?.split('|') ?? []
  check(
    'servidor: a ficha passou a enviada, com o número e a linha do dia; a parte diária também ficou registrada',
    depois.length === 2 &&
      daFicha[2] === 'enviado' &&
      daFicha[3] === p[9] &&
      Number(daFicha[4]) === linha &&
      depois.some((l) => l.split('|').slice(1, 3).join(':') === 'parte_diaria_mve:enviado'),
    depois.join(' ; ')
  )

  // a lista do Carreteiro pergunta ao servidor e a ficha sai das que esperam
  await page.goto(`${BASE}/carreteiro-siga`)
  await page.getByRole('button', { name: 'Nova ficha' }).waitFor()
  const saiu = await page
    .getByTestId('fichas-aguardando-parte-diaria')
    .waitFor({ state: 'detached', timeout: 30000 })
    .then(
      () => true,
      () => false
    )
  const noAparelho = fichaId ? await fichaNoAparelho(fichaId) : null
  check(
    'lista: a ficha sai de "Aguardando a Parte Diária", e o aparelho guarda o número e a linha que o servidor deu',
    saiu &&
      noAparelho?.syncStatus === 'SYNCED' &&
      noAparelho?.resposta?.aguardandoParteDiaria === false &&
      noAparelho?.resposta?.numeroFicha === p[9] &&
      noAparelho?.resposta?.sigaMveId === linha,
    `saiu=${saiu} ${JSON.stringify(noAparelho?.resposta ?? null).slice(0, 220)}`
  )
  await foto('9_lista_depois')
} catch (e) {
  falhas++
  await page.screenshot({ path: `${S}/proprio_erro.png` })
  console.log('FALHOU (exceção)', String(e.message).split('\n')[0])
  console.log('tela:', (await tela()).slice(0, 800))
}
await browser.close()

// limpeza: só o que este roteiro gravou na cópia local, pelo número das linhas do CB-10 no dia
const criadas = linhasDoDia()
if (criadas.length)
  mysql(
    `delete from mvt_carreteiro_rodoviario where carreteiro_rodoviario_mvt_mve_id in (${criadas.join(',')}); delete from mvt_carreteiro_urbana where carreteiro_urbana_mvt_mve_id in (${criadas.join(',')}); delete from mvt_mve where mve_id in (${criadas.join(',')})`
  )
const registros = novos()
console.log('documentos novos:', registros)
if (!process.env.E2E_MANTER)
  for (const l of registros) sql(`delete from integracao_documento where id = '${l.split('|')[0]}'`)
modos(modoCarreteiro, modoParteDiaria)
console.log(
  'erros de página',
  erros.slice(0, 3),
  `| SIGA no fim: ${linhasDoDia().length} linha(s) do CB-10 no dia, ${viagensProprias()} viagem(ns) de frota própria`
)
process.exit(falhas ? 1 : 0)
