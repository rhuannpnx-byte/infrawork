// Carreteiro de frota própria pela função siga-campo, no stack local (cópia local do SIGA + login falso na 5599):
// o caminhão próprio na lista, a ficha que espera a parte diária (nada no SIGA), a parte diária que faz a ficha
// entrar sozinha (viagens com o pai mvt_mve, colunas e cálculos conferidos, número da ficha na linha), a ficha com a
// linha já lançada, o reprocessamento pela rodada automática (ação sincronizar da função siga, com a chave de
// serviço), a simulação, o reenvio pelo id e pelo conteúdo, dois envios ao mesmo tempo, cada recusa com o seu código
// e a expiração; a série de fichas da frota própria (que não olha a dos terceiros), o volume travado na capacidade
// do caminhão e o equipamento de carga da viagem (coluna carreteiro_rodoviario_mve_id / carreteiro_urbana_mve_id,
// e a recusa do equipamento inativo). Pede o mvt-local.sql aplicado (caminhão 601 CB-10). Para se o CB-10 já tiver lançamento no mês e,
// no fim, apaga só o que criou, pelo número de cada linha.
import { execFileSync } from 'node:child_process'

const URL = 'http://127.0.0.1:56421'
const ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
const OBRA = process.argv[2]
if (!OBRA)
  throw new Error(
    'uso: node scripts/siga-local/frota-propria-teste.mjs <obra do InfraWork ligada ao projeto 174>'
  )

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
    {
      encoding: 'utf8'
    }
  ).trim()
const mysql = (q) =>
  execFileSync(
    'docker',
    ['exec', 'sigateste', 'mysql', '-uroot', '-praiz-de-teste', 'siga', '-N', '-e', q],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }
  ).trim()
// A chave de serviço do stack local (a de demonstração do Supabase CLI), lida do próprio runtime das funções.
const chaveDeServico = () => {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) return process.env.SUPABASE_SERVICE_ROLE_KEY
  return execFileSync(
    'docker',
    ['exec', 'supabase_edge_runtime_infrawork-web', 'printenv', 'SUPABASE_SERVICE_ROLE_KEY'],
    { encoding: 'utf8' }
  ).trim()
}
const pedir = async (token, corpo, funcao = 'siga-campo') => {
  const r = await fetch(`${URL}/functions/v1/${funcao}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${token}` },
    body: JSON.stringify(corpo)
  })
  return { status: r.status, j: await r.json().catch(() => ({})) }
}
const campo = (token, acao, extra = {}) => pedir(token, { acao, obra_id: OBRA, ...extra })
const curto = (v, n = 260) => (JSON.stringify(v) ?? '').slice(0, n)

// datas, no fuso de São Paulo (o do conector)
const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
const somar = (iso, dias) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + dias * 86_400_000).toISOString().slice(0, 10)
}
const br = (iso) => iso.split('-').reverse().join('/')
const ontem = somar(hoje, -1)
// o roteiro lança em hoje e em ontem: o mês de ontem é o mais antigo dos dois
const primeiroDia = `${ontem.slice(0, 7)}-01`

// CB-10, caminhão próprio ("M+C"): contrato 1005 (locação), 1006 (produção do serviço 901, R$ 2,40, sem garantia) e
// 1009 (produção do 904, R$ 2,80; o 904 trava o volume na capacidade do caminhão, que é 12,00)
const CAMINHAO = 601
const MAQUINA = 701 // ES-12, máquina só de locação: não lança viagem
const QUEM = 'Apontador01-6.508'
const SEM_LINHA = (dt) => `A parte diária deste caminhão em ${br(dt)} ainda não foi lançada.`
const IMPRODUTIVA =
  'A linha do dia está como improdutividade/manutenção, que não aceita viagens. Falta uma linha (fração) produtiva.'
const OCUPADAS = 'As linhas do dia já têm outra ficha de viagens. Falta uma fração para esta ficha.'

// o que o roteiro cria, para apagar no fim
const criadas = { mve: [], docs: [], partes: [] }
const modoOriginal = { carreteiro: null, parte_diaria: null }
let god = null

const definirModo = async (modulo, m) =>
  (
    await fetch(`${URL}/rest/v1/rpc/siga_gravacao_definir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${god}` },
      body: JSON.stringify({ _obra_id: OBRA, _modo: m, _modulo: modulo })
    })
  ).status

const viagem = (extra = {}) => ({
  id: crypto.randomUUID(),
  servicoExecutadoId: 901,
  servicoExecutadoNome: 'Transporte de material de jazida',
  mveId: CAMINHAO,
  localCargaId: 301,
  cargaHora: '07:10',
  cargaEstacaOrigem: '100',
  cargaDtFixo: 2,
  localDescargaId: 401,
  descargaHora: '07:40',
  descargaEstacaDescarga: '150',
  concreto: 'N',
  volume: 10,
  ...extra
})
const ficha = (viagens, extra = {}) => {
  const f = {
    id: crypto.randomUUID(),
    tipo: 'R',
    mveId: CAMINHAO,
    obraId: 1,
    dtMovimentacao: hoje,
    capturedAt: new Date().toISOString(),
    viagens,
    ...extra
  }
  criadas.docs.push(f.id)
  return f
}
const linha = (extra = {}) => ({
  id: crypto.randomUUID(),
  obraId: 1,
  servicoExecutadoId: 913,
  equipeId: 5,
  medicaoTermino: 45120,
  chapa: null,
  hInicio: '07:00',
  hFim: '09:00',
  ...extra
})
const parteDiaria = (linhas, extra = {}) => {
  const l = {
    id: crypto.randomUUID(),
    mveId: CAMINHAO,
    dtMovimentacao: hoje,
    capturedAt: new Date().toISOString(),
    modo: 'FRACOES',
    linhas,
    ...extra
  }
  criadas.docs.push(l.id)
  criadas.partes.push(l.id)
  return l
}
const enviar = (token, f) => campo(token, 'carreteiro_enviar', { ficha: f })
const enviarParteDiaria = async (token, lancamento) => {
  const r = await campo(token, 'parte_diaria_enviar_mve', { lancamento })
  criadas.mve.push(...(r.j.sigaMveIds ?? []))
  return r
}
/** A linha do dia lançada direto no SIGA (como o SIGA web faria), para o conector achar depois. */
const linhaPeloSigaWeb = (dt, inicio, termino, extra = {}) => {
  const c = { ficha: 'null', gerada: 'N', ...extra }
  const id = Number(
    mysql(
      `insert into mvt_mve (mve_mve_id, mve_contrato_item_id, mve_obra_id, mve_servico_executado_id, mve_chefe_equipe_id, mve_transferencia_id, mve_transferencia_insercao_id, mve_chefe_equipe_nome, mve_dt_movimentacao, mve_ficha, mve_medicao_inicio, mve_medicao_termino, mve_chapa, mve_h_inicio, mve_h_fim, mve_medicao_gerada, mve_cadastrador_nome, mve_cadastrador_dh, mve_deletado)
       values (${CAMINHAO}, 1005, 1, 913, 2, 13, 13, 'Chefe Administrativo', '${dt}', ${c.ficha}, ${inicio}, ${termino}, '000000', '14:00', '15:00', '${c.gerada}', 'roteiro frota-propria-teste', now(), 'N'); select last_insert_id()`
    )
  )
  criadas.mve.push(id)
  return id
}
const doc = (id, colunas) => sql(`select ${colunas} from integracao_documento where id = '${id}'`)
const viagensProprias = () =>
  mysql(
    'select concat((select count(*) from mvt_carreteiro_rodoviario where carreteiro_rodoviario_mvt_mve_id is not null), "/", (select count(*) from mvt_carreteiro_urbana where carreteiro_urbana_mvt_mve_id is not null), "/", (select count(*) from mvt_carreteiro))'
  )
const linhasDoDia = (dt) =>
  Number(
    mysql(
      `select count(*) from mvt_mve where mve_deletado = 'N' and mve_mve_id = ${CAMINHAO} and mve_dt_movimentacao = '${dt}'`
    )
  )
/**
 * O próximo número da série de fichas da FROTA PRÓPRIA da obra no ano, como o conector calcula: o maior mve_ficha das
 * linhas do dia, mais um. As fichas de terceiro (mvt_carreteiro) são outra série e não entram.
 */
const proximoNumero = (obra) => {
  const ano = hoje.slice(0, 4)
  const maior = Number(
    mysql(
      `select coalesce((select max(cast(mve_ficha as unsigned)) from mvt_mve where mve_obra_id = ${obra} and year(mve_dt_movimentacao) = ${ano} and mve_deletado = 'N' and mve_ficha is not null and trim(mve_ficha) regexp '^[0-9]+$'), 0)`
    )
  )
  return String(maior + 1).padStart(5, '0')
}
// Os terceiros da obra 1 já estão na ficha 55555: é outra série, e a ficha da frota própria não pode sair 55556.
const QUEM_SEMEIA = 'roteiro frota-propria-teste'
const tirarSemente = () =>
  mysql(`delete from mvt_carreteiro where carreteiro_cadastrador_nome = '${QUEM_SEMEIA}'`)
const linhaNoSiga = (id) =>
  mysql(
    `select concat_ws('|', mve_mve_id, mve_obra_id, mve_servico_executado_id, ifnull(mve_ficha, 'sem'), ifnull(mve_ficha_concreto, 'sem'), ifnull(mve_alterador_nome, 'sem'), mve_medicao_gerada) from mvt_mve where mve_id = ${id ?? 0}`
  )
const COLUNAS_VIAGEM = (t, destino) =>
  `ifnull(carreteiro_${t}_carreteiro_id, 'sem'), carreteiro_${t}_mvt_mve_id, ifnull(carreteiro_${t}_mve_id, 'sem'), carreteiro_${t}_servico_executado_id, carreteiro_${t}_contrato_item_id, carreteiro_${t}_local_carga_id, carreteiro_${t}_${destino}, carreteiro_${t}_concreto, carreteiro_${t}_volume, time_format(carreteiro_${t}_carga_hora, '%H:%i'), time_format(carreteiro_${t}_descarga_hora, '%H:%i'), carreteiro_${t}_qde_vg, carreteiro_${t}_producao, carreteiro_${t}_dtcalc, carreteiro_${t}_dtpg, carreteiro_${t}_vpgcar, carreteiro_${t}_cadastrador_nome, timestampdiff(second, carreteiro_${t}_cadastrador_dh, now()) between 0 and 300, carreteiro_${t}_deletado`
const viagensDaLinha = (sigaMveId) =>
  mysql(
    `select concat_ws('|', ${COLUNAS_VIAGEM('rodoviario', 'local_descarga_pavimento_rodoviario_id')}, carreteiro_rodoviario_carga_estaca_origem, carreteiro_rodoviario_descarga_estaca_descarga, carreteiro_rodoviario_mtransp) from mvt_carreteiro_rodoviario where carreteiro_rodoviario_mvt_mve_id = ${sigaMveId ?? 0} order by carreteiro_rodoviario_id`
  )
    .split('\n')
    .filter(Boolean)
const viagensUrbanasDaLinha = (sigaMveId) =>
  mysql(
    `select concat_ws('|', ${COLUNAS_VIAGEM('urbana', 'local_descarga_pavimento_urbana_id')}, carreteiro_urbana_descarga_bairro, carreteiro_urbana_descarga_chapa_apontador) from mvt_carreteiro_urbana where carreteiro_urbana_mvt_mve_id = ${sigaMveId ?? 0} order by carreteiro_urbana_id`
  )
    .split('\n')
    .filter(Boolean)

// dá ou tira uma permissão do apontador01 (usuário 1) no SIGA
const permissao = (acao, id) =>
  mysql(
    acao === 'delete'
      ? `delete from sys_usuario_tem_permissao where usuario_tem_permissao_usuario_id = 1 and usuario_tem_permissao_permissao_id = ${id}`
      : `insert into sys_usuario_tem_permissao (usuario_tem_permissao_usuario_id, usuario_tem_permissao_empresa_id, usuario_tem_permissao_permissao_id) select 1, 1, ${id} from dual where not exists (select 1 from sys_usuario_tem_permissao where usuario_tem_permissao_usuario_id = 1 and usuario_tem_permissao_permissao_id = ${id})`
  )

async function roteiro() {
  // ── preparo ──
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${URL}/functions/v1/siga-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    }).catch(() => null)
    if (r?.status === 400) break
    await new Promise((ok) => setTimeout(ok, 3000))
  }
  sql('delete from integracao_login_tentativa')
  god = (
    await (
      await fetch(`${URL}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { apikey: ANON, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'god@infrawork.local', password: 'InfraWork-local-2026' })
      })
    ).json()
  ).access_token
  const apt = (
    await (
      await fetch(`${URL}/functions/v1/siga-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: ANON },
        body: JSON.stringify({ usuario: 'apontador01', senha: 'senha-certa' })
      })
    ).json()
  ).access_token
  const SERVICO = chaveDeServico()
  check(
    'preparo: god e apontador com sessão, e a chave de serviço local',
    !!god && !!apt && !!SERVICO
  )
  if (!god || !apt || !SERVICO) return
  // a função recém-copiada pode responder 502 na primeira chamada, enquanto o runtime a carrega
  for (let i = 0; i < 8; i++) {
    const r = await campo(apt, 'carreteiro_pendentes')
    if (r.status < 500 || r.j?.error?.code) break
    await new Promise((ok) => setTimeout(ok, 2500))
  }
  // o roteiro não apaga o que não criou: se o caminhão de teste já tem linha, viagem ou ficha esperando, para aqui
  const sobras = [
    mysql(
      `select concat('mvt_mve ', mve_id) from mvt_mve where mve_deletado = 'N' and mve_mve_id = ${CAMINHAO} and mve_dt_movimentacao >= '${primeiroDia}'`
    ),
    mysql(
      "select concat('viagem de frota própria ', carreteiro_rodoviario_id) from mvt_carreteiro_rodoviario where carreteiro_rodoviario_mvt_mve_id is not null union all select concat('viagem urbana de frota própria ', carreteiro_urbana_id) from mvt_carreteiro_urbana where carreteiro_urbana_mvt_mve_id is not null"
    ),
    sql(
      `select 'ficha ' || estado || ' ' || id from integracao_documento where obra_id = '${OBRA}' and tipo = 'carreteiro' and estado in ('aguardando', 'recusado')`
    )
  ]
    .filter(Boolean)
    .join('\n')
  if (sobras) {
    check(
      'preparo: o caminhão de teste está sem lançamento no mês e sem ficha esperando',
      false,
      `sobrou de outro teste: ${sobras.replace(/\n/g, ', ')}. Apague e rode de novo.`
    )
    return
  }
  const [mc, mp] = sql(
    `select gravacao_carreteiro, gravacao_parte_diaria from integracao_obra where obra_id = '${OBRA}'`
  ).split('|')
  modoOriginal.carreteiro = mc
  modoOriginal.parte_diaria = mp
  tirarSemente()
  mysql(
    `insert into mvt_carreteiro (carreteiro_mve_id, carreteiro_obra_id, carreteiro_dt_movimentacao, carreteiro_ficha, carreteiro_medicao_gerada, carreteiro_cadastrador_nome, carreteiro_cadastrador_dh, carreteiro_deletado) values (501, 1, '${hoje.slice(0, 4)}-01-16', '55555', 'N', '${QUEM_SEMEIA}', now(), 'N')`
  )
  const inicio = viagensProprias()
  const sincronizar = () => pedir(SERVICO, { acao: 'sincronizar' }, 'siga')

  // ── listas e conferência (respondem com o módulo desligado) ──
  check(
    'o god desliga o Carreteiro e liga a Parte Diária da obra',
    (await definirModo('carreteiro', 'desligada')) < 300 &&
      (await definirModo('parte_diaria', 'ligada')) < 300
  )
  const cam = await campo(apt, 'carreteiro_caminhoes', { obra_siga_id: 1, dt: hoje })
  const proprio = cam.j.caminhoes?.find((c) => c.id === CAMINHAO)
  check(
    'caminhões: os de terceiro do chefe e o da frota própria, que vem marcado, com a placa e a capacidade de carga',
    cam.status === 200 &&
      cam.j.caminhoes?.map((c) => `${c.id}:${c.proprio}`).join(',') ===
        '501:false,502:false,601:true' &&
      proprio?.prefixo === 'CB-10' &&
      proprio?.placa === 'PRO1P10' &&
      proprio?.capacidadeCarga === 12,
    `${cam.status} ${curto(cam.j.caminhoes)}`
  )
  const srv = await campo(apt, 'carreteiro_servicos', { mve_id: CAMINHAO, dt: hoje })
  check(
    'serviços do caminhão próprio: os do contrato de produção (o de locação não entra), com a marca de volume travado e a capacidade do caminhão',
    srv.status === 200 &&
      srv.j.servicos
        ?.map(
          (s) =>
            `${s.id}:${s.contratoItemId}:${s.contratoPreco}:${s.bloqueioCubagem}:${s.capacidadeCarga}`
        )
        .join(',') === '904:1009:2.8:true:12,901:1006:2.4:false:12',
    `${srv.status} ${curto(srv.j.servicos)}`
  )
  const pre = await campo(apt, 'carreteiro_precheck', {
    obra_siga_id: 1,
    mve_id: CAMINHAO,
    dt: hoje
  })
  const preMaquina = await campo(apt, 'carreteiro_precheck', {
    obra_siga_id: 1,
    mve_id: MAQUINA,
    dt: hoje
  })
  check(
    'conferência: o caminhão próprio passa e avisa que a parte diária ainda não foi lançada; a máquina só de locação é barrada',
    pre.status === 200 &&
      pre.j.ok === true &&
      pre.j.proprio === true &&
      pre.j.chefe?.id === 2 &&
      pre.j.avisos?.some((a) => a.includes('ainda não foi lançada') && a.includes(br(hoje))) &&
      preMaquina.j.ok === false &&
      preMaquina.j.proprio === true &&
      preMaquina.j.bloqueios?.[0]?.code === 'MVE_SEM_CONTRATO_OU_PERMISSAO',
    `${curto(pre.j)} / ${curto(preMaquina.j.bloqueios)}`
  )
  // As viagens do caminhão próprio saem da linha do dia, na tela MVE do SIGA: a permissão que vale é a do formulário
  // dela (Inserir, 190), e não a da tela Carreteiros (197).
  permissao('delete', 197)
  const preSemCarreteiro = await campo(apt, 'carreteiro_precheck', {
    obra_siga_id: 1,
    mve_id: CAMINHAO,
    dt: hoje
  })
  permissao('insert', 197)
  permissao('delete', 190)
  const preSemMve = await campo(apt, 'carreteiro_precheck', {
    obra_siga_id: 1,
    mve_id: CAMINHAO,
    dt: hoje
  })
  permissao('insert', 190)
  check(
    'permissão do caminhão próprio: a do formulário da MVE; sem ela a conferência diz o que falta, e a da tela Carreteiros não é exigida',
    preSemCarreteiro.j.ok === true &&
      preSemMve.j.ok === false &&
      preSemMve.j.bloqueios?.[0]?.code === 'SEM_PERMISSAO_METODO' &&
      /tela MVE/.test(preSemMve.j.bloqueios[0].message ?? ''),
    `${curto(preSemCarreteiro.j.bloqueios)} / ${curto(preSemMve.j.bloqueios)}`
  )

  // ── módulo desligado ──
  const f0 = ficha([viagem()])
  const desl = await enviar(apt, f0)
  check(
    'módulo desligado: a ficha do caminhão próprio é recusada',
    desl.status === 403 && desl.j.error?.code === 'MODULO_DESLIGADO',
    `${desl.status} ${desl.j.error?.code}`
  )

  // ── simulação sem a linha do dia ──
  check('o god põe o Carreteiro em simulação', (await definirModo('carreteiro', 'simulacao')) < 300)
  const s1 = ficha([
    viagem({ cargaHora: '05:10', descargaHora: '05:40' }),
    viagem({ cargaHora: '05:50', descargaHora: '06:10', volume: 12.5 })
  ])
  const sim1 = await enviar(apt, s1)
  const docSim1 = doc(
    s1.id,
    "estado, rotulo, jsonb_array_length(enviado->'viagens'), enviado->'viagens'->0->'calc'->>'vpgcar', enviado->'viagens'->0->>'contratoItemId', enviado->'cabecalho'->>'aguardaria', enviado->'cabecalho'->>'chefeEquipeNome'"
  )
  check(
    'simulação sem a linha do dia: confere e calcula (10 × DT 3 × 2,40 = 72,00; ficha 162,00), diz que ficaria esperando, e nada é gravado nem fica esperando',
    sim1.status === 200 &&
      sim1.j.ok === true &&
      sim1.j.proprio === true &&
      sim1.j.simulado === true &&
      sim1.j.aguardariaParteDiaria === true &&
      sim1.j.aguardandoParteDiaria === undefined &&
      sim1.j.motivo === SEM_LINHA(hoje) &&
      sim1.j.sigaMveId === null &&
      sim1.j.valorFicha === 162 &&
      sim1.j.viagensInseridas === 2 &&
      docSim1 ===
        `simulado|${br(hoje)} · CB-10 (frota própria) · 2 viagens|2|72|1006|${SEM_LINHA(hoje)}|Chefe Administrativo` &&
      viagensProprias() === inicio,
    `${sim1.status} ${curto(sim1.j, 320)} | ${docSim1} | ${viagensProprias()}`
  )

  // ── ligada, sem a linha do dia: a ficha fica esperando ──
  check('o god liga o Carreteiro', (await definirModo('carreteiro', 'ligada')) < 300)
  // a primeira viagem leva o equipamento de carga (a escavadeira ES-12, 701); a segunda fica em branco
  const f1 = ficha([
    viagem({ equipamentoCargaId: 701 }),
    viagem({ cargaHora: '08:20', descargaHora: '08:55', volume: 12.5 })
  ])
  const esp = await enviar(apt, f1)
  const docEsp = doc(
    f1.id,
    "estado, rotulo, enviado->'espera'->'usuario'->>'sub', enviado->'espera'->'usuario'->>'nome', enviado->'espera'->>'motivo', jsonb_array_length(enviado->'viagens'), (capturado_em is not null)::text, payload->>'mveId', data"
  )
  check(
    'ligado, sem a parte diária do dia: o envio é ACEITO e fica esperando, com o motivo; nada vai para o SIGA',
    esp.status === 200 &&
      esp.j.ok === true &&
      esp.j.proprio === true &&
      esp.j.aguardandoParteDiaria === true &&
      esp.j.motivo === SEM_LINHA(hoje) &&
      esp.j.viagensInseridas === 0 &&
      esp.j.appUuid === f1.id &&
      esp.j.tipo === 'R' &&
      viagensProprias() === inicio &&
      linhasDoDia(hoje) === 0,
    `${esp.status} ${curto(esp.j)} | ${viagensProprias()}`
  )
  check(
    'registro da espera: a ficha, a hora da captura e o usuário do SIGA de quem lançou (o que é preciso para gravar depois)',
    docEsp ===
      `aguardando|${br(hoje)} · CB-10 (frota própria) · 2 viagens|1|${QUEM}|${SEM_LINHA(hoje)}|2|true|601|${hoje}`,
    docEsp
  )
  const espDeNovo = await enviar(apt, f1)
  check(
    'reenvio do mesmo id enquanto espera: continua esperando, sem duplicar o registro',
    espDeNovo.status === 200 &&
      espDeNovo.j.aguardandoParteDiaria === true &&
      doc(f1.id, 'estado') === 'aguardando' &&
      viagensProprias() === inicio,
    `${espDeNovo.status} ${curto(espDeNovo.j, 160)}`
  )
  const pend1 = await campo(apt, 'carreteiro_pendentes', { ids: [f1.id] })
  check(
    'lista do apontador: a ficha aparece como guardada no servidor, com o motivo',
    pend1.status === 200 &&
      pend1.j.pendentes?.length === 1 &&
      pend1.j.pendentes[0].id === f1.id &&
      pend1.j.pendentes[0].motivo === SEM_LINHA(hoje) &&
      pend1.j.pendentes[0].viagens === 2 &&
      pend1.j.pendentes[0].mveId === CAMINHAO &&
      pend1.j.pendentes[0].rotulo?.includes('CB-10') &&
      pend1.j.recusadas?.length === 0 &&
      pend1.j.gravadas?.length === 0,
    `${pend1.status} ${curto(pend1.j, 320)}`
  )

  // ── a parte diária do mesmo caminhão: a ficha entra sozinha ──
  // 1ª linha do dia improdutiva (dia parado não tem viagem): a ficha continua esperando, com o motivo novo
  const p1 = await enviarParteDiaria(
    apt,
    parteDiaria(
      [linha({ servicoExecutadoId: 921, medicaoTermino: 45000, hInicio: '06:00', hFim: '07:00' })],
      { modo: 'DIA_NOVO' }
    )
  )
  const L1 = p1.j.sigaMveIds?.[0]
  check(
    'parte diária com a linha parada (improdutividade): a ficha continua esperando, agora por uma fração produtiva',
    p1.status === 200 &&
      p1.j.fichasDeViagens?.anexadas === 0 &&
      p1.j.fichasDeViagens?.aguardando === 1 &&
      doc(f1.id, "estado, resposta->>'motivo', enviado->'espera'->>'motivo'") ===
        `aguardando|${IMPRODUTIVA}|${IMPRODUTIVA}` &&
      viagensProprias() === inicio,
    `${p1.status} ${curto(p1.j, 300)} | ${doc(f1.id, "estado, resposta->>'motivo'")}`
  )
  const numero1 = proximoNumero(1)
  const p2 = await enviarParteDiaria(
    apt,
    parteDiaria([linha({ medicaoTermino: 45120, hInicio: '07:00', hFim: '09:00' })])
  )
  const L2 = p2.j.sigaMveIds?.[0]
  const v2 = viagensDaLinha(L2)
  check(
    'parte diária com a fração produtiva: na mesma requisição a ficha que esperava entra na linha',
    p2.status === 200 &&
      p2.j.ok === true &&
      p2.j.fichasDeViagens?.anexadas === 1 &&
      p2.j.fichasDeViagens?.aguardando === 0 &&
      v2.length === 2,
    `${p2.status} ${curto(p2.j, 300)} | viagens na linha ${v2.length}`
  )
  check(
    'SIGA: as viagens são filhas da linha do dia (mvt_mve), sem ficha em mvt_carreteiro, com o item de contrato de produção e os cálculos do SIGA (DT calculado 3, pago 3, valor 72,00) e quem lançou; o equipamento de carga informado na ficha que esperava vai em carreteiro_rodoviario_mve_id, e o que ficou em branco, NULL',
    v2[0] ===
      `sem|${L2}|701|901|1006|301|401|N|10.00|07:10|07:40|1|30.00|3.0000|3.0000|72.00|${QUEM}|1|N|100|150|13.0000` &&
      v2[1] ===
        `sem|${L2}|sem|901|1006|301|401|N|12.50|08:20|08:55|1|37.50|3.0000|3.0000|90.00|${QUEM}|1|N|100|150|15.5000` &&
      viagensProprias().split('/')[2] === inicio.split('/')[2],
    `${v2.join(' ; ')} | ${viagensProprias()}`
  )
  const maiorDosTerceiros = mysql(
    `select max(cast(carreteiro_ficha as unsigned)) from mvt_carreteiro where carreteiro_obra_id = 1 and year(carreteiro_dt_movimentacao) = ${hoje.slice(0, 4)}`
  )
  check(
    'SIGA: a linha do dia recebe o número da ficha (o próximo da série da frota própria da obra no ano, sem olhar as fichas de terceiro, que estão em 55555) e o tipo, e a linha parada fica como estava',
    linhaNoSiga(L2) === `601|1|913|${numero1}|N|${QUEM}|N` &&
      linhaNoSiga(L1) === '601|1|921|sem|sem|sem|N' &&
      maiorDosTerceiros === '55555' &&
      Number(numero1) < 55555,
    `${linhaNoSiga(L2)} (esperado nº ${numero1}; terceiros em ${maiorDosTerceiros}) / ${linhaNoSiga(L1)}`
  )
  const docF1 = doc(
    f1.id,
    "estado, resposta->>'sigaMveId', resposta->>'numeroFicha', resposta->>'valorFicha', resposta->>'viagensInseridas', resposta->>'proprio', enviado->'cabecalho'->>'sigaMveId', jsonb_array_length(enviado->'viagens')"
  )
  check(
    'registro no InfraWork: a ficha passa a enviada, com a linha, o número e o valor da ficha',
    docF1 === `enviado|${L2}|${numero1}|162|2|true|${L2}|2`,
    docF1
  )
  const pend2 = await campo(apt, 'carreteiro_pendentes', { ids: [f1.id] })
  check(
    'lista do apontador: a ficha sai das que esperam e volta como gravada, com o número',
    pend2.j.pendentes?.length === 0 &&
      pend2.j.gravadas?.length === 1 &&
      pend2.j.gravadas[0].id === f1.id &&
      pend2.j.gravadas[0].resposta?.numeroFicha === numero1,
    curto(pend2.j, 300)
  )

  // ── reenvio sem duplicar ──
  const deNovo = await enviar(apt, f1)
  const outroId = ficha(f1.viagens.map((v) => ({ ...v, id: crypto.randomUUID() })))
  const mesmoConteudo = await enviar(apt, outroId)
  check(
    'reenvio pelo id (devolve a resposta guardada) e pelo conteúdo (outra ficha com as mesmas viagens): não grava de novo',
    deNovo.status === 200 &&
      deNovo.j.jaGravado === true &&
      deNovo.j.sigaMveId === L2 &&
      deNovo.j.numeroFicha === numero1 &&
      mesmoConteudo.status === 200 &&
      mesmoConteudo.j.jaGravado === true &&
      mesmoConteudo.j.proprio === true &&
      mesmoConteudo.j.sigaMveId === L2 &&
      mesmoConteudo.j.numeroFicha === numero1 &&
      doc(outroId.id, 'estado') === 'enviado' &&
      viagensDaLinha(L2).length === 2,
    `${curto(deNovo.j, 160)} / ${curto(mesmoConteudo.j, 160)} / ${viagensDaLinha(L2).length}`
  )

  // ── simulação com a linha do dia já lançada ──
  await definirModo('carreteiro', 'simulacao')
  // fração lançada com o número da ficha de papel (como um app antigo mandaria): com o Carreteiro fora de "ligada"
  // a parte diária não tenta anexar nada
  const p3 = await enviarParteDiaria(
    apt,
    parteDiaria([
      linha({
        medicaoTermino: 45200,
        hInicio: '09:00',
        hFim: '10:00',
        ficha: '00077'
      })
    ])
  )
  const L3 = p3.j.sigaMveIds?.[0]
  const s2 = ficha([viagem({ cargaHora: '05:15', descargaHora: '05:45' })])
  const sim2 = await enviar(apt, s2)
  check(
    'simulação com a linha lançada: diz em qual linha a ficha entraria e com que número (o que já está na linha), sem gravar',
    p3.status === 200 &&
      p3.j.fichasDeViagens === undefined &&
      sim2.status === 200 &&
      sim2.j.simulado === true &&
      sim2.j.aguardariaParteDiaria === false &&
      sim2.j.sigaMveId === L3 &&
      sim2.j.numeroFicha === '00077' &&
      sim2.j.valorFicha === 72 &&
      doc(s2.id, "estado, enviado->'cabecalho'->>'sigaMveId'") === `simulado|${L3}` &&
      viagensDaLinha(L3).length === 0 &&
      linhaNoSiga(L3) === '601|1|913|00077|sem|sem|N',
    `${p3.status} ${curto(p3.j.fichasDeViagens)} / ${sim2.status} ${curto(sim2.j, 240)} / ${linhaNoSiga(L3)}`
  )
  const pre2 = await campo(apt, 'carreteiro_precheck', {
    obra_siga_id: 1,
    mve_id: CAMINHAO,
    dt: hoje
  })
  check(
    'conferência com a linha lançada: avisa que as viagens entram na parte diária do dia',
    pre2.j.ok === true && pre2.j.avisos?.some((a) => a.includes('(já lançada)')),
    curto(pre2.j.avisos)
  )

  // ── ligada, com a linha já lançada: entra na hora ──
  await definirModo('carreteiro', 'ligada')
  const f2 = ficha([viagem({ cargaHora: '09:10', descargaHora: '09:40' })])
  const direto = await enviar(apt, f2)
  const v3 = viagensDaLinha(L3)
  check(
    'ficha com a linha do dia já lançada: entra na hora, na linha livre, e mantém o número que a linha já tinha',
    direto.status === 200 &&
      direto.j.ok === true &&
      direto.j.proprio === true &&
      direto.j.aguardandoParteDiaria === undefined &&
      direto.j.sigaMveId === L3 &&
      direto.j.viagensInseridas === 1 &&
      direto.j.numeroFicha === '00077' &&
      direto.j.valorFicha === 72 &&
      direto.j.fichaConcreto === 'N' &&
      v3.length === 1 &&
      v3[0].startsWith(`sem|${L3}|sem|901|1006|301|401|N|10.00|09:10|09:40|1|30.00|`) &&
      linhaNoSiga(L3) === `601|1|913|00077|N|${QUEM}|N` &&
      doc(f2.id, "estado, resposta->>'sigaMveId'") === `enviado|${L3}`,
    `${direto.status} ${curto(direto.j)} | ${v3.join(' ; ')} | ${linhaNoSiga(L3)}`
  )

  // ── todas as linhas ocupadas: espera uma fração ──
  const f3 = ficha([viagem({ cargaHora: '10:10', descargaHora: '10:40' })])
  const ocupadas = await enviar(apt, f3)
  check(
    'linhas do dia já com ficha: a nova ficha espera uma fração',
    ocupadas.status === 200 &&
      ocupadas.j.aguardandoParteDiaria === true &&
      ocupadas.j.motivo === OCUPADAS &&
      doc(f3.id, 'estado') === 'aguardando',
    `${ocupadas.status} ${curto(ocupadas.j)}`
  )
  await definirModo('carreteiro', 'simulacao')
  const esperaEmSimulacao = await enviar(apt, f3)
  await definirModo('carreteiro', 'ligada')
  check(
    'ficha que já espera não vira simulação se o módulo mudar de modo',
    esperaEmSimulacao.status === 200 &&
      esperaEmSimulacao.j.aguardandoParteDiaria === true &&
      esperaEmSimulacao.j.simulado === undefined &&
      doc(f3.id, 'estado') === 'aguardando',
    `${esperaEmSimulacao.status} ${curto(esperaEmSimulacao.j, 160)}`
  )

  // ── a rodada automática (função siga, ação sincronizar, com a chave de serviço) ──
  const semLinhaNova = await sincronizar()
  check(
    'rodada automática sem linha nova: a leitura da produção segue e a ficha continua esperando',
    semLinhaNova.status === 200 &&
      semLinhaNova.j.ok === true &&
      semLinhaNova.j.obras?.find((o) => o.obra_id === OBRA)?.ok === true &&
      semLinhaNova.j.frota_propria?.anexadas === 0 &&
      semLinhaNova.j.frota_propria?.aguardando >= 1 &&
      doc(f3.id, 'estado') === 'aguardando',
    `${semLinhaNova.status} ${curto(semLinhaNova.j, 320)}`
  )
  // a fração é lançada no SIGA web, já com um número de ficha
  const L4 = linhaPeloSigaWeb(hoje, 45200, 45230, { ficha: "'00900'" })
  const rodada = await sincronizar()
  const daObra = rodada.j.obras?.find((o) => o.obra_id === OBRA)
  const v4 = viagensDaLinha(L4)
  check(
    'rodada automática com a linha lançada no SIGA web: a ficha que esperava entra nela, e o resumo conta',
    rodada.status === 200 &&
      daObra?.ok === true &&
      daObra?.frota_propria?.anexadas === 1 &&
      rodada.j.frota_propria?.anexadas === 1 &&
      v4.length === 1 &&
      v4[0].startsWith(`sem|${L4}|sem|901|1006|301|401|N|10.00|10:10|10:40|1|30.00|`) &&
      linhaNoSiga(L4) === `601|1|913|00900|N|${QUEM}|N` &&
      doc(f3.id, "estado, resposta->>'sigaMveId', resposta->>'numeroFicha'") ===
        `enviado|${L4}|00900`,
    `${rodada.status} ${curto(rodada.j, 360)} | ${v4.join(' ; ')} | ${linhaNoSiga(L4)} | ${doc(f3.id, "estado, resposta->>'numeroFicha'")}`
  )
  const resumoDaObra = sql(
    `select ultimo_sync_ok, ultimo_sync_resumo->'frota_propria'->>'anexadas' from integracao_obra where obra_id = '${OBRA}'`
  )
  check(
    'o resumo da última leitura da obra guarda o que entrou',
    resumoDaObra === 't|1',
    resumoDaObra
  )

  // ── dois envios ao mesmo tempo da mesma ficha (resposta perdida e reenvio) com uma linha livre ──
  const p6 = await enviarParteDiaria(
    apt,
    parteDiaria([linha({ medicaoTermino: 45300, hInicio: '12:00', hFim: '13:00' })])
  )
  const L6 = p6.j.sigaMveIds?.[0]
  const fa = ficha([viagem({ cargaHora: '13:10', descargaHora: '13:40' })])
  const fb = ficha(fa.viagens.map((v) => ({ ...v, id: crypto.randomUUID() })))
  const [ra, rb] = await Promise.all([enviar(apt, fa), enviar(apt, fb)])
  check(
    'dois envios ao mesmo tempo com as mesmas viagens: um grava, o outro é reconhecido; a série de fichas da frota própria segue da maior (00900 → 00901)',
    p6.status === 200 &&
      ra.status === 200 &&
      rb.status === 200 &&
      [ra.j.jaGravado === true, rb.j.jaGravado === true].filter(Boolean).length === 1 &&
      ra.j.sigaMveId === L6 &&
      rb.j.sigaMveId === L6 &&
      ra.j.numeroFicha === '00901' &&
      rb.j.numeroFicha === '00901' &&
      viagensDaLinha(L6).length === 1,
    `${ra.status} ${curto(ra.j, 170)} / ${rb.status} ${curto(rb.j, 170)} / ${viagensDaLinha(L6).length}`
  )

  // ── ficha urbana do caminhão próprio ──
  const numeroU = proximoNumero(2)
  const p5 = await enviarParteDiaria(
    apt,
    parteDiaria([
      linha({
        obraId: 2,
        servicoExecutadoId: 923,
        medicaoTermino: 45360,
        hInicio: '15:00',
        hFim: '16:00'
      })
    ])
  )
  const L5 = p5.j.sigaMveIds?.[0]
  const fu = ficha(
    [
      {
        id: crypto.randomUUID(),
        servicoExecutadoId: 901,
        servicoExecutadoNome: 'Transporte de material de jazida',
        mveId: CAMINHAO,
        localCargaId: 301,
        cargaHora: '15:10',
        cargaDtFixo: 4,
        localDescargaId: 451,
        descargaHora: '15:40',
        descargaBairro: 'Centro',
        descargaRua: 'Rua das Acácias',
        concreto: 'N',
        volume: 8,
        equipamentoCargaId: 704
      }
    ],
    { tipo: 'U', obraId: 2 }
  )
  const urb = await enviar(apt, fu)
  const vu = viagensUrbanasDaLinha(L5)
  check(
    'ficha urbana do caminhão próprio: a viagem vai para mvt_carreteiro_urbana, filha da linha do dia da obra urbana (DT calculado = DT fixo; 8 × 4 × 2,40 = 76,80), com o equipamento de carga em carreteiro_urbana_mve_id',
    p5.status === 200 &&
      urb.status === 200 &&
      urb.j.proprio === true &&
      urb.j.sigaMveId === L5 &&
      urb.j.numeroFicha === numeroU &&
      urb.j.valorFicha === 76.8 &&
      vu.length === 1 &&
      vu[0] ===
        `sem|${L5}|704|901|1006|301|451|N|8.00|15:10|15:40|1|32.00|4.0000|4.0000|76.80|${QUEM}|1|N|Centro|000000` &&
      linhaNoSiga(L5) === `601|2|923|${numeroU}|N|${QUEM}|N`,
    `${p5.status} ${curto(p5.j.error)} / ${urb.status} ${curto(urb.j)} | ${vu.join(' ; ')} | ${linhaNoSiga(L5)} (esperado nº ${numeroU})`
  )

  // ── serviço com a cubagem travada: o volume gravado é a capacidade do caminhão ──
  const numeroT = proximoNumero(1)
  const p7 = await enviarParteDiaria(
    apt,
    parteDiaria([linha({ medicaoTermino: 45400, hInicio: '16:00', hFim: '17:00' })])
  )
  const L7 = p7.j.sigaMveIds?.[0]
  const fT = ficha([
    viagem({
      servicoExecutadoId: 904,
      servicoExecutadoNome: 'Transporte de cascalho',
      cargaHora: '16:10',
      descargaHora: '16:40',
      cargaDtFixo: null,
      volume: 5
    })
  ])
  const travada = await enviar(apt, fT)
  const vT = viagensDaLinha(L7)
  const dtFixoT = mysql(
    `select ifnull(carreteiro_rodoviario_carga_dt_fixo, 'NULL') from mvt_carreteiro_rodoviario where carreteiro_rodoviario_mvt_mve_id = ${L7 ?? 0}`
  )
  check(
    'caminhão próprio em serviço com a cubagem travada: o volume gravado é a capacidade do CB-10 (12,00), não os 5 que o app mandou (12 × 1 km × R$ 2,80 = 33,60), e o DT fixo que não veio vai NULL',
    p7.status === 200 &&
      travada.status === 200 &&
      travada.j.sigaMveId === L7 &&
      travada.j.numeroFicha === numeroT &&
      travada.j.valorFicha === 33.6 &&
      vT.length === 1 &&
      vT[0] ===
        `sem|${L7}|sem|904|1009|301|401|N|12.00|16:10|16:40|1|12.00|1.0000|1.0000|33.60|${QUEM}|1|N|100|150|13.0000` &&
      dtFixoT === 'NULL' &&
      doc(fT.id, "enviado->'viagens'->0->>'volume', enviado->'viagens'->0->>'volumeTravado'") ===
        '12|true',
    `${p7.status} ${curto(p7.j.error)} / ${travada.status} ${curto(travada.j)} | ${vT.join(' ; ')} | DT fixo ${dtFixoT}`
  )

  // ── recusas, com o código ──
  const antes = `${viagensProprias()}|${sql(`select count(*) from integracao_documento where obra_id = '${OBRA}'`)}`
  const rMaquina = await enviar(apt, ficha([viagem({ mveId: MAQUINA })], { mveId: MAQUINA }))
  const vRuim = viagem({ volume: 0, cargaHora: '16:10', descargaHora: '16:40' })
  const rViagem = await enviar(apt, ficha([vRuim]))
  const rServico = await enviar(
    apt,
    ficha([
      viagem({
        servicoExecutadoId: 903,
        servicoExecutadoNome: 'Transporte de brita',
        cargaHora: '16:20',
        descargaHora: '16:50'
      })
    ])
  )
  const rTipo = await enviar(
    apt,
    ficha([viagem({ cargaHora: '16:30', descargaHora: '16:55' })], { obraId: 2 })
  )
  const rProjeto = await enviar(
    apt,
    ficha([viagem({ cargaHora: '16:35', descargaHora: '16:56' })], { obraId: 3 })
  )
  const vMista = viagem({ cargaHora: '16:45', descargaHora: '16:58', concreto: 'S', nf: '123' })
  const rMista = await enviar(
    apt,
    ficha([viagem({ cargaHora: '16:40', descargaHora: '16:57' }), vMista])
  )
  const rIdEmUso = await enviar(apt, {
    ...ficha([viagem({ cargaHora: '16:50', descargaHora: '16:59' })]),
    id: criadas.partes[0]
  })
  const vSemEquipamento = viagem({ cargaHora: '16:52', descargaHora: '16:59', equipamentoCargaId: 999999 })
  const rEquipamento = await enviar(apt, ficha([vSemEquipamento]))
  const rRuim = await enviar(apt, { id: 'x' })
  check(
    'recusas na hora, com o código: equipamento próprio que não é caminhão com produção, viagem inválida (com a viagem e o campo), serviço sem contrato de produção, tipo diferente da obra, obra de outro projeto, viagens com e sem NF na mesma ficha, id usado em outro lançamento, equipamento de carga fora do cadastro do SIGA (com a viagem e o campo) e ficha malformada',
    rMaquina.status === 422 &&
      rMaquina.j.error?.code === 'MVE_SEM_CONTRATO_OU_PERMISSAO' &&
      rViagem.status === 422 &&
      rViagem.j.error?.code === 'VIAGEM_INVALIDA' &&
      rViagem.j.error.viagemId === vRuim.id &&
      rViagem.j.error.campo === 'volume' &&
      rServico.status === 422 &&
      rServico.j.error?.code === 'SEM_CONTRATO_VIGENTE' &&
      rServico.j.error.campo === 'servico' &&
      rTipo.status === 422 &&
      rTipo.j.error?.code === 'TIPO_DIFERENTE_DA_OBRA' &&
      rProjeto.status === 403 &&
      rProjeto.j.error?.code === 'PROJETO_NAO_AUTORIZADO' &&
      rMista.status === 422 &&
      rMista.j.error?.code === 'FICHA_CONCRETO_MISTA' &&
      rMista.j.error.viagemId === vMista.id &&
      rIdEmUso.status === 409 &&
      rIdEmUso.j.error?.code === 'ID_EM_USO' &&
      rEquipamento.status === 422 &&
      rEquipamento.j.error?.code === 'EQUIPAMENTO_CARGA_INVALIDO' &&
      rEquipamento.j.error.viagemId === vSemEquipamento.id &&
      rEquipamento.j.error.campo === 'equipamentoCarga' &&
      rRuim.status === 400 &&
      rRuim.j.error?.code === 'VALIDATION_ERROR',
    `${rMaquina.status} ${rMaquina.j.error?.code} / ${rViagem.status} ${curto(rViagem.j.error, 120)} / ${rServico.status} ${rServico.j.error?.code} / ${rTipo.status} ${rTipo.j.error?.code} / ${rProjeto.status} ${rProjeto.j.error?.code} / ${rMista.status} ${rMista.j.error?.code} / ${rIdEmUso.status} ${rIdEmUso.j.error?.code} / ${rEquipamento.status} ${rEquipamento.j.error?.code} / ${rRuim.status} ${rRuim.j.error?.code}`
  )
  const depois = `${viagensProprias()}|${sql(`select count(*) from integracao_documento where obra_id = '${OBRA}'`)}`
  check('nenhuma recusa gravou nem registrou nada', antes === depois, `${antes} → ${depois}`)

  // ── a espera que termina sem gravar: expiração e recusa do SIGA na hora de anexar ──
  const f5 = ficha([viagem()], { dtMovimentacao: ontem })
  const f6 = ficha([viagem({ cargaHora: '09:10', descargaHora: '09:40' })], {
    dtMovimentacao: ontem
  })
  const e5 = await enviar(apt, f5)
  const e6 = await enviar(apt, f6)
  check(
    'fichas de ontem, sem a parte diária de ontem: ficam esperando',
    e5.j.aguardandoParteDiaria === true &&
      e5.j.motivo === SEM_LINHA(ontem) &&
      e6.j.aguardandoParteDiaria === true,
    `${e5.status} ${curto(e5.j, 140)} / ${e6.status} ${curto(e6.j, 140)}`
  )
  sql(
    `update integracao_documento set created_at = now() - interval '61 days' where id = '${f5.id}'`
  )
  const rodadaExp = await sincronizar()
  const docExp = doc(
    f5.id,
    "estado, resposta->'error'->>'code', resposta->'error'->>'message', resposta->>'ok', jsonb_array_length(enviado->'viagens')"
  )
  check(
    'expiração: 60 dias guardada sem a parte diária do dia, a ficha passa a "recusado" com o motivo (e continua com as viagens à vista); a outra segue esperando',
    rodadaExp.status === 200 &&
      rodadaExp.j.frota_propria?.recusadas === 1 &&
      rodadaExp.j.frota_propria?.aguardando === 1 &&
      docExp === 'recusado|EXPIRADA|Expirou: 60 dias sem a parte diária do dia.|false|1' &&
      doc(f6.id, 'estado') === 'aguardando',
    `${rodadaExp.status} ${curto(rodadaExp.j.frota_propria)} | ${docExp} | ${doc(f6.id, 'estado')}`
  )
  // a parte diária de ontem aparece (lançada no SIGA web) já com a medição do mês gerada
  linhaPeloSigaWeb(ontem, 44900, 45000, { gerada: 'S' })
  const pend3 = await campo(apt, 'carreteiro_pendentes', { ids: [f5.id, f6.id] })
  const docGerada = doc(f6.id, "estado, resposta->'error'->>'code'")
  check(
    'recusa do SIGA na hora de anexar (medição do mês gerada): a ficha deixa de esperar e fica "recusado", e a lista do apontador mostra as duas com o motivo',
    pend3.status === 200 &&
      pend3.j.reprocessadas?.recusadas === 1 &&
      docGerada === 'recusado|MEDICAO_GERADA' &&
      pend3.j.pendentes?.length === 0 &&
      pend3.j.recusadas
        ?.map((x) => x.id)
        .sort()
        .join(',') === [f5.id, f6.id].sort().join(',') &&
      pend3.j.recusadas.find((x) => x.id === f5.id)?.resultado ===
        'Expirou: 60 dias sem a parte diária do dia.' &&
      pend3.j.recusadas.find((x) => x.id === f6.id)?.resultado?.startsWith('MEDICAO_GERADA: ') &&
      pend3.j.gravadas?.length === 0,
    `${pend3.status} ${curto(pend3.j, 420)} | ${docGerada}`
  )
  const f7 = ficha([viagem({ cargaHora: '10:10', descargaHora: '10:40' })], {
    dtMovimentacao: ontem
  })
  const naHora = await enviar(apt, f7)
  check(
    'ficha nova para o dia com a medição gerada: recusada na hora (422), sem ficar esperando',
    naHora.status === 422 &&
      naHora.j.error?.code === 'MEDICAO_GERADA' &&
      doc(f7.id, 'estado') === '',
    `${naHora.status} ${curto(naHora.j.error)} | ${doc(f7.id, 'estado')}`
  )
  // a ficha recusada pode ser lançada de novo com o mesmo id (corrigida no app): o conector avalia do zero
  const f5DeNovo = await enviar(apt, f5)
  check(
    'reenvio de uma ficha encerrada: é avaliada de novo (aqui, recusada na hora pela medição gerada) e o registro não volta a esperar',
    f5DeNovo.status === 422 &&
      f5DeNovo.j.error?.code === 'MEDICAO_GERADA' &&
      doc(f5.id, 'estado') === 'recusado',
    `${f5DeNovo.status} ${curto(f5DeNovo.j.error)} | ${doc(f5.id, 'estado')}`
  )

  // ── o que ficou ──
  const docs = sql(
    `select tipo, estado, count(*) from integracao_documento where id in (${criadas.docs.map((d) => `'${d}'`).join(',')}) group by 1, 2 order by 1, 2`
  ).replace(/\n/g, ' ')
  check(
    'registro no InfraWork: o que foi enviado, o que foi simulado e o que terminou sem gravar, por tipo',
    docs ===
      'carreteiro|enviado|8 carreteiro|recusado|2 carreteiro|simulado|2 parte_diaria_mve|enviado|6',
    docs
  )
  const [r0, u0, c0] = inicio.split('/').map(Number)
  const [r1, u1, c1] = viagensProprias().split('/').map(Number)
  check(
    'SIGA: 6 viagens rodoviárias e 1 urbana a mais, todas filhas de linha do dia, e nenhuma ficha nova em mvt_carreteiro',
    r1 === r0 + 6 && u1 === u0 + 1 && c1 === c0,
    `${inicio} → ${viagensProprias()}`
  )
}

try {
  await roteiro()
} catch (e) {
  falhas++
  console.log(`✗ o roteiro parou: ${e?.message ?? e}`)
} finally {
  // limpeza: só o que o roteiro criou, pelo número; e os módulos de volta ao que eram
  try {
    for (const id of [190, 197]) permissao('insert', id)
    tirarSemente()
    const mve = criadas.mve.filter((id) => Number.isInteger(id) && id > 0)
    if (mve.length)
      mysql(
        `delete from mvt_carreteiro_rodoviario where carreteiro_rodoviario_mvt_mve_id in (${mve.join(',')}); delete from mvt_carreteiro_urbana where carreteiro_urbana_mvt_mve_id in (${mve.join(',')}); delete from mvt_mve where mve_id in (${mve.join(',')})`
      )
    if (criadas.docs.length)
      sql(
        `delete from integracao_documento where id in (${criadas.docs.map((d) => `'${d}'`).join(',')})`
      )
    if (god && modoOriginal.carreteiro) await definirModo('carreteiro', modoOriginal.carreteiro)
    if (god && modoOriginal.parte_diaria)
      await definirModo('parte_diaria', modoOriginal.parte_diaria)
    console.log(
      `limpeza: ${mve.length} linha(s) de mvt_mve com as viagens delas e ${criadas.docs.length} registro(s) do roteiro apagados; Carreteiro de volta a "${modoOriginal.carreteiro ?? '?'}" e Parte Diária a "${modoOriginal.parte_diaria ?? '?'}"`
    )
  } catch (e) {
    falhas++
    console.log(`✗ a limpeza falhou: ${e?.message ?? e}`)
  }
}
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
