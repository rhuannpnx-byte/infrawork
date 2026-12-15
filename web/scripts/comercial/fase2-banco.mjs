// Fase 2 das demandas comerciais (migração 0117) no banco: código do órgão com a planilha travada, operador do
// equipamento, memória do salário, cópia e troca do código da composição e a biblioteca de equipes da empresa
// (quem lê, quem grava, quem cria, e que ela não vira obra nem aparece no app de campo).
//
// O e2e-local.mjs chama provarFase2 na seção 11, com os usuários que ele cria. Sozinho, usa as contas que uma
// execução anterior do e2e-local deixou no banco local (senha fixa do roteiro):
//   VITE_SUPABASE_URL=http://127.0.0.1:55321 VITE_SUPABASE_ANON_KEY=… FASE2_STAMP=<stamp> \
//   FASE2_EMP_A=<4 primeiros do id da empresa> FASE2_EMP_B=<4 da outra empresa> node scripts/comercial/fase2-banco.mjs
// Grava só nas obras de teste (códigos 9x.yyy sorteados) e na biblioteca da empresa de teste.
import { pathToFileURL } from 'node:url'

const sorteio = () => String(100 + Math.floor(Math.random() * 900))

/**
 * @param {object} ctx
 * @param {Record<'admA'|'eng'|'cli'|'admB', import('@supabase/supabase-js').SupabaseClient>} ctx.c
 * @param {string} ctx.empresaA
 * @param {{ livre: string, outra: string, travada: string }} ctx.obras  livre e outra editáveis; travada com plano vigente
 * @param {(nome: string, cond: boolean, info?: string) => void} ctx.check
 */
export async function provarFase2({ c, empresaA, obras, check }) {
  const { admA, eng, cli, admB } = c
  const um = async (q) => {
    const { data, error } = await q
    if (error) throw new Error(error.message)
    return data
  }

  // ── código do órgão: muda com a planilha travada; o resto continua travado ──
  const [rec] = await um(
    admA.from('item_orcamentario').select('id, descricao').eq('obra_id', obras.travada).eq('tipo', 'receita').limit(1)
  )
  const codOk = await admA.from('item_orcamentario').update({ codigo_referencia: '4011276' }).eq('id', rec.id).select('codigo_referencia')
  check('código do órgão grava com a planilha travada', !codOk.error && codOk.data?.[0]?.codigo_referencia === '4011276', codOk.error?.message)
  const descTrav = await admA.from('item_orcamentario').update({ descricao: `${rec.descricao} x` }).eq('id', rec.id).select('id')
  check('com a planilha travada, a descrição continua travada', !!descTrav.error, descTrav.error?.message?.slice(0, 80))
  const codLongo = await admA.from('item_orcamentario').update({ codigo_referencia: 'x'.repeat(41) }).eq('id', rec.id).select('id')
  check('código do órgão acima de 40 caracteres é recusado', !!codLongo.error)
  await admA.from('item_orcamentario').update({ codigo_referencia: null }).eq('id', rec.id)

  // ── operador do equipamento ──
  const s = sorteio()
  const [mo] = await um(
    admA.from('recurso').insert({ obra_id: obras.livre, grupo: 'MO', codigo: `OP${s}`, nome: `Operador ${s}`, unidade: 'h' }).select('id')
  )
  const [eqp] = await um(
    admA.from('recurso').insert({ obra_id: obras.livre, grupo: 'MVE', codigo: `EQ${s}`, nome: `Escavadeira ${s}`, unidade: 'h' }).select('id')
  )
  const liga = await admA.from('recurso').update({ operador_recurso_id: mo.id, operador_quantidade: 2 }).eq('id', eqp.id).select('operador_recurso_id')
  check('equipamento recebe o operador da mão de obra', !liga.error && liga.data?.[0]?.operador_recurso_id === mo.id, liga.error?.message)
  const moComOp = await admA.from('recurso').update({ operador_recurso_id: mo.id }).eq('id', mo.id).select('id')
  check('mão de obra não tem operador', !!moComOp.error, moComOp.error?.message?.slice(0, 70))
  const opEquip = await admA.from('recurso').update({ operador_recurso_id: eqp.id }).eq('id', eqp.id).select('id')
  check('operador que não é mão de obra é recusado', !!opEquip.error, opEquip.error?.message?.slice(0, 70))
  const [moOutra] = await um(
    admA.from('recurso').insert({ obra_id: obras.outra, grupo: 'MO', nome: `Motorista ${s}`, unidade: 'h' }).select('id')
  )
  const opOutraObra = await admA.from('recurso').update({ operador_recurso_id: moOutra.id }).eq('id', eqp.id).select('id')
  check('operador de outra obra é recusado', !!opOutraObra.error, opOutraObra.error?.message?.slice(0, 70))
  const imp = await admA.rpc('importar_recursos', {
    _obra_id: obras.livre,
    _linhas: [
      { row: 2, grupo: 'MVE', codigo: `CB${s}`, nome: `Caminhão ${s}`, unidade: 'h', operador_codigo: `MT${s}` },
      { row: 3, grupo: 'MO', codigo: `MT${s}`, nome: `Motorista ${s}`, unidade: 'h' },
      { row: 4, grupo: 'MVE', codigo: `RL${s}`, nome: `Rolo ${s}`, unidade: 'h', operador_codigo: 'NAOEXISTE' }
    ],
    _opcoes: {}
  })
  const [cb] = await um(admA.from('recurso').select('operador_recurso_id, operador:operador_recurso_id(codigo)').eq('obra_id', obras.livre).eq('codigo', `CB${s}`))
  check(
    'importação de recursos liga o operador listado mais abaixo e aponta o código que não existe',
    !imp.error && cb?.operador?.codigo === `MT${s}` && (imp.data?.erros ?? []).some((e) => e.row === 4),
    imp.error?.message ?? JSON.stringify(imp.data?.erros)
  )

  // ── memória do salário ──
  const memoria = { tipo: 'salario', salario: 2800, horas_normais: 220, he50: 20, he100: 8, encargos_perc: 85 }
  const preco = await admA.from('recurso_preco').insert({ recurso_id: mo.id, custo_unitario: 25.2544, vigencia_inicio: '2026-12-01', memoria }).select('memoria')
  check('preço guarda a memória do salário', !preco.error && preco.data?.[0]?.memoria?.salario === 2800, preco.error?.message)
  const memRuim = await admA.from('recurso_preco').insert({ recurso_id: mo.id, custo_unitario: 1, vigencia_inicio: '2026-12-01', memoria: [1] }).select('id')
  check('memória que não é objeto é recusada', !!memRuim.error)

  // ── cópia de composição ──
  const comps = await um(
    admA.from('servico').select('id, codigo, nome, cpu!inner(id, is_vigente)').eq('obra_id', obras.livre).not('unidade', 'is', null).eq('cpu.is_vigente', true)
  )
  const origem = comps[0]
  const itensOrigem = await um(admA.from('cpu_item').select('id').eq('cpu_id', origem.cpu[0].id))
  const codMesma = `9${s.slice(0, 1)}.${s}`
  const cMesma = await admA.rpc('composicao_copiar', { _servico_id: origem.id, _obra_destino: obras.livre, _codigo: codMesma, _nome: `Cópia ${s}` })
  const itensCopia = cMesma.data ? await um(admA.from('cpu_item').select('id, recurso_id').eq('cpu_id', cMesma.data.cpu_id)) : []
  check(
    'duplicar na mesma obra cria outra composição com os mesmos itens',
    !cMesma.error && itensCopia.length === itensOrigem.length && cMesma.data.recursos_criados === 0,
    cMesma.error?.message ?? `${itensCopia.length}/${itensOrigem.length}`
  )
  const repetido = await admA.rpc('composicao_copiar', { _servico_id: origem.id, _obra_destino: obras.livre, _codigo: codMesma })
  check('duplicar com um código que já existe é recusado', !!repetido.error && /Já existe o código/.test(repetido.error.message), repetido.error?.message)
  const cOutra = await admA.rpc('composicao_copiar', { _servico_id: cMesma.data.servico_id, _obra_destino: obras.outra, _codigo: codMesma })
  const recOutra = cOutra.data ? await um(admA.from('cpu_item').select('recurso:recurso_id(obra_id)').eq('cpu_id', cOutra.data.cpu_id)) : []
  check(
    'copiar para outra obra usa só recursos da obra de destino',
    !cOutra.error && recOutra.length === itensOrigem.length && recOutra.every((r) => r.recurso?.obra_id === obras.outra),
    cOutra.error?.message
  )

  // ── trocar o código ──
  const novoCod = `8${s.slice(0, 1)}.${s}`
  const troca = await admA.rpc('composicao_trocar_codigo', { _servico_id: cMesma.data.servico_id, _codigo: novoCod })
  const [depois] = await um(admA.from('servico').select('codigo, parent:parent_id(codigo)').eq('id', cMesma.data.servico_id))
  const grupoVelho = await um(admA.from('servico').select('id').eq('obra_id', obras.livre).eq('codigo', codMesma.split('.')[0]))
  check(
    'trocar o código mantém a composição, refaz o grupo e apaga o grupo automático vazio',
    !troca.error && depois.codigo === novoCod && depois.parent?.codigo === novoCod.split('.')[0] && grupoVelho.length === 0,
    troca.error?.message ?? JSON.stringify({ depois, grupoVelho })
  )
  const codRuim = await admA.rpc('composicao_trocar_codigo', { _servico_id: cMesma.data.servico_id, _codigo: 'ABC' })
  check('código fora do padrão é recusado', !!codRuim.error)
  const engTroca = await eng.rpc('composicao_trocar_codigo', { _servico_id: cMesma.data.servico_id, _codigo: `7${s.slice(0, 1)}.${s}` })
  check('quem não edita o orçamento da obra não troca o código', !!engTroca.error)

  // ── biblioteca de equipes ──
  const engCria = await eng.rpc('biblioteca_da_empresa', { _empresa_id: empresaA, _criar: true })
  const bibEng0 = await eng.rpc('biblioteca_da_empresa', { _empresa_id: empresaA })
  check(
    'engenheiro não cria a biblioteca',
    !!engCria.error || (bibEng0.data && engCria.data === bibEng0.data),
    engCria.error?.message
  )
  const bib = await admA.rpc('biblioteca_da_empresa', { _empresa_id: empresaA, _criar: true })
  const bib2 = await admA.rpc('biblioteca_da_empresa', { _empresa_id: empresaA, _criar: true })
  check('administrador cria a biblioteca, uma só por empresa', !bib.error && !!bib.data && bib2.data === bib.data, bib.error?.message)
  const bibId = bib.data
  const bibB = await admB.rpc('biblioteca_da_empresa', { _empresa_id: empresaA })
  check('outra empresa não acessa a biblioteca', !!bibB.error)
  const bibCli = await cli.rpc('biblioteca_da_empresa', { _empresa_id: empresaA })
  check('cliente não acessa a biblioteca', !!bibCli.error)

  const envia = await admA.rpc('composicao_copiar', { _servico_id: origem.id, _obra_destino: bibId, _codigo: `6${s.slice(0, 1)}.${s}` })
  check('administrador envia uma composição para a biblioteca', !envia.error, envia.error?.message)
  const engVe = await eng.from('servico').select('id').eq('obra_id', bibId).eq('id', envia.data?.servico_id)
  const engVeCpu = await eng.from('cpu_item').select('id').eq('cpu_id', envia.data?.cpu_id)
  const cliVe = await cli.from('servico').select('id').eq('obra_id', bibId)
  const bVe = await admB.from('servico').select('id').eq('obra_id', bibId)
  check(
    'engenheiro lê as equipes da biblioteca; cliente e outra empresa não',
    (engVe.data ?? []).length === 1 && (engVeCpu.data ?? []).length === itensOrigem.length &&
      (cliVe.data ?? []).length === 0 && (bVe.data ?? []).length === 0,
    `eng=${engVe.data?.length}/${engVeCpu.data?.length} cli=${cliVe.data?.length} B=${bVe.data?.length}`
  )
  const engGrava = await eng.from('recurso').insert({ obra_id: bibId, grupo: 'MO', nome: `Servente ${s}`, unidade: 'h' }).select('id')
  check('engenheiro não grava na biblioteca', !!engGrava.error || (engGrava.data ?? []).length === 0, engGrava.error?.message?.slice(0, 60))
  const engEnvia = await eng.rpc('composicao_copiar', { _servico_id: envia.data?.servico_id, _obra_destino: bibId, _codigo: `5${s.slice(0, 1)}.${s}` })
  check('engenheiro não envia para a biblioteca', !!engEnvia.error && /Sem permissão/.test(engEnvia.error.message), engEnvia.error?.message)
  const engTraz = await eng.rpc('composicao_copiar', { _servico_id: envia.data?.servico_id, _obra_destino: obras.travada })
  check(
    'engenheiro lê a biblioteca para trazer (na obra travada, quem barra é a trava)',
    !!engTraz.error && /travado/i.test(engTraz.error.message),
    engTraz.error?.message
  )
  const traz = await admA.rpc('composicao_copiar', { _servico_id: envia.data?.servico_id, _obra_destino: obras.outra, _codigo: `4${s.slice(0, 1)}.${s}` })
  check('trazer da biblioteca para a obra', !traz.error, traz.error?.message)

  const campo = await admA.rpc('campo_obras')
  check('a biblioteca não aparece no app de campo', !campo.error && !(campo.data ?? []).some((o) => o.id === bibId), campo.error?.message)
  const vira = await admA.from('obras').update({ modalidade: 'obra' }).eq('id', bibId).select('id')
  check('a biblioteca não vira obra', !!vira.error, vira.error?.message?.slice(0, 70))
  const viraRpc = await admA.rpc('obra_definir_modalidade', { _obra_id: bibId, _modalidade: 'obra' })
  check('nem pela função de modalidade', !!viraRpc.error)
  const forja = await admA.from('obras').insert({ empresa_id: empresaA, nome: 'Falsa', codigo: `BIB-${s}`, modalidade: 'biblioteca' }).select('id')
  check('ninguém cria biblioteca por fora da função', !!forja.error, forja.error?.message?.slice(0, 70))
  return bibId
}

// ── execução sozinha, com as contas de uma execução anterior do e2e-local ──
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { createClient } = await import('@supabase/supabase-js')
  const URL = process.env.VITE_SUPABASE_URL ?? ''
  const ANON = process.env.VITE_SUPABASE_ANON_KEY ?? ''
  const STAMP = process.env.FASE2_STAMP
  const A = process.env.FASE2_EMP_A
  const B = process.env.FASE2_EMP_B
  if (!/127\.0\.0\.1|localhost/.test(URL)) throw new Error('só contra o stack local')
  if (!ANON || !STAMP || !A || !B) throw new Error('VITE_SUPABASE_ANON_KEY, FASE2_STAMP, FASE2_EMP_A e FASE2_EMP_B são obrigatórios')
  const SENHA = process.env.E2E_PASSWORD_FIXTURE ?? 'Senha-e2e-2026'
  const entrar = async (email) => {
    const cl = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
    const { error } = await cl.auth.signInWithPassword({ email, password: SENHA })
    if (error) throw new Error(`${email}: ${error.message}`)
    return cl
  }
  const c = {
    admA: await entrar(`adm.${STAMP}.${A}@e2e.local`),
    eng: await entrar(`engenheiro.${STAMP}.${A}@e2e.local`),
    cli: await entrar(`cliente.${STAMP}.${A}@e2e.local`),
    admB: await entrar(`adm.${STAMP}.${B}@e2e.local`)
  }
  const { data: obras, error } = await c.admA.from('obras').select('id, codigo, empresa_id').in('codigo', [`TR-${STAMP}`, `CP-${STAMP}`, `E2E-${STAMP}`])
  if (error) throw error
  const de = (pre) => obras.find((o) => o.codigo === `${pre}-${STAMP}`)
  let falhas = 0
  const check = (nome, cond, info = '') => {
    console.log(`${cond ? '✓' : '✗'} ${nome}${info && !cond ? ` — ${info}` : ''}`)
    if (!cond) falhas++
  }
  await provarFase2({
    c,
    empresaA: de('TR').empresa_id,
    obras: { livre: de('CP').id, outra: de('TR').id, travada: de('E2E').id },
    check
  })
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTUDO OK')
  process.exit(falhas ? 1 : 0)
}
