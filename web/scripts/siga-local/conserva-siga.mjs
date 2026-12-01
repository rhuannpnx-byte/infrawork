// A conserva no SIGA, no stack local (cópia local do SIGA + login falso na 5599): o lançamento com forma de medir
// vai ao projeto 175 (6.509 - CON) com o número da medida escolhida no de-para, a chuva, a estaca como o app antigo
// e o resumo do que o SIGA não tem no começo da observação; a leitura não duplica o resumo nem mexe nas medidas
// daqui; a quantidade alterada no SIGA web fica marcada; mudar a largura aqui reenvia; e o lançamento anterior à
// data de corte (o histórico) fica só no InfraWork.
// O roteiro monta tudo numa obra de conserva nova, na empresa da obra ligada ao projeto 174 (a cópia da 6.508), e no
// fim apaga o que criou, aqui e na cópia do SIGA. O cadastro do projeto 175 na cópia do SIGA (conserva-175.sql) é
// aplicado no começo e fica. CONSERVA_MANTER=1 deixa a obra, os lançamentos e o engenheiro para conferir as telas,
// e escreve o que apagar depois.
//   node scripts/siga-local/conserva-siga.mjs
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const URL = 'http://127.0.0.1:56421'
const ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
const PROJETO = 175
const MARCA = 'roteiro conserva-siga'
const ENGENHEIRO_NO_SIGA = 4 // "Engenheiro Residente": recebe o perfil de administrador enquanto o roteiro roda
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
    [
      'exec',
      'sigateste',
      'mysql',
      '-uroot',
      '-praiz-de-teste',
      '--default-character-set=utf8mb4',
      'siga',
      '-N',
      '-e',
      q
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
  ).trim()
const chamar = async (token, caminho, corpo) => {
  const r = await fetch(`${URL}${caminho}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${token}` },
    body: JSON.stringify(corpo)
  })
  return { status: r.status, j: await r.json().catch(() => ({})) }
}
const rpc = (token, nome, args) => chamar(token, `/rest/v1/rpc/${nome}`, args)
const comSenha = async (email, password) =>
  (await chamar(ANON, '/auth/v1/token?grant_type=password', { email, password })).j.access_token ??
  null
const dia = (deslocamento = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(
    new Date(Date.now() + deslocamento * 86400000)
  )
const hoje = dia()
const curto = (v, n = 260) => (JSON.stringify(v) ?? '').slice(0, n)
const um = (q) => sql(q).split('\n')[0] ?? ''

let god = null
let eng = null // { id, token }
let obra = null
let veiculo = null
let empresa = null
let capacidadeAntes = null
const criados = [] // lançamentos do InfraWork
const noSigaCriadas = [] // linhas inseridas direto na cópia do SIGA

const perfilDoEngenheiro = (tp) =>
  mysql(
    `delete from sys_empresa_tem_usuario where empresa_tem_usuario_usuario_id = ${ENGENHEIRO_NO_SIGA};
     ${tp ? `insert into sys_empresa_tem_usuario values (1, ${ENGENHEIRO_NO_SIGA}, '${tp}')` : 'select 1'}`
  )
const modo = (m) => rpc(god, 'siga_gravacao_definir', { _obra_id: obra, _modo: m })
const salvar = async (registro) => {
  const r = await rpc(eng.token, 'producao_salvar', {
    _registros: [{ obra_id: obra, data: hoje, ...registro }]
  })
  const id = r.j?.ids?.[0] ?? null
  if (id && !criados.includes(id)) criados.push(id)
  return { status: r.status, id, erro: r.j?.message ?? null }
}
const enviar = () => chamar(eng.token, '/functions/v1/siga', { acao: 'enviar', obra_id: obra })
const sincronizar = () => chamar(god, '/functions/v1/siga', { acao: 'sincronizar', obra_id: obra })
/** O último envio do lançamento, depois de processado. */
const envio = async (registro, operacao = 'gravar') => {
  if (!registro) return { estado: 'sem lançamento', erro: '', enviado: null }
  for (let i = 0; i < 30; i++) {
    await enviar()
    const [id, estado] = um(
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
const COLUNAS = [
  'servico_executado_id',
  'servico_executado_qtd',
  'servico_executado_unidade_nome',
  'estaca',
  'estaca_inicial',
  'estaca_final',
  'chuva',
  'obs',
  'trecho_id',
  'trecho_nome',
  'equipe_id',
  'equipe_nome',
  'encarregado_id',
  'encarregado_nome',
  'material_id',
  'material_qtd',
  'deletado'
]
const linhaNoSiga = (onde) => {
  const v = mysql(
    `select concat_ws('|~|', ${COLUNAS.map((c) => `ifnull(controle_producao_${c}, '∅')`).join(', ')}) from pnj_controle_producao where ${onde}`
  )
  if (!v) return null
  const partes = v.split('|~|')
  return Object.fromEntries(COLUNAS.map((c, i) => [c, partes[i]]))
}
const daqui = (id) =>
  JSON.parse(
    um(
      `select json_build_object('quantidade', quantidade, 'comprimento_m', comprimento_m, 'largura_m', largura_m, 'espessura_m', espessura_m, 'pi', posicao_inicio_m, 'pf', posicao_fim_m, 'obs', obs, 'chuva', chuva, 'unidade', unidade, 'fator', fator_conversao, 'item', item_orcamentario_id, 'trecho', trecho_id, 'externo_id', externo_id, 'externo', externo - 'assinatura')::text from acompanhamento_producao where id = '${id}'`
    ) || 'null'
  )

async function roteiro() {
  // ── preparo: o cadastro do projeto 175 na cópia do SIGA ──
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'sigateste',
      'mysql',
      '-uroot',
      '-praiz-de-teste',
      '--default-character-set=utf8mb4',
      'siga'
    ],
    {
      input: readFileSync(new globalThis.URL('./conserva-175.sql', import.meta.url)),
      stdio: ['pipe', 'ignore', 'ignore']
    }
  )
  check(
    'preparo: o projeto 175 tem os trechos BR-452 e BR-060 e os serviços da conserva na cópia do SIGA',
    mysql(
      `select count(*) from cdt_projeto_tem_trecho where projeto_tem_trecho_projeto_id = ${PROJETO} and projeto_tem_trecho_id in (327, 328)`
    ) === '2' &&
      mysql(
        `select count(*) from cdt_projeto_tem_servico_executado where projeto_tem_servico_executado_projeto_id = ${PROJETO}`
      ) === '8'
  )
  const ocupado = um(
    `select o.codigo from integracao_obra io join obras o on o.id = io.obra_id where io.externo_projeto_id = ${PROJETO}`
  )
  if (ocupado) {
    check('preparo: o projeto 175 está livre no InfraWork local', false, `ligado à obra ${ocupado}`)
    return
  }
  sql('delete from integracao_login_tentativa')
  god = await comSenha('god@infrawork.local', 'InfraWork-local-2026')
  empresa = um(
    `select o.empresa_id from integracao_obra io join obras o on o.id = io.obra_id where io.externo_projeto_id = 174`
  )
  if (!god || !empresa) {
    check('preparo: god com sessão e a empresa da cópia da 6.508', false)
    return
  }
  // a capacidade da conserva na empresa (o roteiro devolve como estava)
  capacidadeAntes = um(
    `select coalesce(valor::text, '') from empresa_capacidade where empresa_id = '${empresa}' and chave = 'conserva'`
  )
  sql(
    `insert into empresa_capacidade (empresa_id, chave, valor) values ('${empresa}', 'conserva', 'true'::jsonb)
     on conflict (empresa_id, chave) do update set valor = 'true'::jsonb`
  )
  const nova = await chamar(god, '/functions/v1/create-obra', {
    empresa_id: empresa,
    nome: `Conserva do ${MARCA}`,
    codigo: `CONS-${Date.now().toString(36).slice(-5).toUpperCase()}`
  })
  obra = nova.j?.id ?? null
  const mod = obra
    ? await rpc(god, 'obra_definir_modalidade', { _obra_id: obra, _modalidade: 'conserva' })
    : null
  check(
    'preparo: obra de conserva criada',
    !!obra && mod?.status < 300,
    `${nova.status} ${curto(nova.j, 120)} ${curto(mod?.j, 120)}`
  )
  if (!obra) return

  // locais: BR-060 do km 190 ao 220 e BR-452 do km 0 ao 30, com os lados
  sql(
    `insert into obra_trecho (obra_id, nome, ordem, tipo, unidade_espaco_padrao, marcador_valor_inicial, comprimento_m, lado_rotulos)
     values ('${obra}', 'BR-060', 1, 'eixo', 'km', 190, 30000, '{"LD":"Sul","CC":"Canteiro","LE":"Norte"}'),
            ('${obra}', 'BR-452', 2, 'eixo', 'km', 0, 30000, '{"LD":"Leste","LE":"Oeste"}')`
  )
  const trecho = Object.fromEntries(
    sql(`select nome, id from obra_trecho where obra_id = '${obra}'`)
      .split('\n')
      .map((l) => l.split('|'))
  )
  // contrato, frentes e os serviços com a forma de medir
  sql(
    `insert into obra_contrato (obra_id, numero, nome) values ('${obra}', '10', 'BR-060 e BR-452')`
  )
  const contrato = um(`select id from obra_contrato where obra_id = '${obra}'`)
  const servico = async (s) =>
    (await rpc(god, 'conserva_servico_salvar', { _obra_id: obra, _servico: s })).j
  const serv = {
    rocadaMec: await servico({
      descricao: 'Roçada mecanizada',
      unidade: 'ha',
      modo_medicao: 'extensao_largura',
      medida_fator: 0.0001,
      pede_lado: true,
      pede_chuva: true
    }),
    rocadaMan: await servico({
      descricao: 'Roçada manual',
      unidade: 'm2',
      modo_medicao: 'extensao_largura',
      medida_fator: 1,
      pede_lado: true
    }),
    remendo: await servico({
      descricao: 'Reparo superficial',
      unidade: 't',
      modo_medicao: 'dimensoes',
      medida_fator: 2.4,
      pede_lado: true,
      pede_faixa: true
    }),
    profundo: await servico({
      descricao: 'Reparo profundo',
      unidade: 't',
      modo_medicao: 'dimensoes',
      medida_fator: 2.4
    }),
    drenagem: await servico({
      descricao: 'Recuperação de drenagem',
      unidade: 'm',
      modo_medicao: 'extensao'
    }),
    limpaRodas: await servico({ descricao: 'Limpa rodas', unidade: 'un', modo_medicao: 'contagem' })
  }
  const okServ = Object.values(serv).every((v) => typeof v === 'string')
  check('preparo: serviços da conserva cadastrados com a forma de medir', okServ, curto(serv, 300))
  if (!okServ) return
  sql(
    `insert into obra_frente (obra_id, contrato_id, nome, layout, executor, ordem) values
       ('${obra}', '${contrato}', 'Roçada mecanizada', 'area_lado', 'equipamento', 1),
       ('${obra}', '${contrato}', 'Roçada manual', 'area_tres_lados', 'equipe', 2),
       ('${obra}', '${contrato}', 'Remendo', 'dimensoes', 'equipe', 3),
       ('${obra}', '${contrato}', 'Drenagem', 'extensao', 'equipe', 4)`
  )
  const frente = Object.fromEntries(
    sql(`select nome, id from obra_frente where obra_id = '${obra}'`)
      .split('\n')
      .map((l) => l.split('|'))
  )
  for (const [f, itens] of [
    ['Roçada mecanizada', [serv.rocadaMec]],
    ['Roçada manual', [serv.rocadaMan]],
    ['Remendo', [serv.remendo, serv.profundo]],
    ['Drenagem', [serv.drenagem, serv.limpaRodas]]
  ])
    await rpc(god, 'conserva_frente_servicos_salvar', { _frente_id: frente[f], _servicos: itens })

  // o vínculo com o projeto 175: o corte cinco dias atrás (o histórico, antes dele, fica só aqui)
  const corte = dia(-5)
  const vinc = await rpc(god, 'siga_vincular_obra', {
    _obra_id: obra,
    _projeto_id: PROJETO,
    _projeto_codigo: '6.509 - CONS',
    _data_corte: corte
  })
  check('preparo: obra ligada ao projeto 175 com data de corte', vinc.status < 300, curto(vinc.j))

  // de-para: equipes e encarregados trazidos do SIGA; locais; serviços com a medida
  const trazer = await rpc(god, 'siga_de_para_salvar', {
    _obra_id: obra,
    _linhas: [
      {
        tipo: 'encarregado',
        externo_id: 115,
        externo_nome: 'RV - Encarregado 115 (teste)',
        criar: true,
        principal: true
      },
      {
        tipo: 'encarregado',
        externo_id: 116,
        externo_nome: 'RV - Encarregado 116 (teste)',
        criar: true,
        principal: true
      },
      {
        tipo: 'equipe',
        externo_id: 140,
        externo_nome: 'Manual 01',
        criar: true,
        principal: true,
        dados: { encarregado_id: 115 }
      },
      {
        tipo: 'equipe',
        externo_id: 143,
        externo_nome: 'Mec 01',
        criar: true,
        principal: true,
        dados: { encarregado_id: 115 }
      },
      {
        tipo: 'local',
        externo_id: 327,
        externo_nome: 'BR-452',
        interno_id: trecho['BR-452'],
        principal: true
      },
      {
        tipo: 'local',
        externo_id: 328,
        externo_nome: 'BR-060',
        interno_id: trecho['BR-060'],
        principal: true
      }
    ]
  })
  const equipe = Object.fromEntries(
    sql(`select nome, id from equipe where obra_id = '${obra}' and not is_sistema`)
      .split('\n')
      .map((l) => l.split('|'))
  )
  check(
    'preparo: equipes e encarregados trazidos do SIGA, locais ligados',
    trazer.status < 300 && !!equipe['Manual 01'] && !!equipe['Mec 01'],
    curto(trazer.j)
  )
  // o trator TP 03 (frota da empresa) com a equipe Mec 01
  veiculo = um(
    `insert into frota_veiculo (empresa_id, prefixo, tipo, modelo) values ('${empresa}', 'TR-R${Date.now().toString(36).slice(-4)}', 'trator', 'Trator do roteiro') returning id`
  )
  sql(
    `insert into obra_equipamento (obra_id, veiculo_id, apelido, equipe_id) values ('${obra}', '${veiculo}', 'TP 03', '${equipe['Mec 01']}')`
  )
  const equipamento = um(`select id from obra_equipamento where obra_id = '${obra}'`)

  // ── a medida do de-para: conferida contra a forma de medir, com aviso de unidade ──
  const dp = (externo_id, externo_nome, externo_unidade, interno_id, medida, fator = 1) => ({
    tipo: 'servico',
    externo_id,
    externo_nome,
    externo_unidade,
    interno_id,
    medida,
    fator_conversao: fator,
    principal: true
  })
  const volumeNaRocada = await rpc(god, 'siga_de_para_salvar', {
    _obra_id: obra,
    _linhas: [dp(399, 'Rocada mecanizada', 'm2', serv.rocadaMec, 'volume')]
  })
  const areaNaDrenagem = await rpc(god, 'siga_de_para_salvar', {
    _obra_id: obra,
    _linhas: [dp(838, 'Recuperacao de drenagem superficial', 'm', serv.drenagem, 'area')]
  })
  const semVinculo = await rpc(god, 'siga_de_para_salvar', {
    _obra_id: obra,
    _linhas: [dp(874, 'Rocada cerca a cerca', 'm2', null, 'area')]
  })
  const emEquipe = await rpc(god, 'siga_de_para_salvar', {
    _obra_id: obra,
    _linhas: [{ tipo: 'equipe', externo_id: 141, externo_nome: 'Manual 02', medida: 'area' }]
  })
  check(
    'de-para: a medida é recusada quando a forma de medir não a dá (volume sem espessura, área sem largura), sem vínculo e fora de serviço',
    /volume precisa/.test(volumeNaRocada.j?.message ?? '') &&
      /área precisa da largura/.test(areaNaDrenagem.j?.message ?? '') &&
      /Ligue/.test(semVinculo.j?.message ?? '') &&
      /só vale para serviço/.test(emEquipe.j?.message ?? ''),
    `${volumeNaRocada.j?.message?.slice(0, 50)} / ${areaNaDrenagem.j?.message?.slice(0, 50)} / ${semVinculo.j?.message?.slice(0, 40)} / ${emEquipe.j?.message?.slice(0, 40)}`
  )
  const comAviso = await rpc(god, 'siga_de_para_salvar', {
    _obra_id: obra,
    _linhas: [dp(393, 'Reparo localizado superficial', 'm2', serv.remendo, 'volume')]
  })
  const dePara = await rpc(god, 'siga_de_para_salvar', {
    _obra_id: obra,
    _linhas: [
      // o fator continua valendo para o que nasce no SIGA web: m² de lá × 0,0001 = ha daqui
      dp(399, 'Rocada mecanizada', 'm2', serv.rocadaMec, 'area', 0.0001),
      dp(398, 'Rocada manual', 'm2', serv.rocadaMan, 'quantidade'),
      dp(393, 'Reparo localizado superficial', 'm2', serv.remendo, 'area'),
      dp(801, 'Reparo Profundo', 'm3', serv.profundo, 'volume'),
      dp(838, 'Recuperacao de drenagem superficial', 'm', serv.drenagem, 'comprimento'),
      dp(677, 'Servicos de manuntencao e conserva de vias', 'un', serv.limpaRodas, 'quantidade')
    ]
  })
  const medidas = sql(
    `select externo_id || ':' || medida from integracao_de_para where obra_id = '${obra}' and tipo = 'servico' order by externo_id`
  ).replaceAll('\n', ' ')
  check(
    'de-para: área no remendo em m2 do SIGA grava sem aviso; volume num serviço em m2 grava e avisa a unidade',
    (comAviso.j?.avisos ?? []).length === 1 &&
      /m2/.test(comAviso.j.avisos[0]) &&
      dePara.status < 300 &&
      (dePara.j?.avisos ?? []).length === 0 &&
      medidas === '393:area 398:quantidade 399:area 677:quantidade 801:volume 838:comprimento',
    `${curto(comAviso.j?.avisos)} / ${curto(dePara.j)} / ${medidas}`
  )

  // ── o engenheiro do roteiro, ligado ao usuário 4 do SIGA (administrador enquanto o roteiro roda) ──
  mysql(
    `insert ignore into sys_usuario (usuario_id, usuario_login, usuario_nome) values (${ENGENHEIRO_NO_SIGA}, 'engenheiro', 'Engenheiro Residente')`
  )
  perfilDoEngenheiro('AS')
  const email = `conserva.roteiro.${Date.now().toString(36)}@teste.local`
  const novo = await chamar(god, '/functions/v1/create-usuario', {
    email,
    nome: 'Engenheiro da conserva',
    role: 'engenheiro',
    empresa_id: empresa,
    password: SENHA
  })
  if (novo.j?.id) {
    eng = { id: novo.j.id, token: null }
    await chamar(god, '/functions/v1/grant-obra-permissao', { obra_id: obra, user_id: eng.id })
    eng.token = await comSenha(email, SENHA)
  }
  const liga = eng
    ? await chamar(god, '/functions/v1/siga', {
        acao: 'vincular_usuario',
        empresa_id: empresa,
        user_id: eng.id,
        externo_id: ENGENHEIRO_NO_SIGA
      })
    : { status: 0 }
  check(
    'preparo: engenheiro ligado a um administrador do SIGA',
    !!eng?.token && liga.status === 200,
    curto(novo.j, 120)
  )
  if (!eng?.token) return

  // os lançamentos do roteiro
  const rocada = (extra = {}) => ({
    item_orcamentario_id: serv.rocadaMec,
    trecho_id: trecho['BR-060'],
    posicao_inicio_m: 500,
    posicao_fim_m: 1200,
    lado: 'LD',
    largura_m: 4,
    equipamento_id: equipamento,
    chuva: true,
    obs: `${MARCA} A`,
    ...extra
  })
  const manual = (extra = {}) => ({
    item_orcamentario_id: serv.rocadaMan,
    equipe_id: equipe['Manual 01'],
    trecho_id: trecho['BR-060'],
    posicao_inicio_m: 2000,
    posicao_fim_m: 2100,
    lado: 'LE',
    largura_m: 2.5,
    obs: `${MARCA} B`,
    ...extra
  })
  const remendo = (extra = {}) => ({
    item_orcamentario_id: serv.remendo,
    equipe_id: equipe['Manual 01'],
    trecho_id: trecho['BR-452'],
    posicao_inicio_m: 2000,
    lado: 'LE',
    faixa: 'F2',
    comprimento_m: 3,
    largura_m: 1.2,
    espessura_m: 0.05,
    materiais: [{ nome: 'CBUQ', quantidade: 0.43, unidade: 't' }],
    ...extra
  })
  const profundo = (extra = {}) => ({
    item_orcamentario_id: serv.profundo,
    equipe_id: equipe['Manual 01'],
    trecho_id: trecho['BR-452'],
    posicao_inicio_m: 3000,
    comprimento_m: 2,
    largura_m: 1,
    espessura_m: 0.1,
    obs: `${MARCA} D`,
    ...extra
  })
  const drenagem = (extra = {}) => ({
    item_orcamentario_id: serv.drenagem,
    equipe_id: equipe['Manual 01'],
    trecho_id: trecho['BR-060'],
    posicao_inicio_m: 1000,
    posicao_fim_m: 1350,
    obs: `${MARCA} E`,
    ...extra
  })
  const limpa = (extra = {}) => ({
    item_orcamentario_id: serv.limpaRodas,
    equipe_id: equipe['Manual 01'],
    trecho_id: trecho['BR-060'],
    posicao_inicio_m: 1500,
    quantidade: 6,
    obs: `${MARCA} F`,
    ...extra
  })

  // ── data de corte: o histórico (anterior ao corte) fica só aqui, mesmo com a gravação desligada ──
  const historico = await salvar(rocada({ data: dia(-10), obs: `${MARCA} histórico` }))
  const filaHist = () =>
    um(`select count(*) from integracao_saida where registro_id = '${historico.id}'`)
  check(
    'corte: com a gravação desligada, o lançamento anterior ao corte entra (é só do InfraWork) e não vai para a fila',
    !!historico.id && filaHist() === '0',
    `${historico.erro ?? ''} fila=${filaHist()}`
  )
  const depoisDoCorteDesligada = await salvar(rocada({ obs: `${MARCA} desligada` }))
  check(
    'corte: depois do corte, a obra desligada continua sem receber lançamento daqui',
    !depoisDoCorteDesligada.id && /ainda não está ligado/.test(depoisDoCorteDesligada.erro ?? ''),
    depoisDoCorteDesligada.erro ?? 'lançou'
  )

  // ── simulação: a fila guarda a linha que iria ──
  check('o god põe a produção da obra em simulação', (await modo('simulacao')).status < 300)
  const sA = await salvar(rocada())
  const eA = await envio(sA.id)
  const v = eA.enviado ?? {}
  check(
    'simulação, roçada mecanizada: vai a área em m² (700 m × 4 m), a chuva, a estaca do app antigo e o resumo na observação',
    eA.estado === 'simulado' &&
      v.servico_executado_qtd === 2800 &&
      v.chuva === 'S' &&
      v.estaca === '190+500 - 191+200' &&
      v.estaca_inicial === '190+500' &&
      v.estaca_final === '191+200' &&
      v.obs === `[Sul · 4,00 m · TP 03 · ctr 10] ${MARCA} A` &&
      v.trecho_id === 328 &&
      v.equipe_id === 143 &&
      v.encarregado_id === 115,
    `${sA.erro ?? ''} ${eA.estado} ${eA.erro} ${curto(v, 400)}`
  )
  check(
    'simulação: aqui a quantidade é a da medida (0,28 ha) e nada foi gravado no SIGA',
    Number(daqui(sA.id)?.quantidade) === 0.28 &&
      mysql(
        `select count(*) from pnj_controle_producao where controle_producao_app_uuid = '${sA.id}'`
      ) === '0',
    curto(daqui(sA.id), 200)
  )
  const hSim = await salvar({ ...rocada({ data: dia(-9) }), id: historico.id, largura_m: 5 })
  check(
    'corte: editar o histórico com a gravação em simulação não pede o SIGA nem vai para a fila',
    !hSim.erro && filaHist() === '0',
    `${hSim.erro ?? ''} fila=${filaHist()}`
  )

  // ── ligada: as linhas em pnj_controle_producao ──
  check('o god liga a gravação da produção (na cópia do SIGA)', (await modo('ligada')).status < 300)
  const lA = await salvar(rocada())
  const lB = await salvar(manual())
  const lC = await salvar(remendo())
  const lD = await salvar(profundo())
  const lE = await salvar(drenagem())
  const lF = await salvar(limpa())
  const erros = [lA, lB, lC, lD, lE, lF].map((x) => x.erro).filter(Boolean)
  check('ligada: os seis lançamentos entram', erros.length === 0, erros.join(' / '))
  for (const x of [lA, lB, lC, lD, lE, lF]) await envio(x.id)
  const nA = linhaNoSiga(`controle_producao_app_uuid = '${lA.id}'`)
  check(
    'roçada mecanizada gravada: 2800,00 (m²), estaca "190+500 - 191+200", chuva S, resumo com lado, largura, trator e contrato',
    nA?.servico_executado_id === '399' &&
      nA.servico_executado_qtd === '2800.00' &&
      nA.servico_executado_unidade_nome === 'm2' &&
      nA.estaca === '190+500 - 191+200' &&
      nA.estaca_inicial === '190+500' &&
      nA.estaca_final === '191+200' &&
      nA.chuva === 'S' &&
      nA.obs === `[Sul · 4,00 m · TP 03 · ctr 10] ${MARCA} A` &&
      nA.trecho_id === '328' &&
      nA.trecho_nome === 'BR-060' &&
      nA.equipe_id === '143' &&
      nA.encarregado_id === '115' &&
      nA.deletado === 'N',
    curto(nA, 500)
  )
  const nB = linhaNoSiga(`controle_producao_app_uuid = '${lB.id}'`)
  check(
    'roçada manual (medida "quantidade", fator 1): 250,00 m², lado Norte e largura no resumo, chuva N',
    nB?.servico_executado_qtd === '250.00' &&
      nB.chuva === 'N' &&
      nB.estaca === '192+000 - 192+100' &&
      nB.obs === `[Norte · 2,50 m · ctr 10] ${MARCA} B` &&
      nB.equipe_id === '140' &&
      nB.encarregado_id === '115',
    curto(nB, 400)
  )
  const nC = linhaNoSiga(`controle_producao_app_uuid = '${lC.id}'`)
  check(
    'remendo superficial (t aqui, m² lá): vai a área 3,60 com o material lançado (CBUQ 0,43 t) e o resumo C × L × E sem texto',
    nC?.servico_executado_id === '393' &&
      nC.servico_executado_qtd === '3.60' &&
      nC.material_id === '8' &&
      nC.material_qtd === '0.43' &&
      nC.estaca === '2+000 - 2+003' &&
      nC.trecho_id === '327' &&
      nC.obs === '[Oeste · faixa F2 · 3,00 × 1,20 × 0,05 m · ctr 10]' &&
      Number(daqui(lC.id)?.quantidade) === 0.432,
    `${curto(nC, 400)} aqui=${daqui(lC.id)?.quantidade}`
  )
  const nD = linhaNoSiga(`controle_producao_app_uuid = '${lD.id}'`)
  check(
    'reparo profundo (t aqui, m³ lá): vai o volume 0,20',
    nD?.servico_executado_id === '801' &&
      nD.servico_executado_qtd === '0.20' &&
      nD.obs === `[2,00 × 1,00 × 0,10 m · ctr 10] ${MARCA} D` &&
      Number(daqui(lD.id)?.quantidade) === 0.48,
    `${curto(nD, 300)} aqui=${daqui(lD.id)?.quantidade}`
  )
  const nE = linhaNoSiga(`controle_producao_app_uuid = '${lE.id}'`)
  check(
    'drenagem (extensão): vai o comprimento 350,00 m, sem resumo de lado e largura (só o contrato)',
    nE?.servico_executado_id === '838' &&
      nE.servico_executado_qtd === '350.00' &&
      nE.estaca === '191+000 - 191+350' &&
      nE.obs === `[ctr 10] ${MARCA} E`,
    curto(nE, 300)
  )
  const nF = linhaNoSiga(`controle_producao_app_uuid = '${lF.id}'`)
  check(
    'limpa rodas (contagem num ponto): a posição única vai só como estaca inicial',
    nF?.servico_executado_qtd === '6.00' &&
      nF.estaca === '191+500' &&
      nF.estaca_inicial === '191+500' &&
      nF.estaca_final === '∅',
    curto(nF, 300)
  )

  // ── a leitura duas vezes: a observação daqui não ganha o resumo e as medidas não mudam ──
  const antes = Object.fromEntries([lA, lB, lC, lD, lE, lF].map((x) => [x.id, daqui(x.id)]))
  const s1 = await sincronizar()
  const s2 = await sincronizar()
  const depois = Object.fromEntries([lA, lB, lC, lD, lE, lF].map((x) => [x.id, daqui(x.id)]))
  const mesmas = [lA, lB, lC, lD, lE, lF].every((x) =>
    [
      'quantidade',
      'comprimento_m',
      'largura_m',
      'espessura_m',
      'pi',
      'pf',
      'unidade',
      'fator',
      'item',
      'trecho'
    ].every((k) => JSON.stringify(antes[x.id][k]) === JSON.stringify(depois[x.id][k]))
  )
  check(
    'leitura: duas sincronizações não mexem na quantidade, nas medidas, nas posições, no serviço nem no local',
    s1.status === 200 && s2.status === 200 && mesmas,
    `${curto(s1.j?.resumo, 120)} | ${curto(s2.j?.resumo, 120)}`
  )
  check(
    'leitura: a observação daqui volta sem o resumo (não duplica), a chuva fica a de lá e não há divergência',
    depois[lA.id].obs === `${MARCA} A` &&
      depois[lC.id].obs === null &&
      depois[lE.id].obs === `${MARCA} E` &&
      depois[lA.id].chuva === true &&
      depois[lB.id].chuva === false &&
      [lA, lB, lC, lD, lE, lF].every(
        (x) => !depois[x.id].externo?.divergente_siga && depois[x.id].externo_id
      ) &&
      Number(depois[lA.id].externo?.enviado_qtd) === 2800,
    curto({ a: depois[lA.id].obs, c: depois[lC.id].obs, ext: depois[lA.id].externo }, 300)
  )
  check(
    'leitura: a segunda sincronização acha tudo igual',
    s2.j?.resumo?.novos === 0 && s2.j?.resumo?.alterados === 0,
    curto(s2.j?.resumo, 160)
  )

  // ── alterado no SIGA web: a quantidade daqui fica, com a marca ──
  mysql(
    `update pnj_controle_producao set controle_producao_servico_executado_qtd = 3000.00 where controle_producao_app_uuid = '${lA.id}'`
  )
  await sincronizar()
  const divA = daqui(lA.id)
  const naView = um(
    `select coalesce(divergente_siga::text, 'null') from vw_acompanhamento_producao_enriquecida where id = '${lA.id}'`
  )
  check(
    'SIGA web mudou a quantidade da roçada: aqui ficam 0,28 ha e 4 m de largura, com a marca (3000 lá, 2800 enviado) na view',
    Number(divA.quantidade) === 0.28 &&
      Number(divA.largura_m) === 4 &&
      Number(divA.comprimento_m) === 700 &&
      Number(divA.externo?.divergente_siga?.qtd) === 3000 &&
      Number(divA.externo?.divergente_siga?.enviado) === 2800 &&
      !!divA.externo?.divergente_siga?.em &&
      JSON.parse(naView)?.qtd === 3000,
    curto(divA, 400)
  )
  await sincronizar()
  check(
    'a marca continua na leitura seguinte, com a mesma data',
    daqui(lA.id).externo?.divergente_siga?.em === divA.externo?.divergente_siga?.em,
    curto(daqui(lA.id).externo?.divergente_siga)
  )

  // ── a largura muda aqui: reenvia a área nova, e a marca sai depois da leitura ──
  const ed = await salvar({ ...rocada(), id: lA.id, largura_m: 5, chuva: false })
  const gA2 = await envio(lA.id)
  const nA2 = linhaNoSiga(`controle_producao_app_uuid = '${lA.id}'`)
  await sincronizar()
  const fimA = daqui(lA.id)
  check(
    'largura alterada aqui (4 → 5 m) e chuva tirada: o SIGA recebe 3500,00, chuva N e o resumo com 5,00 m (uma vez só); a marca sai',
    !ed.erro &&
      gA2.estado === 'enviado' &&
      nA2?.servico_executado_qtd === '3500.00' &&
      nA2.chuva === 'N' &&
      nA2.obs === `[Sul · 5,00 m · TP 03 · ctr 10] ${MARCA} A` &&
      Number(fimA.quantidade) === 0.35 &&
      !fimA.externo?.divergente_siga &&
      fimA.obs === `${MARCA} A`,
    `${ed.erro ?? ''} ${gA2.estado} ${gA2.erro} ${curto(nA2, 260)} ${curto(fimA.externo?.divergente_siga)}`
  )

  // ── o histórico, com a gravação ligada: editar e excluir não vão ao SIGA ──
  const hLig = await salvar({ ...rocada({ data: dia(-9) }), id: historico.id, largura_m: 6 })
  // o engenheiro apaga pela API
  const del = await fetch(`${URL}/rest/v1/acompanhamento_producao?id=eq.${historico.id}`, {
    method: 'DELETE',
    headers: { apikey: ANON, Authorization: `Bearer ${eng.token}`, Prefer: 'return=representation' }
  })
  const apagado =
    um(`select count(*) from acompanhamento_producao where id = '${historico.id}'`) === '0'
  check(
    'corte: com a gravação ligada, o histórico muda e sai sem ir ao SIGA (nada na fila, nada lá)',
    !hLig.erro &&
      del.status < 300 &&
      apagado &&
      filaHist() === '0' &&
      mysql(
        `select count(*) from pnj_controle_producao where controle_producao_app_uuid = '${historico.id}'`
      ) === '0',
    `${hLig.erro ?? ''} ${del.status} fila=${filaHist()}`
  )

  // ── lançamento que nasceu no SIGA web: a observação "[URGENTE] ..." fica inteira ──
  const nascida = Number(
    mysql(
      `insert into pnj_controle_producao (controle_producao_projeto_id, controle_producao_servico_executado_id, controle_producao_dt, controle_producao_equipe_id, controle_producao_equipe_nome, controle_producao_encarregado_id, controle_producao_encarregado_nome, controle_producao_servico_executado_qtd, controle_producao_servico_executado_prioridade, controle_producao_servico_executado_unidade_id, controle_producao_servico_executado_unidade_nome, controle_producao_trecho_id, controle_producao_trecho_nome, controle_producao_estaca, controle_producao_chuva, controle_producao_obs, controle_producao_cadastrador_nome)
       values (${PROJETO}, 398, '${hoje}', 140, 'Manual 01', 116, 'RV - Encarregado 116 (teste)', 75, 'N', 3, 'm2', 328, 'BR-060', '193+000 - 193+030', 'S', '[URGENTE] ${MARCA} do SIGA web', 'Lançado no SIGA web');
       select last_insert_id()`
    )
  )
  noSigaCriadas.push(nascida)
  await sincronizar()
  const doSiga = JSON.parse(
    um(
      `select json_build_object('id', id, 'obs', obs, 'origem', origem, 'quantidade', quantidade, 'pi', posicao_inicio_m, 'pf', posicao_fim_m, 'chuva_view', (select chuva from vw_acompanhamento_producao_enriquecida v where v.id = p.id))::text from acompanhamento_producao p where obra_id = '${obra}' and externo_id = ${nascida}`
    ) || 'null'
  )
  if (doSiga?.id) criados.push(doSiga.id)
  check(
    'nasceu no SIGA web: chega com a observação inteira ("[URGENTE] …" não é tirado), a estaca no eixo e a chuva de lá',
    doSiga?.origem === 'siga' &&
      doSiga.obs === `[URGENTE] ${MARCA} do SIGA web` &&
      Number(doSiga.quantidade) === 75 &&
      Number(doSiga.pi) === 3000 &&
      Number(doSiga.pf) === 3030 &&
      doSiga.chuva_view === true,
    curto(doSiga, 300)
  )
}

try {
  await roteiro()
} catch (e) {
  falhas++
  console.log(`✗ o roteiro parou: ${e?.stack ?? e}`)
} finally {
  if (process.env.CONSERVA_MANTER === '1') {
    console.log(
      `\nmantido para conferir as telas: ${JSON.stringify({ obra, empresa, veiculo, engenheiro: eng?.id, capacidadeAntes, lancamentos: criados, noSiga: noSigaCriadas })}`
    )
    console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
    process.exit(falhas ? 1 : 0)
  }
  // limpeza: só o que o roteiro criou, aqui e na cópia do SIGA (o cadastro do projeto 175 fica)
  try {
    perfilDoEngenheiro(null)
    const ids = criados.map((id) => `'${id}'`).join(',')
    if (ids) {
      sql(`set infrawork.siga_sync = '1'; delete from acompanhamento_producao where id in (${ids})`)
      sql(`delete from integracao_saida where registro_id in (${ids})`)
      mysql(`delete from pnj_controle_producao where controle_producao_app_uuid in (${ids})`)
    }
    if (noSigaCriadas.length)
      mysql(
        `delete from pnj_controle_producao where controle_producao_id in (${noSigaCriadas.join(',')})`
      )
    if (obra) {
      sql(`delete from integracao_saida where obra_id = '${obra}'`)
      if (god) await rpc(god, 'siga_desvincular_obra', { _obra_id: obra })
      const del = god ? await chamar(god, '/functions/v1/delete-obra', { obra_id: obra }) : null
      if (!del || del.status >= 300) console.log(`  (delete-obra: ${del?.status} ${curto(del?.j)})`)
    }
    if (veiculo) sql(`delete from frota_veiculo where id = '${veiculo}'`)
    if (god && eng) await chamar(god, '/functions/v1/delete-usuario', { id: eng.id })
    if (empresa && capacidadeAntes !== null)
      sql(
        capacidadeAntes === ''
          ? `delete from empresa_capacidade where empresa_id = '${empresa}' and chave = 'conserva'`
          : `update empresa_capacidade set valor = '${capacidadeAntes}'::jsonb where empresa_id = '${empresa}' and chave = 'conserva'`
      )
    const sobrouSiga = mysql(
      `select count(*) from pnj_controle_producao where controle_producao_projeto_id = ${PROJETO} and controle_producao_obs like '%${MARCA}%'`
    )
    const sobrouObra = obra ? um(`select count(*) from obras where id = '${obra}'`) : '0'
    const sobrouEng = eng ? um(`select count(*) from profiles where id = '${eng.id}'`) : '0'
    check(
      'limpeza: nada do roteiro ficou na cópia do SIGA nem no InfraWork (obra, trator, engenheiro e capacidade devolvidos)',
      sobrouSiga === '0' && sobrouObra === '0' && sobrouEng === '0',
      `SIGA: ${sobrouSiga}; obra: ${sobrouObra}; engenheiro: ${sobrouEng}`
    )
  } catch (e) {
    falhas++
    console.log(`✗ a limpeza falhou: ${e?.message ?? e}`)
  }
}
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
