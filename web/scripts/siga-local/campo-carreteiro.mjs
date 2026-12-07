// Carreteiro do SIGA no app de campo, de ponta a ponta no stack local: app (vite na 5183, com VITE_SUPABASE_URL do
// stack local) → função siga-campo → cópia local do SIGA (MySQL sigateste). Entra com o usuário do SIGA (login falso
// na 5599). Quatro cenários: simulacao (confere e não grava), ligada (grava e confere as colunas), reenvio (módulo
// desligado com a ficha digitada: recusa, e a mesma ficha vai de novo) e travado (serviço que trava a quantidade na
// capacidade do caminhão: padrão do dia, viagem rápida, formulário completo e repetir a última, em simulação). Em
// todos, o campo "Equipamento de carga" do padrão do dia (opcional, só na ficha sem NF); no cenário ligada ele é
// escolhido e conferido na coluna carreteiro_rodoviario_mve_id. O que o roteiro grava, ele apaga no fim.
// A ficha é de caminhão de terceiro; a do caminhão da frota própria é o roteiro campo-frota-propria.mjs.
//   node scripts/siga-local/campo-carreteiro.mjs <obra> <simulacao|ligada|reenvio|travado> <pasta das capturas>
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')

const [OBRA, MODO, S] = process.argv.slice(2)
const BASE = process.env.E2E_CAMPO_URL ?? 'http://localhost:5183'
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
const contagem = () =>
  mysql(
    'select concat((select count(*) from mvt_carreteiro), "/", (select count(*) from mvt_carreteiro_rodoviario))'
  )

sql('delete from integracao_login_tentativa')
// travado: o serviço 904 (Transporte de cascalho) trava a quantidade na capacidade do CT-01, que é 14,00
const TRAVADO = MODO === 'travado'
const FRASE_TRAVADA = 'Este serviço usa a capacidade do caminhão como quantidade'
const SERVIDOR = MODO === 'reenvio' || TRAVADO ? 'simulacao' : MODO
const modoNoServidor = (m) =>
  sql(`update integracao_obra set gravacao_carreteiro = '${m}' where obra_id = '${OBRA}'`)
modoNoServidor(SERVIDOR)
const docsAntes = new Set(
  sql(`select id from integracao_documento where obra_id = '${OBRA}'`).split('\n').filter(Boolean)
)
const antes = contagem()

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
const foto = (nome) => page.screenshot({ path: `${S}/campo_${MODO}_${nome}.png` })
const visivel = async (texto, timeout = 15000) => {
  try {
    await page.getByText(texto, { exact: false }).first().waitFor({ state: 'visible', timeout })
    return true
  } catch {
    return false
  }
}
/** O valor de uma linha só de leitura (rótulo em cima, valor embaixo), dentro de `onde`. */
const leitura = async (onde, rotulo) => {
  const linha = onde.locator('div.card-surface-variant', { hasText: rotulo }).first()
  if ((await linha.count()) === 0) return null
  return (await linha.locator('p').nth(1).innerText()).trim()
}
/** Põe o elemento no meio da tela (o botão flutuante de adicionar cobre o rodapé da lista). */
const centralizar = (alvo) => alvo.evaluate((el) => el.scrollIntoView({ block: 'center' }))
async function escolher(campo, item) {
  await page.getByRole('button', { name: campo }).first().click()
  await page.getByRole('dialog').last().getByRole('button', { name: item }).first().click()
}
const axe = async (nome) => {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  const graves = r.violations.filter((v) => ['serious', 'critical'].includes(v.impact))
  check(
    `axe: ${nome}`,
    graves.length === 0,
    graves.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0]?.target}`).join('; ')
  )
}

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
  const cartao = page.getByTestId('card-carreteiro-siga')
  await cartao.waitFor()
  check(
    'home: cartão Carreteiro no lugar de Viagens',
    (await page.getByRole('heading', { name: 'Viagens' }).count()) === 0
  )
  check(
    'home: cartão habilitado',
    await cartao.isEnabled(),
    (await cartao.innerText()).replace(/\s+/g, ' ')
  )
  await foto('1_home')
  await cartao.click()
  await page.waitForURL(`${BASE}/carreteiro-siga`)
  if (SERVIDOR === 'simulacao')
    check('lista: aviso de simulação', await visivel('Simulação: a ficha é conferida pelo SIGA'))
  check('lista: pré-carga para uso sem sinal', await visivel('Pronto para usar sem sinal', 40000))
  await axe('lista')

  await page.getByRole('button', { name: 'Nova ficha' }).click()
  await page.waitForURL(`${BASE}/carreteiro-siga/step0`)
  await escolher(/Obra do SIGA/, /6\.508(?!-)/)
  check(
    'ficha: tipo e chefe vêm do SIGA',
    (await visivel('Ficha rodoviária')) && (await visivel('Chefe Administrativo'))
  )
  await page.getByRole('button', { name: /Caminhão/ }).click()
  const folha = page.getByRole('dialog').last()
  await folha.getByRole('button', { name: /CT-01/ }).waitFor()
  check(
    'ficha: o caminhão da frota própria (CB-10) entra na lista marcado, e o de terceiro não leva a marca',
    /Frota própria/.test(await folha.getByRole('button', { name: /CB-10/ }).innerText()) &&
      !/Frota própria/.test(await folha.getByRole('button', { name: /CT-01/ }).innerText())
  )
  await foto('2_caminhoes')
  check(
    'ficha: caminhão com contrato vencido (CT-03) não entra na lista',
    (await folha.getByRole('button', { name: /CT-03/ }).count()) === 0
  )
  await folha.getByRole('button', { name: /CT-01/ }).click()
  const continuar = page.getByRole('button', { name: 'Continuar para as viagens' })
  await continuar.waitFor()
  await page
    .waitForFunction(
      () => !document.querySelector('button[disabled]')?.textContent?.includes('Conferindo'),
      null,
      { timeout: 20000 }
    )
    .catch(() => {})
  await foto('4_ficha')
  await axe('ficha')
  await continuar.click()
  await page.waitForURL(`${BASE}/carreteiro-siga/step1`)

  // equipamento de carga: opcional, só na ficha sem NF (é quando o SIGA web pergunta)
  const equipCarga = page.getByRole('button', { name: /Equipamento de carga/ })
  const semNf =
    (await equipCarga.count()) === 1 && /Não informado/.test(await equipCarga.innerText())
  await page.getByRole('button', { name: /^Com NF/ }).click()
  const comNf = await equipCarga.count()
  await page.getByRole('button', { name: /^Sem NF/ }).click()
  check(
    'padrão do dia: o equipamento de carga é opcional, começa "Não informado", some na ficha com NF e volta na sem NF',
    semNf && comNf === 0 && (await equipCarga.count()) === 1,
    `sem NF ${semNf}, com NF ${comNf}`
  )
  if (MODO === 'ligada') {
    await escolher(/Equipamento de carga/, /ES-12/)
    check(
      'padrão do dia: o equipamento escolhido aparece no campo',
      /ES-12/.test(await equipCarga.innerText()),
      (await equipCarga.innerText()).replace(/\s+/g, ' ')
    )
  }

  await escolher(/Serviço/, TRAVADO ? /Transporte de cascalho/ : /Transporte de material de jazida/)
  await escolher(/Origem/, /Jazida/)
  await escolher(/Destino padrão/, /Pista/)
  await page.getByLabel('DT fixo (km)').fill('2')
  await page.getByLabel('Estaca de origem').fill('100')
  if (TRAVADO) {
    check(
      'padrão do dia: serviço que trava a quantidade mostra a capacidade do caminhão (14), sem campo para digitar, e diz por quê',
      (await leitura(page, 'Quantidade de cada viagem')) === '14' &&
        (await visivel(FRASE_TRAVADA)) &&
        (await page.getByLabel('Quantidade padrão').count()) === 0,
      String(await leitura(page, 'Quantidade de cada viagem'))
    )
    await centralizar(page.getByText(FRASE_TRAVADA).first())
    await foto('5a_padrao_do_dia_travado')
    await axe('padrão do dia com a quantidade travada')
    // trocar para um serviço sem a marca: a quantidade volta a ser um campo; e de volta ao que trava
    await escolher(/Serviço/, /Transporte de material de jazida/)
    const campoQtd = page.getByLabel('Quantidade padrão')
    check(
      'padrão do dia: ao trocar para um serviço sem a marca, a quantidade volta a ser um campo editável',
      (await campoQtd.count()) === 1 &&
        (await campoQtd.isEditable()) &&
        (await page.getByText(FRASE_TRAVADA).count()) === 0
    )
    await escolher(/Serviço/, /Transporte de cascalho/)
  } else await page.getByLabel('Quantidade padrão').fill('10')
  await page.getByRole('button', { name: 'Adicionar viagem' }).click()
  await page.getByRole('dialog').waitFor()
  const hora =
    MODO === 'simulacao'
      ? ['06:10', '06:40']
      : MODO === 'ligada'
        ? ['09:10', '09:40']
        : MODO === 'travado'
          ? ['13:10', '13:40']
          : ['11:10', '11:40']
  await page.getByLabel('Hora da carga').fill(hora[0])
  await page.getByLabel('Hora da descarga').fill(hora[1])
  await page.getByLabel('Estaca de descarga').fill('150')
  if (MODO === 'ligada')
    check(
      'viagem rápida: o equipamento de carga do padrão do dia já vem na viagem nova',
      /ES-12/.test(
        await page.getByRole('dialog').getByRole('button', { name: /Equipamento de carga/ }).innerText()
      )
    )
  if (TRAVADO) {
    const rapida = page.getByRole('dialog')
    check(
      'viagem rápida: a quantidade vem preenchida com a capacidade (14), sem campo para digitar, com a frase',
      (await leitura(rapida, 'Quantidade')) === '14' &&
        (await rapida.getByText(FRASE_TRAVADA).count()) === 1 &&
        (await rapida.getByLabel(/Quantidade/).count()) === 0,
      String(await leitura(rapida, 'Quantidade'))
    )
    await foto('5b_viagem_rapida_travada')
    await axe('viagem rápida com a quantidade travada')
    await rapida.getByRole('button', { name: 'Mais campos' }).click()
    const completo = page.getByRole('dialog')
    await completo.getByRole('heading', { name: 'Transporte de cascalho' }).waitFor()
    check(
      'formulário completo: a mesma quantidade travada, só para leitura, com a produção calculada sobre ela (14 × 3 km = 42)',
      (await leitura(completo, 'Quantidade')) === '14' &&
        (await completo.getByText(FRASE_TRAVADA).count()) === 1 &&
        (await completo.getByLabel(/Quantidade/).count()) === 0 &&
        ((await leitura(completo, 'Produção calculada')) ?? '').startsWith('42'),
      `${await leitura(completo, 'Quantidade')} / ${await leitura(completo, 'Produção calculada')}`
    )
    await centralizar(completo.getByText(FRASE_TRAVADA))
    await foto('5c_formulario_completo_travado')
    await axe('formulário completo com a quantidade travada')
  }
  await page.getByRole('dialog').getByRole('button', { name: 'Adicionar viagem' }).click()
  if (TRAVADO) {
    check(
      'viagens: a viagem entrou com a capacidade do caminhão e o valor estimado pelo contrato (14 × DT 3 × 3,00 = 126,00)',
      (await visivel(`#1 · ${hora[0]}`)) && (await visivel('126,00'))
    )
    await page.getByRole('button', { name: 'Repetir última' }).click()
    check(
      'repetir a última: a segunda viagem também leva a capacidade (28 no total, R$ 252,00)',
      (await visivel('#2 ·')) &&
        (await page.locator('dl').first().innerText())
          .replace(/\s+/g, ' ')
          .includes('QUANTIDADE 28 ') &&
        (await visivel('252,00')),
      (await page.locator('dl').first().innerText()).replace(/\s+/g, ' ')
    )
  } else
    check(
      'viagens: a viagem entrou com o valor estimado pelo contrato (10 × DT pago 5 × 2,50 = 125,00)',
      (await visivel(`#1 · ${hora[0]}`)) && (await visivel('125,00'))
    )
  await page.evaluate(() => window.scrollTo(0, 0))
  await foto('5_viagens')
  await axe('viagens')
  await page.getByRole('button', { name: /Revisar e salvar/ }).click()
  await page.waitForURL(`${BASE}/carreteiro-siga/step2`)
  await page
    .getByText('Conferindo as regras do SIGA')
    .waitFor({ state: 'hidden' })
    .catch(() => {})
  await foto('6_revisao')
  await axe('revisão')
  // reenvio: o administrador desliga o módulo com a ficha já digitada
  if (MODO === 'reenvio') modoNoServidor('desligada')
  await page
    .getByRole('button', {
      name: TRAVADO ? /Salvar ficha \(2 viagens\)/ : /Salvar ficha \(1 viagem\)/
    })
    .click()
  await page.waitForURL(`${BASE}/carreteiro-siga/success`)
  if (MODO === 'reenvio') {
    check(
      'recusa: módulo desligado no meio do dia vira "Ficha recusada", com o que fazer',
      (await visivel('Ficha recusada', 30000)) &&
        (await visivel('algo que o administrador resolve')),
      (await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 260)
    )
    await foto('8_recusada')
    await page.getByRole('button', { name: 'Ver fichas' }).click()
    await page.waitForURL(`${BASE}/carreteiro-siga`)
    const cartao2 = page.getByRole('button', { name: /Quem resolve é o administrador/ })
    check(
      'lista: a recusada diz que dá para enviar de novo',
      await cartao2.waitFor({ timeout: 15000 }).then(
        () => true,
        () => false
      )
    )
    await foto('9_lista_recusada')
    await axe('lista com recusada')
    modoNoServidor('simulacao')
    await cartao2.click()
    await cartao2.waitFor({ state: 'detached', timeout: 30000 })
    check(
      'reenvio: a mesma ficha foi de novo e saiu das recusadas',
      (await page.getByText('Quem resolve é o administrador').count()) === 0
    )
    await foto('10_reenviada')
  }
  const titulo = MODO === 'ligada' ? 'Ficha gravada' : 'Ficha simulada'
  if (MODO !== 'reenvio')
    check(
      `sucesso: "${titulo}" com o valor que o SIGA calculou`,
      (await visivel(titulo, 30000)) && (await visivel(TRAVADO ? '252,00' : '125,00')),
      (await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 200)
    )
  await foto('7_sucesso')
  await axe('sucesso')
} catch (e) {
  falhas++
  await page.screenshot({ path: `${S}/campo_${MODO}_erro.png` })
  console.log('FALHOU (exceção)', String(e.message).split('\n')[0])
  console.log('tela:', (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 700))
}
await browser.close()

// o que ficou no servidor
const novos = sql(
  `select id || '|' || estado || '|' || coalesce(resposta->>'numeroFicha','') || '|' || coalesce(resposta->>'valorFicha','') || '|' || coalesce(resposta->>'carreteiroId', resposta->>'id', '') || '|' || coalesce(rotulo,'') from integracao_documento where obra_id = '${OBRA}' order by created_at`
)
  .split('\n')
  .filter(Boolean)
  .filter((l) => !docsAntes.has(l.split('|')[0]))
console.log('documentos novos:', novos)
const depois = contagem()
if (MODO !== 'ligada') {
  check(
    'servidor: a ficha ficou registrada como simulada e nada foi gravado no SIGA',
    novos.length === 1 && novos[0].split('|')[1] === 'simulado' && antes === depois,
    `${antes} → ${depois}`
  )
  if (TRAVADO) {
    const volumes = sql(
      `select string_agg((v->>'volume') || ':' || coalesce(v->>'volumeTravado', 'false'), ',') from integracao_documento d, jsonb_array_elements(d.enviado->'viagens') v where d.id = '${novos[0]?.split('|')[0]}'`
    )
    check(
      'servidor: as duas viagens seriam gravadas com a capacidade do caminhão (14), marcadas como volume travado',
      volumes === '14:true,14:true' && novos[0]?.split('|')[3] === '252',
      `${volumes} | ${novos[0]}`
    )
  }
} else {
  check(
    'servidor: a ficha ficou registrada como enviada',
    novos.length === 1 && novos[0].split('|')[1] === 'enviado'
  )
  const [c0, v0] = antes.split('/').map(Number)
  const [c1, v1] = depois.split('/').map(Number)
  check(
    'SIGA: uma ficha e uma viagem a mais',
    c1 === c0 + 1 && v1 === v0 + 1,
    `${antes} → ${depois}`
  )
  const linha = mysql(
    'select concat_ws("|", c.carreteiro_id, c.carreteiro_ficha, c.carreteiro_valor_ficha, c.carreteiro_cadastrador_nome, r.carreteiro_rodoviario_dtcalc, r.carreteiro_rodoviario_dtpg, r.carreteiro_rodoviario_vpgcar, r.carreteiro_rodoviario_carga_hora) from mvt_carreteiro c join mvt_carreteiro_rodoviario r on r.carreteiro_rodoviario_carreteiro_id = c.carreteiro_id order by c.carreteiro_id desc limit 1'
  )
  console.log('linha no SIGA:', linha)
  const p = linha.split('|')
  check(
    'SIGA: cadastrador, DT calculado 3, DT pago 5 (garantia) e valor 125',
    p[3] === 'Apontador01-6.508' &&
      Number(p[4]) === 3 &&
      Number(p[5]) === 5 &&
      Number(p[6]) === 125 &&
      Number(p[2]) === 125,
    linha
  )
  const equipamento = mysql(
    `select coalesce(carreteiro_rodoviario_mve_id, 'NULL') from mvt_carreteiro_rodoviario where carreteiro_rodoviario_carreteiro_id = ${Number(p[0])}`
  )
  check(
    'SIGA: o equipamento de carga escolhido no app (ES-12) ficou na coluna carreteiro_rodoviario_mve_id (701)',
    equipamento === '701',
    equipamento
  )
  // limpeza do que este roteiro gravou na cópia local
  mysql(
    `delete from mvt_carreteiro_rodoviario where carreteiro_rodoviario_carreteiro_id = ${Number(p[0])}; delete from mvt_carreteiro where carreteiro_id = ${Number(p[0])}`
  )
}
for (const l of novos) sql(`delete from integracao_documento where id = '${l.split('|')[0]}'`)
modoNoServidor('desligada')
console.log('erros de página', erros.slice(0, 3), '| SIGA no fim', contagem())
process.exit(falhas ? 1 : 0)
