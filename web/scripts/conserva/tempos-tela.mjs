// A PÁGINA "TEMPO DE EXECUÇÃO" do web (Acompanhamento › Conserva › Tempo de execução, migração 0128), no build do web
// feito para o stack local e no banco local.
//
// Semeia dez tarefas de demonstração na obra de conserva que o e2e-local deixa no banco (cinco dias, cinco equipes:
// finalizadas, uma em andamento, uma pausada e uma esquecida aberta de um dia para o outro) e apaga no fim.
//
// O que prova:
//   - sem a capacidade da empresa, o menu não traz a página e a rota diz que não está habilitada;
//   - com ela: o resumo do período, a tabela por equipe e serviço (com a produção e a produtividade por hora efetiva)
//     e as tarefas, cada uma com a situação; a tarefa esquecida aberta conta só até as 18:00;
//   - os filtros de equipe e de situação reduzem as tabelas e o resumo;
//   - o diálogo da tarefa mostra a equipe, o serviço, o tempo e a produção; quem gere o acompanhamento acerta o fim e
//     tira uma pausa ("Salvar horários"): a linha passa a mostrar o tempo novo e a marca de ajustada; fim antes do
//     início é recusado no campo; "Excluir o tempo" pede confirmação e tira a tarefa da lista;
//   - o cliente da obra não tem a página (é do escritório);
//   - sem erro de página; axe sem achados na página e no diálogo, nos dois temas; capturas em 1440 × 900.
//
//   npx vite build --outDir <fora do repo>   (com VITE_SUPABASE_URL=http://127.0.0.1:55321 e VITE_SUPABASE_ANON_KEY do local)
//   npx vite preview --port 5176 --outDir <a mesma pasta>
//   E2E_URL=http://localhost:5176 TEMPOS_STAMP=<stamp> TEMPOS_EMP_A=<4 do id da empresa> node scripts/conserva/tempos-tela.mjs <pasta>
// TEMPOS_MANTER=1 deixa os dados de demonstração no banco (para a fumaça, o axe das rotas e as capturas).
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(new URL('../../package.json', import.meta.url))
const { AxeBuilder } = require('@axe-core/playwright')

const [S = 'capturas-tempos'] = process.argv.slice(2)
const STAMP = process.env.TEMPOS_STAMP
const EMP4 = process.env.TEMPOS_EMP_A
const SENHA = 'Senha-e2e-2026' // a senha fixa das fixtures do e2e-local
if (!STAMP || !EMP4) throw new Error('TEMPOS_STAMP e TEMPOS_EMP_A são obrigatórios')
mkdirSync(S, { recursive: true })
const ROTA = '/acompanhamento/conserva/tempos'

let falhas = 0
const check = (nome, cond, info = '') => {
  console.log(`${cond ? '✓' : '✗'} ${nome}${info ? ` — ${info}` : ''}`)
  if (!cond) falhas++
}
const sql = (q, { transacao = false } = {}) =>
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
      'ON_ERROR_STOP=1',
      ...(transacao ? ['-1'] : [])
    ],
    { input: q, encoding: 'utf8' }
  ).trim()
const lit = (v) => (v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`)
const texto = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim()

const [OBRA, EMPRESA] = sql(
  `select o.id, o.empresa_id from obras o
    where o.nome = ${lit(`Obra mapa ${STAMP}`)} and o.modalidade = 'conserva' and left(o.empresa_id::text, 4) = ${lit(EMP4)}`
).split('|')
if (!OBRA) throw new Error('Obra de conserva do e2e-local não encontrada para esse stamp')
const capacidadesAntes = sql(
  `select coalesce(json_object_agg(chave, valor), '{}'::json) from empresa_capacidade
    where empresa_id = ${lit(EMPRESA)} and chave in ('conserva', 'execucao_tarefas')`
)
const CLIENTE = sql(
  `select id from profiles where email = ${lit(`cliente.${STAMP}.${EMP4}@e2e.local`)}`
)
const clienteTinhaAObra =
  sql(
    `select count(*) from obra_permissoes where obra_id = ${lit(OBRA)} and user_id = ${lit(CLIENTE)}`
  ) !== '0'
// a conta de cliente das fixtures nasce com a troca de senha pendente: o roteiro tira a pendência e devolve no fim
const clienteTrocavaSenha =
  sql(`select trocar_senha from profiles where id = ${lit(CLIENTE)}`) === 't'
const capacidade = (chave, ligada) =>
  sql(`insert into empresa_capacidade (empresa_id, chave, valor) values (${lit(EMPRESA)}, ${lit(chave)}, '${ligada}'::jsonb)
       on conflict (empresa_id, chave) do update set valor = excluded.valor`)

// equipe, serviço, dias atrás, início, fim (nulo = aberta), dias atrás do fim, pausas e as quantidades lançadas
const TAREFAS = `
  ('ROÇADA MECANIZADA 01', 'Roçada mecanizada', 4, '07:10', '11:40', 4, '[["09:30","09:45"]]', '{1.7,1.5}', 'BR-X km 12,400'),
  ('CAPINA QUIMICA 01', 'Capina química T', 4, '07:30', '16:20', 4, '[["11:30","12:30"]]', '{2.4,2.1}', 'BR-Y km 3,000'),
  ('ROÇADA MECANIZADA 01', 'Roçada mecanizada', 3, '07:05', '17:10', 3, '[["11:30","12:30"],["15:00","15:10"]]', '{2.6,2.2,2.0}', 'BR-X km 15,600'),
  ('Remendo 1', 'Remendo', 3, '08:00', '12:15', 3, '[]', '{2.4}', 'BR-X km 8,200'),
  ('Manual 1', 'Roçada manual', 2, '07:20', '08:00', 1, '[["12:00","13:00"]]', '{0.9}', 'BR-Y km 21,100'),
  ('ROÇADA MECANIZADA 01', 'Roçada mecanizada', 1, '07:00', '16:45', 1, '[["11:40","12:40"]]', '{3.9,3.5}', 'BR-X km 22,000'),
  ('CAPINA QUIMICA 01', 'Capina química T', 1, '07:40', '15:30', 1, '[]', '{5.1}', 'BR-Y km 7,500'),
  ('Herbicida 1', 'Herbicida', 0, '00:10', '00:40', 0, '[]', '{2.0}', 'BR-Y km 30,000'),
  ('ROÇADA MECANIZADA 01', 'Roçada mecanizada', 0, '00:05', null, 0, '[["00:20","00:25"]]', '{1.6}', 'BR-X km 29,300'),
  ('Remendo 1', 'Remendo', 0, '00:15', null, 0, '[["00:30",null]]', '{}', 'BR-X km 11,900')`
function semear() {
  // as tarefas de hoje começam logo depois da meia-noite: valem a qualquer hora em que o roteiro rode
  sql(
    `create temp table demo_t (equipe text, servico text, dia int, ini time, fim time, fim_dia int, pausas jsonb,
       qtds numeric[], local_texto text) on commit drop;
     insert into demo_t values ${TAREFAS};
     do $$
     declare
       r record; v_eq uuid; v_item uuid; v_prods uuid[]; v_q numeric; v_u uuid; v_ini timestamptz; v_fim timestamptz;
       v_pausas jsonb; v_om uuid := ${lit(OBRA)}; v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
     begin
       for r in select * from demo_t loop
         select id into v_eq from equipe where obra_id = v_om and nome = r.equipe;
         select id into v_item from item_orcamentario where obra_id = v_om and descricao = r.servico;
         if v_eq is null or v_item is null then raise exception 'fixture sem a equipe % ou o serviço %', r.equipe, r.servico; end if;
         v_ini := ((v_hoje - r.dia) + r.ini) at time zone 'America/Sao_Paulo';
         v_fim := case when r.fim is null then null else ((v_hoje - r.fim_dia) + r.fim) at time zone 'America/Sao_Paulo' end;
         select coalesce(jsonb_agg(jsonb_build_object(
                  'de', ((v_hoje - r.dia) + (p->>0)::time) at time zone 'America/Sao_Paulo',
                  'ate', case when p->>1 is null then null else ((v_hoje - r.dia) + (p->>1)::time) at time zone 'America/Sao_Paulo' end)), '[]'::jsonb)
           into v_pausas from jsonb_array_elements(r.pausas) p;
         v_prods := '{}';
         -- a produção de demonstração entra sem os gatilhos (não há sessão de usuário no psql)
         set local session_replication_role = replica;
         foreach v_q in array r.qtds loop
           v_u := gen_random_uuid();
           insert into acompanhamento_producao (obra_id, data, item_orcamentario_id, servico_nome, equipe_id, quantidade, obs, origem, app_uuid)
           values (v_om, v_hoje - r.dia, v_item, r.servico, v_eq, v_q, 'demo-visual', 'app', v_u);
           v_prods := v_prods || v_u;
         end loop;
         set local session_replication_role = origin;
         insert into tarefa_execucao (id, obra_id, equipe_id, origem, item_orcamentario_id, local_texto, iniciada_em, pausas, finalizada_em, producoes)
         values (gen_random_uuid(), v_om, v_eq, 'avulsa', v_item, r.local_texto, v_ini, v_pausas, v_fim, v_prods);
       end loop;
     end $$;`,
    { transacao: true }
  )
}
function apagar() {
  sql(
    `delete from tarefa_execucao where obra_id = ${lit(OBRA)};
     set session_replication_role = replica;
     delete from acompanhamento_producao where obra_id = ${lit(OBRA)} and obs = 'demo-visual';
     set session_replication_role = origin;
     delete from empresa_capacidade where empresa_id = ${lit(EMPRESA)} and chave in ('conserva', 'execucao_tarefas');
     ${Object.entries(JSON.parse(capacidadesAntes))
       .map(
         ([k, v]) =>
           `insert into empresa_capacidade (empresa_id, chave, valor) values (${lit(EMPRESA)}, ${lit(k)}, ${lit(JSON.stringify(v))}::jsonb);`
       )
       .join('\n')}`
  )
}

const achadosAxe = []
async function rodarAxe(page, nome) {
  // a mesma régua de scripts/acessibilidade-telas.mjs: WCAG 2 A e AA, achados graves ou críticos
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  for (const v of r.violations.filter((x) => x.impact === 'serious' || x.impact === 'critical'))
    achadosAxe.push(
      `${nome}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target?.join(' ')} ${v.nodes[0]?.html?.slice(0, 200)}`
    )
}
async function entrar(email, tema = 'light') {
  process.env.E2E_EMAIL = email
  process.env.E2E_PASSWORD = SENHA
  process.env.E2E_EMPRESA_ID = EMPRESA
  process.env.E2E_OBRA_ID = OBRA
  const { abrirSessao, URL_BASE } = await import('../sessao-telas.mjs')
  const { browser, page } = await abrirSessao({ tema })
  const erros = []
  page.on('pageerror', (e) => erros.push(String(e).slice(0, 200)))
  return { browser, page, erros, base: URL_BASE }
}
const linhasDasTarefas = (page) => page.getByRole('button', { name: /^Ver o tempo de / })
async function escolher(page, rotulo, atual, opcao) {
  await page.getByRole('button', { name: `${rotulo}: ${atual}` }).click()
  await page.getByRole('option', { name: opcao, exact: true }).click()
  await page.waitForTimeout(300)
}

apagar()
semear()
try {
  // ── sem a capacidade: fora do menu e a rota avisa ──
  capacidade('conserva', true)
  capacidade('execucao_tarefas', false)
  {
    const { browser, page, base } = await entrar(`adm.${STAMP}.${EMP4}@e2e.local`)
    await page.goto(`${base}${ROTA}`)
    await page
      .getByRole('heading', { name: 'Tempo de execução' })
      .first()
      .waitFor({ timeout: 30000 })
    await page.waitForTimeout(1200)
    const corpo = await texto(page.locator('main'))
    const menu = await page.getByRole('link', { name: 'Tempo de execução', exact: true }).count()
    check(
      'sem a capacidade da empresa: a página não está no menu e a rota diz que o tempo de execução não está habilitado',
      menu === 0 && /não habilitad/i.test(corpo) && (await linhasDasTarefas(page).count()) === 0,
      `menu ${menu} · ${corpo.slice(0, 140)}`
    )
    await browser.close()
  }

  // ── com a capacidade ──
  capacidade('execucao_tarefas', true)
  for (const tema of ['light', 'dark']) {
    const { browser, page, erros, base } = await entrar(`adm.${STAMP}.${EMP4}@e2e.local`, tema)
    await page.goto(`${base}${ROTA}`)
    await linhasDasTarefas(page).first().waitFor({ timeout: 30000 })
    await page.waitForTimeout(800)
    await page.screenshot({ path: `${S}/01_tempo_de_execucao_${tema}.png`, fullPage: true })
    await rodarAxe(page, `página (${tema})`)

    if (tema === 'light') {
      const menu = await page.getByRole('link', { name: 'Tempo de execução', exact: true }).count()
      const corpo = await texto(page.locator('main'))
      const situacoes = await linhasDasTarefas(page).evaluateAll((els) =>
        els.map((b) => b.closest('tr')?.innerText.replace(/\s+/g, ' ').trim() ?? '')
      )
      const conta = (re) => situacoes.filter((t) => re.test(t)).length
      const manual = situacoes.find((t) => /Manual 1/.test(t)) ?? ''
      check(
        'com a capacidade: a página no menu, o resumo do período, a tabela por equipe e serviço com a produção e a produtividade por hora, e as 10 tarefas com a situação',
        menu === 1 &&
          /TAREFAS 10/i.test(corpo) &&
          /Tempo efetivo/i.test(corpo) &&
          /Por equipe e serviço/.test(corpo) &&
          /ROÇADA MECANIZADA 01 .*Roçada mecanizada 4 /.test(corpo) &&
          /19 ha/.test(corpo) &&
          /ha\/h/.test(corpo) &&
          situacoes.length === 10 &&
          conta(/EM ANDAMENTO/i) === 1 &&
          conta(/PAUSADA/i) === 1 &&
          conta(/FINALIZADA/i) === 8,
        `menu ${menu} · ${situacoes.length} tarefas · ${corpo.slice(0, 220)}`
      )
      check(
        'a tarefa esquecida aberta de um dia para o outro conta só até as 18:00 (07:20 às 18:00, menos 1 h de pausa: 9 h 40 min)',
        /9 h 40 min/.test(manual),
        manual
      )

      // filtros
      await escolher(page, 'Equipe', 'Todas', 'ROÇADA MECANIZADA 01')
      const daEquipe = await linhasDasTarefas(page).count()
      const resumoDaEquipe = await texto(page.locator('main'))
      await escolher(page, 'Situação', 'Todas', 'Em andamento')
      const emAndamento = await linhasDasTarefas(page).count()
      await page.getByRole('button', { name: 'Limpar filtros' }).click()
      await page.waitForTimeout(300)
      check(
        'filtros: a equipe reduz as tarefas (4) e o resumo; com a situação "Em andamento" fica 1; limpar volta às 10',
        daEquipe === 4 &&
          /TAREFAS 4/i.test(resumoDaEquipe) &&
          emAndamento === 1 &&
          (await linhasDasTarefas(page).count()) === 10,
        `equipe ${daEquipe} · em andamento ${emAndamento} · depois ${await linhasDasTarefas(page).count()}`
      )
    }

    // o diálogo de uma tarefa finalizada com pausa (a capina de 4 dias atrás)
    const linha = page.getByRole('button', { name: /^Ver o tempo de CAPINA QUIMICA 01 / }).last()
    await linha.click()
    const dialogo = page.getByRole('dialog')
    await dialogo.waitFor()
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${S}/02_dialogo_da_tarefa_${tema}.png` })
    await rodarAxe(page, `diálogo (${tema})`)

    if (tema === 'light') {
      const antes = await texto(dialogo)
      check(
        'diálogo: a equipe, o tipo, o serviço, o tempo efetivo e parado, a produção com a produtividade, e os horários para ajustar',
        /CAPINA QUIMICA 01/.test(antes) &&
          /Capina química T/.test(antes) &&
          /7 h 50 min efetivo/.test(antes) &&
          /1 h parado/.test(antes) &&
          /4,5 km em 2 lançamentos/.test(antes) &&
          /km\/h/.test(antes) &&
          /Salvar horários/.test(antes) &&
          /Excluir o tempo/.test(antes),
        antes.slice(0, 260)
      )
      // fim antes do início: o campo recusa
      const fim = dialogo.getByLabel('Fim', { exact: true })
      const inicio = dialogo.getByLabel(/^Início/)
      const fimCerto = await fim.inputValue()
      const inicioCerto = await inicio.inputValue()
      await fim.fill(inicioCerto.replace(/T\d\d:/, 'T06:'))
      await dialogo.getByRole('button', { name: 'Salvar horários' }).click()
      await page.waitForTimeout(400)
      const recusa = await texto(dialogo)
      // o ajuste: termina 1 h mais cedo e sem a pausa do almoço → 07:30 às 15:20 = 7 h 50 min
      await fim.fill(fimCerto.replace(/T16:20/, 'T15:20'))
      await dialogo.getByRole('button', { name: 'Tirar a pausa 1' }).click()
      await dialogo.getByRole('button', { name: 'Salvar horários' }).click()
      await dialogo.waitFor({ state: 'detached', timeout: 15000 })
      await page.waitForTimeout(800)
      const noBanco = sql(
        `select tempo_efetivo_s, tempo_parado_s, n_pausas, ajustada_em is not null, ajustada_por is not null
           from tarefa_execucao e join equipe q on q.id = e.equipe_id
          where e.obra_id = ${lit(OBRA)} and q.nome = 'CAPINA QUIMICA 01'
            and (e.iniciada_em at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date - 4`
      )
      await linha.click()
      await dialogo.waitFor()
      const depois = await texto(dialogo)
      check(
        'ajuste: fim antes do início é recusado no campo; o fim novo e a pausa tirada são gravados (7 h 50 min efetivos, sem pausa), com quem ajustou e quando',
        /antes do início/i.test(recusa) &&
          noBanco === `${7 * 3600 + 50 * 60}|0|0|t|t` &&
          /7 h 50 min efetivo/.test(depois) &&
          /Ajustada/.test(depois),
        `${noBanco} · ${depois.slice(0, 200)}`
      )
      // excluir o tempo: pede confirmação
      await dialogo.getByRole('button', { name: 'Excluir o tempo' }).click()
      const confirma = page.getByRole('alertdialog').or(page.getByRole('dialog').last())
      await confirma.getByRole('button', { name: 'Excluir', exact: true }).click()
      await page.waitForTimeout(1200)
      check(
        'excluir o tempo: pede confirmação e a tarefa sai da lista (9 no período); a produção lançada continua',
        (await linhasDasTarefas(page).count()) === 9 &&
          sql(
            `select count(*) from acompanhamento_producao where obra_id = ${lit(OBRA)} and obs = 'demo-visual'`
          ) === '14',
        `${await linhasDasTarefas(page).count()} tarefas`
      )
    } else {
      await page.keyboard.press('Escape')
    }
    check(`nenhum erro de página (${tema})`, erros.length === 0, erros.slice(0, 3).join(' | '))
    await browser.close()
  }

  // ── o cliente: a página é do escritório (adm, engenheiro e apoio), como a Jornada das equipes ──
  {
    sql(
      `insert into obra_permissoes (obra_id, user_id, concedido_por) values (${lit(OBRA)}, ${lit(CLIENTE)}, ${lit(CLIENTE)})
       on conflict (obra_id, user_id) do nothing`
    )
    sql(`update profiles set trocar_senha = false where id = ${lit(CLIENTE)}`)
    const { browser, page, base } = await entrar(`cliente.${STAMP}.${EMP4}@e2e.local`)
    await page.goto(`${base}${ROTA}`)
    await page.waitForTimeout(2500)
    const corpo = await texto(page.locator('main'))
    const menu = await page.getByRole('link', { name: 'Tempo de execução', exact: true }).count()
    const linhas = await linhasDasTarefas(page).count()
    check(
      'o cliente da obra não tem a página: fora do menu, a rota diz "Sem permissão" e nenhuma tarefa aparece',
      menu === 0 && linhas === 0 && /Sem permiss/i.test(corpo),
      `menu ${menu} · ${linhas} tarefas · ${corpo.slice(0, 160)}`
    )
    await browser.close()
  }
  check(
    'axe: nenhum achado na página e no diálogo, nos dois temas',
    achadosAxe.length === 0,
    achadosAxe.slice(0, 6).join(' | ')
  )
} catch (e) {
  falhas++
  console.log('✗ exceção no roteiro:', String(e?.message ?? e).split('\n')[0])
} finally {
  // a conta de cliente volta ao que era, com ou sem TEMPOS_MANTER
  if (clienteTrocavaSenha) sql(`update profiles set trocar_senha = true where id = ${lit(CLIENTE)}`)
  if (!clienteTinhaAObra)
    sql(`delete from obra_permissoes where obra_id = ${lit(OBRA)} and user_id = ${lit(CLIENTE)}`)
  if (process.env.TEMPOS_MANTER) {
    capacidade('conserva', true)
    capacidade('execucao_tarefas', true)
    console.log('TEMPOS_MANTER: os dados de demonstração ficaram no banco local')
  } else {
    apagar()
    console.log('limpeza: tarefas e produção de demonstração apagadas; capacidades como estavam')
  }
}
console.log(`capturas em ${S}`)
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
