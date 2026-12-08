// Capturas do manual do aplicativo de campo, num celular simulado (390 × 844), seguindo os fluxos de verdade.
//   CAMPO_EMAIL=… CAMPO_SENHA=… [CAMPO_ENG_EMAIL=… CAMPO_ENG_SENHA=…] [CAMPO_URL=http://localhost:5175]
//   [CAMPO_VIDEO=quadro.y4m] node scripts/manual/capturar-campo.mjs [etapas]
// A etapa "conserva" (fora do padrão) pede o apontador da obra montada por demo-conserva.mjs: o celular "anda" pela
// BR-060 e pela BR-452 (os pontos saem dos marcos de km do arquivo de teste do app) para o "Usar minha posição".
// As etapas "demandas" e "programacao" (também fora do padrão) usam a mesma obra: a lista e o atendimento de um item
// de demanda, e a semana programada com o "Lançar aqui".
import { mkdirSync, readFileSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const AQUI = dirname(fileURLToPath(import.meta.url))
const SAIDA = join(AQUI, 'imagens/campo')
mkdirSync(SAIDA, { recursive: true })
const URL = process.env.CAMPO_URL ?? 'http://localhost:5175'
const etapas = (process.argv[2] ?? 'acesso,producao,viagens,fotos,painel').split(',')

/** Um ponto na rodovia pelo km, entre as duas placas vizinhas (as do arquivo de teste dos eixos do app). */
function pontoNoKm(br, km) {
  const eixos = JSON.parse(
    readFileSync(resolve(AQUI, '../../../campo/src/lib/__fixtures__/eixos-br060-br452.json'), 'utf8')
  )
  const p = eixos.find((e) => e.nome === br).placas
  const i = Math.max(0, p.findIndex((x) => x[0] > km) - 1)
  const [a, b] = [p[i], p[i + 1]]
  const t = (km - a[0]) / (b[0] - a[0])
  return { latitude: a[1] + (b[1] - a[1]) * t, longitude: a[2] + (b[2] - a[2]) * t, accuracy: 5 }
}

const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']
if (process.env.CAMPO_VIDEO) args.push(`--use-file-for-fake-video-capture=${process.env.CAMPO_VIDEO}`)
const browser = await chromium.launch({ args })

async function celular() {
  const contexto = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2.5,
    isMobile: true,
    hasTouch: true,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    permissions: ['geolocation', 'camera'],
    geolocation: { latitude: -16.6352, longitude: -49.0141, accuracy: 6 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36'
  })
  const page = await contexto.newPage()
  page.on('pageerror', (e) => console.log('  [erro na página]', e.message.slice(0, 160)))
  return page
}
const foto = (page, nome) => page.screenshot({ path: join(SAIDA, `${nome}.jpg`), type: 'jpeg', quality: 90 })
const espera = (page, ms = 1200) => page.waitForTimeout(ms)
const toque = async (page, nome, opcoes = {}) => {
  await page.getByRole('button', { name: nome, exact: opcoes.exact ?? false }).first().click()
  await espera(page, opcoes.espera ?? 900)
}

async function entrar(page, email, senha) {
  await page.goto(URL)
  await espera(page, 1500)
  await page.getByLabel('E-mail').fill(email)
  await page.getByLabel('Senha').fill(senha)
  await toque(page, 'Entrar', { exact: true, espera: 1500 })
  // obra: a de demonstração, se houver mais de uma liberada
  await page.waitForFunction(() => /Funciona sem sinal|liberadas?$/m.test(document.body.innerText), null, {
    timeout: 60000
  })
  const seletor = page.getByText('Selecionar obra')
  if (await seletor.count()) {
    await seletor.first().click()
    await espera(page)
    await page.getByText('BR-000').first().click()
    await espera(page, 2500)
  }
  await page.waitForFunction(() => document.body.innerText.includes('Funciona sem sinal'), null, { timeout: 60000 })
  await espera(page, 1000)
}

const page = await celular()
let atual = page
try {
  if (etapas.includes('acesso')) {
    await page.goto(URL)
    await espera(page, 2000)
    await foto(page, 'login')
  }
  await entrar(page, process.env.CAMPO_EMAIL, process.env.CAMPO_SENHA)
  if (etapas.includes('acesso')) await foto(page, 'inicio')

  if (etapas.includes('producao')) {
    await page.getByText('Produção', { exact: true }).first().click()
    await espera(page, 1500)
    await toque(page, 'Nova sessão', { espera: 1500 })
    await page.getByText('Selecionar…').first().click()
    await espera(page)
    await page.getByText('Roberto Souza').first().click()
    await espera(page, 1200)
    await foto(page, 'producao-nova')
    await toque(page, 'Continuar', { exact: true, espera: 1500 })
    await toque(page, 'Adicionar serviço', { espera: 1200 })
    await page.getByText(/Base de brita graduada/).first().click()
    await espera(page, 1200)
    await page.getByLabel(/Quantidade executada/).fill('186,5')
    const qmat = page.getByLabel(/Quantidade de material/)
    if (await qmat.count()) await qmat.fill('233')
    await page.getByText(/^Selecionar/).last().click()
    await espera(page, 900)
    await page.getByText(/Trecho 1/).first().click()
    await espera(page, 900)
    await page.getByLabel(/Estaca inicial/i).first().fill('458')
    await page.getByLabel(/Estaca final/i).first().fill('466')
    await page.getByLabel(/Observação/i).first().click().catch(() => {})
    await espera(page, 600)
    await foto(page, 'producao-lancamento')
    await toque(page, 'Adicionar lançamento', { espera: 1500 })
    await toque(page, /Finalizar sessão/, { espera: 4000 })
    await foto(page, 'producao-enviada')
    await foto(page, 'producao-lista')
  }

  if (etapas.includes('viagens')) {
    await page.goto(URL)
    await espera(page, 2000)
    await page.getByText('Viagens', { exact: true }).first().click()
    await espera(page, 1500)
    await toque(page, 'Nova ficha', { espera: 1500 })
    await page.getByText(/^Selecionar/).first().click()
    await espera(page)
    await page.getByText(/CB-01/).first().click()
    await espera(page)
    await page.getByLabel('Motorista').fill('José Almeida')
    await espera(page, 600)
    await foto(page, 'viagens-ficha')
    await toque(page, 'Continuar para as viagens', { espera: 1500 })
    const viagem = async (estaca, carga, descarga) => {
      await toque(page, 'Nova viagem', { espera: 1500 })
      const sel = page.getByText(/^Selecionar/)
      if (await sel.count()) {
        await sel.first().click()
        await espera(page)
        await page.getByText(/Pista — Trecho 1/).first().click()
        await espera(page)
        await page.getByText(/^Selecionar/).first().click()
        await espera(page)
        await page.getByText(/Bota-fora Km 5/).first().click()
        await espera(page)
      }
      await page.getByLabel(/Estaca de carga/).fill(estaca)
      await page.getByLabel('Hora da carga').fill(carga)
      await page.getByLabel('Hora da descarga').fill(descarga)
      await page.getByLabel(/^Quantidade/).fill('12')
      await page.getByLabel(/NF \/ ticket/i).click()
      await espera(page, 900)
    }
    await viagem('122+10', '07:10', '07:42')
    await foto(page, 'viagens-viagem')
    await toque(page, 'Adicionar viagem', { espera: 1200 })
    await viagem('123', '07:55', '08:24')
    await toque(page, 'Adicionar viagem', { espera: 1200 })
    await viagem('123+10', '08:40', '09:11')
    await toque(page, 'Adicionar viagem', { espera: 1200 })
    await toque(page, /^Revisar/, { espera: 1500 })
    await foto(page, 'viagens-revisar')
    await toque(page, 'Gravar ficha', { espera: 4000 })
    await toque(page, 'Ver fichas', { espera: 1500 })
    await foto(page, 'viagens-lista')
  }
  if (etapas.includes('fotos')) {
    await page.goto(URL)
    await espera(page, 2000)
    await page.getByText('Fotos', { exact: true }).first().click()
    await espera(page, 1500)
    await toque(page, 'Tirar foto', { espera: 4000 })
    await page.waitForFunction(() => /GPS ±/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {})
    await espera(page, 1500)
    await foto(page, 'fotos-camera')
    await page.getByRole('button', { name: 'Tirar foto', exact: true }).click()
    await page.getByAltText("Foto com marca d'água").waitFor({ timeout: 30000 })
    await page.getByRole('button', { name: /^Serviço/ }).click()
    await espera(page)
    await page.getByText(/Base de brita graduada/).first().click()
    await espera(page)
    await page.getByRole('button', { name: /^Encarregado/ }).click()
    await espera(page)
    await page.getByText('Roberto Souza').first().click()
    await espera(page)
    await page.getByLabel('Observações').fill('Base concluída entre as estacas 458 e 466, liberada para imprimação.')
    await page.getByLabel('Observações').blur()
    await page.waitForFunction(() => !document.body.innerText.includes('Atualizando…'), null, { timeout: 30000 })
    await espera(page, 1500)
    await foto(page, 'fotos-conferir')
  }

  if (etapas.includes('conserva')) {
    const ctx = page.context()
    const folha = () => page.getByRole('dialog').last()
    const escolher = async (campo, item) => {
      await page.getByRole('button', { name: campo }).first().click()
      await folha().waitFor()
      await espera(page, 400)
      await folha().getByRole('button', { name: item }).first().click()
      await espera(page, 500)
    }
    /** "Usar minha posição" com o celular no km da rodovia; espera a leitura aparecer embaixo do botão. */
    const usarPosicao = async (br, km, botao) => {
      await ctx.setGeolocation(pontoNoKm(br, km))
      const b = page.getByRole('button', { name: botao })
      await b.click()
      const status = b.locator('xpath=..').locator('[role=status]')
      for (let i = 0; i < 100; i++) {
        if (/do eixo|Longe|Digite/.test(await status.innerText())) break
        await espera(page, 100)
      }
      await espera(page, 300)
    }
    const novaSessao = async (frente, executor) => {
      await page.goto(`${URL}/producao`)
      await espera(page, 1500)
      await toque(page, /Nova sessão/, { espera: 1500 })
      await escolher(/Frente de serviço/, new RegExp(`^${frente}`))
      await escolher(executor[0], executor[1])
    }

    // 1. roçada mecanizada pelo trator: a frente, o equipamento e a equipe que vem dele
    await novaSessao('Roçada mecanizada', [/^Equipamento/, /^TP 03/])
    await foto(page, 'conserva-sessao')
    await toque(page, 'Continuar', { exact: true, espera: 1500 })
    await toque(page, /Adicionar serviço/, { espera: 1000 })
    await folha().getByRole('button', { name: /Roçada mecanizada/ }).first().click()
    await espera(page, 1200)
    await usarPosicao('BR-060', 296.4, 'Usar minha posição no km inicial')
    await usarPosicao('BR-060', 298.9, 'Usar minha posição no km final')
    await foto(page, 'conserva-km-posicao')
    await folha().getByRole('radio', { name: 'Norte' }).click()
    await page.getByLabel('Largura (m) *').fill('4')
    await folha().getByRole('switch', { name: /Choveu/ }).click()
    await page.getByTestId('quantidade-calculada').scrollIntoViewIfNeeded()
    await espera(page, 600)
    await foto(page, 'conserva-largura')
    await folha().getByRole('button', { name: 'Adicionar lançamento' }).click()
    await espera(page, 1200)
    // a foto do lançamento: a marca d'água ganha a linha do km
    await page.getByRole('button', { name: /Foto do lançamento de Roçada mecanizada/ }).click()
    await ctx.setGeolocation(pontoNoKm('BR-060', 297.25))
    await espera(page, 4000)
    await page.getByRole('button', { name: 'Tirar foto', exact: true }).click()
    await page.getByAltText("Foto com marca d'água").waitFor({ timeout: 30000 })
    await espera(page, 1500)
    await foto(page, 'conserva-foto-km')
    await toque(page, 'Salvar foto', { espera: 2000 })
    await toque(page, /Finalizar sessão/, { espera: 3000 })

    // 2. roçada manual: os três lados na mesma passada (a rodovia vem da posição)
    await novaSessao('Roçada manual', [/^Equipe/, /^EQ\.03/])
    await toque(page, 'Continuar', { exact: true, espera: 1500 })
    await toque(page, /Adicionar serviço/, { espera: 1000 })
    await folha().getByRole('button', { name: /Roçada manual/ }).first().click()
    await espera(page, 1200)
    await usarPosicao('BR-452', 114.2, 'Usar minha posição no km inicial')
    await usarPosicao('BR-452', 114.9, 'Usar minha posição no km final')
    await page.getByLabel('Leste (m)').fill('2,5')
    await page.getByLabel('Canteiro central (m)').fill('3')
    await page.getByLabel('Oeste (m)').fill('2,5')
    await page.getByLabel('Oeste (m)').blur()
    await page.getByLabel('Oeste (m)').scrollIntoViewIfNeeded()
    await espera(page, 600)
    await foto(page, 'conserva-tres-lados')
    await folha().getByRole('button', { name: 'Adicionar lançamento' }).click()
    await espera(page, 1500)
    await foto(page, 'conserva-tres-lancamentos')
    await toque(page, /Finalizar sessão/, { espera: 3000 })

    // 3. remendo: o km, o lado, a faixa e comprimento × largura × espessura
    await novaSessao('Remendos', [/^Equipe/, /^EQ\.05/])
    await toque(page, 'Continuar', { exact: true, espera: 1500 })
    await toque(page, /Adicionar serviço/, { espera: 1000 })
    await folha().getByRole('button', { name: /Remendo profundo/ }).first().click()
    await espera(page, 1200)
    await usarPosicao('BR-060', 262.35, 'Usar minha posição no km')
    await folha().getByRole('radio', { name: 'Sul' }).click()
    await folha().getByRole('radio', { name: '2ª faixa' }).click()
    await page.getByLabel('Comprimento (m) *').fill('3')
    await page.getByLabel('Largura (m) *').fill('1,2')
    await page.getByLabel('Espessura (m) *').fill('0,05')
    await page.getByLabel('Espessura (m) *').blur()
    await page.getByLabel('Espessura (m) *').scrollIntoViewIfNeeded()
    await espera(page, 600)
    await foto(page, 'conserva-remendo')
    await folha().getByRole('button', { name: 'Adicionar lançamento' }).click()
    await espera(page, 1200)
    await toque(page, /Finalizar sessão/, { espera: 3000 })
  }

  // Demandas do cliente e programação da semana, na obra de conserva (demo-conserva.mjs). Para a foto da correção,
  // CAMPO_VIDEO=scripts/manual/saida/camera-correcao.y4m (a placa trocada, desenhada pela demonstração).
  if (etapas.includes('demandas')) {
    const ctx = page.context()
    const folha = () => page.getByRole('dialog').last()
    await page.goto(URL)
    await espera(page, 2500)
    await foto(page, 'conserva-inicio')
    await page.getByText('Demandas', { exact: true }).first().click()
    await espera(page, 2000)
    await foto(page, 'demandas-lista')
    await page.getByText('PLACA DANIFICADA').first().click()
    await espera(page, 2500)
    await foto(page, 'demandas-item')
    await page.getByRole('button', { name: 'Iniciar atendimento' }).scrollIntoViewIfNeeded()
    await espera(page, 600)
    await foto(page, 'demandas-atendimento')
    // a foto da correção: a marca d'água ganha a linha do item
    await ctx.setGeolocation(pontoNoKm('BR-060', 281.7))
    await toque(page, 'Fotografar a correção', { espera: 4000 })
    await page.waitForFunction(() => /GPS ±/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {})
    await page.getByRole('button', { name: 'Tirar foto', exact: true }).click()
    await page.getByAltText("Foto com marca d'água").waitFor({ timeout: 30000 })
    await espera(page, 1500)
    await foto(page, 'demandas-correcao')
    await toque(page, 'Salvar foto', { espera: 2500 })
    // marcar como atendido (com a foto) e compartilhar com o cliente
    await toque(page, 'Marcar como atendido', { espera: 1200 })
    const obs = folha().getByLabel(/Observação/)
    if (await obs.count()) await obs.fill('Placa substituída por uma nova, no mesmo poste.')
    await espera(page, 600)
    await foto(page, 'demandas-atender')
    await folha().getByRole('button', { name: 'Marcar como atendido' }).click()
    await espera(page, 2500)
    await foto(page, 'demandas-compartilhar')
  }

  if (etapas.includes('programacao')) {
    await page.goto(`${URL}/programacao`)
    await espera(page, 2500)
    // a semana de quem executa: o trator TP 03
    await page.getByRole('button', { name: /^Quem executa/i }).first().click()
    await espera(page, 800)
    await page.getByRole('dialog').last().getByRole('button', { name: /^TP 03/ }).first().click()
    await espera(page, 1200)
    await foto(page, 'programacao-semana')
    await toque(page, 'Lançar aqui', { espera: 2500 })
    await foto(page, 'programacao-lancar')
  }

  if (etapas.includes('painel') && process.env.CAMPO_ENG_EMAIL) {
    const eng = await celular()
    atual = eng
    await entrar(eng, process.env.CAMPO_ENG_EMAIL, process.env.CAMPO_ENG_SENHA)
    await eng.getByText('Visão estratégica').first().click()
    await eng.waitForFunction(() => /Avanço físico/i.test(document.body.innerText), null, { timeout: 60000 })
    await espera(eng, 2500)
    await foto(eng, 'painel-resumo')
    await eng.getByText('Serviços', { exact: true }).last().click()
    await espera(eng, 2000)
    await foto(eng, 'painel-servicos')
    // o painel do serviço: prazo e avanço no alto, a ponte e o ritmo, e quem produziu com o mapa de calor
    await eng.locator('[data-testid="painel-servicos"] a', { hasText: /Escavação/ }).first().click()
    await eng.waitForSelector('[data-testid="servico-atraso"]', { timeout: 60000 })
    await espera(eng, 2000)
    await foto(eng, 'painel-servico')
    for (const [alvo, nome] of [
      ['servico-ponte', 'painel-servico-ponte'],
      ['servico-quem', 'painel-producao']
    ]) {
      await eng.locator(`[data-testid="${alvo}"]`).evaluate((el) => {
        // o bloco logo abaixo da barra do topo
        const topo = el.closest('section') ?? el
        window.scrollBy(0, topo.getBoundingClientRect().top - 72)
      })
      await espera(eng, 800)
      await foto(eng, nome)
    }
    // o painel do serviço não tem as abas: volta para a lista
    await eng.goBack()
    await espera(eng, 1500)
    await eng.getByText('Estoque', { exact: true }).last().click()
    await eng.waitForSelector('[data-testid="estoque-ativo"]', { timeout: 60000 })
    await espera(eng, 2000)
    await foto(eng, 'painel-estoque')
  }
} catch (e) {
  console.log('FALHA:', String(e.message).split('\n')[0].slice(0, 200))
  await atual.screenshot({ path: join(SAIDA, '_falha.jpg'), type: 'jpeg' })
}
await browser.close()
