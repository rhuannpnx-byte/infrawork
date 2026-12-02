// Parte Diária pela função siga-campo, no stack local (cópia local do SIGA + login falso na 5599): listas, contexto,
// módulo desligado, simulação, gravação em mvt_mve e mvt_equipamento_pequeno com as colunas conferidas, frações,
// reenvio sem duplicar, cada recusa com o seu código, a equipe obrigatória em toda linha, o item de contrato de cada
// linha pelo projeto da obra (com os candidatos e o critério no registro do envio), o chefe do cadastro do
// equipamento quando o projeto não tem chefe na data e quem pode lançar pelo cadastro do SIGA (apoio sem chefe,
// permissão do formulário, administrador temporário). Confere também o pacote completo para uso sem sinal (versão 2)
// e, em cada estado do roteiro, que o contexto que o APARELHO monta com esse pacote (o código do app, empacotado por
// regras-do-app.mjs) é igual ao que o servidor responde em parte_diaria_contexto, para cada equipamento, hoje e
// ontem. Pede o mvt-local.sql aplicado (equipamentos 601, 701–708, 801 e 802). No fim apaga só o que criou, pelo
// número de cada linha, e repõe o cadastro que mudou.
import { execFileSync } from 'node:child_process'
import { compararContextos } from './regras-do-app.mjs'

const URL = 'http://127.0.0.1:56421'
const ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
const OBRA = process.argv[2]
if (!OBRA)
  throw new Error(
    'uso: node scripts/siga-local/parte-diaria-teste.mjs <obra do InfraWork ligada ao projeto 174>'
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
const pedir = async (token, corpo, funcao = 'siga-campo') => {
  const r = await fetch(`${URL}/functions/v1/${funcao}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${token}` },
    body: JSON.stringify(corpo)
  })
  return { status: r.status, j: await r.json().catch(() => ({})) }
}
const campo = (token, acao, extra = {}) => pedir(token, { acao, obra_id: OBRA, ...extra })
// Sem sinal o app não pergunta nada ao servidor: monta o contexto com o pacote guardado. Tem de dar o mesmo.
const aparelhoIgual = async (token, quando) => {
  const r = await compararContextos((acao, extra) => campo(token, acao, extra), [hoje, ontem])
  check(
    `sem sinal, ${quando}: o contexto montado no aparelho com o pacote é igual ao do servidor, em cada equipamento, hoje e ontem`,
    r.comparados > 0 && r.diferencas.length === 0,
    `${r.comparados} comparações${r.diferencas.length ? ` · ${r.diferencas.length} diferença(s): ${r.diferencas.slice(0, 3).join(' · ').slice(0, 700)}` : ''}`
  )
}
const curto = (v, n = 260) => (JSON.stringify(v) ?? '').slice(0, n)

// datas, no fuso de São Paulo (o do conector)
const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
const somar = (iso, dias) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + dias * 86_400_000).toISOString().slice(0, 10)
}
const br = (iso) => iso.split('-').reverse().join('/')
const ontem = somar(hoje, -1)
const primeiroDia = `${hoje.slice(0, 7)}-01`
const dia = Number(hoje.slice(8, 10))
const diasDoMes = new Date(
  Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)), 0)
).getUTCDate()
const arred4 = (n) => Math.round((n + Number.EPSILON) * 10000) / 10000

// equipamentos do mvt-local.sql
const CAMINHAO = 601 // CB-10, caminhão próprio ("M+C")
const ESCAVADEIRA = 701 // ES-12, por horímetro; a transferência traz 1250
const MOTONIVELADORA = 702 // MN-07, com km real e histórico (término 520, km real 20)
const ROLO = 703 // RC-03, medida por produção (formulário P)
const COM_MEDICAO = 704 // ES-14, o roteiro gera a medição do mês nela
const TRANSFERIDA = 705 // ES-15, hoje com outro chefe
const PLACA = 801 // PV-30, pequeno porte; R$ 3.000,00 por mês
// item de contrato por projeto (a obra do roteiro é do projeto 174; o 52 é o 0.034, o preço padrão da empresa)
const DOIS_PROJETOS = 706 // ES-16: itens 1111 (projeto 175), 1112 (174) e 1119 (174, só do serviço 912)
const SO_NA_CENTRAL = 707 // ES-17: itens 1113 (projeto 175) e 1114 (projeto 52, o 0.034)
const SEM_PROJETO = 708 // ES-18: itens 1115 (projeto 175) e 1116 (projeto 999)
const PLACA_DOIS_PROJETOS = 802 // PV-31, pequeno porte: itens 1117 (projeto 175, R$ 2.400) e 1118 (174, R$ 3.000)

// o que o roteiro cria, para apagar no fim
const criadas = { mve: [], epp: [], docs: [] }
let modoOriginal = null
let god = null

const definirModo = async (m) =>
  (
    await fetch(`${URL}/rest/v1/rpc/siga_gravacao_definir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${god}` },
      body: JSON.stringify({ _obra_id: OBRA, _modo: m, _modulo: 'parte_diaria' })
    })
  ).status

const linha = (extra = {}) => ({
  id: crypto.randomUUID(),
  obraId: 1,
  servicoExecutadoId: 911,
  equipeId: 5,
  medicaoTermino: 1258,
  chapa: null,
  hInicio: '07:00',
  hFim: '12:00',
  ...extra
})
const lancMve = (mveId, linhas, extra = {}) => {
  const l = {
    id: crypto.randomUUID(),
    mveId,
    dtMovimentacao: hoje,
    capturedAt: new Date().toISOString(),
    modo: 'DIA_NOVO',
    linhas,
    ...extra
  }
  criadas.docs.push(l.id)
  return l
}
const lancEpp = (extra = {}) => {
  const l = {
    id: crypto.randomUUID(),
    mveId: PLACA,
    obraId: 1,
    servicoExecutadoId: 914,
    dtInicial: hoje,
    dtFinal: hoje,
    capturedAt: new Date().toISOString(),
    ...extra
  }
  criadas.docs.push(l.id)
  return l
}
const linhasNoSiga = (mveId) =>
  Number(
    mysql(
      `select count(*) from mvt_mve where mve_deletado = 'N' and mve_mve_id = ${mveId} and mve_dt_movimentacao = '${hoje}'`
    )
  )
const periodosNoSiga = () =>
  Number(
    mysql(
      `select count(*) from mvt_equipamento_pequeno where equipamento_pequeno_deletado = 'N' and equipamento_pequeno_mve_id = ${PLACA} and equipamento_pequeno_dt_inicial >= '${primeiroDia}'`
    )
  )
const COLUNAS_MVE =
  "mve_mve_id, mve_contrato_item_id, mve_obra_id, mve_servico_executado_id, mve_chefe_equipe_id, mve_chefe_equipe_nome, mve_transferencia_id, mve_transferencia_insercao_id, ifnull(mve_equipe_id, 'sem'), mve_dt_movimentacao, mve_medicao_inicio, mve_medicao_termino, mve_km_real, mve_chapa, time_format(mve_h_inicio, '%H:%i'), time_format(mve_h_fim, '%H:%i'), ifnull(mve_ficha, 'sem'), ifnull(mve_observacao, 'sem'), mve_medicao_gerada, mve_cadastrador_nome, timestampdiff(second, mve_cadastrador_dh, now()) between 0 and 300, mve_deletado"
const linhaGravada = (id) =>
  mysql(`select ${COLUNAS_MVE} from mvt_mve where mve_id = ${id ?? 0}`)
    .split('\t')
    .join('|')
const doc = (id, colunas) => sql(`select ${colunas} from integracao_documento where id = '${id}'`)
// o cadastro do apontador01 (1, apoio do chefe 2) no SIGA: as permissões que o roteiro dá e tira, e a volta ao que era
const dar = (permissao) =>
  mysql(
    `insert into sys_usuario_tem_permissao (usuario_tem_permissao_usuario_id, usuario_tem_permissao_empresa_id, usuario_tem_permissao_permissao_id) select 1, 1, ${permissao} from dual where not exists (select 1 from sys_usuario_tem_permissao where usuario_tem_permissao_usuario_id = 1 and usuario_tem_permissao_permissao_id = ${permissao})`
  )
const tirar = (permissao) =>
  mysql(
    `delete from sys_usuario_tem_permissao where usuario_tem_permissao_usuario_id = 1 and usuario_tem_permissao_permissao_id = ${permissao}`
  )
const reporCadastro = () => {
  mysql(
    `update sys_empresa_tem_usuario set empresa_tem_usuario_tp_acesso = 'SU' where empresa_tem_usuario_usuario_id = 1;
     delete from sys_usuario_tem_usuario where usuario_tem_usuario_usuario_id = 1;
     insert into sys_usuario_tem_usuario (usuario_tem_usuario_usuario_id, usuario_tem_usuario_chefe_equipe_id) values (1, 2);
     update sys_usuario_tem_projeto_historico set usuario_tem_projeto_historico_dt_inicial = '2026-01-01' where usuario_tem_projeto_historico_id = 1;
     update cdt_mve set mve_chefe_equipe_id = 2 where mve_id in (${SEM_PROJETO}, ${PLACA_DOIS_PROJETOS});
     update cdt_projeto set projeto_cmve = 'N' where projeto_id in (174, 999)`
  )
  for (const p of [191, 346]) tirar(p)
  for (const p of [190, 211]) dar(p)
}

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
  check('preparo: god e apontador com sessão', !!god && !!apt)
  if (!god || !apt) return
  // a função recém-copiada pode responder 502 na primeira chamada, enquanto o runtime a carrega
  for (let i = 0; i < 8; i++) {
    const r = await campo(apt, 'parte_diaria_obras')
    if (r.status < 500 || r.j?.error?.code) break
    await new Promise((ok) => setTimeout(ok, 2500))
  }
  // o roteiro não apaga lançamento que não criou: se os equipamentos de teste já têm linha no mês, para aqui
  const sobras = mysql(
    `select concat('mvt_mve ', mve_id) from mvt_mve where mve_deletado = 'N' and mve_mve_id in (${[CAMINHAO, ESCAVADEIRA, MOTONIVELADORA, ROLO, COM_MEDICAO, DOIS_PROJETOS, SO_NA_CENTRAL, SEM_PROJETO].join(',')}) and mve_dt_movimentacao >= '${primeiroDia}'
     union all select concat('mvt_equipamento_pequeno ', equipamento_pequeno_id) from mvt_equipamento_pequeno where equipamento_pequeno_deletado = 'N' and equipamento_pequeno_mve_id in (${PLACA}, ${PLACA_DOIS_PROJETOS}) and equipamento_pequeno_dt_inicial >= '${primeiroDia}'`
  )
  if (sobras) {
    check(
      'preparo: os equipamentos de teste estão sem lançamento no mês',
      false,
      `há linhas de outro teste: ${sobras.replace(/\n/g, ', ')}. Apague-as e rode de novo.`
    )
    return
  }
  modoOriginal = sql(`select gravacao_parte_diaria from integracao_obra where obra_id = '${OBRA}'`)
  // medição do mês gerada na ES-14, e um período antigo da PV-30 com o valor zerado (para ver o recálculo do mês)
  criadas.mve.push(
    Number(
      mysql(
        `insert into mvt_mve (mve_mve_id, mve_contrato_item_id, mve_obra_id, mve_servico_executado_id, mve_chefe_equipe_id, mve_transferencia_id, mve_transferencia_insercao_id, mve_chefe_equipe_nome, mve_dt_movimentacao, mve_medicao_inicio, mve_medicao_termino, mve_chapa, mve_h_inicio, mve_h_fim, mve_medicao_gerada, mve_cadastrador_nome, mve_cadastrador_dh, mve_deletado)
         values (${COM_MEDICAO}, 1104, 1, 911, 2, 23, 23, 'Chefe Administrativo', '${primeiroDia}', 300, 308, '000000', '07:00', '17:00', 'S', 'roteiro parte-diaria-teste', now(), 'N'); select last_insert_id()`
      )
    )
  )
  let periodoAntigo = null
  if (dia >= 2) {
    periodoAntigo = Number(
      mysql(
        `insert into mvt_equipamento_pequeno (equipamento_pequeno_mve_id, equipamento_pequeno_contrato_item_id, equipamento_pequeno_obra_id, equipamento_pequeno_servico_executado_id, equipamento_pequeno_chefe_equipe_id, equipamento_pequeno_transferencia_id, equipamento_pequeno_transferencia_insercao_id, equipamento_pequeno_chefe_equipe_nome, equipamento_pequeno_dt_inicial, equipamento_pequeno_dt_final, equipamento_valor, equipamento_pequeno_qr, equipamento_pequeno_cadastrador_nome, equipamento_pequeno_cadastrador_dh)
         values (${PLACA}, 1106, 1, 914, 2, 26, 26, 'Chefe Administrativo', '${primeiroDia}', '${ontem}', 0, 0, 'roteiro parte-diaria-teste', now()); select last_insert_id()`
      )
    )
    criadas.epp.push(periodoAntigo)
  }
  // o que o recálculo do mês tem de dar (§4.7 do estudo): nenhuma linha isenta; mês cheio divide pelos dias do mês
  const divisor = dia === diasDoMes ? diasDoMes : 30
  const esperado = (() => {
    if (!periodoAntigo) return { novo: 100, antigo: null, total: 100, qrNovo: 1, qrAntigo: null }
    const [vrAntigo, vrNovo] = [((dia - 1) * 3000) / divisor, 3000 / divisor]
    const total = vrAntigo + vrNovo
    const qrLinha = ((total / 3000) * 30) / dia
    return {
      novo: arred4(vrNovo),
      antigo: arred4(vrAntigo),
      total: arred4(total),
      qrNovo: arred4(qrLinha),
      qrAntigo: arred4(qrLinha * (dia - 1))
    }
  })()

  // ── listas (respondem com o módulo desligado) ──
  check('o god desliga a Parte Diária da obra', (await definirModo('desligada')) < 300)
  const mves = await campo(apt, 'parte_diaria_mves')
  const tipos = Object.fromEntries((mves.j.items ?? []).map((m) => [m.id, m.tipo]))
  check(
    'equipamentos: os do chefe no mês, com o tipo (caminhão próprio M+C, máquina M, pequeno porte E), sem o transferido e sem carreteiro de terceiro',
    mves.status === 200 &&
      mves.j.ok === true &&
      mves.j.modo === 'desligada' &&
      mves.j.sessao?.perfil === 'SU' &&
      mves.j.sessao?.chefeSessaoId === 2 &&
      mves.j.items
        .map((m) => m.id)
        .sort()
        .join(',') === '601,701,702,703,704,706,707,708,801,802' &&
      tipos[CAMINHAO] === 'M+C' &&
      tipos[ESCAVADEIRA] === 'M' &&
      tipos[PLACA] === 'E' &&
      mves.j.items.find((m) => m.id === CAMINHAO)?.apresentarFicha === true &&
      mves.j.items.find((m) => m.id === COM_MEDICAO)?.estado === 'GERADA' &&
      mves.j.items.find((m) => m.id === ESCAVADEIRA)?.estado === 'SEM_LANCAMENTO',
    `${mves.status} ${curto(mves.j.items?.map((m) => `${m.id}:${m.tipo}:${m.estado}`))} ${curto(mves.j.error)}`
  )
  const obras = await campo(apt, 'parte_diaria_obras')
  check(
    'obras: só as do projeto ligado (o chefe também responde pelo projeto 999, que fica de fora)',
    obras.status === 200 &&
      obras.j.items?.map((o) => o.id).join(',') === '1,2' &&
      obras.j.items[0].projetoId === 174 &&
      obras.j.modo === 'desligada',
    `${obras.status} ${curto(obras.j)}`
  )
  const srv = await campo(apt, 'parte_diaria_servicos', { mve_id: ESCAVADEIRA, obra_siga_id: 1 })
  check(
    'serviços: os do subgrupo ligados à obra, mais coringa, improdutividade e manutenção (sem o inativo e sem o que não é da obra)',
    srv.status === 200 &&
      srv.j.items
        ?.map((s) => s.id)
        .sort()
        .join(',') === '911,912,921,922,923' &&
      srv.j.items.find((s) => s.id === 922)?.isento === true &&
      srv.j.items.find((s) => s.id === 921)?.grupoId === 3 &&
      srv.j.items.find((s) => s.id === 923)?.coringa === true,
    `${srv.status} ${curto(srv.j.items?.map((s) => s.id))}`
  )
  const eqp = await campo(apt, 'parte_diaria_equipes', { obra_siga_id: 1 })
  check(
    'equipes: as do projeto da obra, com o encarregado',
    eqp.status === 200 &&
      eqp.j.items?.length === 20 &&
      eqp.j.items.find((e) => e.id === 5)?.encarregadoId === 33,
    `${eqp.status} ${eqp.j.items?.length} ${curto(eqp.j.items?.find((e) => e.id === 5))}`
  )
  const srvFora = await campo(apt, 'parte_diaria_servicos', {
    mve_id: ESCAVADEIRA,
    obra_siga_id: 3
  })
  const eqpFora = await campo(apt, 'parte_diaria_equipes', { obra_siga_id: 3 })
  const semVinculo = await campo(god, 'parte_diaria_mves')
  check(
    'obra de outro projeto e usuário sem vínculo com o SIGA são recusados',
    srvFora.status === 403 &&
      srvFora.j.error?.code === 'PROJETO_NAO_AUTORIZADO' &&
      eqpFora.status === 403 &&
      eqpFora.j.error?.code === 'PROJETO_NAO_AUTORIZADO' &&
      semVinculo.status === 403 &&
      semVinculo.j.error?.code === 'USUARIO_SEM_VINCULO',
    `${srvFora.status} ${srvFora.j.error?.code} / ${eqpFora.status} ${eqpFora.j.error?.code} / ${semVinculo.status} ${semVinculo.j.error?.code}`
  )
  const pac = await campo(apt, 'parte_diaria_pacote')
  check(
    'pacote para uso sem sinal: equipamentos, obras do projeto, horímetro inicial de cada um, serviços fatorados e equipes',
    pac.status === 200 &&
      pac.j.mves?.length === 10 &&
      pac.j.obras?.map((o) => o.id).join(',') === '1,2' &&
      pac.j.resumoDia?.[ESCAVADEIRA]?.horimetroSugerido === 1250 &&
      pac.j.resumoDia?.[MOTONIVELADORA]?.horimetroSugerido === 520 &&
      pac.j.resumoDia?.[CAMINHAO]?.horimetroSugerido === 45000 &&
      pac.j.resumoDia?.[ROLO]?.formularioMedicao === 'P' &&
      pac.j.resumoDia?.[ROLO]?.horimetroSugerido === null &&
      pac.j.resumoDia?.[PLACA] === undefined &&
      pac.j.resumoOntem?.dt === ontem &&
      pac.j.subgrupoPorMve?.[ESCAVADEIRA] === 2 &&
      pac.j.servicosPorSubgrupo?.['2']?.slice().sort().join(',') === '911,912,915' &&
      pac.j.servicosPorObra?.['1']?.slice().sort().join(',') === '911,912,913,914' &&
      pac.j.universais?.slice().sort().join(',') === '921,922,923' &&
      pac.j.equipesPorProjeto?.['174']?.length === 20 &&
      Object.keys(pac.j.equipesPorProjeto).join(',') === '174',
    `${pac.status} ${curto(pac.j.resumoDia)} ${curto(pac.j.servicosPorSubgrupo)} ${curto(pac.j.servicosPorObra)} ${curto(pac.j.error)}`
  )
  const pac2 = await campo(apt, 'parte_diaria_pacote', { versao: 2 })
  const det = pac2.j.detalhes ?? {}
  check(
    'pacote completo (versão 2), para lançar qualquer equipamento sem sinal: a sessão de cada módulo, as configurações, os chefes do projeto, a janela e, por equipamento, os contratos, a transferência, a base do horímetro, as linhas recentes e os períodos do mês; sem pedir a versão, a resposta é a de antes',
    pac2.status === 200 &&
      pac2.j.versao === 2 &&
      pac.j.versao === undefined &&
      pac.j.detalhes === undefined &&
      pac2.j.sessoes?.MVE?.perfil === 'SU' &&
      pac2.j.sessoes.MVE.chefeSessaoId === 2 &&
      pac2.j.sessoes.EPP?.permissoes?.inserirEpp === true &&
      pac2.j.configs?.diasRetroativo > 0 &&
      pac2.j.chefesDoProjeto?.join(',') === '2' &&
      pac2.j.foraDoProjeto === 0 &&
      pac2.j.detalhesCortados === 0 &&
      pac2.j.janela?.contratosDesde === `${ontem.slice(0, 7)}-01` &&
      pac2.j.janela.linhasDesde === ontem &&
      pac2.j.mves?.length === 10 &&
      Object.keys(det).length === 10 &&
      det[ESCAVADEIRA]?.contratos?.[0]?.contratoItemId === 1101 &&
      det[ESCAVADEIRA].transferencia?.id === 20 &&
      det[ESCAVADEIRA].hodometroBase?.hodometro === 1250 &&
      Array.isArray(det[ESCAVADEIRA].linhas) &&
      det[DOIS_PROJETOS]?.contratos?.map((c) => c.contratoItemId).join(',') === '1111,1112,1119' &&
      det[PLACA]?.contratos?.[0]?.tp === 'EPP' &&
      det[PLACA].periodos?.length === (periodoAntigo ? 1 : 0) &&
      det[TRANSFERIDA] === undefined,
    `${pac2.status} versão ${pac2.j.versao} ${curto(pac2.j.janela)} ${curto(Object.keys(det))} ${curto(det[ESCAVADEIRA], 300)} ${curto(pac2.j.error)}`
  )
  await aparelhoIgual(apt, 'antes de qualquer lançamento')

  // ── contexto ──
  const cEsc = await campo(apt, 'parte_diaria_contexto', { mve_id: ESCAVADEIRA })
  check(
    'contexto da máquina: dia novo, horímetro inicial pela transferência (1250, acima do primeiro horímetro), contrato do mês e sem bloqueio',
    cEsc.status === 200 &&
      cEsc.j.tipo === 'MVE' &&
      cEsc.j.dia?.modo === 'DIA_NOVO' &&
      cEsc.j.dia.horimetroSugerido === 1250 &&
      cEsc.j.contratoMes?.contratoItemId === 1101 &&
      cEsc.j.contratoMes.formularioMedicao === 'MVE' &&
      cEsc.j.bloqueios?.length === 0 &&
      cEsc.j.obras?.map((o) => o.id).join(',') === '1,2' &&
      cEsc.j.dias?.length === diasDoMes &&
      cEsc.j.transferencia?.id === 20 &&
      cEsc.j.modo === 'desligada',
    `${cEsc.status} ${curto(cEsc.j.dia)} ${curto(cEsc.j.error)}`
  )
  const cMot = await campo(apt, 'parte_diaria_contexto', { mve_id: MOTONIVELADORA })
  const cCam = await campo(apt, 'parte_diaria_contexto', { mve_id: CAMINHAO })
  const cRolo = await campo(apt, 'parte_diaria_contexto', { mve_id: ROLO })
  check(
    'horímetro inicial: último término lançado (520), primeiro horímetro do cadastro (45000) e nenhum na medição por produção',
    cMot.j.dia?.horimetroSugerido === 520 &&
      cCam.j.dia?.horimetroSugerido === 45000 &&
      cCam.j.mve?.apresentarFicha === true &&
      cRolo.j.dia?.horimetroSugerido === null &&
      cRolo.j.contratoMes?.formularioMedicao === 'P',
    `${cMot.j.dia?.horimetroSugerido} / ${cCam.j.dia?.horimetroSugerido} / ${cRolo.j.dia?.horimetroSugerido} ${cRolo.j.contratoMes?.formularioMedicao}`
  )
  const cGer = await campo(apt, 'parte_diaria_contexto', { mve_id: COM_MEDICAO })
  check(
    'bloqueios: medição do mês gerada aparece no contexto, e o dia gerado fica bloqueado na grade',
    cGer.status === 200 &&
      cGer.j.bloqueios?.[0]?.code === 'MEDICAO_GERADA' &&
      cGer.j.mve?.medicaoGerada === true &&
      cGer.j.dias?.find((d) => d.dt === primeiroDia)?.motivo === 'MEDICAO_GERADA',
    `${cGer.status} ${curto(cGer.j.bloqueios)} ${curto(cGer.j.dias?.find((d) => d.dt === primeiroDia))}`
  )
  const cPlaca = await campo(apt, 'parte_diaria_contexto', { mve_id: PLACA })
  check(
    'contexto do pequeno porte: por período, com o contrato e as linhas do mês',
    cPlaca.status === 200 &&
      cPlaca.j.tipo === 'EPP' &&
      cPlaca.j.podeInserir === true &&
      cPlaca.j.contratoMes?.pup === 3000 &&
      cPlaca.j.linhasMes?.length === (periodoAntigo ? 1 : 0),
    `${cPlaca.status} ${curto({ tipo: cPlaca.j.tipo, pode: cPlaca.j.podeInserir, linhas: cPlaca.j.linhasMes?.length, erro: cPlaca.j.error })}`
  )
  const cTransf = await campo(apt, 'parte_diaria_contexto', { mve_id: TRANSFERIDA })
  const cNada = await campo(apt, 'parte_diaria_contexto', { mve_id: 99999 })
  const cSem = await campo(apt, 'parte_diaria_contexto', {})
  check(
    'equipamento transferido para outro chefe, inexistente e não informado são recusados',
    cTransf.status === 422 &&
      cTransf.j.error?.code === 'MVE_FORA_DA_LISTA' &&
      cNada.status === 404 &&
      cNada.j.error?.code === 'MVE_NAO_ENCONTRADA' &&
      cSem.status === 400 &&
      cSem.j.error?.code === 'MVE_ID_INVALIDO',
    `${cTransf.status} ${cTransf.j.error?.code} / ${cNada.status} ${cNada.j.error?.code} / ${cSem.status} ${cSem.j.error?.code}`
  )

  // ── módulo desligado ──
  const enviarMve = (token, lancamento) => campo(token, 'parte_diaria_enviar_mve', { lancamento })
  const enviarEpp = (token, lancamento) => campo(token, 'parte_diaria_enviar_epp', { lancamento })
  const doisTurnos = () => [
    linha({ medicaoTermino: 528, chapa: '123', ficha: '00012', observacao: 'Operação normal' }),
    linha({
      obraId: 2,
      servicoExecutadoId: 912,
      medicaoTermino: 533,
      hInicio: '13:00',
      hFim: '17:00'
    })
  ]
  const dMve = await enviarMve(apt, lancMve(MOTONIVELADORA, doisTurnos()))
  const dEpp = await enviarEpp(apt, lancEpp())
  check(
    'módulo desligado: o envio é recusado',
    dMve.status === 403 &&
      dMve.j.error?.code === 'MODULO_DESLIGADO' &&
      dEpp.status === 403 &&
      dEpp.j.error?.code === 'MODULO_DESLIGADO',
    `${dMve.status} ${dMve.j.error?.code} / ${dEpp.status} ${dEpp.j.error?.code}`
  )

  // ── simulação ──
  check('o god põe a Parte Diária em simulação', (await definirModo('simulacao')) < 300)
  const s1 = lancMve(MOTONIVELADORA, doisTurnos(), { horimetroInicialEsperado: 520 })
  const sim = await enviarMve(apt, s1)
  const docSim = doc(
    s1.id,
    "estado, tipo, rotulo, jsonb_array_length(enviado->'linhas'), enviado->'linhas'->1->>'medicaoInicio', enviado->'linhas'->1->>'kmReal', enviado->'linhas'->0->>'contratoItemId', enviado->'cabecalho'->>'chefeEquipeNome', resposta->>'simulado'"
  )
  check(
    'simulação: confere contra o SIGA, encadeia o início e o km real, guarda as linhas e não grava',
    sim.status === 200 &&
      sim.j.ok === true &&
      sim.j.simulado === true &&
      sim.j.sigaMveIds?.length === 0 &&
      sim.j.horimetroInicial === 520 &&
      sim.j.linhas
        ?.map((x) => `${x.medicaoInicio}>${x.medicaoTermino}:${x.kmReal}:${x.sigaMveId}`)
        .join(' ') === '520>528:28:null 528>533:33:null' &&
      sim.j.chefeEquipeId === 2 &&
      sim.j.transferenciaId === 21 &&
      sim.j.contratoItemId === 1102 &&
      docSim ===
        `simulado|parte_diaria_mve|${br(hoje)} · MN-07 · 2 linhas|2|528|33|1102|Chefe Administrativo|true` &&
      linhasNoSiga(MOTONIVELADORA) === 0,
    `${sim.status} ${curto(sim.j, 320)} | ${docSim}`
  )
  const s2 = lancEpp({ observacao: 'Período único' })
  const simE = await enviarEpp(apt, s2)
  const docSimE = doc(
    s2.id,
    "estado, tipo, rotulo, enviado->'linhas'->0->>'contratoItemId', enviado->'linhas'->0->>'valor', coalesce(enviado->'recalculo'->0->>'valor', 'sem'), coalesce(enviado->'recalculo'->0->>'qr', 'sem')"
  )
  const antigoIntacto = periodoAntigo
    ? mysql(
        `select equipamento_valor, equipamento_pequeno_qr from mvt_equipamento_pequeno where equipamento_pequeno_id = ${periodoAntigo}`
      )
        .split('\t')
        .join('|')
    : '0.0000|0.0000'
  check(
    'simulação do pequeno porte: calcula o valor e o recálculo do mês em memória, sem inserir nem atualizar',
    simE.status === 200 &&
      simE.j.simulado === true &&
      simE.j.sigaEppId === null &&
      simE.j.valor === esperado.novo &&
      simE.j.qr === esperado.qrNovo &&
      simE.j.valorRealizadoMes === esperado.total &&
      simE.j.contratoItemId === 1106 &&
      simE.j.transferenciaId === 26 &&
      docSimE ===
        `simulado|parte_diaria_epp|PV-30 · ${br(hoje).slice(0, 5)} a ${br(hoje).slice(0, 5)}|1106|${esperado.novo}|${esperado.antigo ?? 'sem'}|${esperado.qrAntigo ?? 'sem'}` &&
      periodosNoSiga() === (periodoAntigo ? 1 : 0) &&
      antigoIntacto === '0.0000|0.0000',
    `${simE.status} ${curto(simE.j)} | ${docSimE} | ${antigoIntacto} | esperado ${curto(esperado)}`
  )
  const cSim = await campo(apt, 'parte_diaria_contexto', { mve_id: MOTONIVELADORA })
  check(
    'as leituras dizem o modo da obra',
    cSim.j.modo === 'simulacao' && cSim.j.dia?.modo === 'DIA_NOVO',
    `${cSim.j.modo} ${cSim.j.dia?.modo}`
  )

  // ── ligada: MVE ──
  check('o god liga a Parte Diária', (await definirModo('ligada')) < 300)
  const e1 = lancMve(MOTONIVELADORA, doisTurnos(), { horimetroInicialEsperado: 520 })
  const env = await enviarMve(apt, e1)
  criadas.mve.push(...(env.j.sigaMveIds ?? []))
  const [l1, l2] = [linhaGravada(env.j.sigaMveIds?.[0]), linhaGravada(env.j.sigaMveIds?.[1])]
  check(
    'ligado: a linha principal gravada com o contrato do dia, o chefe da obra na data, a transferência, o início sugerido, o km real e quem lançou (a ficha só vale no caminhão próprio; a observação vai sem acento)',
    env.status === 200 &&
      env.j.ok === true &&
      env.j.sigaMveIds?.length === 2 &&
      env.j.horimetroInicial === 520 &&
      env.j.chefeEquipeNome === 'Chefe Administrativo' &&
      l1 ===
        `702|1102|1|911|2|Chefe Administrativo|21|21|5|${hoje}|520|528|28|123|07:00|12:00|sem|Operacao normal|N|Apontador01-6.508|1|N`,
    `${env.status} ${curto(env.j)} | ${l1}`
  )
  check(
    'a segunda linha do envio começa onde a primeira terminou, soma o km real dela e leva a chapa padrão',
    l2 ===
      `702|1102|2|912|2|Chefe Administrativo|21|21|5|${hoje}|528|533|33|000000|13:00|17:00|sem|sem|N|Apontador01-6.508|1|N` &&
      env.j.linhas?.map((x) => `${x.medicaoInicio}>${x.medicaoTermino}:${x.kmReal}`).join(' ') ===
        '520>528:28 528>533:33',
    `${l2} | ${curto(env.j.linhas)}`
  )
  const docEnv = doc(
    e1.id,
    "estado, tipo, jsonb_array_length(enviado->'linhas'), enviado->'linhas'->0->>'sigaMveId', resposta->'sigaMveIds'->>1"
  )
  check(
    'registro no InfraWork: o que foi gravado, com os números do SIGA',
    docEnv === `enviado|parte_diaria_mve|2|${env.j.sigaMveIds?.[0]}|${env.j.sigaMveIds?.[1]}`,
    docEnv
  )
  const de = await enviarMve(apt, e1)
  check(
    'reenvio do mesmo id: devolve a resposta guardada e não grava de novo',
    de.status === 200 &&
      de.j.jaGravado === true &&
      de.j.sigaMveIds?.join(',') === env.j.sigaMveIds?.join(',') &&
      de.j.linhas?.length === 2 &&
      linhasNoSiga(MOTONIVELADORA) === 2,
    `${de.status} ${curto(de.j, 140)} ${linhasNoSiga(MOTONIVELADORA)}`
  )
  const outroId = lancMve(
    MOTONIVELADORA,
    e1.linhas.map((x) => ({ ...x, id: crypto.randomUUID() }))
  )
  const mesmo = await enviarMve(apt, outroId)
  check(
    'mesmas linhas com outro id: reconhecidas pelo conteúdo, não duplicam',
    mesmo.status === 200 &&
      mesmo.j.jaGravado === true &&
      mesmo.j.sigaMveIds?.join(',') === env.j.sigaMveIds?.join(',') &&
      linhasNoSiga(MOTONIVELADORA) === 2 &&
      doc(outroId.id, 'estado') === 'enviado',
    `${mesmo.status} ${curto(mesmo.j, 160)} ${linhasNoSiga(MOTONIVELADORA)}`
  )

  // frações
  const cFr = await campo(apt, 'parte_diaria_contexto', { mve_id: MOTONIVELADORA })
  const deNovo = await enviarMve(
    apt,
    lancMve(MOTONIVELADORA, [linha({ medicaoTermino: 560, hInicio: '18:00', hFim: '19:00' })])
  )
  const semPrincipal = await enviarMve(apt, lancMve(ESCAVADEIRA, [linha()], { modo: 'FRACOES' }))
  check(
    'dia já lançado: o contexto passa a pedir frações, e o envio no modo errado é recusado (409)',
    cFr.j.dia?.modo === 'FRACOES' &&
      cFr.j.dia.linhasHoje?.length === 2 &&
      cFr.j.dia.horimetroSugerido === 533 &&
      cFr.j.mve?.qtdMovimentacao === 2 &&
      deNovo.status === 409 &&
      deNovo.j.error?.code === 'DIA_JA_LANCADO' &&
      semPrincipal.status === 409 &&
      semPrincipal.j.error?.code === 'DIA_SEM_PRINCIPAL',
    `${cFr.j.dia?.modo} ${cFr.j.dia?.horimetroSugerido} / ${deNovo.status} ${deNovo.j.error?.code} / ${semPrincipal.status} ${semPrincipal.j.error?.code}`
  )
  const fr = await enviarMve(
    apt,
    lancMve(MOTONIVELADORA, [linha({ medicaoTermino: 540, hInicio: '17:00', hFim: '18:00' })], {
      modo: 'FRACOES',
      horimetroInicialEsperado: 533
    })
  )
  criadas.mve.push(...(fr.j.sigaMveIds ?? []))
  const l3 = linhaGravada(fr.j.sigaMveIds?.[0])
  check(
    'fração: entra depois da última linha do dia (início 533), com a equipe e o km real somado',
    fr.status === 200 &&
      fr.j.modo === 'FRACOES' &&
      l3 ===
        `702|1102|1|911|2|Chefe Administrativo|21|21|5|${hoje}|533|540|40|000000|17:00|18:00|sem|sem|N|Apontador01-6.508|1|N` &&
      linhasNoSiga(MOTONIVELADORA) === 3,
    `${fr.status} ${curto(fr.j, 200)} | ${l3}`
  )
  // a equipe é obrigatória em toda linha: o SIGA web exige equipe em toda linha ao salvar a grade do mês
  const lSemEquipe = linha({ equipeId: null, medicaoTermino: 545, hInicio: '18:00', hFim: '19:00' })
  const frSemEquipe = await enviarMve(
    apt,
    lancMve(MOTONIVELADORA, [lSemEquipe], { modo: 'FRACOES', horimetroInicialEsperado: 540 })
  )
  const lPrincipalSemEquipe = linha({ equipeId: null })
  const principalSemEquipe = await enviarMve(apt, lancMve(ESCAVADEIRA, [lPrincipalSemEquipe]))
  check(
    'linha sem equipe é recusada com a linha e o campo, na fração e na principal, e nada é gravado',
    frSemEquipe.status === 422 &&
      frSemEquipe.j.error?.code === 'CAMPOS_OBRIGATORIOS' &&
      frSemEquipe.j.error.campo === 'equipe' &&
      frSemEquipe.j.error.linhaId === lSemEquipe.id &&
      frSemEquipe.j.error.message === `Linha 1: Preencha todos os dados do dia fracionado ${dia}` &&
      principalSemEquipe.status === 422 &&
      principalSemEquipe.j.error?.code === 'CAMPOS_OBRIGATORIOS' &&
      principalSemEquipe.j.error.campo === 'equipe' &&
      principalSemEquipe.j.error.linhaId === lPrincipalSemEquipe.id &&
      linhasNoSiga(MOTONIVELADORA) === 3 &&
      linhasNoSiga(ESCAVADEIRA) === 0,
    `${frSemEquipe.status} ${curto(frSemEquipe.j.error)} / ${principalSemEquipe.status} ${curto(principalSemEquipe.j.error)}`
  )

  // caminhão próprio, medição por produção e serviço de diferença zero
  const cam = await enviarMve(
    apt,
    lancMve(CAMINHAO, [linha({ servicoExecutadoId: 913, medicaoTermino: 45120, ficha: '00077' })], {
      horimetroInicialEsperado: 45000
    })
  )
  criadas.mve.push(...(cam.j.sigaMveIds ?? []))
  const lCam = linhaGravada(cam.j.sigaMveIds?.[0])
  check(
    'caminhão próprio (M+C): contrato de locação do dia, início pelo primeiro horímetro e o número da ficha de papel',
    cam.status === 200 &&
      lCam ===
        `601|1005|1|913|2|Chefe Administrativo|13|13|5|${hoje}|45000|45120|0|000000|07:00|12:00|00077|sem|N|Apontador01-6.508|1|N`,
    `${cam.status} ${curto(cam.j, 160)} | ${lCam}`
  )
  const rolo = await enviarMve(
    apt,
    lancMve(ROLO, [linha({ servicoExecutadoId: 912, medicaoTermino: 12.5 })])
  )
  criadas.mve.push(...(rolo.j.sigaMveIds ?? []))
  const lRolo = linhaGravada(rolo.j.sigaMveIds?.[0])
  check(
    'medição por produção: sem horímetro inicial, término decimal',
    rolo.status === 200 &&
      rolo.j.horimetroInicial === null &&
      lRolo ===
        `703|1103|1|912|2|Chefe Administrativo|22|22|5|${hoje}|0|12.5|0|000000|07:00|12:00|sem|sem|N|Apontador01-6.508|1|N`,
    `${rolo.status} ${curto(rolo.j, 160)} | ${lRolo}`
  )
  const lZero = linha({ medicaoTermino: 1250 })
  const zero = await enviarMve(apt, lancMve(ESCAVADEIRA, [lZero]))
  const diverge = await enviarMve(
    apt,
    lancMve(ESCAVADEIRA, [linha()], { horimetroInicialEsperado: 1200 })
  )
  check(
    'recusas de campo voltam com a linha e o campo: diferença zero em serviço produtivo, e horímetro inicial que mudou no SIGA (409)',
    zero.status === 422 &&
      zero.j.error?.code === 'HORIMETRO_INVALIDO' &&
      zero.j.error.linhaId === lZero.id &&
      zero.j.error.campo === 'medicaoTermino' &&
      zero.j.error.details?.linhaId === lZero.id &&
      diverge.status === 409 &&
      diverge.j.error?.code === 'HORIMETRO_INICIAL_DIVERGENTE' &&
      diverge.j.error.atual === 1250 &&
      diverge.j.error.esperado === 1200,
    `${zero.status} ${curto(zero.j.error)} / ${diverge.status} ${curto(diverge.j.error)}`
  )
  const manut = await enviarMve(
    apt,
    lancMve(ESCAVADEIRA, [linha({ servicoExecutadoId: 922, medicaoTermino: 1250 })], {
      horimetroInicialEsperado: 1250
    })
  )
  criadas.mve.push(...(manut.j.sigaMveIds ?? []))
  const lManut = linhaGravada(manut.j.sigaMveIds?.[0])
  check(
    'manutenção (grupo de diferença zero): aceita início igual ao término, com o horímetro da transferência',
    manut.status === 200 &&
      lManut ===
        `701|1101|1|922|2|Chefe Administrativo|20|20|5|${hoje}|1250|1250|0|000000|07:00|12:00|sem|sem|N|Apontador01-6.508|1|N`,
    `${manut.status} ${curto(manut.j, 160)} | ${lManut}`
  )

  // ── ligada: pequeno porte ──
  const p1 = lancEpp({ observacao: 'Período único' })
  const epp = await enviarEpp(apt, p1)
  if (epp.j.sigaEppId) criadas.epp.push(epp.j.sigaEppId)
  const lEpp = mysql(
    `select equipamento_pequeno_mve_id, equipamento_pequeno_contrato_item_id, equipamento_pequeno_obra_id, equipamento_pequeno_servico_executado_id, equipamento_pequeno_chefe_equipe_id, equipamento_pequeno_chefe_equipe_nome, equipamento_pequeno_transferencia_id, equipamento_pequeno_transferencia_insercao_id, equipamento_pequeno_dt_inicial, equipamento_pequeno_dt_final, cast(equipamento_valor as double), cast(equipamento_pequeno_qr as double), equipamento_pequeno_observacao, equipamento_pequeno_medicao_gerada, equipamento_pequeno_cadastrador_nome, timestampdiff(second, equipamento_pequeno_cadastrador_dh, now()) between 0 and 300, equipamento_pequeno_deletado from mvt_equipamento_pequeno where equipamento_pequeno_id = ${epp.j.sigaEppId ?? 0}`
  )
    .split('\t')
    .join('|')
  check(
    'pequeno porte ligado: período gravado com o contrato, o chefe, a transferência, o valor e o QR calculados e quem lançou',
    epp.status === 200 &&
      epp.j.valor === esperado.novo &&
      epp.j.qr === esperado.qrNovo &&
      epp.j.valorRealizadoMes === esperado.total &&
      epp.j.chefeEquipeId === 2 &&
      lEpp ===
        `801|1106|1|914|2|Chefe Administrativo|26|26|${hoje}|${hoje}|${esperado.novo}|${esperado.qrNovo}|Periodo unico|N|Apontador01-6.508|1|N`,
    `${epp.status} ${curto(epp.j)} | ${lEpp} | esperado ${curto(esperado)}`
  )
  // o id do envio só vale para a mesma obra e o mesmo tipo: o do período não serve a um lançamento de máquina
  const idRepetido = await enviarMve(apt, { ...lancMve(701, doisTurnos()), id: p1.id })
  check(
    'id de envio já usado em outro tipo de lançamento é recusado, sem tocar no SIGA',
    idRepetido.status === 409 && idRepetido.j?.error?.code === 'ID_EM_USO',
    `${idRepetido.status} ${curto(idRepetido.j)}`
  )
  if (periodoAntigo) {
    const antigo = mysql(
      `select cast(equipamento_valor as double), cast(equipamento_pequeno_qr as double) from mvt_equipamento_pequeno where equipamento_pequeno_id = ${periodoAntigo}`
    )
      .split('\t')
      .join('|')
    check(
      `recálculo do mês: o período que já estava lá (dia 1 a ${br(ontem).slice(0, 5)}) recebe o valor e o QR novos`,
      antigo === `${esperado.antigo}|${esperado.qrAntigo}`,
      `${antigo} (esperado ${esperado.antigo}|${esperado.qrAntigo})`
    )
  } else console.log('· dia 1 do mês: não há período anterior para ver o recálculo')
  const deE = await enviarEpp(apt, p1)
  const mesmoE = await enviarEpp(apt, lancEpp())
  check(
    'reenvio do período pelo id e pelo conteúdo: não grava de novo',
    deE.status === 200 &&
      deE.j.jaGravado === true &&
      deE.j.sigaEppId === epp.j.sigaEppId &&
      mesmoE.status === 200 &&
      mesmoE.j.jaGravado === true &&
      mesmoE.j.sigaEppId === epp.j.sigaEppId &&
      periodosNoSiga() === (periodoAntigo ? 2 : 1),
    `${deE.status} ${curto(deE.j, 120)} / ${mesmoE.status} ${curto(mesmoE.j, 120)} / ${periodosNoSiga()}`
  )
  const sobre = await enviarEpp(apt, lancEpp({ servicoExecutadoId: 923 }))
  check(
    'período sobreposto é recusado com o campo',
    sobre.status === 422 &&
      sobre.j.error?.code === 'PERIODO_SOBREPOSTO' &&
      sobre.j.error.campo === 'dtInicial',
    `${sobre.status} ${curto(sobre.j.error)}`
  )

  // ── recusas ──
  const antes = `${linhasNoSiga(ESCAVADEIRA)}/${linhasNoSiga(COM_MEDICAO)}/${linhasNoSiga(TRANSFERIDA)}/${periodosNoSiga()}`
  mysql(
    "update sys_empresa_tem_usuario set empresa_tem_usuario_tp_acesso = 'UC' where empresa_tem_usuario_usuario_id = 1"
  )
  const rPerfil = await enviarMve(apt, lancMve(ESCAVADEIRA, [linha()]))
  const rPerfilLista = await campo(apt, 'parte_diaria_mves')
  mysql(
    "update sys_empresa_tem_usuario set empresa_tem_usuario_tp_acesso = 'SU' where empresa_tem_usuario_usuario_id = 1"
  )
  tirar(211)
  const rMetodo = await enviarEpp(
    apt,
    lancEpp({ dtInicial: hoje, dtFinal: hoje, servicoExecutadoId: 923 })
  )
  dar(211)
  check(
    'perfil que não lança parte diária e usuário sem a permissão do método no SIGA são recusados (403)',
    rPerfil.status === 403 &&
      rPerfil.j.error?.code === 'PERFIL_NAO_SUPORTADO' &&
      rPerfilLista.status === 403 &&
      rPerfilLista.j.error?.code === 'PERFIL_NAO_SUPORTADO' &&
      rMetodo.status === 403 &&
      rMetodo.j.error?.code === 'SEM_PERMISSAO_METODO',
    `${rPerfil.status} ${rPerfil.j.error?.code} / ${rPerfilLista.status} ${rPerfilLista.j.error?.code} / ${rMetodo.status} ${rMetodo.j.error?.code}`
  )
  const rGerada = await enviarMve(apt, lancMve(COM_MEDICAO, [linha({ medicaoTermino: 320 })]))
  const lFora = linha({ obraId: 3 })
  const rForaMve = await enviarMve(apt, lancMve(ESCAVADEIRA, [linha(), lFora]))
  const rForaEpp = await enviarEpp(apt, lancEpp({ obraId: 3, servicoExecutadoId: 923 }))
  check(
    'medição do mês gerada (422) e obra de outro projeto (403, com a linha) são recusadas',
    rGerada.status === 422 &&
      rGerada.j.error?.code === 'MEDICAO_GERADA' &&
      rForaMve.status === 403 &&
      rForaMve.j.error?.code === 'PROJETO_NAO_AUTORIZADO' &&
      rForaMve.j.error.linhaId === lFora.id &&
      rForaEpp.status === 403 &&
      rForaEpp.j.error?.code === 'PROJETO_NAO_AUTORIZADO',
    `${rGerada.status} ${rGerada.j.error?.code} / ${rForaMve.status} ${curto(rForaMve.j.error)} / ${rForaEpp.status} ${rForaEpp.j.error?.code}`
  )
  const rTipoMve = await enviarMve(apt, lancMve(PLACA, [linha()]))
  const rTipoEpp = await enviarEpp(apt, lancEpp({ mveId: ESCAVADEIRA }))
  const rTransf = await enviarMve(apt, lancMve(TRANSFERIDA, [linha()]))
  check(
    'tipo incompatível (diária em pequeno porte, período em máquina) e equipamento de outro chefe são recusados (422)',
    rTipoMve.status === 422 &&
      rTipoMve.j.error?.code === 'MVE_TIPO_INCOMPATIVEL' &&
      rTipoEpp.status === 422 &&
      rTipoEpp.j.error?.code === 'MVE_TIPO_INCOMPATIVEL' &&
      rTransf.status === 422 &&
      rTransf.j.error?.code === 'MVE_FORA_DA_LISTA',
    `${rTipoMve.status} ${rTipoMve.j.error?.code} / ${rTipoEpp.status} ${rTipoEpp.j.error?.code} / ${rTransf.status} ${rTransf.j.error?.code}`
  )
  const rServico = await enviarMve(
    apt,
    lancMve(CAMINHAO, [linha({ servicoExecutadoId: 915, medicaoTermino: 45200 })], {
      modo: 'FRACOES'
    })
  )
  const rEquipe = await enviarMve(
    apt,
    lancMve(CAMINHAO, [linha({ servicoExecutadoId: 913, equipeId: 9999, medicaoTermino: 45200 })], {
      modo: 'FRACOES'
    })
  )
  const rData = await enviarMve(
    apt,
    lancMve(ESCAVADEIRA, [linha()], { dtMovimentacao: somar(hoje, -2) })
  )
  const rRuim = await enviarMve(apt, { id: 'x' })
  const rRuimE = await enviarEpp(apt, { id: 'x' })
  const rAcao = await campo(apt, 'parte_diaria_nada')
  check(
    'serviço fora da obra, equipe de outro projeto, data fora de hoje e ontem, corpo malformado e ação desconhecida são recusados',
    rServico.status === 422 &&
      rServico.j.error?.code === 'SERVICO_NAO_PERMITIDO' &&
      rServico.j.error.campo === 'servico' &&
      rEquipe.status === 422 &&
      rEquipe.j.error?.code === 'EQUIPE_NAO_PERMITIDA' &&
      rData.status === 422 &&
      rData.j.error?.code === 'DATA_INVALIDA' &&
      rRuim.status === 400 &&
      rRuim.j.error?.code === 'VALIDATION_ERROR' &&
      rRuimE.status === 400 &&
      rRuimE.j.error?.code === 'VALIDATION_ERROR' &&
      rAcao.status === 400 &&
      rAcao.j.error?.code === 'ACAO_DESCONHECIDA',
    `${rServico.status} ${rServico.j.error?.code} / ${rEquipe.status} ${rEquipe.j.error?.code} / ${rData.status} ${rData.j.error?.code} / ${rRuim.status} ${rRuim.j.error?.code} / ${rRuimE.status} ${rRuimE.j.error?.code} / ${rAcao.status} ${rAcao.j.error?.code}`
  )
  const depois = `${linhasNoSiga(ESCAVADEIRA)}/${linhasNoSiga(COM_MEDICAO)}/${linhasNoSiga(TRANSFERIDA)}/${periodosNoSiga()}`
  check('nenhuma recusa gravou nada', antes === depois, `${antes} → ${depois}`)
  await aparelhoIgual(apt, 'com as linhas, as frações e os períodos gravados')

  const docs = sql(
    `select tipo, estado, count(*) from integracao_documento where id in (${criadas.docs.map((d) => `'${d}'`).join(',')}) group by 1, 2 order by 1, 2`
  ).replace(/\n/g, ' ')
  check(
    'registro no InfraWork: o que foi enviado e o que foi simulado, por tipo',
    docs ===
      'parte_diaria_epp|enviado|2 parte_diaria_epp|simulado|1 parte_diaria_mve|enviado|6 parte_diaria_mve|simulado|1',
    docs
  )

  // ── item de contrato de cada linha: o do projeto da obra ──
  // O equipamento com itens de projetos diferentes na mesma data: cada linha leva o item do projeto da obra dela
  // (e do serviço dela, quando há item do serviço), e o registro do envio guarda os candidatos e o critério.
  const contratoDaLinha = (id) =>
    mysql(`select mve_contrato_item_id from mvt_mve where mve_id = ${id ?? 0}`)
  const escolhaNoDoc = (id, i = 0) =>
    doc(
      id,
      `enviado->'linhas'->${i}->>'contratoItemId', enviado->'linhas'->${i}->'contrato'->>'criterio', (select string_agg(c->>'contratoItemId', ',' order by (c->>'contratoItemId')::int) from jsonb_array_elements(enviado->'linhas'->${i}->'contrato'->'candidatos') c), (select string_agg(coalesce(c->>'projetoId', 'nulo'), ',' order by (c->>'contratoItemId')::int) from jsonb_array_elements(enviado->'linhas'->${i}->'contrato'->'candidatos') c)`
    )
  const cDois = await campo(apt, 'parte_diaria_contexto', { mve_id: DOIS_PROJETOS })
  check(
    'contexto do equipamento com itens de dois projetos: o contrato "do dia" continua sendo o de menor número, e os itens do mês vêm com o projeto de cada um',
    cDois.status === 200 &&
      cDois.j.contratoMes?.contratoItemId === 1111 &&
      cDois.j.dia?.contratoDia?.contratoItemId === 1111 &&
      cDois.j.contratos
        ?.map((c) => `${c.contratoItemId}:${c.projetoId}:${c.projetoCmve}:${c.servicoId}:${c.pup}`)
        .join(' ') === '1111:175:false:null:150 1112:174:false:null:180 1119:174:false:912:200',
    `${cDois.status} ${curto(cDois.j.contratos, 400)} ${curto(cDois.j.error)}`
  )
  const duasObras = () => [
    linha({ medicaoTermino: 808 }),
    linha({
      obraId: 2,
      servicoExecutadoId: 912,
      medicaoTermino: 815,
      hInicio: '13:00',
      hFim: '17:00'
    })
  ]
  await definirModo('simulacao')
  const sDois = lancMve(DOIS_PROJETOS, duasObras(), { horimetroInicialEsperado: 800 })
  const simDois = await enviarMve(apt, sDois)
  check(
    'simulação com dois itens vigentes: a linha leva o item do projeto da obra (1112, não o 1111 de menor número), a do serviço 912 leva o item desse serviço (1119), e o registro guarda os candidatos e o critério',
    simDois.status === 200 &&
      simDois.j.simulado === true &&
      simDois.j.linhas?.map((x) => x.contratoItemId).join(',') === '1112,1119' &&
      simDois.j.contratoItemId === 1112 &&
      simDois.j.avisos === undefined &&
      escolhaNoDoc(sDois.id, 0) === '1112|PROJETO_DA_OBRA|1111,1112,1119|175,174,174' &&
      escolhaNoDoc(sDois.id, 1) === '1119|PROJETO_DA_OBRA|1111,1112,1119|175,174,174' &&
      linhasNoSiga(DOIS_PROJETOS) === 0,
    `${simDois.status} ${curto(simDois.j, 300)} | ${escolhaNoDoc(sDois.id, 0)} | ${escolhaNoDoc(sDois.id, 1)}`
  )
  await definirModo('ligada')
  const eDois = lancMve(DOIS_PROJETOS, duasObras(), { horimetroInicialEsperado: 800 })
  const envDois = await enviarMve(apt, eDois)
  criadas.mve.push(...(envDois.j.sigaMveIds ?? []))
  check(
    'ligado: cada linha gravada em mvt_mve com o item de contrato dela (1112 e 1119)',
    envDois.status === 200 &&
      contratoDaLinha(envDois.j.sigaMveIds?.[0]) === '1112' &&
      contratoDaLinha(envDois.j.sigaMveIds?.[1]) === '1119' &&
      escolhaNoDoc(eDois.id, 0) === '1112|PROJETO_DA_OBRA|1111,1112,1119|175,174,174',
    `${envDois.status} ${curto(envDois.j, 200)} | ${contratoDaLinha(envDois.j.sigaMveIds?.[0])} ${contratoDaLinha(envDois.j.sigaMveIds?.[1])}`
  )
  const eCentral = lancMve(SO_NA_CENTRAL, [linha({ medicaoTermino: 908 })], {
    horimetroInicialEsperado: 900
  })
  const envCentral = await enviarMve(apt, eCentral)
  criadas.mve.push(...(envCentral.j.sigaMveIds ?? []))
  check(
    'equipamento sem item no projeto da obra: vale o item do projeto 0.034 (1114), sem aviso',
    envCentral.status === 200 &&
      contratoDaLinha(envCentral.j.sigaMveIds?.[0]) === '1114' &&
      envCentral.j.avisos === undefined &&
      escolhaNoDoc(eCentral.id) === '1114|PROJETO_PADRAO|1113,1114|175,52',
    `${envCentral.status} ${curto(envCentral.j, 200)} | ${escolhaNoDoc(eCentral.id)}`
  )
  // a obra passa a ser de projeto da central de máquinas (CMVE): sem item no projeto dela, também vale o do 0.034
  mysql("update cdt_projeto set projeto_cmve = 'S' where projeto_id = 174")
  const eCmve = lancMve(
    SO_NA_CENTRAL,
    [linha({ medicaoTermino: 912, hInicio: '13:00', hFim: '15:00' })],
    { modo: 'FRACOES', horimetroInicialEsperado: 908 }
  )
  const envCmve = await enviarMve(apt, eCmve)
  mysql("update cdt_projeto set projeto_cmve = 'N' where projeto_id = 174")
  criadas.mve.push(...(envCmve.j.sigaMveIds ?? []))
  check(
    'obra de projeto da central de máquinas sem item no projeto dela: também o do 0.034 (1114)',
    envCmve.status === 200 &&
      contratoDaLinha(envCmve.j.sigaMveIds?.[0]) === '1114' &&
      escolhaNoDoc(eCmve.id) === '1114|PROJETO_PADRAO|1113,1114|175,52',
    `${envCmve.status} ${curto(envCmve.j, 200)} | ${escolhaNoDoc(eCmve.id)}`
  )
  // o 999 passa a ser de outra central de máquinas: não vale de alternativa (só o 0.034 vale)
  mysql("update cdt_projeto set projeto_cmve = 'S' where projeto_id = 999")
  const eSem = lancMve(SEM_PROJETO, [linha({ medicaoTermino: 958 })], {
    horimetroInicialEsperado: 950
  })
  const envSem = await enviarMve(apt, eSem)
  mysql("update cdt_projeto set projeto_cmve = 'N' where projeto_id = 999")
  criadas.mve.push(...(envSem.j.sigaMveIds ?? []))
  check(
    'nenhum item do projeto da obra nem do 0.034 (o outro é de outra central de máquinas): vale o de menor número (1115), como antes, e a resposta avisa que o contrato é de outro projeto',
    envSem.status === 200 &&
      contratoDaLinha(envSem.j.sigaMveIds?.[0]) === '1115' &&
      envSem.j.avisos?.length === 1 &&
      /^Linha 1: O contrato usado \(item 1115\) é de outro projeto/.test(envSem.j.avisos[0]) &&
      escolhaNoDoc(eSem.id) === '1115|MENOR_ID|1115,1116|175,999' &&
      doc(eSem.id, "resposta->'avisos'->>0") === envSem.j.avisos[0],
    `${envSem.status} ${curto(envSem.j, 300)} | ${escolhaNoDoc(eSem.id)}`
  )

  // ── sem chefe do projeto na data: o chefe do cadastro do equipamento, como o SIGA web grava ──
  const nomeDoOutro = mysql('select usuario_nome from sys_usuario where usuario_id = 4')
  mysql(
    `update sys_usuario_tem_projeto_historico set usuario_tem_projeto_historico_dt_inicial = '2099-01-01' where usuario_tem_projeto_historico_id = 1;
     update cdt_mve set mve_chefe_equipe_id = 4 where mve_id in (${SEM_PROJETO}, ${PLACA_DOIS_PROJETOS})`
  )
  const eCadastro = lancMve(
    SEM_PROJETO,
    [linha({ medicaoTermino: 962, hInicio: '13:00', hFim: '15:00' })],
    { modo: 'FRACOES', horimetroInicialEsperado: 958 }
  )
  const envCadastro = await enviarMve(apt, eCadastro)
  criadas.mve.push(...(envCadastro.j.sigaMveIds ?? []))
  const chefeDaLinha = mysql(
    `select concat_ws('|', mve_chefe_equipe_id, mve_chefe_equipe_nome) from mvt_mve where mve_id = ${envCadastro.j.sigaMveIds?.[0] ?? 0}`
  )
  const pDois = lancEpp({ mveId: PLACA_DOIS_PROJETOS })
  const eppDois = await enviarEpp(apt, pDois)
  if (eppDois.j.sigaEppId) criadas.epp.push(eppDois.j.sigaEppId)
  const lEppDois = mysql(
    `select concat_ws('|', equipamento_pequeno_contrato_item_id, equipamento_pequeno_chefe_equipe_id, equipamento_pequeno_chefe_equipe_nome, cast(equipamento_valor as double)) from mvt_equipamento_pequeno where equipamento_pequeno_id = ${eppDois.j.sigaEppId ?? 0}`
  )
  await aparelhoIgual(apt, 'com o projeto sem chefe na data')
  // sem chefe no projeto e sem chefe no cadastro do equipamento: aí sim é recusa
  mysql(`update cdt_mve set mve_chefe_equipe_id = 0 where mve_id = ${SEM_PROJETO}`)
  const semNenhum = await enviarMve(
    apt,
    lancMve(SEM_PROJETO, [linha({ medicaoTermino: 966, hInicio: '15:00', hFim: '16:00' })], {
      modo: 'FRACOES',
      horimetroInicialEsperado: 962
    })
  )
  reporCadastro()
  check(
    'projeto sem chefe na data: a linha leva o chefe do cadastro do equipamento (antes era recusa); sem nenhum dos dois, recusa',
    envCadastro.status === 200 &&
      envCadastro.j.chefeEquipeId === 4 &&
      chefeDaLinha === `4|${nomeDoOutro}` &&
      semNenhum.status === 422 &&
      semNenhum.j.error?.code === 'OBRA_SEM_CHEFE',
    `${envCadastro.status} ${curto(envCadastro.j, 200)} | ${chefeDaLinha} / ${semNenhum.status} ${semNenhum.j.error?.code}`
  )
  check(
    'pequeno porte com itens de dois projetos: o período leva o item do projeto da obra (1118, R$ 3.000, não o 1117 de menor número), com o valor desse preço, e o chefe do cadastro quando o projeto não tem chefe na data',
    eppDois.status === 200 &&
      eppDois.j.contratoItemId === 1118 &&
      eppDois.j.valor === 100 &&
      eppDois.j.chefeEquipeId === 4 &&
      eppDois.j.avisos === undefined &&
      lEppDois === `1118|4|${nomeDoOutro}|100` &&
      escolhaNoDoc(pDois.id) === '1118|PROJETO_DA_OBRA|1117,1118|175,174',
    `${eppDois.status} ${curto(eppDois.j, 240)} | ${lEppDois} | ${escolhaNoDoc(pDois.id)}`
  )

  // ── quem pode lançar: o perfil e as permissões são os do cadastro do SIGA ──
  const fracao = (extra = {}) =>
    lancMve(ESCAVADEIRA, [linha({ hInicio: '13:00', hFim: '15:00', ...extra })], {
      modo: 'FRACOES'
    })
  // apoio sem chefe: no SIGA não vê equipamento nem lança
  mysql('delete from sys_usuario_tem_usuario where usuario_tem_usuario_usuario_id = 1')
  const semChefeLista = await campo(apt, 'parte_diaria_mves')
  const semChefeEnvio = await enviarMve(apt, fracao())
  reporCadastro()
  check(
    'apoio sem chefe: a lista de equipamentos e o envio são recusados com o motivo (403)',
    semChefeLista.status === 403 &&
      semChefeLista.j.error?.code === 'PERFIL_NAO_SUPORTADO' &&
      /sem chefe/.test(semChefeLista.j.error?.message ?? '') &&
      semChefeEnvio.status === 403 &&
      semChefeEnvio.j.error?.code === 'PERFIL_NAO_SUPORTADO',
    `${semChefeLista.status} ${curto(semChefeLista.j.error)} / ${semChefeEnvio.status} ${semChefeEnvio.j.error?.code}`
  )

  // máquina e veículo: a barreira do SIGA web é o formulário (Inserir, Editar ou Clonar), não o método que grava
  tirar(190)
  const semFormulario = await campo(apt, 'parte_diaria_contexto', { mve_id: ESCAVADEIRA })
  const semFormularioEnvio = await enviarMve(apt, fracao())
  dar(191)
  const soEditar = await campo(apt, 'parte_diaria_contexto', { mve_id: ESCAVADEIRA })
  reporCadastro()
  check(
    'sem a permissão do formulário da MVE no SIGA: o contexto diz o que falta e o envio é recusado; só com Editar, lança',
    semFormulario.j.bloqueios?.[0]?.code === 'SEM_PERMISSAO_METODO' &&
      /tela MVE/.test(semFormulario.j.bloqueios[0].message ?? '') &&
      semFormularioEnvio.status === 403 &&
      semFormularioEnvio.j.error?.code === 'SEM_PERMISSAO_METODO' &&
      soEditar.status === 200 &&
      soEditar.j.bloqueios?.length === 0 &&
      soEditar.j.sessao?.permissoes?.inserirMve === true,
    `${curto(semFormulario.j.bloqueios)} / ${semFormularioEnvio.status} ${semFormularioEnvio.j.error?.code} / ${curto(soEditar.j.bloqueios)} ${curto(soEditar.j.sessao?.permissoes)}`
  )

  // administrador temporário da MVE (permissão 346): age como administrador só naquele módulo
  dar(346)
  const admLista = await campo(apt, 'parte_diaria_mves')
  const admTransferida = await campo(apt, 'parte_diaria_contexto', { mve_id: TRANSFERIDA })
  const admPlaca = await campo(apt, 'parte_diaria_contexto', { mve_id: PLACA })
  const admEnvio = await enviarMve(apt, fracao())
  criadas.mve.push(...(admEnvio.j.sigaMveIds ?? []))
  const lAdm = linhaGravada(admEnvio.j.sigaMveIds?.[0])
  const pacAdm = await campo(apt, 'parte_diaria_pacote', { versao: 2 })
  await aparelhoIgual(apt, 'como administrador temporário da MVE')
  reporCadastro()
  const voltou = await campo(apt, 'parte_diaria_mves')
  check(
    'pacote do administrador temporário: a sessão de cada módulo vem separada (administrador na MVE, apoio no pequeno porte); o equipamento do outro chefe, que não tem obra a lançar neste projeto (o contexto dele vem sem obras), fica fora da lista e é contado',
    pacAdm.status === 200 &&
      pacAdm.j.sessoes?.MVE?.admin === true &&
      pacAdm.j.sessoes.EPP?.admin === false &&
      pacAdm.j.mves?.length === 10 &&
      !pacAdm.j.mves.some((m) => m.id === TRANSFERIDA) &&
      pacAdm.j.foraDoProjeto === 1 &&
      admTransferida.j.obras?.length === 0,
    `${pacAdm.status} ${curto(pacAdm.j.sessoes, 300)} ${curto(pacAdm.j.mves?.map((m) => m.id))} fora ${pacAdm.j.foraDoProjeto} obras do transferido ${curto(admTransferida.j.obras)} ${curto(pacAdm.j.error)}`
  )
  check(
    'administrador temporário da MVE: vê as máquinas de todos os chefes (o pequeno porte segue sendo o do chefe dele), não tem bloqueio de chefe e grava a transferência 2; sem a permissão volta a ser apoio',
    admLista.status === 200 &&
      admLista.j.sessao?.admin === true &&
      admLista.j.sessao.perfil === 'AS' &&
      admLista.j.sessao.chefeSessaoId === null &&
      admLista.j.items
        ?.map((m) => m.id)
        .sort()
        .join(',') === '601,701,702,703,704,705,706,707,708,801,802' &&
      admTransferida.status === 200 &&
      admTransferida.j.sessao?.admin === true &&
      admPlaca.status === 200 &&
      admPlaca.j.sessao?.admin === false &&
      admPlaca.j.sessao.perfil === 'SU' &&
      admEnvio.status === 200 &&
      admEnvio.j.transferenciaId === 2 &&
      lAdm ===
        `701|1101|1|911|2|Chefe Administrativo|2|2|5|${hoje}|1250|1258|0|000000|13:00|15:00|sem|sem|N|Apontador01-6.508|1|N` &&
      voltou.j.sessao?.admin === false &&
      voltou.j.sessao.perfil === 'SU' &&
      voltou.j.items?.length === 10,
    `${admLista.status} ${curto(admLista.j.sessao)} ${curto(admLista.j.items?.map((m) => m.id))} / ${admTransferida.status} ${curto(admTransferida.j.error)} / ${curto(admPlaca.j.sessao)} / ${admEnvio.status} ${curto(admEnvio.j, 200)} | ${lAdm} / ${curto(voltou.j.sessao)}`
  )
}

try {
  await roteiro()
} catch (e) {
  falhas++
  console.log(`✗ o roteiro parou: ${e?.message ?? e}`)
} finally {
  // limpeza: só o que o roteiro criou, pelo número; e o cadastro de teste de volta ao que era
  try {
    reporCadastro()
    const mve = criadas.mve.filter((id) => Number.isInteger(id) && id > 0)
    const epp = criadas.epp.filter((id) => Number.isInteger(id) && id > 0)
    if (mve.length) mysql(`delete from mvt_mve where mve_id in (${mve.join(',')})`)
    if (epp.length)
      mysql(
        `delete from mvt_equipamento_pequeno where equipamento_pequeno_id in (${epp.join(',')})`
      )
    if (criadas.docs.length)
      sql(
        `delete from integracao_documento where id in (${criadas.docs.map((d) => `'${d}'`).join(',')})`
      )
    if (god && modoOriginal) await definirModo(modoOriginal)
    console.log(
      `limpeza: ${mve.length} linha(s) de mvt_mve, ${epp.length} período(s) e ${criadas.docs.length} registro(s) do roteiro apagados; módulo de volta a "${modoOriginal ?? '?'}"`
    )
  } catch (e) {
    falhas++
    console.log(`✗ a limpeza falhou: ${e?.message ?? e}`)
  }
}
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
