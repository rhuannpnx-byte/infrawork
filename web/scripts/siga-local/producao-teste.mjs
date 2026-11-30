// Gravação da produção no SIGA, no stack local (cópia local do SIGA + login falso na 5599): o encarregado, a
// prioridade e o material da linha saem do cadastro do SIGA, como o SIGA web grava, e quem lança é conferido pelo
// perfil dele lá. Em simulação (a fila guarda a linha que iria) e com a gravação ligada (a linha em
// pnj_controle_producao), na inclusão, na alteração e no lançamento que nasceu no SIGA.
// Pede a obra com o de-para feito (serviços, equipes e encarregados). O roteiro cria um engenheiro na empresa da
// obra, ligado ao usuário 4 do SIGA de teste (que recebe o perfil de administrador enquanto o roteiro roda), e no
// fim apaga o que criou, aqui e na cópia do SIGA, e repõe o cadastro.
//   node scripts/siga-local/producao-teste.mjs <obra do InfraWork ligada ao projeto 174>
import { execFileSync } from 'node:child_process'

const URL = 'http://127.0.0.1:56421'
const ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
const OBRA = process.argv[2]
if (!OBRA)
  throw new Error(
    'uso: node scripts/siga-local/producao-teste.mjs <obra do InfraWork ligada ao projeto 174>'
  )
const PROJETO = 174
const MARCA = 'roteiro producao-teste'
const ENGENHEIRO_NO_SIGA = 4 // "Engenheiro Residente", sem vínculo de empresa no cadastro de teste
const SENHA = 'Senha-roteiro-2026'

let falhas = 0
const check = (nome, cond, info = '') => {
  console.log(`${cond ? '✓' : '✗'} ${nome}${info ? ` — ${info}` : ''}`)
  if (!cond) falhas++
}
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
const linhas = (texto, separador) => (texto ? texto.split('\n').map((l) => l.split(separador)) : [])
const chamar = async (token, caminho, corpo) => {
  const r = await fetch(`${URL}${caminho}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${token}` },
    body: JSON.stringify(corpo)
  })
  return { status: r.status, j: await r.json().catch(() => ({})) }
}
const comSenha = async (email, password) =>
  (await chamar(ANON, '/auth/v1/token?grant_type=password', { email, password })).j.access_token ??
  null
const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
const curto = (v, n = 260) => (JSON.stringify(v) ?? '').slice(0, n)

let god = null
let eng = null // o engenheiro criado pelo roteiro: { id, token }
let apt = null // o apontador01, que entra pelo SIGA
let modoOriginal = null
const criados = [] // lançamentos do InfraWork
const noSigaCriadas = [] // linhas inseridas direto no SIGA de teste
let reporPrioridade = null
let reporEquipe = null

const perfilDoEngenheiro = (tp) =>
  mysql(
    `delete from sys_empresa_tem_usuario where empresa_tem_usuario_usuario_id = ${ENGENHEIRO_NO_SIGA};
     ${tp ? `insert into sys_empresa_tem_usuario values (1, ${ENGENHEIRO_NO_SIGA}, '${tp}')` : 'select 1'}`
  )
const modo = (m) => chamar(god, '/rest/v1/rpc/siga_gravacao_definir', { _obra_id: OBRA, _modo: m })
/** Lança ou altera pelo web (producao_salvar), como o engenheiro. */
const salvar = async (registro) => {
  const r = await chamar(eng.token, '/rest/v1/rpc/producao_salvar', { _registros: [registro] })
  const id = r.j?.ids?.[0] ?? null
  if (id && !criados.includes(id)) criados.push(id)
  return { status: r.status, id, erro: r.j?.message ?? null }
}
/** Lança pelo app de campo (campo_sync_producao), como o apontador. */
const doCampo = async (registro) => {
  const app_uuid = crypto.randomUUID()
  const r = await chamar(apt, '/rest/v1/rpc/campo_sync_producao', {
    _registros: [{ ...registro, app_uuid }]
  })
  const id = sql(`select id from acompanhamento_producao where app_uuid = '${app_uuid}'`) || null
  if (id) criados.push(id)
  return { status: r.status, id, erro: r.j?.rejeitados?.[0]?.motivo ?? r.j?.message ?? null }
}
const enviar = () => chamar(eng.token, '/functions/v1/siga', { acao: 'enviar', obra_id: OBRA })
/** O último envio do lançamento, depois de processado (o aviso da fila pode ter enviado antes da chamada). */
const envio = async (registro, operacao = 'gravar') => {
  if (!registro) return { estado: 'sem lançamento', erro: '', enviado: null }
  for (let i = 0; i < 30; i++) {
    await enviar()
    const [id, estado] = sql(
      `select id, estado from integracao_saida where registro_id = '${registro}' and operacao = '${operacao}' order by id desc limit 1`
    ).split('|')
    if (id && estado !== 'pendente') {
      const enviado = sql(
        `select coalesce(enviado::text, 'null') from integracao_saida where id = ${id}`
      )
      const erro = sql(`select coalesce(erro, '') from integracao_saida where id = ${id}`)
      return { estado, erro, enviado: JSON.parse(enviado) }
    }
    await new Promise((ok) => setTimeout(ok, 500))
  }
  return { estado: 'pendente', erro: '', enviado: null }
}
const COLUNAS =
  "controle_producao_servico_executado_id, ifnull(controle_producao_equipe_id, 'sem'), ifnull(controle_producao_encarregado_id, 'sem'), ifnull(controle_producao_encarregado_nome, 'sem'), controle_producao_servico_executado_prioridade, ifnull(controle_producao_material_id, 'sem'), ifnull(controle_producao_material_nome, 'sem'), ifnull(controle_producao_material_qtd, 'nulo'), controle_producao_cadastrador_nome, ifnull(controle_producao_alterador_nome, 'sem'), controle_producao_deletado"
const linhaNoSiga = (onde) => {
  const [
    servico,
    equipe,
    encarregado,
    encarregadoNome,
    prioridade,
    material,
    materialNome,
    materialQtd,
    cadastrador,
    alterador,
    deletado
  ] = mysql(`select ${COLUNAS} from pnj_controle_producao where ${onde}`).split('\t')
  return {
    servico,
    equipe,
    encarregado,
    encarregadoNome,
    prioridade,
    material,
    materialNome,
    materialQtd,
    cadastrador,
    alterador,
    deletado
  }
}

async function roteiro() {
  // ── preparo ──
  sql('delete from integracao_login_tentativa')
  god = await comSenha('god@infrawork.local', 'InfraWork-local-2026')
  apt = (
    await chamar(ANON, '/functions/v1/siga-login', { usuario: 'apontador01', senha: 'senha-certa' })
  ).j.access_token
  const empresa = sql(`select empresa_id from obras where id = '${OBRA}'`)
  modoOriginal = sql(`select gravacao from integracao_obra where obra_id = '${OBRA}'`)
  // o engenheiro do roteiro, com a obra liberada e ligado ao usuário 4 do SIGA, que passa a ser administrador lá
  mysql(
    `insert ignore into sys_usuario (usuario_id, usuario_login, usuario_nome) values (${ENGENHEIRO_NO_SIGA}, 'engenheiro', 'Engenheiro Residente')`
  )
  perfilDoEngenheiro('AS')
  const email = `producao.roteiro.${Date.now().toString(36)}@teste.local`
  const novo = await chamar(god, '/functions/v1/create-usuario', {
    email,
    nome: 'Engenheiro do roteiro',
    role: 'engenheiro',
    empresa_id: empresa,
    password: SENHA
  })
  if (novo.j?.id) {
    eng = { id: novo.j.id, token: null }
    await chamar(god, '/functions/v1/grant-obra-permissao', { obra_id: OBRA, user_id: eng.id })
    eng.token = await comSenha(email, SENHA)
  }
  const liga = eng
    ? await chamar(god, '/functions/v1/siga', {
        acao: 'vincular_usuario',
        empresa_id: empresa,
        user_id: eng.id,
        externo_id: ENGENHEIRO_NO_SIGA
      })
    : { status: 0, j: novo.j }
  const projetosDoVinculo = eng
    ? sql(
        `select coalesce(projetos::text, 'todos') from integracao_usuario where user_id = '${eng.id}'`
      )
    : ''
  check(
    'preparo: god e apontador com sessão, e um engenheiro ligado a um administrador do SIGA (todos os projetos)',
    !!god && !!apt && !!eng?.token && liga.status === 200 && projetosDoVinculo === 'todos',
    `${novo.status} ${curto(novo.j, 120)} / ${liga.status} ${curto(liga.j, 120)} / projetos=${projetosDoVinculo}`
  )
  if (!god || !apt || !eng?.token || liga.status !== 200) return

  // o cadastro do SIGA de teste: o material de cada serviço e o encarregado de cada equipe no projeto
  const servicoSiga = new Map(
    linhas(
      mysql(
        "select s.servico_executado_id, ifnull(s.servico_executado_material_id, 0), ifnull(m.material_nome, ''), ifnull(m.material_unidade_id, 0), ifnull(u.unidade_nome, '') from cdt_servico_executado s left join cdt_material m on m.material_id = s.servico_executado_material_id left join cdt_unidade u on u.unidade_id = m.material_unidade_id"
      ),
      '\t'
    ).map(([id, material, nome, unidade, unidadeNome]) => [
      id,
      { material: Number(material), nome, unidade: Number(unidade), unidadeNome }
    ])
  )
  const encarregadoDaEquipe = new Map(
    linhas(
      mysql(
        `select cpte.projeto_tem_equipe_equipe_id, ce.encarregado_id, ce.encarregado_nome from cdt_projeto_tem_equipe cpte join cdt_encarregado ce on ce.encarregado_id = cpte.projeto_tem_equipe_encarregado_id where cpte.projeto_tem_equipe_projeto_id = ${PROJETO}`
      ),
      '\t'
    ).map(([equipe, id, nome]) => [equipe, { id, nome }])
  )
  // o de-para da obra: um serviço cujo cadastro do SIGA tem material e outro sem; duas equipes com encarregados
  // diferentes no SIGA; e um encarregado que não é o de nenhuma das duas
  const dePara = (tipo) =>
    linhas(
      sql(
        `select d.interno_id, d.externo_id from integracao_de_para d
          where d.obra_id = '${OBRA}' and d.tipo = '${tipo}' and d.interno_id is not null and not d.ignorado
            and (select count(*) from integracao_de_para o where o.obra_id = d.obra_id and o.tipo = d.tipo and o.interno_id = d.interno_id) = 1
          order by d.externo_id`
      ),
      '|'
    ).map(([interno, externo]) => ({ interno, externo }))
  const servicos = dePara('servico').filter((s) => servicoSiga.has(s.externo))
  const comMaterial = servicos.find((s) => servicoSiga.get(s.externo).material > 0)
  const semMaterial = servicos.find((s) => servicoSiga.get(s.externo).material === 0)
  const equipes = dePara('equipe').filter((e) => encarregadoDaEquipe.has(e.externo))
  const equipeA = equipes[0]
  const equipeB = equipes.find(
    (e) => encarregadoDaEquipe.get(e.externo).id !== encarregadoDaEquipe.get(equipeA?.externo)?.id
  )
  const outroEncarregado = dePara('encarregado').find(
    (e) => ![equipeA, equipeB].some((q) => encarregadoDaEquipe.get(q?.externo)?.id === e.externo)
  )
  check(
    'preparo: a obra tem de-para de um serviço com material e outro sem, de duas equipes com encarregados diferentes no SIGA e de um terceiro encarregado',
    !!comMaterial && !!semMaterial && !!equipeA && !!equipeB && !!outroEncarregado,
    curto({
      comMaterial: comMaterial?.externo,
      semMaterial: semMaterial?.externo,
      equipeA: equipeA?.externo,
      equipeB: equipeB?.externo,
      outroEncarregado: outroEncarregado?.externo
    })
  )
  if (!comMaterial || !semMaterial || !equipeA || !equipeB || !outroEncarregado) return
  const doServico = servicoSiga.get(comMaterial.externo)
  const daEquipeA = encarregadoDaEquipe.get(equipeA.externo)
  const daEquipeB = encarregadoDaEquipe.get(equipeB.externo)

  // a prioridade do serviço com material passa a 'S' no projeto (o roteiro repõe no fim)
  const doPar = (servico) =>
    `projeto_tem_servico_executado_projeto_id = ${PROJETO} and projeto_tem_servico_executado_servico_executado_id = ${servico}`
  const prioridadeNoCadastro = (servico) =>
    mysql(
      `select projeto_tem_servico_executado_prioridade from cdt_projeto_tem_servico_executado where ${doPar(servico)} limit 1`
    )
  const anterior = prioridadeNoCadastro(comMaterial.externo)
  if (anterior) {
    mysql(
      `update cdt_projeto_tem_servico_executado set projeto_tem_servico_executado_prioridade = 'S' where ${doPar(comMaterial.externo)}`
    )
    reporPrioridade = `update cdt_projeto_tem_servico_executado set projeto_tem_servico_executado_prioridade = '${anterior}' where ${doPar(comMaterial.externo)}`
  } else {
    mysql(
      `insert into cdt_projeto_tem_servico_executado values (${PROJETO}, ${comMaterial.externo}, 'S')`
    )
    reporPrioridade = `delete from cdt_projeto_tem_servico_executado where ${doPar(comMaterial.externo)}`
  }
  const prioridadeDoSem = prioridadeNoCadastro(semMaterial.externo) || 'N'

  const lancamento = (extra = {}) => ({
    obra_id: OBRA,
    data: hoje,
    item_orcamentario_id: comMaterial.interno,
    equipe_id: equipeA.interno,
    encarregado_id: outroEncarregado.interno,
    quantidade: 10,
    obs: MARCA,
    ...extra
  })
  const noProjeto = () =>
    Number(
      mysql(
        `select count(*) from pnj_controle_producao where controle_producao_projeto_id = ${PROJETO}`
      )
    )
  const antes = noProjeto()

  // ── simulação: a fila guarda a linha que iria ──
  check('o god põe a produção da obra em simulação', (await modo('simulacao')).status < 300)
  const s1 = await salvar(lancamento())
  const e1 = await envio(s1.id)
  check(
    'encarregado: vai o da equipe no projeto (cadastro do SIGA), não o escolhido no lançamento',
    e1.estado === 'simulado' &&
      String(e1.enviado?.equipe_id) === equipeA.externo &&
      String(e1.enviado?.encarregado_id) === daEquipeA.id &&
      e1.enviado?.encarregado_nome === daEquipeA.nome.slice(0, 50) &&
      String(e1.enviado?.encarregado_id) !== outroEncarregado.externo,
    `${s1.erro ?? ''} ${e1.estado} ${e1.erro} equipe ${e1.enviado?.equipe_id} encarregado ${e1.enviado?.encarregado_id} (da equipe: ${daEquipeA.id}; escolhido: ${outroEncarregado.externo})`
  )
  check(
    'prioridade: a do serviço no projeto',
    e1.enviado?.servico_executado_prioridade === 'S' &&
      String(e1.enviado?.servico_executado_id) === comMaterial.externo,
    `${e1.enviado?.servico_executado_id} ${e1.enviado?.servico_executado_prioridade}`
  )
  check(
    'material: serviço com material e lançamento sem quantidade levam o material do serviço (código, nome e unidade), com 0,00',
    e1.enviado?.material_id === doServico.material &&
      e1.enviado?.material_nome === doServico.nome &&
      e1.enviado?.material_qtd === 0 &&
      (e1.enviado?.material_unidade_id ?? 0) === doServico.unidade &&
      (e1.enviado?.material_unidade_nome ?? '') === doServico.unidadeNome,
    curto({
      id: e1.enviado?.material_id,
      qtd: e1.enviado?.material_qtd,
      unidade: e1.enviado?.material_unidade_id
    })
  )
  const s2 = await salvar(
    lancamento({
      item_orcamentario_id: semMaterial.interno,
      encarregado_id: null,
      materiais: [{ nome: 'Material só do InfraWork', quantidade: 3, unidade: 'm3' }]
    })
  )
  const e2 = await envio(s2.id)
  check(
    'serviço sem material no SIGA: nenhum material vai, nem o nome do lançamento (material sem código não é gravado); a prioridade é a do cadastro',
    e2.estado === 'simulado' &&
      e2.enviado?.material_id === null &&
      e2.enviado?.material_nome === null &&
      e2.enviado?.material_qtd === 0 &&
      e2.enviado?.material_unidade_id === null &&
      e2.enviado?.servico_executado_prioridade === prioridadeDoSem,
    `${s2.erro ?? ''} ${e2.estado} ${e2.erro} ${curto({ id: e2.enviado?.material_id, nome: e2.enviado?.material_nome, qtd: e2.enviado?.material_qtd, prioridade: e2.enviado?.servico_executado_prioridade })}`
  )
  // equipe sem encarregado no SIGA (o vínculo da equipe com o projeto não existe): vai o do lançamento
  reporEquipe = `update cdt_projeto_tem_equipe set projeto_tem_equipe_projeto_id = ${PROJETO} where projeto_tem_equipe_projeto_id = -${PROJETO} and projeto_tem_equipe_equipe_id = ${equipeA.externo}`
  mysql(
    `update cdt_projeto_tem_equipe set projeto_tem_equipe_projeto_id = -${PROJETO} where projeto_tem_equipe_projeto_id = ${PROJETO} and projeto_tem_equipe_equipe_id = ${equipeA.externo}`
  )
  const s3 = await salvar(lancamento({ quantidade: 11 }))
  const e3 = await envio(s3.id)
  mysql(reporEquipe)
  reporEquipe = null
  check(
    'equipe sem vínculo com o projeto no SIGA: vai o encarregado do lançamento, pelo de-para',
    e3.estado === 'simulado' && String(e3.enviado?.encarregado_id) === outroEncarregado.externo,
    `${s3.erro ?? ''} ${e3.estado} ${e3.erro} encarregado ${e3.enviado?.encarregado_id} (escolhido: ${outroEncarregado.externo})`
  )
  check('simulação: nada foi gravado no SIGA', noProjeto() === antes, `${antes} → ${noProjeto()}`)

  // ── ligada: a linha em pnj_controle_producao ──
  check('o god liga a gravação da produção', (await modo('ligada')).status < 300)
  const l1 = await salvar(
    lancamento({
      quantidade: 12,
      materiais: [{ nome: 'Qualquer nome daqui', quantidade: 2.5, unidade: 'ton' }]
    })
  )
  const g1 = await envio(l1.id)
  const n1 = linhaNoSiga(`controle_producao_app_uuid = '${l1.id}'`)
  check(
    'inclusão gravada: o encarregado da equipe, a prioridade do serviço e o material do serviço com a quantidade lançada; quem cadastrou é o usuário do SIGA de quem lançou',
    g1.estado === 'enviado' &&
      n1.equipe === equipeA.externo &&
      n1.encarregado === daEquipeA.id &&
      n1.encarregadoNome === daEquipeA.nome.slice(0, 50) &&
      n1.prioridade === 'S' &&
      n1.material === String(doServico.material) &&
      n1.materialNome === doServico.nome &&
      n1.materialQtd === '2.50' &&
      n1.cadastrador === 'Engenheiro Residente' &&
      n1.deletado === 'N',
    `${l1.erro ?? ''} ${g1.estado} ${g1.erro} ${curto({ ...n1, encarregadoNome: undefined }, 300)}`
  )
  // alteração: a equipe muda e o encarregado acompanha; o material sai do lançamento e fica o do serviço, com 0,00
  const l1b = await salvar(
    lancamento({ id: l1.id, quantidade: 12, equipe_id: equipeB.interno, materiais: [] })
  )
  const g1b = await envio(l1b.id)
  const n1b = linhaNoSiga(`controle_producao_app_uuid = '${l1.id}'`)
  check(
    'alteração: trocada a equipe, vai o encarregado da equipe nova; sem quantidade de material, o material do serviço fica com 0,00',
    g1b.estado === 'enviado' &&
      n1b.equipe === equipeB.externo &&
      n1b.encarregado === daEquipeB.id &&
      n1b.encarregadoNome === daEquipeB.nome.slice(0, 50) &&
      n1b.material === String(doServico.material) &&
      n1b.materialQtd === '0.00' &&
      n1b.prioridade === 'S' &&
      n1b.alterador === 'Engenheiro Residente',
    `${l1b.erro ?? ''} ${g1b.estado} ${g1b.erro} ${curto({ ...n1b, encarregadoNome: undefined }, 300)}`
  )

  // ── quem lança: o perfil é conferido de novo no SIGA antes de gravar ──
  // o apontador é apoio de um chefe com o projeto, e não tem permissão nenhuma da tela de produção do SIGA web
  const c1 = await doCampo(lancamento({ quantidade: 13 }))
  mysql('delete from sys_usuario_tem_usuario where usuario_tem_usuario_usuario_id = 1')
  const gc1 = await envio(c1.id)
  mysql(
    'insert into sys_usuario_tem_usuario (usuario_tem_usuario_usuario_id, usuario_tem_usuario_chefe_equipe_id) values (1, 2)'
  )
  const semLinha = mysql(
    `select count(*) from pnj_controle_producao where controle_producao_app_uuid = '${c1.id}'`
  )
  const gc1b = await envio(c1.id)
  const nc1 = linhaNoSiga(`controle_producao_app_uuid = '${c1.id}'`)
  check(
    'apontador pelo app: se ficou sem chefe no SIGA, o envio fica com o motivo e nada é gravado; com o chefe de volta, entra, sem pedir a permissão da tela de produção do SIGA web',
    gc1.estado === 'erro' &&
      /não pode lançar no SIGA.*sem chefe/.test(gc1.erro) &&
      semLinha === '0' &&
      gc1b.estado === 'enviado' &&
      nc1.cadastrador === 'Apontador01-6.508' &&
      nc1.encarregado === daEquipeA.id,
    `${c1.erro ?? ''} ${gc1.estado} ${gc1.erro} / ${semLinha} / ${gc1b.estado} ${gc1b.erro} ${nc1.cadastrador} ${nc1.encarregado}`
  )
  // o engenheiro está ligado a um administrador do SIGA; rebaixado a um perfil que o SIGA não usa, não lança
  const l2 = await salvar(lancamento({ quantidade: 14 }))
  perfilDoEngenheiro('UC')
  const g2 = await envio(l2.id)
  perfilDoEngenheiro('AS')
  const g2b = await envio(l2.id)
  check(
    'usuário do web ligado a um perfil sem acesso no SIGA: o envio fica com o motivo; de volta a administrador, entra',
    g2.estado === 'erro' &&
      /não pode lançar no SIGA.*perfil UC/.test(g2.erro) &&
      g2b.estado === 'enviado',
    `${l2.erro ?? ''} ${g2.estado} ${g2.erro} / ${g2b.estado} ${g2b.erro}`
  )

  // ── lançamento que nasceu no SIGA: só muda o que foi alterado aqui ──
  const nascida = Number(
    mysql(
      `insert into pnj_controle_producao (controle_producao_projeto_id, controle_producao_servico_executado_id, controle_producao_dt, controle_producao_equipe_id, controle_producao_equipe_nome, controle_producao_encarregado_id, controle_producao_encarregado_nome, controle_producao_servico_executado_qtd, controle_producao_servico_executado_prioridade, controle_producao_servico_executado_unidade_id, controle_producao_servico_executado_unidade_nome, controle_producao_chuva, controle_producao_obs, controle_producao_cadastrador_nome)
       select ${PROJETO}, s.servico_executado_id, '${hoje}', ${equipeA.externo}, (select equipe_nome from cdt_equipe where equipe_id = ${equipeA.externo}), ${daEquipeA.id}, 'Nome que estava na linha', 20, 'N', s.servico_executado_unidade_id, u.unidade_nome, 'N', '${MARCA} (nasceu no SIGA)', 'Lançado no SIGA web'
         from cdt_servico_executado s join cdt_unidade u on u.unidade_id = s.servico_executado_unidade_id where s.servico_executado_id = ${comMaterial.externo};
       select last_insert_id()`
    )
  )
  noSigaCriadas.push(nascida)
  await chamar(god, '/functions/v1/siga', { acao: 'sincronizar', obra_id: OBRA })
  const [espelho, qtdAqui] = sql(
    `select id, quantidade from acompanhamento_producao where obra_id = '${OBRA}' and origem = 'siga' and externo_id = ${nascida}`
  ).split('|')
  check(
    'o lançamento feito no SIGA chega ao InfraWork na leitura',
    !!espelho,
    `${espelho} ${qtdAqui}`
  )
  if (!espelho) return
  criados.push(espelho)
  const doSiga = (extra = {}) =>
    lancamento({
      id: espelho,
      quantidade: Number(qtdAqui) * 2,
      encarregado_id: null,
      obs: `${MARCA} (nasceu no SIGA)`,
      ...extra
    })
  // só a quantidade muda: a prioridade, o encarregado e o material da linha ficam como estão no SIGA
  const m1 = await salvar(doSiga())
  const gm1 = await envio(m1.id)
  const nm1 = linhaNoSiga(`controle_producao_id = ${nascida}`)
  check(
    'nasceu no SIGA, só a quantidade mudou: a prioridade, o encarregado e o material que estão lá não são reescritos',
    gm1.estado === 'enviado' &&
      Object.keys(gm1.enviado?.mudou ?? {}).join(',') === 'servico_executado_qtd' &&
      nm1.prioridade === 'N' &&
      nm1.encarregado === daEquipeA.id &&
      nm1.encarregadoNome === 'Nome que estava na linha' &&
      nm1.material === 'sem' &&
      nm1.cadastrador === 'Lançado no SIGA web',
    `${m1.erro ?? ''} ${gm1.estado} ${gm1.erro} mudou: ${Object.keys(gm1.enviado?.mudou ?? {}).join(',')} | ${curto(nm1, 300)}`
  )
  // a equipe muda: o encarregado gravado é o da equipe nova no projeto, mesmo que o lançamento aponte outro
  const m2 = await salvar(
    doSiga({ equipe_id: equipeB.interno, encarregado_id: outroEncarregado.interno })
  )
  const gm2 = await envio(m2.id)
  const nm2 = linhaNoSiga(`controle_producao_id = ${nascida}`)
  check(
    'nasceu no SIGA e a equipe mudou: vão a equipe e o encarregado dela no projeto, e mais nada',
    gm2.estado === 'enviado' &&
      Object.keys(gm2.enviado?.mudou ?? {})
        .sort()
        .join(',') === 'encarregado_id,encarregado_nome,equipe_id,equipe_nome' &&
      nm2.equipe === equipeB.externo &&
      nm2.encarregado === daEquipeB.id &&
      nm2.encarregadoNome === daEquipeB.nome.slice(0, 50) &&
      nm2.prioridade === 'N' &&
      nm2.cadastrador === 'Lançado no SIGA web' &&
      nm2.alterador === 'Engenheiro Residente',
    `${m2.erro ?? ''} ${gm2.estado} ${gm2.erro} mudou: ${Object.keys(gm2.enviado?.mudou ?? {}).join(',')} | ${curto({ ...nm2, encarregadoNome: undefined }, 300)}`
  )
}

try {
  await roteiro()
} catch (e) {
  falhas++
  console.log(`✗ o roteiro parou: ${e?.message ?? e}`)
} finally {
  // limpeza: o cadastro do SIGA de teste de volta, e só o que o roteiro criou apagado (aqui e na cópia do SIGA)
  try {
    if (reporEquipe) mysql(reporEquipe)
    if (reporPrioridade) mysql(reporPrioridade)
    perfilDoEngenheiro(null)
    mysql(
      `delete from sys_usuario_tem_usuario where usuario_tem_usuario_usuario_id = 1;
       insert into sys_usuario_tem_usuario (usuario_tem_usuario_usuario_id, usuario_tem_usuario_chefe_equipe_id) values (1, 2)`
    )
    const ids = criados.map((id) => `'${id}'`).join(',')
    if (ids) {
      // apagados como a leitura do SIGA apaga (sem enfileirar exclusão): as linhas da cópia do SIGA saem logo abaixo
      sql(`set infrawork.siga_sync = '1'; delete from acompanhamento_producao where id in (${ids})`)
      sql(`delete from integracao_saida where registro_id in (${ids})`)
      mysql(`delete from pnj_controle_producao where controle_producao_app_uuid in (${ids})`)
    }
    if (noSigaCriadas.length)
      mysql(
        `delete from pnj_controle_producao where controle_producao_id in (${noSigaCriadas.join(',')})`
      )
    const sobrou = mysql(
      `select count(*) from pnj_controle_producao where controle_producao_obs like '${MARCA}%'`
    )
    if (god && eng) await chamar(god, '/functions/v1/delete-usuario', { id: eng.id })
    const engenheiroFicou = eng ? sql(`select count(*) from profiles where id = '${eng.id}'`) : '0'
    if (god && modoOriginal) await modo(modoOriginal)
    check(
      'limpeza: nada do roteiro ficou no SIGA de teste nem no InfraWork, e a gravação voltou ao que era',
      sobrou === '0' &&
        engenheiroFicou === '0' &&
        sql(`select gravacao from integracao_obra where obra_id = '${OBRA}'`) ===
          (modoOriginal ?? ''),
      `linhas no SIGA: ${sobrou}; engenheiro: ${engenheiroFicou}; gravação: ${modoOriginal}`
    )
  } catch (e) {
    falhas++
    console.log(`✗ a limpeza falhou: ${e?.message ?? e}`)
  }
}
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
