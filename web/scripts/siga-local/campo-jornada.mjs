// A ABERTURA DE JORNADA no app de campo (obra de conserva com a capacidade jornada_equipes), de ponta a ponta, no
// build de produção com o service worker (vite preview na 5184, feito com VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY
// do stack local) e o banco local. A conta que entra é a da equipe.
//
// O que prova:
//   - a entrada do app traz o cartão "Abra a jornada de hoje" em destaque, antes do "Para fazer";
//   - a tela da jornada vem com o efetivo padrão do tipo de equipe; o − e o + mudam a quantidade e a linha mostra o
//     padrão; "Abrir a jornada" fica travado, dizendo o motivo, até tirar a selfie;
//   - a selfie abre a câmera da frente (com o botão de virar) e volta para a jornada com a miniatura;
//   - salvar mostra "Jornada aberta" e compartilha a selfie com o texto (equipe e efetivo, com a falta sobre o padrão);
//     a entrada passa a mostrar "Jornada aberta às HH:MM" com Compartilhar e Corrigir;
//   - no banco: a jornada da equipe no dia com o efetivo lançado (e o padrão de cada linha), a posição do aparelho e
//     a selfie ligada (papel "jornada");
//   - a correção sem internet fica "aguardando envio" e sobe quando a rede volta, marcada como corrigida;
//   - capturas em 390 px nos dois temas e o axe nelas.
// Usa as fixtures que o e2e-local deixa no banco (a obra de conserva "Obra mapa <stamp>", a equipe com o tipo e o
// apontador da empresa) e ajusta o que precisa pelo psql do contêiner (a conta da equipe, o acesso à obra e a
// capacidade); devolve tudo como estava no fim.
//
//   npm --prefix ../campo run build   (com VITE_SUPABASE_URL=http://127.0.0.1:55321 e VITE_SUPABASE_ANON_KEY do local)
//   VITE_SUPABASE_ANON_KEY=… JORNADA_STAMP=<stamp> JORNADA_EMP_A=<4 do id da empresa> \
//     node scripts/siga-local/campo-jornada.mjs <pasta-das-capturas>
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')
const { createClient } = require('@supabase/supabase-js')

const [S = 'capturas-jornada'] = process.argv.slice(2)
const URL_API = process.env.SUPABASE_URL_LOCAL ?? 'http://127.0.0.1:55321'
const ANON = process.env.VITE_SUPABASE_ANON_KEY
const BASE = process.env.E2E_CAMPO_URL ?? 'http://localhost:5184'
const STAMP = process.env.JORNADA_STAMP
const EMP4 = process.env.JORNADA_EMP_A
const SENHA = 'Senha-e2e-2026'
if (!ANON || !STAMP || !EMP4)
  throw new Error('VITE_SUPABASE_ANON_KEY, JORNADA_STAMP e JORNADA_EMP_A são obrigatórios')
if (!/127\.0\.0\.1|localhost/.test(URL_API)) throw new Error(`só contra o stack local (${URL_API})`)
mkdirSync(S, { recursive: true })
const CAMPO = fileURLToPath(new URL('../../../campo/', import.meta.url))

let falhas = 0
const check = (nome, cond, info = '') => {
  console.log(`${cond ? '✓' : '✗'} ${nome}${info ? ` — ${info}` : ''}`)
  if (!cond) falhas++
}
const curto = (v, n = 300) => (typeof v === 'string' ? v : (JSON.stringify(v) ?? '')).slice(0, n)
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
      '-v',
      'ON_ERROR_STOP=1'
    ],
    {
      input: q,
      encoding: 'utf8'
    }
  ).trim()
const sqlJson = (q) => JSON.parse(sql(q) || 'null')
const lit = (v) => (v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`)
const texto = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim()
async function esperar(cond, ms = 20000, passo = 250) {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (await cond()) return true
    await new Promise((ok) => setTimeout(ok, passo))
  }
  return false
}

// ── o build e o servidor do app ─────────────────────────────────────────────────────────────────────────────────
const bundle = readdirSync(`${CAMPO}dist/assets`).filter((f) => f.endsWith('.js'))
if (!bundle.some((f) => readFileSync(`${CAMPO}dist/assets/${f}`, 'utf8').includes(URL_API)))
  throw new Error(
    `o build em campo/dist não aponta para ${URL_API}: rode o build com VITE_SUPABASE_URL=${URL_API}`
  )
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
  preview = spawn(
    process.execPath,
    [`${CAMPO}node_modules/vite/bin/vite.js`, 'preview', '--port', porta, '--strictPort'],
    {
      cwd: CAMPO,
      stdio: 'ignore'
    }
  )
  for (let i = 0; i < 60 && !(await noAr()); i++) await new Promise((ok) => setTimeout(ok, 250))
  console.log(`vite preview aberto pelo roteiro (pid ${preview.pid}) em ${BASE}`)
}

// ── as fixtures e o que o roteiro muda (e desfaz) ───────────────────────────────────────────────────────────────
const fx = sqlJson(`
  select json_build_object(
    'empresa', o.empresa_id, 'obra', o.id, 'obra_nome', o.nome,
    'apontador', (select id from profiles where email = ${lit(`apontador.${STAMP}.${EMP4}@e2e.local`)}),
    'trocar_senha', (select trocar_senha from profiles where email = ${lit(`apontador.${STAMP}.${EMP4}@e2e.local`)}),
    'equipe', (select json_build_object('id', e.id, 'nome', e.nome, 'user_id', e.user_id)
                 from equipe e where e.obra_id = o.id and e.ativo
                  and exists (select 1 from obra_frente_recurso r where r.frente_id = e.frente_id)
                order by e.nome limit 1),
    'capacidades', (select coalesce(json_object_agg(c.chave, c.valor), '{}'::json) from empresa_capacidade c
                     where c.empresa_id = o.empresa_id and c.chave in ('conserva', 'jornada_equipes')))
    from obras o
   where o.nome = ${lit(`Obra mapa ${STAMP}`)} and o.modalidade = 'conserva' and left(o.empresa_id::text, 4) = ${lit(EMP4)}`)
if (!fx?.equipe || !fx.apontador)
  throw new Error(
    'fixtures do e2e-local não encontradas (obra de conserva com equipe e tipo, apontador)'
  )
const padrao =
  sqlJson(`select json_agg(json_build_object('categoria', r.categoria, 'descricao', r.descricao, 'quantidade', trim_scale(r.quantidade))
                                  order by case r.categoria when 'mao_de_obra' then 0 else 1 end, r.ordem, r.descricao)
                          from obra_frente_recurso r join equipe e on e.frente_id = r.frente_id where e.id = ${lit(fx.equipe.id)}`)
const pessoa = padrao.find((p) => p.categoria === 'mao_de_obra')
if (!pessoa || Number(pessoa.quantidade) < 2)
  throw new Error('o tipo da equipe precisa de uma função com 2 ou mais pessoas')
const tinhaAcesso =
  sql(
    `select count(*) from obra_permissoes where obra_id = ${lit(fx.obra)} and user_id = ${lit(fx.apontador)}`
  ) !== '0'
const HOJE = sql(`select (now() at time zone 'America/Sao_Paulo')::date`)
const INICIO = sql(`select now()`)
const jornadaDoBanco = () =>
  sqlJson(`select row_to_json(x) from (select j.id, j.efetivo, j.lat, j.lng, j.corrigida_em, j.foto_app_uuid,
                                              f.id as foto_id, f.papel as foto_papel, f.storage_key
                                         from equipe_jornada j
                                         left join acompanhamento_foto f on f.app_uuid = j.foto_app_uuid
                                        where j.equipe_id = ${lit(fx.equipe.id)} and j.data = ${lit(HOJE)}) x`)
function preparar() {
  if (jornadaDoBanco())
    throw new Error('a equipe já tem jornada hoje: apague-a antes de rodar o roteiro')
  // o acesso antes da conta da equipe: o gatilho da equipe garante o acesso com quem concedeu (sem sessão, nulo)
  sql(`insert into obra_permissoes (obra_id, user_id, concedido_por) values (${lit(fx.obra)}, ${lit(fx.apontador)}, ${lit(fx.apontador)})
         on conflict (obra_id, user_id) do nothing;
       update equipe set user_id = ${lit(fx.apontador)} where id = ${lit(fx.equipe.id)};
       update profiles set trocar_senha = false where id = ${lit(fx.apontador)};
       insert into empresa_capacidade (empresa_id, chave, valor) values
         (${lit(fx.empresa)}, 'conserva', 'true'::jsonb), (${lit(fx.empresa)}, 'jornada_equipes', 'true'::jsonb)
         on conflict (empresa_id, chave) do update set valor = excluded.valor;`)
}
/** Os arquivos das selfies saem pela API do armazenamento (o banco não deixa apagar direto), com o adm da empresa. */
async function apagarArquivos(chaves) {
  if (!chaves.length) return
  const sb = createClient(URL_API, ANON, {
    auth: { persistSession: false, autoRefreshToken: false }
  })
  const { error: e1 } = await sb.auth.signInWithPassword({
    email: `adm.${STAMP}.${EMP4}@e2e.local`,
    password: SENHA
  })
  if (e1) throw e1
  const { error } = await sb.storage.from('acompanhamento-fotos').remove(chaves)
  if (error) console.log(`· arquivos das selfies não apagados: ${error.message}`)
}
async function desfazer() {
  const chaves = sql(`select storage_key from acompanhamento_foto
                       where obra_id = ${lit(fx.obra)} and papel = 'jornada' and created_at >= ${lit(INICIO)}`)
    .split('\n')
    .filter(Boolean)
  await apagarArquivos(chaves)
  sql(`delete from acompanhamento_foto where obra_id = ${lit(fx.obra)} and papel = 'jornada' and created_at >= ${lit(INICIO)};
       delete from equipe_jornada where equipe_id = ${lit(fx.equipe.id)} and data = ${lit(HOJE)};
       delete from equipe_jornada_historico where equipe_id = ${lit(fx.equipe.id)} and em >= ${lit(INICIO)};
       update equipe set user_id = ${lit(fx.equipe.user_id)} where id = ${lit(fx.equipe.id)};
       update profiles set trocar_senha = ${fx.trocar_senha ? 'true' : 'false'} where id = ${lit(fx.apontador)};
       ${tinhaAcesso ? '' : `delete from obra_permissoes where obra_id = ${lit(fx.obra)} and user_id = ${lit(fx.apontador)};`}
       delete from empresa_capacidade where empresa_id = ${lit(fx.empresa)} and chave in ('conserva', 'jornada_equipes');
       ${Object.entries(fx.capacidades)
         .map(
           ([k, v]) =>
             `insert into empresa_capacidade (empresa_id, chave, valor) values (${lit(fx.empresa)}, ${lit(k)}, ${lit(JSON.stringify(v))}::jsonb);`
         )
         .join('\n')}`)
}

// ── axe e capturas ──────────────────────────────────────────────────────────────────────────────────────────────
const achadosAxe = []
async function rodarAxe(page, nome) {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  for (const v of r.violations)
    achadosAxe.push(`${nome}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target?.join(' ')}`)
}
const temas = async (page, nome, { axe = true } = {}) => {
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'))
  await page.waitForTimeout(200)
  await page.screenshot({ path: `${S}/${nome}_claro.png` })
  if (axe) await rodarAxe(page, `${nome} (claro)`)
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await page.waitForTimeout(200)
  await page.screenshot({ path: `${S}/${nome}_escuro.png` })
  if (axe) await rodarAxe(page, `${nome} (escuro)`)
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'))
}

// ── o roteiro ───────────────────────────────────────────────────────────────────────────────────────────────────
const POSICAO = { latitude: -16.7021, longitude: -49.3054, accuracy: 6 }
const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']
})
preparar()
let page = null
try {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    hasTouch: true,
    serviceWorkers: 'allow',
    permissions: ['geolocation', 'camera'],
    geolocation: POSICAO
  })
  // o compartilhamento do aparelho (Web Share) como num celular: guarda o que o app mandou e o que copiou antes
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (t) => {
          window.__copiado = { texto: t, antesDoCompartilhar: !window.__compartilhado }
        }
      }
    })
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!d })
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (d) => {
        window.__compartilhado = {
          texto: d.text,
          arquivos: (d.files ?? []).map((f) => ({ nome: f.name, tipo: f.type, tamanho: f.size }))
        }
      }
    })
  })
  page = await ctx.newPage()
  const erros = []
  page.on('pageerror', (e) => erros.push(String(e).slice(0, 200)))
  page.setDefaultTimeout(15000)

  // ── entrada: o cartão em destaque antes do "Para fazer" ──
  await page.goto(`${BASE}/login`)
  await page.fill('#email', `apontador.${STAMP}.${EMP4}@e2e.local`)
  await page.fill('#senha', SENHA)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL(`${BASE}/`)
  const cartao = page.getByTestId('cartao-jornada')
  // a conta com mais de uma obra liberada escolhe a de conserva
  const selecionar = page.getByRole('button', { name: /Selecionar obra/ })
  await esperar(async () => (await cartao.count()) > 0 || (await selecionar.count()) > 0, 30000)
  if (!(await cartao.count()) && (await selecionar.count())) {
    await selecionar.first().click()
    await page.getByText(fx.obra_nome, { exact: false }).last().click()
  }
  await cartao.waitFor({ timeout: 30000 })
  const ordem = await page.evaluate(() => {
    const c = document.querySelector('[data-testid=cartao-jornada]')
    const p = document.querySelector('[data-testid=para-fazer]')
    return !p || !!(c.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING)
  })
  const botaoAbrir = await page.getByTestId('abrir-jornada').isVisible()
  check(
    'entrada: o cartão "Abra a jornada de hoje" em destaque, antes do "Para fazer"',
    /Abra a jornada de hoje/i.test(await texto(cartao)) && ordem && botaoAbrir,
    `${await texto(cartao)} · antes do "Para fazer": ${ordem} · botão: ${botaoAbrir}`
  )
  await temas(page, '01_entrada_jornada_pendente')

  // ── a tela: o padrão do tipo, o − e o +, e o motivo de "Abrir" travado ──
  await page.getByTestId('abrir-jornada').click()
  await page.waitForURL(`${BASE}/jornada/${fx.equipe.id}`)
  const linhas = page.getByTestId('linha-efetivo')
  await linhas.first().waitFor()
  const salvar = page.getByTestId('salvar-jornada')
  const campo = page
    .getByRole('textbox', { name: pessoa.descricao, exact: true })
    .or(page.getByLabel(pessoa.descricao, { exact: true }))
  check(
    'tela: o efetivo padrão do tipo de equipe, linha a linha; "Abrir a jornada" travado dizendo que falta a selfie',
    (await linhas.count()) === padrao.length &&
      (await campo.first().inputValue()) === String(Number(pessoa.quantidade)) &&
      (await salvar.isDisabled()) &&
      /selfie/i.test(await texto(page.getByTestId('falta-jornada'))),
    `${await linhas.count()} linhas · ${await texto(page.getByTestId('falta-jornada'))}`
  )
  await page.getByRole('button', { name: `Menos um: ${pessoa.descricao}` }).click()
  const menos = Number(pessoa.quantidade) - 1
  await esperar(async () => (await campo.first().inputValue()) === String(menos), 3000)
  check(
    'tela: o − tira um da função e a linha passa a mostrar o padrão',
    (await campo.first().inputValue()) === String(menos) &&
      /padrão\s*\d/.test(await texto(page.getByTestId('padrao-da-linha').first())),
    await texto(page.getByTestId('padrao-da-linha').first())
  )
  await temas(page, '02_tela_efetivo')

  // ── a selfie: câmera da frente, com o botão de virar, e volta com a miniatura ──
  await page.getByTestId('tirar-selfie').click()
  await page.waitForURL(`${BASE}/fotos/capture`)
  const camera = page.getByTestId('camera-ao-vivo')
  await camera.waitFor({ timeout: 30000 })
  check(
    'selfie: a câmera abre na frente (espelhada), com o botão para usar a de trás',
    (await camera.getAttribute('data-lado')) === 'user' &&
      (await page.getByTestId('virar-camera').count()) === 1,
    `lado ${await camera.getAttribute('data-lado')}`
  )
  await page.getByRole('button', { name: 'Tirar foto', exact: true }).click({ timeout: 30000 })
  await page.getByTestId('foto-direta').waitFor()
  await esperar(async () => !(await page.getByTestId('usar-foto').isDisabled()), 15000)
  await page.getByTestId('usar-foto').click()
  await page.waitForURL(`${BASE}/jornada/${fx.equipe.id}`)
  await page.getByTestId('miniatura-selfie').waitFor({ timeout: 20000 })
  check(
    'selfie: de volta à jornada, a miniatura e "Abrir a jornada" liberado; o − de antes foi mantido',
    (await salvar.isEnabled()) && (await campo.first().inputValue()) === String(menos),
    await texto(salvar)
  )
  await temas(page, '03_tela_com_selfie')

  // ── salvar e compartilhar ──
  await salvar.click()
  const concluido = page.getByTestId('tarefa-concluida')
  await concluido.waitFor()
  const okBanco = await esperar(async () => {
    const j = jornadaDoBanco()
    return !!j?.foto_id
  }, 40000)
  const j1 = jornadaDoBanco()
  const linhaPessoa = j1?.efetivo?.find((l) => l.descricao === pessoa.descricao)
  check(
    'banco: a jornada da equipe no dia com o efetivo lançado (e o padrão da linha), a posição do aparelho e a selfie ligada',
    okBanco &&
      Number(linhaPessoa?.quantidade) === menos &&
      Number(linhaPessoa?.padrao) === Number(pessoa.quantidade) &&
      Math.abs(Number(j1.lat) - POSICAO.latitude) < 0.001 &&
      j1.foto_papel === 'jornada' &&
      !!j1.storage_key?.includes('/jornada/'),
    curto(j1)
  )
  await esperar(
    async () => /^Enviado/.test(await texto(page.getByTestId('envio-da-tarefa'))),
    20000
  )
  await temas(page, '04_jornada_aberta')
  await page.getByRole('button', { name: /^Compartilhar/ }).click()
  await esperar(() => page.evaluate(() => !!window.__compartilhado), 10000)
  const comp = await page.evaluate(() => window.__compartilhado)
  const copia = await page.evaluate(() => window.__copiado)
  check(
    'compartilhar: a selfie (1 imagem) com o texto da abertura, a equipe e a quantidade do dia, sem o padrão',
    comp?.arquivos?.length === 1 &&
      /image\/jpeg/.test(comp.arquivos[0].tipo) &&
      /Abertura de jornada/.test(comp.texto) &&
      comp.texto.includes(fx.equipe.nome) &&
      comp.texto.includes(`${pessoa.descricao}: ${menos}`) &&
      !comp.texto.includes('padrão'),
    curto(comp?.texto, 400)
  )
  check(
    'compartilhar: o texto foi copiado antes de abrir o compartilhar, e a tela avisa que dá para colar',
    copia?.texto === comp?.texto &&
      copia?.antesDoCompartilhar === true &&
      (await page.getByTestId('texto-copiado').count()) === 1,
    curto(copia, 200)
  )
  await temas(page, '04b_texto_copiado')
  await page.getByRole('button', { name: 'Voltar ao início' }).click()
  await page.waitForURL(`${BASE}/`)
  await esperar(async () => /Jornada aberta às \d{2}:\d{2}/.test(await texto(cartao)), 15000)
  check(
    'entrada: depois de aberta, "Jornada aberta às HH:MM" com Compartilhar e Corrigir',
    /Jornada aberta às \d{2}:\d{2}/.test(await texto(cartao)) &&
      (await page.getByTestId('compartilhar-jornada').count()) === 1 &&
      (await page.getByTestId('corrigir-jornada').count()) === 1,
    await texto(cartao)
  )
  await temas(page, '05_entrada_jornada_aberta')

  // ── a correção sem internet: aguardando envio, e sobe quando a rede volta ──
  await page.getByTestId('corrigir-jornada').click()
  await page.waitForURL(`${BASE}/jornada/${fx.equipe.id}`)
  await linhas.first().waitFor()
  await ctx.setOffline(true)
  await page.getByRole('button', { name: `Mais um: ${pessoa.descricao}` }).click()
  check(
    'correção: a tela reabre com o lançado e o botão "Salvar a correção"',
    /Salvar a correção/.test(await texto(salvar)),
    await texto(salvar)
  )
  await salvar.click()
  await concluido.waitFor()
  await page.waitForTimeout(1500)
  const semRede = await texto(page.getByTestId('envio-da-tarefa'))
  const antes = jornadaDoBanco()
  check(
    'correção sem internet: fica aguardando envio e o banco ainda tem o efetivo anterior',
    /Guardado no aparelho/.test(semRede) &&
      Number(antes?.efetivo?.find((l) => l.descricao === pessoa.descricao)?.quantidade) === menos &&
      !antes?.corrigida_em,
    semRede
  )
  await ctx.setOffline(false)
  const subiu = await esperar(
    async () => {
      const j = jornadaDoBanco()
      return (
        Number(j?.efetivo?.find((l) => l.descricao === pessoa.descricao)?.quantidade) ===
        Number(pessoa.quantidade)
      )
    },
    60000,
    500
  )
  const j2 = jornadaDoBanco()
  check(
    'correção: com a rede de volta sobe sozinha, marcada como corrigida, a mesma jornada e a mesma selfie',
    subiu && !!j2?.corrigida_em && j2.id === j1.id && j2.foto_app_uuid === j1.foto_app_uuid,
    curto(j2)
  )
  check('sem erro de página', erros.length === 0, erros.join(' | '))
  check(
    'axe: sem achados nas telas (claro e escuro)',
    achadosAxe.length === 0,
    achadosAxe.join(' | ')
  )
} catch (e) {
  if (page) await page.screenshot({ path: `${S}/erro.png` }).catch(() => {})
  throw e
} finally {
  await browser.close()
  await desfazer()
  if (preview) preview.kill()
}
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo')
process.exit(falhas ? 1 : 0)
