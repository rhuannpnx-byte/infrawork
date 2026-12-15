// Aviso de alteração não salva nos diálogos da tarefa e do calendário: sem mudança fecha direto (sem pergunta à
// toa); com mudança pergunta, "Continuar editando" mantém, "Sair sem salvar" descarta e nada é gravado.
// Pede uma obra com plano em edição (as obras TR-… do e2e-local servem). Não grava nada.
//   E2E_EMAIL=… E2E_PASSWORD=… E2E_EMPRESA_ID=… E2E_OBRA_ID=… [E2E_TAREFA=Base acesso] [E2E_URL=…]
//   node scripts/comercial/fase1-dialogos.mjs
import { abrirSessao, URL_BASE } from '../sessao-telas.mjs'
const { browser, page } = await abrirSessao()
const erros = []
page.on('pageerror', (e) => erros.push(String(e)))
let falhas = 0
const ok = (cond, msg) => {
  console.log(`${cond ? '✓' : '✗'} ${msg}`)
  if (!cond) falhas++
}
const pergunta = () => page.getByRole('dialog').filter({ hasText: 'Sair sem salvar?' })
const dialogo = () => page.getByRole('dialog').filter({ visible: true }).last()

async function conferir(nome, abrir) {
  await abrir()
  await page.waitForTimeout(1500)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  ok((await pergunta().count()) === 0, `${nome}: sem mudança, Esc não pergunta`)
  ok((await page.getByRole('dialog').filter({ visible: true }).count()) === 0, `${nome}: sem mudança, Esc fecha`)

  await abrir()
  await page.waitForTimeout(800)
  const campo = dialogo().getByRole('textbox').first()
  const antes = await campo.inputValue()
  await campo.fill(`${antes} x`)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  ok((await pergunta().count()) === 1, `${nome}: com mudança, Esc pergunta`)
  await page.getByRole('button', { name: 'Continuar editando' }).click()
  await page.waitForTimeout(400)
  ok((await campo.inputValue()) === `${antes} x`, `${nome}: continuar editando mantém o que foi digitado`)
  const fechar = dialogo().getByRole('button', { name: /^Fechar/ }).first()
  if (await fechar.count()) {
    await fechar.click()
    await page.waitForTimeout(400)
    ok((await pergunta().count()) === 1, `${nome}: o X também pergunta`)
  } else {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
  }
  await page.getByRole('button', { name: 'Sair sem salvar' }).click()
  await page.waitForTimeout(500)
  ok((await page.getByRole('dialog').filter({ visible: true }).count()) === 0, `${nome}: sair sem salvar fecha`)

  await abrir()
  await page.waitForTimeout(1200)
  ok((await dialogo().getByRole('textbox').first().inputValue()) === antes, `${nome}: nada foi gravado`)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
}

await page.goto(`${URL_BASE}/planejamento/cronograma`)
const tarefa = page.getByText(process.env.E2E_TAREFA ?? 'Base acesso', { exact: true }).filter({ visible: true }).first()
await tarefa.waitFor({ timeout: 120000 })
await conferir('tarefa', async () => {
  await tarefa.click({ button: 'right' })
  await page.getByText('Propriedades…').filter({ visible: true }).first().click()
  await dialogo().waitFor({ timeout: 10000 })
})

await page.goto(`${URL_BASE}/planejamento/calendario`)
await page.waitForTimeout(2500)
await conferir('calendário (feriado)', async () => {
  await page.getByRole('button', { name: 'Incluir' }).filter({ visible: true }).first().click()
  await page.getByText('Feriado ou período sem trabalho').filter({ visible: true }).first().click()
  await dialogo().waitFor({ timeout: 10000 })
})

ok(erros.length === 0, `sem erro na página${erros.length ? `: ${erros.join(' | ')}` : ''}`)
await browser.close()
console.log(falhas ? `\n${falhas} problema(s)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
