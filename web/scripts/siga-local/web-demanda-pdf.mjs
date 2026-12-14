// O PDF DO ATENDIMENTO da demanda (Rotinas › Demandas), de ponta a ponta, no build de produção do web (vite preview
// na 5174, feito com VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY do stack local) e o banco local.
//
// Monta uma empresa com layout próprio (logo, ícone e cor), uma obra de conserva pelo organograma com um local de
// traçado inventado (nenhuma obra real: os ladrilhos do satélite são pedidos à Esri), e uma TRO com três itens: um
// atendido no prazo com foto de evidência, duas de correção e um lançamento ligado; um atendido fora do prazo; um
// aberto.
//
// O que prova:
//   - a gaveta do item não tem mais "Copiar resposta": tem "PDF do atendimento";
//   - o PDF do item sai na identidade da empresa da obra (a logo dela e a cor dela no papel), com a situação em
//     destaque (atendido, quando, por quem, no prazo), o que, onde, equipe e serviço, o mapa em imagem, as fotos da
//     evidência e da correção e o lançamento ligado;
//   - o PDF da TRO inteira (menu da linha) tem a folha de resumo e uma folha por item, o fora do prazo e o aberto
//     marcados;
//   - sem erro de página nem resposta com erro da API; axe sem achados na gaveta nos dois temas;
//   - capturas em 1440 × 900 nos dois temas e os PDFs.
// Apaga tudo no fim (E2E_MANTER=1 mantém a obra para olhar à mão).
//
//   npx vite build --outDir <fora do repo>   (com VITE_SUPABASE_URL=http://127.0.0.1:55321 e VITE_SUPABASE_ANON_KEY do local)
//   E2E_WEB_DIST=<a mesma pasta> SUPABASE_URL_LOCAL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… node scripts/siga-local/web-demanda-pdf.mjs <pasta>
// O vite preview na 5174 é aberto pelo roteiro se não houver nada nela (e fechado no fim); E2E_URL muda o endereço.
// A senha do god local vem de E2E_SENHA_LOCAL (padrão: a do stack local).
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { createClient } = require('@supabase/supabase-js')
const { AxeBuilder } = require('@axe-core/playwright')

const [S = 'capturas-demanda-pdf'] = process.argv.slice(2)
const URL_API = process.env.SUPABASE_URL_LOCAL ?? 'http://127.0.0.1:56421'
const ANON = process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY
const SENHA_GOD = process.env.E2E_SENHA_LOCAL ?? 'InfraWork-local-2026'
const BASE = process.env.E2E_URL ?? 'http://localhost:5174'
const DIST = process.env.E2E_WEB_DIST
if (!ANON) throw new Error('VITE_SUPABASE_ANON_KEY (a chave anon do stack local) é obrigatória')
if (!/127\.0\.0\.1|localhost/.test(URL_API)) throw new Error(`só contra o stack local (${URL_API})`)
mkdirSync(S, { recursive: true })
const WEB = fileURLToPath(new URL('../../', import.meta.url))
const STAMP = Date.now().toString(36)
const ROTA = '/planejamento/rotinas/demandas'
const COR_EMPRESA = '#0f766e'
const NOME_EMPRESA = 'Construtora Exemplo'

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
    maxBuffer: 64 * 1024 * 1024
  }).trim()
const sqlJson = (q) => JSON.parse(sql(q) || 'null')

// ── o servidor do web ───────────────────────────────────────────────────────────────────────────────────────────
let preview = null
async function noAr() {
  try {
    return (await fetch(BASE)).ok
  } catch {
    return false
  }
}
if (!(await noAr())) {
  if (!DIST) throw new Error(`nada em ${BASE}: rode o build do web (fora do repo) e passe a pasta em E2E_WEB_DIST`)
  const porta = new globalThis.URL(BASE).port || '5174'
  preview = spawn(process.execPath, [`${WEB}node_modules/vite/bin/vite.js`, 'preview', '--port', porta, '--strictPort', '--outDir', DIST], {
    cwd: WEB,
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
const GOD = entrada.user.id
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
async function rpc(nome, args) {
  const { data, error } = await sb.rpc(nome, args)
  if (error) throw new Error(`${nome}: ${error.message}`)
  return data
}
async function q(tabela, montar) {
  const { data, error } = await montar(sb.from(tabela))
  if (error) throw new Error(`${tabela}: ${error.message}`)
  return data
}
async function subir(bucket, chave, bytes, tipo) {
  const { error } = await sb.storage.from(bucket).upload(chave, new Blob([bytes], { type: tipo }), { contentType: tipo, upsert: true })
  if (error) throw new Error(`upload ${bucket}/${chave}: ${error.message}`)
  return chave
}

const H = 3_600_000
const AGORA = Date.now()
const ate = (h) => new Date(AGORA + h * H).toISOString()
const diaSP = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d)
const HOJE = diaSP(new Date(AGORA))

/** Traçado inventado: ~6 km para leste, com uma curva suave (nenhuma obra real). */
function tracadoInventado() {
  const coords = []
  for (let i = 0; i <= 24; i++) coords.push([-47.62 + i * 0.0022, -15.58 + 0.004 * Math.sin(i / 4)])
  const rad = Math.PI / 180
  let m = 0
  for (let i = 1; i < coords.length; i++) {
    const [a, b] = [coords[i - 1], coords[i]]
    const dLat = (b[1] - a[1]) * rad
    const dLng = (b[0] - a[0]) * rad
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2
    m += 2 * 6371008.8 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
  }
  return { geojson: { type: 'LineString', coordinates: coords }, comprimento: Math.round(m) }
}

const cad = { empresa: null, obra: null, fotos: [], marca: null }
async function cadastrar(gerar) {
  cad.empresa = await fn('create-empresa', { nome: `Demanda PDF E2E ${STAMP}` })
  await q('empresa_capacidade', (t) => t.upsert({ empresa_id: cad.empresa.id, chave: 'conserva', valor: true }).select())
  // o layout da empresa: logo, ícone e cor (as imagens antes, como a página Layout faz)
  const versao = `v${STAMP}`
  cad.marca = `${cad.empresa.id}/${versao}`
  await subir('marca', `${cad.marca}/logo.png`, await gerar.logo(), 'image/png')
  const icone = await gerar.icone()
  for (const nome of ['icone-512.png', 'icone-192.png', 'icone-mascara-512.png', 'icone-180.png', 'icone-64.png'])
    await subir('marca', `${cad.marca}/${nome}`, icone, 'image/png')
  await rpc('marca_salvar', {
    _empresa_id: cad.empresa.id,
    _nome: NOME_EMPRESA,
    _nome_curto: 'Exemplo',
    _cor: COR_EMPRESA,
    _versao: versao,
    _logo: true,
    _logo_escuro: false,
    _icone: false
  })

  cad.obra = await fn('create-obra', { empresa_id: cad.empresa.id, nome: `Conserva com documento (teste ${STAMP})`, codigo: `DOC-${STAMP}` })
  const OC = cad.obra.id
  await rpc('obra_definir_modalidade', { _obra_id: OC, _modalidade: 'conserva' })
  const t = tracadoInventado()
  const [local] = await q('obra_trecho', (x) =>
    x
      .insert({
        obra_id: OC,
        ordem: 0,
        nome: 'Rodovia de teste',
        geometry_geojson: t.geojson,
        comprimento_m: t.comprimento,
        geometry_comprimento_m: t.comprimento,
        unidade_espaco_padrao: 'km',
        marcador_valor_inicial: 0,
        geometry_sentido: 'natural',
        lado_rotulos: { LD: 'Norte', LE: 'Sul' }
      })
      .select('id')
  )
  cad.local = local.id
  const [contrato] = await q('obra_contrato', (x) => x.insert({ obra_id: OC, numero: '10', nome: 'Conserva' }).select())
  const servico = (s) => rpc('conserva_servico_salvar', { _obra_id: OC, _servico: s })
  cad.sRoc = await servico({ descricao: 'Roçada manual', unidade: 'ha', modo_medicao: 'extensao_largura', medida_fator: 0.0001, pede_lado: true })
  cad.sPoda = await servico({ descricao: 'Poda de árvores', unidade: 'un', modo_medicao: 'contagem' })
  const tipo = await rpc('conserva_tipo_salvar', {
    _obra_id: OC,
    _tipo: { nome: 'ROÇADA MANUAL', layout: 'area_lado', executor: 'equipe', servicos: [{ item_orcamentario_id: cad.sRoc }, { item_orcamentario_id: cad.sPoda }] }
  })
  const [enc] = await q('encarregado', (x) => x.insert({ obra_id: OC, nome: 'José Encarregado' }).select())
  cad.eq = await rpc('conserva_equipe_salvar', { _obra_id: OC, _equipe: { nome: 'ROÇADA MANUAL 01', frente_id: tipo, contrato_id: contrato.id, encarregado_id: enc.id } })

  await rpc('demanda_tipos_salvar', { _obra_id: OC, _tipos: [{ nome: 'TRO', descricao: 'Termo de registro de ocorrência', prazo_horas: 24 }] })
  cad.num = `D${STAMP.slice(-5)}`
  cad.demanda = await rpc('demanda_salvar', {
    _obra_id: OC,
    _dados: {
      tipo: 'TRO',
      numero: cad.num,
      descricao: 'Vegetação e árvores na faixa',
      origem: 'Fiscal',
      recebida_em: ate(-30),
      itens: [
        { ordem: 1, equipe_id: cad.eq, item_orcamentario_id: cad.sRoc, trecho_id: local.id, lados: ['LD', 'LE'], km_inicial: 1.2, km_final: 1.8, elemento: 'VEGETAÇÃO ALTA', acao: 'ROÇAR', detalhe: 'Mato acima de 50 cm nos dois lados', prazo_em: ate(20) },
        { ordem: 2, equipe_id: cad.eq, item_orcamentario_id: cad.sPoda, trecho_id: local.id, lados: ['LD'], km_inicial: 3.4, elemento: 'ÁRVORE', acao: 'PODAR', prazo_em: ate(-2) },
        { ordem: 3, equipe_id: cad.eq, item_orcamentario_id: cad.sPoda, trecho_id: local.id, lados: ['LE'], km_inicial: 4.6, elemento: 'GALHO NA PISTA', acao: 'REMOVER', prazo_em: ate(30) }
      ]
    }
  })
  const itens = sqlJson(`select json_object_agg(ordem, id) from demanda_item where demanda_id = '${cad.demanda}'`)
  cad.it = { roc: itens['1'], poda: itens['2'], aberto: itens['3'] }

  const foto = async (nome, deitada = true) => {
    const chave = `${cad.empresa.id}/${OC}/demanda/${crypto.randomUUID()}.jpg`
    await subir('acompanhamento-fotos', chave, await gerar.foto(nome, deitada), 'image/jpeg')
    cad.fotos.push(chave)
    return chave
  }
  // evidência (do pedido) no item 1 e no 3
  await rpc('demanda_foto_registrar', { _item_id: cad.it.roc, _dados: { storage_key: await foto('Evidência · mato alto'), papel: 'evidencia', mime: 'image/jpeg', captured_at: ate(-31) } })
  await rpc('demanda_foto_registrar', { _item_id: cad.it.aberto, _dados: { storage_key: await foto('Evidência · galho'), papel: 'evidencia', mime: 'image/jpeg' } })
  // o lançamento da roçada e o atendimento com duas fotos de correção (uma em pé)
  const prod = await rpc('producao_salvar', {
    _registros: [
      { obra_id: OC, data: HOJE, trecho_id: local.id, item_orcamentario_id: cad.sRoc, equipe_id: cad.eq, quantidade: 0.24, posicao_inicio_m: 1200, posicao_fim_m: 1800, lado: 'LD', largura_m: 4 }
    ],
    _origem: 'app',
    _importacao_id: null
  })
  cad.prod = prod.ids[0]
  await rpc('demanda_item_atender', {
    _item_id: cad.it.roc,
    _dados: {
      obs: 'Roçado e recolhido',
      producao_id: cad.prod,
      fotos: [
        { storage_key: await foto('Correção · roçado'), mime: 'image/jpeg' },
        { storage_key: await foto('Correção · detalhe', false), mime: 'image/jpeg' }
      ]
    }
  })
  // a poda: atendida agora, depois do prazo
  await rpc('demanda_item_atender', { _item_id: cad.it.poda, _dados: { fotos: [{ storage_key: await foto('Correção · poda'), mime: 'image/jpeg' }] } })
}

// ── ajudas do navegador ─────────────────────────────────────────────────────────────────────────────────────────
const achadosAxe = []
async function rodarAxe(page, nome) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  for (const v of violations) achadosAxe.push(`${nome}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target?.join(' ')}`)
}
const esperar = async (cond, ms = 15000, passo = 250) => {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (await cond()) return true
    await new Promise((ok) => setTimeout(ok, passo))
  }
  return false
}
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms))

/** Imagens de teste desenhadas no navegador: a logo e o ícone da empresa e fotos (paisagem ou em pé). */
function geradorDeImagens(ctx) {
  const desenhar = async (html, w, h, opcoes) => {
    const p = await ctx.newPage()
    await p.setViewportSize({ width: w, height: h })
    await p.setContent(`<html><body style="margin:0">${html}</body></html>`)
    const b = await p.screenshot(opcoes)
    await p.close()
    return b
  }
  return {
    logo: () =>
      desenhar(
        `<div style="width:800px;height:220px;display:flex;align-items:center;gap:28px;font:700 74px Arial;color:${COR_EMPRESA}">
          <div style="width:150px;height:150px;border-radius:22px;background:${COR_EMPRESA};color:white;display:flex;align-items:center;justify-content:center;font-size:72px">CE</div>
          <div style="line-height:1">Construtora<br/><span style="font-weight:400;color:#334155">Exemplo</span></div></div>`,
        800,
        220,
        { type: 'png', omitBackground: true }
      ),
    icone: () =>
      desenhar(
        `<div style="width:512px;height:512px;background:${COR_EMPRESA};color:white;display:flex;align-items:center;justify-content:center;font:700 220px Arial">CE</div>`,
        512,
        512,
        { type: 'png' }
      ),
    foto: (texto, deitada) => {
      const [w, h] = deitada ? [1024, 768] : [768, 1024]
      return desenhar(
        `<div style="width:${w}px;height:${h}px;background:linear-gradient(170deg,#8fb3d9 0%,#cfe0ee 38%,#7c8f4e 39%,#5b6b34 70%,#8a7a5c 100%);position:relative;font:700 54px Arial;color:white">
          <div style="position:absolute;left:40px;bottom:40px;text-shadow:0 2px 6px rgba(0,0,0,.6)">${texto}</div></div>`,
        w,
        h,
        { type: 'jpeg', quality: 80 }
      )
    }
  }
}

// ── o roteiro ───────────────────────────────────────────────────────────────────────────────────────────────────
const browser = await chromium.launch()
let page = null
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' })
  await cadastrar(geradorDeImagens(ctx))
  // o PDF sai pela impressão do navegador (um iframe com o HTML): guarda o HTML para conferir e desenhar
  await ctx.addInitScript(() => {
    window.__docs = []
    new MutationObserver((ms) => {
      for (const m of ms)
        for (const n of m.addedNodes) if (n.tagName === 'IFRAME' && n.srcdoc) window.__docs.push(n.srcdoc)
    }).observe(document, { childList: true, subtree: true })
    // a impressão do navegador não abre no teste
    window.print = () => undefined
  })
  page = await ctx.newPage()
  const erros = []
  const respostasRuins = []
  page.on('pageerror', (e) => erros.push(String(e).slice(0, 200)))
  page.on('response', (r) => {
    if (r.status() >= 400 && r.url().startsWith(URL_API)) respostasRuins.push(`${r.status()} ${r.url().replace(URL_API, '').slice(0, 120)}`)
  })
  page.setDefaultTimeout(20000)

  await page.goto(BASE)
  await page.locator('input[type="email"]').fill('god@infrawork.local')
  await page.locator('input[type="password"]').fill(SENHA_GOD)
  await page.locator('button[type="submit"]').click()
  await page.waitForFunction(() => !document.querySelector('input[type="password"]'), null, { timeout: 30000 })
  await page.evaluate(
    ([empresa, obra]) => {
      const auth = Object.keys(localStorage).find((k) => k.endsWith('.auth.v1'))
      const prefixo = auth.slice(0, -'.auth.v1'.length)
      localStorage.setItem(`${prefixo}.scope.empresaId`, empresa)
      localStorage.setItem(`${prefixo}.scope.obraId`, obra)
    },
    [cad.empresa.id, cad.obra.id]
  )
  const tema = async (t) => {
    await page.evaluate((t) => localStorage.setItem('infrawork.ui.theme', t), t)
    await page.reload()
  }
  await tema('light')
  await page.goto(`${BASE}${ROTA}`)
  // a lista começa nos pendentes: Situação "Todas" para ver os atendidos
  const situacao = page.getByRole('button', { name: /^Situação:/ })
  await situacao.waitFor({ timeout: 30000 })
  await situacao.click()
  await page.getByRole('option', { name: /^Todas/ }).click()
  const abrir = (ordem) => page.getByRole('button', { name: `Abrir o item ${ordem} de TRO ${cad.num}` })
  await abrir(1).waitFor({ timeout: 30000 })
  await abrir(1).click()
  const gaveta = page.getByRole('dialog')
  await gaveta.getByText('Roçado e recolhido').waitFor()
  await dormir(1500) // as miniaturas e o mapa da gaveta
  const botaoPdf = gaveta.getByRole('button', { name: 'PDF do atendimento' })
  check(
    'a gaveta tem "PDF do atendimento" e não tem mais "Copiar resposta"',
    (await botaoPdf.count()) === 1 && (await gaveta.getByRole('button', { name: /Copiar resposta/ }).count()) === 0
  )
  await page.screenshot({ path: `${S}/01_gaveta_claro.png` })
  await rodarAxe(page, 'gaveta do item (claro)')

  const lerDocumento = async (antes) => {
    const ok = await esperar(async () => (await page.evaluate(() => window.__docs.length)) > antes, 90000, 500)
    return ok ? page.evaluate(() => window.__docs.at(-1)) : ''
  }
  const desenharDocumento = async (html, nome) => {
    const folha = await ctx.newPage()
    await folha.setViewportSize({ width: 794, height: 1123 })
    await folha.setContent(html, { waitUntil: 'load' })
    const info = await folha.evaluate(() => {
      const t = (s) => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
      // o texto das partes separado por espaço (as partes ficam lado a lado na folha)
      const partes = (el) =>
        [...el.childNodes]
          .map((n) => (n.nodeType === 3 ? n.textContent : partes(n)).replace(/\s+/g, ' ').trim())
          .filter(Boolean)
          .join(' ')
      return {
        secoes: document.querySelectorAll('section').length,
        quebras: document.querySelectorAll('section.quebra').length,
        logo: document.querySelector('img.logo')?.getAttribute('alt') ?? null,
        logoCarregou: (document.querySelector('img.logo')?.naturalWidth ?? 0) > 0,
        faixas: [...document.querySelectorAll('.faixa')].map((f) => `${f.className.replace('faixa ', '')}|${partes(f)}`),
        mapas: [...document.querySelectorAll('.mapa img')].map((i) => i.naturalWidth),
        legendaMapa: t('.mapa figcaption'),
        fotos: [...document.querySelectorAll('.foto img')].filter((i) => i.naturalWidth > 0).length,
        titulosFotos: [...document.querySelectorAll('h3')].map((h) => h.textContent.replace(/\s+/g, ' ').trim()),
        lancamentos: [...document.querySelectorAll('section tbody tr')].map(partes),
        fatos: [...document.querySelectorAll('.fato')].map(partes),
        destaque: getComputedStyle(document.querySelector('.cab')).borderBottomColor,
        rodape: t('.rodape')
      }
    })
    const pdf = await folha.pdf({ path: `${S}/${nome}.pdf`, preferCSSPageSize: true, printBackground: true })
    await folha.screenshot({ path: `${S}/${nome}.png`, fullPage: true })
    await folha.close()
    return { ...info, paginas: (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length }
  }

  // ── o PDF do item ──
  await botaoPdf.click()
  const htmlItem = await lerDocumento(0)
  const item = htmlItem ? await desenharDocumento(htmlItem, '03_pdf_item') : null
  check(
    'o PDF do item: numa folha só, na identidade da empresa da obra (a logo dela, a cor dela no destaque e no rodapé)',
    !!item && item.paginas === 1 && item.logo === NOME_EMPRESA && item.logoCarregou && item.secoes === 1 && item.quebras === 0 &&
      /oklch|rgb/.test(item.destaque) && item.rodape.startsWith(NOME_EMPRESA),
    curto({ paginas: item?.paginas, logo: item?.logo, carregou: item?.logoCarregou, destaque: item?.destaque, rodape: item?.rodape, tamanho: htmlItem.length }, 400)
  )
  check(
    'o PDF do item: atendido, quando, por quem e no prazo em destaque; o que, onde, equipe e serviço',
    !!item && /^s-atendido\|Atendido em \d{2}\/\d{2}\/\d{4} \d{2}:\d{2} por .+ No prazo$/.test(item.faixas[0] ?? '') &&
      item.fatos.includes('O que VEGETAÇÃO ALTA — ROÇAR Mato acima de 50 cm nos dois lados') &&
      item.fatos.some((f) => f.startsWith('Onde Rodovia de teste · km 1,2 a 1,8 · Norte e Sul')) &&
      item.fatos.includes('Equipe ROÇADA MANUAL 01') &&
      item.fatos.includes('Serviço Roçada manual (ha)') &&
      item.fatos.includes('Observação do atendimento Roçado e recolhido'),
    curto({ faixas: item?.faixas, fatos: item?.fatos }, 600)
  )
  check(
    'o PDF do item: o mapa em imagem, a evidência (1 foto), a correção (2 fotos) e o lançamento ligado',
    !!item && item.mapas.length === 1 && item.mapas[0] >= 1400 && /Rodovia de teste · km 1,2 a 1,8/.test(item.legendaMapa) &&
      item.fotos === 3 && item.titulosFotos.some((t) => /^Evidência · como estava · 1 foto$/.test(t)) &&
      item.titulosFotos.some((t) => /^Correção · como ficou · 2 fotos$/.test(t)) &&
      item.lancamentos.length === 1 && /Roçada manual 0,24 ha Rodovia de teste · km 1,2 a 1,8 · Norte ROÇADA MANUAL 01/.test(item.lancamentos[0]),
    curto({ mapas: item?.mapas, legenda: item?.legendaMapa, fotos: item?.fotos, h3: item?.titulosFotos, lanc: item?.lancamentos }, 600)
  )
  console.log(`  mapa: ${/imagem de satélite: Esri/.test(item?.legendaMapa ?? '') ? 'com o satélite da Esri' : 'sem o satélite (fundo liso)'}`)
  check('o botão volta ao normal depois de gerar', await esperar(async () => (await botaoPdf.isEnabled()) && (await botaoPdf.count()) === 1, 10000))

  // ── o PDF da TRO inteira, pelo menu da linha ──
  // o foco foi para o quadro da impressão: fecha pelo botão
  await gaveta.getByRole('button', { name: 'Fechar' }).click()
  await gaveta.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: `Mais ações de TRO ${cad.num}` }).click()
  await dormir(500)
  await rodarAxe(page, 'menu da linha da demanda')
  const antes = await page.evaluate(() => window.__docs.length)
  await page.getByRole('menuitem', { name: 'PDF do atendimento' }).click()
  const htmlTro = await lerDocumento(antes)
  const tro = htmlTro ? await desenharDocumento(htmlTro, '04_pdf_tro') : null
  check(
    'o PDF da TRO: a folha de resumo e uma por item; o fora do prazo e o aberto marcados',
    !!tro && tro.secoes === 4 && tro.paginas === 4 && tro.quebras === 3 &&
      tro.faixas.length === 3 && tro.faixas[0].startsWith('s-atendido|') && /^s-fora\|.* Fora do prazo$/.test(tro.faixas[1]) &&
      /^s-pendente\|Aberto prazo /.test(tro.faixas[2]) && tro.mapas.length === 3 &&
      tro.lancamentos.some((l) => /^1 VEGETAÇÃO ALTA — ROÇAR/.test(l)) && tro.lancamentos.some((l) => /fora do prazo/.test(l)),
    curto({ paginas: tro?.paginas, secoes: tro?.secoes, quebras: tro?.quebras, faixas: tro?.faixas, mapas: tro?.mapas }, 600)
  )

  // ── tema escuro ──
  await tema('dark')
  await page.goto(`${BASE}${ROTA}`)
  await situacao.waitFor({ timeout: 30000 })
  await situacao.click()
  await page.getByRole('option', { name: /^Todas/ }).click()
  await abrir(1).click()
  await gaveta.getByText('Roçado e recolhido').waitFor()
  await dormir(1500)
  await page.screenshot({ path: `${S}/02_gaveta_escuro.png` })
  await rodarAxe(page, 'gaveta do item (escuro)')

  check('nenhum erro de página', erros.length === 0, erros.slice(0, 3).join(' | '))
  check('nenhuma resposta com erro da API', respostasRuins.length === 0, respostasRuins.slice(0, 4).join(' | '))
  check('axe: nenhum achado (gaveta nos dois temas e o menu da linha)', achadosAxe.length === 0, achadosAxe.slice(0, 6).join(' | '))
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

console.log(achadosAxe.length ? `axe: ${achadosAxe.length} achado(s)\n  ${achadosAxe.join('\n  ')}` : 'axe: nenhum achado')
console.log(`capturas em ${S}`)
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)

/** Apaga o que o roteiro criou no banco local: as fotos, a obra, o layout (com as imagens) e a empresa. */
async function limpar() {
  const feito = []
  try {
    if (cad.fotos.length) {
      await sb.storage.from('acompanhamento-fotos').remove(cad.fotos)
      feito.push(`${cad.fotos.length} fotos`)
    }
    if (cad.obra) {
      await fn('delete-obra', { obra_id: cad.obra.id })
      feito.push('obra (demanda e lançamento)')
    }
    if (cad.marca) {
      const { data: arquivos } = await sb.storage.from('marca').list(cad.marca)
      if (arquivos?.length) await sb.storage.from('marca').remove(arquivos.map((a) => `${cad.marca}/${a.name}`))
      feito.push('imagens do layout')
    }
    if (cad.empresa) {
      sql(`delete from empresa_marca where empresa_id = '${cad.empresa.id}'; delete from empresa_capacidade where empresa_id = '${cad.empresa.id}'; delete from empresas where id = '${cad.empresa.id}'`)
      feito.push('layout e empresa')
    }
    console.log(`limpeza: ${feito.join(', ') || 'nada a apagar'}`)
  } catch (e) {
    falhas++
    console.log(`✗ limpeza (feito: ${feito.join(', ') || 'nada'}): ${e?.message ?? e}`)
  }
}
