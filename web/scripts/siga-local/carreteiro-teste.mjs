// Carreteiro de terceiros pela função siga-campo, no stack local (cópia local do SIGA + login falso na 5599):
// catálogos (com os rótulos das siglas do SIGA, a marca de volume travado e a capacidade do caminhão), o pacote para
// uso sem sinal (`carreteiro_pacote`: igual às leituras, com a vigência dos contratos e os equipamentos de carga),
// conferência, modo desligado, simulação, envio com os cálculos conferidos, a numeração da ficha (só a série dos
// terceiros), o volume travado na capacidade do caminhão, o campo opcional vazio gravado NULL, o equipamento de
// carga gravado na coluna dele, reenvio e recusas, e quem pode lançar pelo cadastro do SIGA (apoio sem chefe, obras
// do chefe, permissão por método, administrador temporário).
import { execFileSync } from 'node:child_process'

const URL = 'http://127.0.0.1:56421'
const ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
const OBRA = process.argv[2]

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
const pedir = async (token, corpo, funcao = 'siga-campo') => {
  const r = await fetch(`${URL}/functions/v1/${funcao}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${token}` },
    body: JSON.stringify(corpo)
  })
  return { status: r.status, j: await r.json().catch(() => ({})) }
}
const campo = (token, acao, extra = {}) => pedir(token, { acao, obra_id: OBRA, ...extra })
const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())

// preparação
for (let i = 0; i < 20; i++) {
  const r = await fetch(`${URL}/functions/v1/siga-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  }).catch(() => null)
  if (r?.status === 400) break
  await new Promise((r) => setTimeout(r, 3000))
}
sql('delete from integracao_login_tentativa')
sql(`delete from integracao_documento where obra_id = '${OBRA}'`)
mysql(
  "delete from mvt_carreteiro_rodoviario; delete from mvt_carreteiro_urbana; delete from mvt_carreteiro; update sys_usuario set usuario_inativo = 'N' where usuario_id = 1"
)
// A frota própria da obra já está na ficha 81921 (número posto numa linha de parte diária, em mvt_mve.mve_ficha): é
// outra série, e a ficha de terceiro não pode sair 81922. A linha é do roteiro e sai no fim.
const QUEM_SEMEIA = 'roteiro carreteiro-teste'
const tirarSemente = () =>
  mysql(`delete from mvt_mve where mve_cadastrador_nome = '${QUEM_SEMEIA}'`)
tirarSemente()
mysql(
  `insert into mvt_mve (mve_mve_id, mve_obra_id, mve_dt_movimentacao, mve_ficha, mve_medicao_gerada, mve_cadastrador_nome, mve_cadastrador_dh, mve_deletado) values (705, 1, '${hoje.slice(0, 4)}-01-15', '81921', 'N', '${QUEM_SEMEIA}', now(), 'N')`
)
const god = (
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
const modo = async (m) =>
  (
    await fetch(`${URL}/rest/v1/rpc/siga_gravacao_definir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${god}` },
      body: JSON.stringify({ _obra_id: OBRA, _modo: m, _modulo: 'carreteiro' })
    })
  ).status

// ── catálogos ──
const cat = await campo(apt, 'carreteiro_catalogo')
check(
  'catálogo: obras do projeto (rodoviária e urbana), locais de carga e destinos, sem nada de outro projeto',
  cat.status === 200 &&
    cat.j.obras?.length === 2 &&
    cat.j.obras.some((o) => o.tipo === 'R') &&
    cat.j.obras.some((o) => o.tipo === 'U') &&
    cat.j.locais_carga?.length === 7 &&
    cat.j.destinos_rodoviario?.length === 4 &&
    cat.j.destinos_urbana?.length === 2,
  `${cat.status} ${JSON.stringify(cat.j).slice(0, 420)}`
)
const nomeDe = (lista, id) => (lista ?? []).find((x) => x.id === id)?.nome
const rotulos = [
  nomeDe(cat.j.locais_carga, 301),
  nomeDe(cat.j.locais_carga, 302),
  nomeDe(cat.j.locais_carga, 303),
  nomeDe(cat.j.locais_carga, 305),
  nomeDe(cat.j.locais_carga, 306),
  nomeDe(cat.j.locais_carga, 307),
  nomeDe(cat.j.locais_carga, 308),
  nomeDe(cat.j.destinos_rodoviario, 403),
  nomeDe(cat.j.destinos_rodoviario, 404),
  nomeDe(cat.j.destinos_urbana, 452)
].join(' | ')
check(
  'rótulos das siglas como no SIGA: na origem, P é pista, C cascalheira, CE caixa de empréstimo, A areial e SE subempreiteiro; no destino, CE e SE valem o mesmo e A é avenida',
  rotulos ===
    'Jazida — Jazida J1 | Pedreira — Pedreira Boa Vista | Pista — Pista | Cascalheira — Km 30 | Caixa de empréstimo — Lado direito | Areial — Rio Verde | Subempreiteiro — Britagem Sul | Caixa de empréstimo | Subempreiteiro | Avenida',
  rotulos
)
const obraR = cat.j.obras?.find((o) => o.tipo === 'R')?.id
const obraU = cat.j.obras?.find((o) => o.tipo === 'U')?.id
const cam = await campo(apt, 'carreteiro_caminhoes', { obra_siga_id: obraR, dt: hoje })
check(
  'caminhões: o chefe da obra, os terceiros dele com contrato na data (sem o de contrato vencido) e o caminhão da frota própria, marcado, cada um com a capacidade de carga do cadastro',
  cam.status === 200 &&
    cam.j.chefe?.id === 2 &&
    cam.j.caminhoes?.map((c) => `${c.id}:${c.proprio}:${c.capacidadeCarga}`).join(',') ===
      '501:false:14,502:false:0,601:true:12' &&
    cam.j.caminhoes[0].placa === 'ABC1D23',
  `${cam.status} ${JSON.stringify(cam.j).slice(0, 300)}`
)
const srv = await campo(apt, 'carreteiro_servicos', { mve_id: 501, dt: hoje })
const marca = (r) =>
  (r.j.servicos ?? [])
    .map((s) => `${s.id}:${s.bloqueioCubagem}:${s.capacidadeCarga}`)
    .sort()
    .join(',')
const srvSemCapacidade = await campo(apt, 'carreteiro_servicos', { mve_id: 502, dt: hoje })
check(
  'serviços do caminhão pelos itens de contrato vigentes; cada um diz se trava o volume na capacidade do caminhão, e traz a capacidade dele',
  srv.status === 200 &&
    marca(srv) === '901:false:14,902:false:14,904:true:14' &&
    srv.j.servicos.find((s) => s.id === 901)?.contratoPreco === 2.5 &&
    marca(srvSemCapacidade) === '901:false:0,904:true:0',
  `${srv.status} ${marca(srv)} / ${marca(srvSemCapacidade)} ${JSON.stringify(srv.j.error ?? '')}`
)
const pre = await campo(apt, 'carreteiro_precheck', { obra_siga_id: obraR, mve_id: 501, dt: hoje })
const preSemCapacidade = await campo(apt, 'carreteiro_precheck', {
  obra_siga_id: obraR,
  mve_id: 502,
  dt: hoje
})
const falaDaCapacidade = (r) => (r.j.avisos ?? []).filter((a) => /capacidade de carga/.test(a))
check(
  'conferência do cabeçalho passa; no caminhão sem capacidade no cadastro, avisa que o serviço de volume travado não pode ser lançado',
  pre.status === 200 &&
    pre.j.ok === true &&
    pre.j.chefe?.id === 2 &&
    falaDaCapacidade(pre).length === 0 &&
    preSemCapacidade.j.ok === true &&
    falaDaCapacidade(preSemCapacidade).length === 1 &&
    /Transporte de cascalho/.test(falaDaCapacidade(preSemCapacidade)[0]),
  `${JSON.stringify(pre.j).slice(0, 200)} / ${JSON.stringify(preSemCapacidade.j.avisos)}`
)
const preFora = await campo(apt, 'carreteiro_precheck', { obra_siga_id: 3, mve_id: 501, dt: hoje })
const semVinculo = await campo(god, 'carreteiro_catalogo')
check(
  'obra de outro projeto e usuário sem vínculo com o SIGA são recusados',
  preFora.status === 403 &&
    preFora.j.error?.code === 'PROJETO_NAO_AUTORIZADO' &&
    semVinculo.status === 403 &&
    semVinculo.j.error?.code === 'USUARIO_SEM_VINCULO',
  `${preFora.status} ${preFora.j.error?.code} / ${semVinculo.status} ${semVinculo.j.error?.code}`
)

// ── pacote para uso sem sinal: o que as leituras acima dão, numa chamada ──
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const somarDias = (iso, dias) =>
  new Date(Date.parse(`${iso}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10)
const pac = await campo(apt, 'carreteiro_pacote', { dt: hoje })
check(
  'pacote: numa chamada, o catálogo igual ao de carreteiro_catalogo (obras, locais de carga e destinos, com os rótulos)',
  pac.status === 200 &&
    pac.j.versao === 1 &&
    pac.j.dt === hoje &&
    pac.j.projeto_id === cat.j.projeto_id &&
    pac.j.modo === cat.j.modo &&
    igual(pac.j.obras, cat.j.obras) &&
    igual(pac.j.locais_carga, cat.j.locais_carga) &&
    igual(pac.j.destinos_rodoviario, cat.j.destinos_rodoviario) &&
    igual(pac.j.destinos_urbana, cat.j.destinos_urbana),
  `${pac.status} ${JSON.stringify(pac.j).slice(0, 300)}`
)
/** Chefe e caminhões de uma obra, tirados do pacote no formato de carreteiro_caminhoes. */
const caminhoesDoPacote = (p, obraId) => {
  const o = p.j.por_obra?.[String(obraId)]
  return {
    chefe: o?.chefe ?? null,
    caminhoes: (o?.caminhoes ?? []).map((id) => {
      const c = (p.j.caminhoes ?? []).find((x) => x.id === id)
      return (
        c && {
          id: c.id,
          prefixo: c.prefixo,
          placa: c.placa,
          marca: c.marca,
          modelo: c.modelo,
          proprio: c.proprio,
          capacidadeCarga: c.capacidadeCarga
        }
      )
    })
  }
}
const camU = await campo(apt, 'carreteiro_caminhoes', { obra_siga_id: obraU, dt: hoje })
check(
  'pacote: o chefe e os caminhões de cada obra são os de carreteiro_caminhoes (terceiros e frota própria, com placa e capacidade), sem o caminhão de contrato vencido',
  igual(caminhoesDoPacote(pac, obraR), { chefe: cam.j.chefe, caminhoes: cam.j.caminhoes }) &&
    igual(caminhoesDoPacote(pac, obraU), { chefe: camU.j.chefe, caminhoes: camU.j.caminhoes }) &&
    (pac.j.caminhoes ?? []).map((c) => c.id).join(',') === '501,502,601',
  `${JSON.stringify(caminhoesDoPacote(pac, obraR)).slice(0, 260)} | ${JSON.stringify(cam.j).slice(0, 200)}`
)
/** A lista de serviços de um caminhão numa data, montada dos itens de contrato do pacote (a regra de carreteiro_servicos). */
const servicosDoPacote = (p, mveId, dt) => {
  const c = (p.j.caminhoes ?? []).find((x) => x.id === mveId)
  const porServico = new Map()
  for (const i of c?.itens ?? []) {
    if (!(i.contratoDtInicio <= dt && dt <= i.contratoDtFinal)) continue
    const atual = porServico.get(i.id)
    if (!atual) porServico.set(i.id, { item: i, qtd: 1 })
    else {
      atual.qtd += 1
      if (i.contratoItemId > atual.item.contratoItemId) atual.item = i
    }
  }
  return [...porServico.values()]
    .map(({ item, qtd }) => ({
      id: item.id,
      nome: item.nome,
      inativo: item.inativo,
      unidade: item.unidade,
      material: item.material,
      contratoItemId: item.contratoItemId,
      contratoGarantia: item.contratoGarantia,
      contratoPreco: item.contratoPreco,
      contratoDtInicio: item.contratoDtInicio,
      contratoDtFinal: item.contratoDtFinal,
      contratoItensVigentes: qtd,
      bloqueioCubagem: item.bloqueioCubagem,
      capacidadeCarga: c.capacidadeCarga
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome))
}
const srvProprio = await campo(apt, 'carreteiro_servicos', { mve_id: 601, dt: hoje })
check(
  'pacote: os serviços de cada caminhão, montados dos itens de contrato dele, são os de carreteiro_servicos (contrato, preço, garantia, a marca de volume travado e a capacidade)',
  igual(servicosDoPacote(pac, 501, hoje), srv.j.servicos) &&
    igual(servicosDoPacote(pac, 502, hoje), srvSemCapacidade.j.servicos) &&
    igual(servicosDoPacote(pac, 601, hoje), srvProprio.j.servicos) &&
    srv.j.servicos.length === 3 &&
    srvProprio.j.servicos.length === 2,
  `${JSON.stringify(servicosDoPacote(pac, 501, hoje)).slice(0, 240)} | ${JSON.stringify(srv.j.servicos).slice(0, 240)}`
)
// A lista guardada vale pela virada do mês: os itens vêm com a vigência, numa janela à frente. Um contrato que
// só começa amanhã já está no pacote de hoje, fora da lista de hoje e dentro da de amanhã.
const amanha = somarDias(hoje, 1)
mysql(
  `insert into cdt_contrato_item (contrato_item_id, contrato_item_mve_id, contrato_item_projeto_id, contrato_item_forma_remuneracao_id, contrato_item_servico_executado_id, contrato_item_preco_unitario_produtivo, contrato_item_dt_inicio, contrato_item_dt_final, contrato_item_garantia) values (1990, 501, 174, 1, 903, 4.40, '${amanha}', '${somarDias(hoje, 40)}', 0)`
)
const pacJanela = await campo(apt, 'carreteiro_pacote', { dt: hoje })
const srvAmanha = await campo(apt, 'carreteiro_servicos', { mve_id: 501, dt: amanha })
mysql('delete from cdt_contrato_item where contrato_item_id = 1990')
check(
  'pacote: contrato que começa amanhã já vem (com a vigência): não entra na lista de hoje e entra na de amanhã, igual à que o servidor daria amanhã',
  igual(servicosDoPacote(pacJanela, 501, hoje), srv.j.servicos) &&
    igual(servicosDoPacote(pacJanela, 501, amanha), srvAmanha.j.servicos) &&
    srvAmanha.j.servicos?.some((s) => s.id === 903 && s.contratoItemId === 1990 && s.contratoPreco === 4.4),
  `${JSON.stringify(servicosDoPacote(pacJanela, 501, amanha)).slice(0, 300)} | ${JSON.stringify(srvAmanha.j.servicos).slice(0, 300)}`
)
// Equipamentos de carga: o app oferece os equipamentos da obra (ativos, não excluídos, com um chefe de equipe do
// projeto 174), com os pontos do prefixo trocados por espaço. O SIGA web oferece o cadastro inteiro, e o envio aceita
// qualquer equipamento ativo, como ele.
const ativos = mysql(
  "select group_concat(mve_id order by mve_prefixo separator ',') from cdt_mve where mve_deletado = 'N' and mve_inativo = 'N' and mve_chefe_equipe_id in (select usuario_tem_projeto_usuario_id from sys_usuario_tem_projeto where usuario_tem_projeto_projeto_id = 174)"
)
mysql(
  "update cdt_mve set mve_prefixo = 'ES.15' where mve_id = 705; update cdt_mve set mve_inativo = 'S' where mve_id = 707; update cdt_mve set mve_deletado = 'S' where mve_id = 708; update cdt_mve set mve_chefe_equipe_id = 4 where mve_id = 706"
)
const pacEquip = await campo(apt, 'carreteiro_pacote', { dt: hoje })
mysql(
  "update cdt_mve set mve_prefixo = 'ES-15' where mve_id = 705; update cdt_mve set mve_inativo = 'N' where mve_id = 707; update cdt_mve set mve_deletado = 'N' where mve_id = 708; update cdt_mve set mve_chefe_equipe_id = 2 where mve_id = 706"
)
const equipamentos = pacEquip.j.equipamentos_carga ?? []
check(
  'pacote: os equipamentos de carga são os da obra (ativos, com um chefe de equipe do projeto), em ordem de prefixo, com o rótulo do SIGA (ponto vira espaço); inativo, excluído e equipamento de chefe de outro projeto ficam de fora',
  (pac.j.equipamentos_carga ?? []).map((e) => e.id).join(',') === ativos &&
    ativos.split(',').length === 14 &&
    equipamentos.length === 11 &&
    equipamentos.find((e) => e.id === 705)?.prefixo === 'ES 15' &&
    !equipamentos.some((e) => e.id === 706 || e.id === 707 || e.id === 708) &&
    pac.j.equipamentos_carga.find((e) => e.id === 701)?.descricao === 'Caterpillar 320',
  `${(pac.j.equipamentos_carga ?? []).map((e) => e.id).join(',')} | ${ativos} | ${JSON.stringify(equipamentos).slice(0, 200)}`
)
const pacSemVinculo = await campo(god, 'carreteiro_pacote')
check(
  'pacote: quem lança (apoio do chefe 2, com as permissões das duas telas e o prazo retroativo do SIGA), a transferência e a medição de cada caminhão; usuário sem vínculo com o SIGA é recusado',
  igual(pac.j.permissoes, {
    admin: false,
    chefeSessao: 2,
    terceiro: true,
    proprio: true,
    inibeRetroativo: false,
    diasRetroativo: 270
  }) &&
    pac.j.sem_acesso === null &&
    igual(pac.j.caminhoes.find((c) => c.id === 501)?.transferencia, {
      id: 10,
      dt: `${hoje.slice(0, 4)}-01-01`,
      destinoId: 2
    }) &&
    pac.j.caminhoes.every((c) => c.medicaoGerada === false) &&
    pacSemVinculo.status === 403 &&
    pacSemVinculo.j.error?.code === 'USUARIO_SEM_VINCULO',
  `${JSON.stringify(pac.j.permissoes)} ${pac.j.sem_acesso} ${JSON.stringify(pac.j.caminhoes?.[0]?.transferencia)} / ${pacSemVinculo.status} ${pacSemVinculo.j.error?.code}`
)

// ── ficha ──
const viagem = (extra = {}) => ({
  id: crypto.randomUUID(),
  servicoExecutadoId: 901,
  servicoExecutadoNome: 'Transporte de material de jazida',
  mveId: 501,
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
const fichaR = (extra = {}) => ({
  id: crypto.randomUUID(),
  tipo: 'R',
  mveId: 501,
  obraId: obraR,
  dtMovimentacao: hoje,
  capturedAt: new Date().toISOString(),
  viagens: [viagem(), viagem({ cargaHora: '08:20', descargaHora: '08:55', volume: 12.5 })],
  ...extra
})
const enviar = (token, ficha) => campo(token, 'carreteiro_enviar', { ficha })
const fichas = () => Number(mysql('select count(*) from mvt_carreteiro'))

await modo('desligada')
const desl = await enviar(apt, fichaR())
check(
  'módulo desligado: a ficha é recusada',
  desl.status === 403 && desl.j.error?.code === 'MODULO_DESLIGADO',
  `${desl.status} ${desl.j.error?.code}`
)

check('o god põe o Carreteiro em simulação', (await modo('simulacao')) < 300)
const f1 = fichaR()
const sim = await enviar(apt, f1)
const docSim = sql(
  `select estado, enviado->'cabecalho'->>'ficha', jsonb_array_length(enviado->'viagens'), enviado->'viagens'->0->'calc'->>'vpgcar' from integracao_documento where id = '${f1.id}'`
)
check(
  'simulação: confere e calcula contra o SIGA, guarda as linhas e não grava; a ficha de terceiro é a 00001, mesmo com a frota própria da obra em 81921',
  sim.status === 200 &&
    sim.j.simulado === true &&
    sim.j.valorFicha === 281.25 &&
    docSim === 'simulado|00001|2|125' &&
    fichas() === 0,
  `${sim.status} ${JSON.stringify(sim.j).slice(0, 220)} | ${docSim}`
)

await modo('ligada')
const f2 = fichaR()
const env = await enviar(apt, f2)
const cab = mysql(
  `select carreteiro_obra_id, carreteiro_mve_id, carreteiro_chefe_equipe_id, carreteiro_chefe_equipe_nome, carreteiro_transferencia_id, carreteiro_ficha, carreteiro_valor_ficha, carreteiro_ficha_concreto, carreteiro_medicao_gerada, carreteiro_cadastrador_nome, carreteiro_deletado from mvt_carreteiro where carreteiro_id = ${env.j.carreteiroId ?? 0}`
).split('\t')
const v1 = mysql(
  `select carreteiro_rodoviario_servico_executado_id, carreteiro_rodoviario_contrato_item_id, carreteiro_rodoviario_volume, carreteiro_rodoviario_carga_hora, carreteiro_rodoviario_qde_vg, carreteiro_rodoviario_producao, carreteiro_rodoviario_dtcalc, carreteiro_rodoviario_dtpg, carreteiro_rodoviario_vpgcar, carreteiro_rodoviario_mtransp, carreteiro_rodoviario_cadastrador_nome, timestampdiff(second, carreteiro_rodoviario_cadastrador_dh, now()) < 120, ifnull(carreteiro_rodoviario_carga_dt_fixo, 'NULL'), ifnull(carreteiro_rodoviario_mve_id, 'NULL') from mvt_carreteiro_rodoviario where carreteiro_rodoviario_carreteiro_id = ${env.j.carreteiroId ?? 0} order by carreteiro_rodoviario_id limit 1`
).split('\t')
check(
  'ligado: cabeçalho gravado com chefe da obra, transferência, número e valor da ficha, e o nome de quem lançou',
  env.status === 200 &&
    cab.join('|') === `${obraR}|501|2|Chefe Administrativo|10|00001|281.25|N|N|Apontador01-6.508|N`,
  `${env.status} ${JSON.stringify(env.j).slice(0, 160)} | ${cab.join('|')}`
)
check(
  'viagem gravada com o item de contrato e os cálculos do SIGA (DT calculado 3, pago 5 pela garantia, valor 125,00), o DT fixo informado e o equipamento de carga vazio',
  v1.join('|') ===
    '901|1001|10.00|07:10:00|1|50.00|3.0000|5.0000|125.00|13.0000|Apontador01-6.508|1|2.00|NULL',
  v1.join('|')
)
const de = await enviar(apt, f2)
check(
  'reenvio do mesmo id: devolve a resposta guardada e não grava de novo',
  de.status === 200 &&
    de.j.jaGravado === true &&
    de.j.carreteiroId === env.j.carreteiroId &&
    fichas() === 1,
  `${de.status} ${JSON.stringify(de.j).slice(0, 120)}`
)
const mesmoConteudo = await enviar(apt, { ...f2, id: crypto.randomUUID() })
check(
  'mesma ficha com outro id: reconhecida pelo conteúdo, não duplica',
  mesmoConteudo.status === 200 && mesmoConteudo.j.jaGravado === true && fichas() === 1,
  `${mesmoConteudo.status} ${JSON.stringify(mesmoConteudo.j).slice(0, 120)}`
)
const segunda = await enviar(
  apt,
  fichaR({
    mveId: 502,
    viagens: [viagem({ mveId: 502, cargaHora: '09:00', descargaHora: '09:30' })]
  })
)
const seriePropria = mysql(
  `select max(cast(mve_ficha as unsigned)) from mvt_mve where mve_obra_id = ${obraR} and year(mve_dt_movimentacao) = ${hoje.slice(0, 4)} and mve_deletado = 'N'`
)
check(
  'segunda ficha de terceiro da obra no ano recebe o número seguinte da série dos terceiros (00002), sem olhar a da frota própria (81921)',
  segunda.status === 200 &&
    env.j.numeroFicha === '00001' &&
    segunda.j.numeroFicha === '00002' &&
    seriePropria === '81921',
  `${segunda.status} ${JSON.stringify(segunda.j).slice(0, 140)} | frota própria em ${seriePropria}`
)

// ── volume travado na capacidade do caminhão e campo opcional vazio ──
// As duas fichas daqui são apagadas em seguida: o viagens-producao-teste.mjs conta as viagens que ficam.
const umaDoServico904 = (extra = {}) =>
  viagem({
    servicoExecutadoId: 904,
    servicoExecutadoNome: 'Transporte de cascalho',
    cargaHora: '15:00',
    descargaHora: '15:30',
    cargaDtFixo: null,
    volume: 7,
    ...extra
  })
const fTravado = fichaR({ viagens: [umaDoServico904()] })
const travado = await enviar(apt, fTravado)
const vTravado = mysql(
  `select carreteiro_rodoviario_servico_executado_id, carreteiro_rodoviario_contrato_item_id, carreteiro_rodoviario_volume, ifnull(carreteiro_rodoviario_carga_dt_fixo, 'NULL'), carreteiro_rodoviario_descarga_largura, carreteiro_rodoviario_descarga_comprimento, carreteiro_rodoviario_dtcalc, carreteiro_rodoviario_dtpg, carreteiro_rodoviario_producao, carreteiro_rodoviario_vpgcar, carreteiro_rodoviario_mtransp from mvt_carreteiro_rodoviario where carreteiro_rodoviario_carreteiro_id = ${travado.j.carreteiroId ?? 0}`
)
  .split('\t')
  .join('|')
const docTravado = sql(
  `select enviado->'viagens'->0->>'volume', enviado->'viagens'->0->>'volumeTravado', payload->'viagens'->0->>'volume', coalesce(enviado->'viagens'->0->>'cargaDtFixo', 'null') from integracao_documento where id = '${fTravado.id}'`
)
check(
  'serviço com a cubagem travada: o volume gravado é a capacidade do caminhão (14,00), não os 7 que o app mandou; o DT fixo que não veio vai NULL (a conta é 14 × 1 km × R$ 3,00) e, sem NF, largura e comprimento ficam 0,00',
  travado.status === 200 &&
    travado.j.numeroFicha === '00003' &&
    travado.j.valorFicha === 42 &&
    vTravado === '904|1007|14.00|NULL|0.00|0.00|1.0000|1.0000|14.00|42.00|15.0000' &&
    docTravado === '14|true|7|null',
  `${travado.status} ${JSON.stringify(travado.j).slice(0, 200)} | ${vTravado} | ${docTravado}`
)
const fNf = fichaR({
  viagens: [
    viagem({ concreto: 'S', nf: '654321', cargaHora: '16:00', descargaHora: '16:30' }),
    viagem({
      concreto: 'S',
      nf: '654322',
      cargaHora: '16:40',
      descargaHora: '17:10',
      descargaLargura: 3.5,
      descargaComprimento: 120
    })
  ]
})
const comNf = await enviar(apt, fNf)
const vNf = mysql(
  `select concat_ws('|', carreteiro_rodoviario_nf, ifnull(carreteiro_rodoviario_descarga_largura, 'NULL'), ifnull(carreteiro_rodoviario_descarga_comprimento, 'NULL'), ifnull(carreteiro_rodoviario_carga_dt_fixo, 'NULL')) from mvt_carreteiro_rodoviario where carreteiro_rodoviario_carreteiro_id = ${comNf.j.carreteiroId ?? 0} order by carreteiro_rodoviario_id`
).replace(/\n/g, ' ; ')
check(
  'ficha com NF: largura e comprimento vazios vão NULL (não 0,00); informados, vão os números',
  comNf.status === 200 && vNf === '654321|NULL|NULL|2.00 ; 654322|3.50|120.00|2.00',
  `${comNf.status} ${JSON.stringify(comNf.j).slice(0, 160)} | ${vNf}`
)
const fSemCapacidade = fichaR({
  mveId: 502,
  viagens: [umaDoServico904({ mveId: 502, volume: 12 })]
})
const semCapacidade = await enviar(apt, fSemCapacidade)
check(
  'serviço com a cubagem travada em caminhão sem capacidade no cadastro: a viagem é recusada no campo volume, com o motivo',
  semCapacidade.status === 422 &&
    semCapacidade.j.error?.code === 'VIAGEM_INVALIDA' &&
    semCapacidade.j.error.campo === 'volume' &&
    semCapacidade.j.error.viagemId === fSemCapacidade.viagens[0].id &&
    /sem capacidade de carga no cadastro do SIGA/.test(semCapacidade.j.error.message ?? ''),
  `${semCapacidade.status} ${JSON.stringify(semCapacidade.j.error)}`
)
for (const r of [travado, comNf]) {
  if (!r.j.carreteiroId) continue
  mysql(
    `delete from mvt_carreteiro_rodoviario where carreteiro_rodoviario_carreteiro_id = ${r.j.carreteiroId}; delete from mvt_carreteiro where carreteiro_id = ${r.j.carreteiroId}`
  )
}
sql(`delete from integracao_documento where id in ('${fTravado.id}', '${fNf.id}')`)

// ── equipamento de carga (a máquina que carregou o caminhão): só na ficha sem NF, e opcional ──
// As fichas daqui também são apagadas em seguida.
const equipamentosGravados = (carreteiroId) =>
  mysql(
    `select group_concat(ifnull(carreteiro_rodoviario_mve_id, 'NULL') order by carreteiro_rodoviario_id separator ',') from mvt_carreteiro_rodoviario where carreteiro_rodoviario_carreteiro_id = ${carreteiroId ?? 0}`
  )
const fCarga = fichaR({
  viagens: [
    viagem({ cargaHora: '17:20', descargaHora: '17:40', equipamentoCargaId: 701 }),
    viagem({ cargaHora: '17:45', descargaHora: '18:05', equipamentoCargaId: null }),
    viagem({ cargaHora: '18:10', descargaHora: '18:30' })
  ]
})
const comCarga = await enviar(apt, fCarga)
const caminhaoDaFicha = mysql(
  `select carreteiro_mve_id from mvt_carreteiro where carreteiro_id = ${comCarga.j.carreteiroId ?? 0}`
)
const docCarga = sql(
  `select enviado->'viagens'->0->>'equipamentoCargaId', coalesce(enviado->'viagens'->1->>'equipamentoCargaId', 'null'), payload->'viagens'->0->>'equipamentoCargaId' from integracao_documento where id = '${fCarga.id}'`
)
check(
  'equipamento de carga informado: gravado em carreteiro_rodoviario_mve_id (o caminhão continua no cabeçalho); em branco ou sem o campo, NULL; o registro do envio guarda o que foi gravado',
  comCarga.status === 200 &&
    equipamentosGravados(comCarga.j.carreteiroId) === '701,NULL,NULL' &&
    caminhaoDaFicha === '501' &&
    docCarga === '701|null|701',
  `${comCarga.status} ${JSON.stringify(comCarga.j).slice(0, 160)} | ${equipamentosGravados(comCarga.j.carreteiroId)} | ${caminhaoDaFicha} | ${docCarga}`
)
const fCargaNf = fichaR({
  viagens: [
    viagem({
      concreto: 'S',
      nf: '700001',
      cargaHora: '18:40',
      descargaHora: '19:00',
      // nem existe no cadastro: na ficha com NF o campo não existe no SIGA web, e o que vier é ignorado
      equipamentoCargaId: 999999
    })
  ]
})
const cargaNf = await enviar(apt, fCargaNf)
check(
  'ficha com NF: o equipamento de carga não é conferido nem gravado (a coluna fica NULL), como no SIGA web',
  cargaNf.status === 200 && equipamentosGravados(cargaNf.j.carreteiroId) === 'NULL',
  `${cargaNf.status} ${JSON.stringify(cargaNf.j).slice(0, 160)} | ${equipamentosGravados(cargaNf.j.carreteiroId)}`
)
const vForaDaLista = viagem({ cargaHora: '19:10', descargaHora: '19:30', equipamentoCargaId: 999999 })
const cargaInexistente = await enviar(
  apt,
  fichaR({
    viagens: [
      viagem({ cargaHora: '19:02', descargaHora: '19:08', equipamentoCargaId: 701 }),
      vForaDaLista
    ]
  })
)
mysql("update cdt_mve set mve_inativo = 'S' where mve_id = 705")
const vInativo = viagem({ cargaHora: '19:40', descargaHora: '19:55', equipamentoCargaId: 705 })
const cargaInativa = await enviar(apt, fichaR({ viagens: [vInativo] }))
mysql("update cdt_mve set mve_inativo = 'N' where mve_id = 705")
check(
  'equipamento de carga fora da lista que o SIGA oferece (inexistente ou inativo): a ficha é recusada, apontando a viagem e o campo, e nada é gravado',
  cargaInexistente.status === 422 &&
    cargaInexistente.j.error?.code === 'EQUIPAMENTO_CARGA_INVALIDO' &&
    cargaInexistente.j.error.campo === 'equipamentoCarga' &&
    cargaInexistente.j.error.viagemId === vForaDaLista.id &&
    /^Viagem 2: o equipamento de carga/.test(cargaInexistente.j.error.message ?? '') &&
    cargaInativa.status === 422 &&
    cargaInativa.j.error?.code === 'EQUIPAMENTO_CARGA_INVALIDO' &&
    cargaInativa.j.error.viagemId === vInativo.id &&
    fichas() === 4,
  `${cargaInexistente.status} ${JSON.stringify(cargaInexistente.j.error)} / ${cargaInativa.status} ${JSON.stringify(cargaInativa.j.error)} / ${fichas()}`
)
for (const r of [comCarga, cargaNf]) {
  if (!r.j.carreteiroId) continue
  mysql(
    `delete from mvt_carreteiro_rodoviario where carreteiro_rodoviario_carreteiro_id = ${r.j.carreteiroId}; delete from mvt_carreteiro where carreteiro_id = ${r.j.carreteiroId}`
  )
}
sql(`delete from integracao_documento where id in ('${fCarga.id}', '${fCargaNf.id}')`)

// urbana
const fU = {
  id: crypto.randomUUID(),
  tipo: 'U',
  mveId: 501,
  obraId: obraU,
  dtMovimentacao: hoje,
  capturedAt: new Date().toISOString(),
  viagens: [
    {
      id: crypto.randomUUID(),
      servicoExecutadoId: 901,
      servicoExecutadoNome: 'Transporte de material de jazida',
      mveId: 501,
      localCargaId: 301,
      cargaHora: '10:00',
      cargaDtFixo: 4,
      localDescargaId: 451,
      descargaHora: '10:30',
      descargaBairro: 'Centro',
      descargaRua: 'Rua das Acácias',
      concreto: 'N',
      volume: 8,
      // a máquina que carregou: na urbana vai em carreteiro_urbana_mve_id
      equipamentoCargaId: 704
    }
  ]
}
const urb = await enviar(apt, fU)
const vu = mysql(
  `select carreteiro_urbana_dtcalc, carreteiro_urbana_dtpg, carreteiro_urbana_vpgcar, carreteiro_urbana_descarga_bairro, carreteiro_urbana_descarga_chapa_apontador, carreteiro_urbana_carga_dt_fixo, carreteiro_urbana_descarga_largura, carreteiro_urbana_descarga_comprimento, ifnull(carreteiro_urbana_mve_id, 'NULL') from mvt_carreteiro_urbana where carreteiro_urbana_carreteiro_id = ${urb.j.carreteiroId ?? 0}`
).split('\t')
check(
  'ficha urbana: viagem em mvt_carreteiro_urbana, DT calculado = DT fixo (obrigatório lá, gravado como veio); largura e comprimento continuam 0,00; o equipamento de carga vai em carreteiro_urbana_mve_id',
  urb.status === 200 && vu.join('|') === '4.0000|5.0000|100.00|Centro|000000|4.00|0.00|0.00|704',
  `${urb.status} ${JSON.stringify(urb.j).slice(0, 140)} | ${vu.join('|')}`
)

// recusas
const r1 = await enviar(apt, fichaR({ mveId: 503, viagens: [viagem({ mveId: 503 })] }))
const r3 = await enviar(apt, fichaR({ obraId: obraU }))
const vRuim = viagem({ volume: 0 })
const r4 = await enviar(apt, fichaR({ viagens: [vRuim] }))
const r5 = await enviar(
  apt,
  fichaR({
    viagens: [
      viagem({
        servicoExecutadoId: 903,
        servicoExecutadoNome: 'Transporte de brita',
        cargaHora: '11:00',
        descargaHora: '11:20'
      })
    ]
  })
)
const r6 = await enviar(apt, { id: 'x' })
check(
  'recusas com o código do SIGA: caminhão sem contrato, tipo diferente da obra, viagem inválida (com o campo), serviço sem contrato e ficha malformada',
  r1.j.error?.code === 'MVE_SEM_CONTRATO_OU_PERMISSAO' &&
    r3.j.error?.code === 'TIPO_DIFERENTE_DA_OBRA' &&
    r4.status === 422 &&
    r4.j.error?.code === 'VIAGEM_INVALIDA' &&
    r4.j.error?.viagemId === vRuim.id &&
    !!r4.j.error?.campo &&
    r5.j.error?.code === 'SEM_CONTRATO_VIGENTE' &&
    r6.status === 400 &&
    r6.j.error?.code === 'VALIDATION_ERROR',
  `${r1.j.error?.code} / ${r3.j.error?.code} / ${r4.status} ${r4.j.error?.code} ${r4.j.error?.campo} / ${r5.j.error?.code} / ${r6.status} ${r6.j.error?.code}`
)
check('nenhuma recusa gravou nada', fichas() === 3, String(fichas()))

// frota própria: a ficha do CB-10 não vira ficha em mvt_carreteiro; sem a parte diária do dia, fica esperando
// (o roteiro da frota própria é o frota-propria-teste.mjs)
const fProprio = fichaR({
  mveId: 601,
  viagens: [viagem({ mveId: 601, cargaHora: '12:10', descargaHora: '12:40' })]
})
const proprio = await enviar(apt, fProprio)
const docProprio = sql(`select estado from integracao_documento where id = '${fProprio.id}'`)
check(
  'caminhão de frota própria: a ficha é aceita e espera a parte diária do dia, sem criar ficha em mvt_carreteiro',
  proprio.status === 200 &&
    proprio.j.proprio === true &&
    proprio.j.aguardandoParteDiaria === true &&
    proprio.j.carreteiroId === undefined &&
    docProprio === 'aguardando' &&
    fichas() === 3,
  `${proprio.status} ${JSON.stringify(proprio.j).slice(0, 200)} | ${docProprio} | ${fichas()}`
)
// a ficha de teste não fica esperando: a próxima parte diária do CB-10 a levaria para o SIGA
sql(`delete from integracao_documento where id = '${fProprio.id}'`)

const docs = sql(
  `select estado, count(*) from integracao_documento where obra_id = '${OBRA}' group by 1 order by 1`
).replace(/\n/g, ' ')
check(
  'registro no InfraWork: o que foi enviado e o que foi simulado',
  docs === 'enviado|4 simulado|1',
  docs
)

// ── quem pode lançar: o perfil e as permissões são os do cadastro do SIGA ──
// O roteiro muda o cadastro do apontador01 (1, apoio do chefe 2) e o repõe em seguida. Nada aqui fica gravado: a
// única ficha que entra (a do administrador temporário) é apagada, para o viagens-producao-teste.mjs contar as de antes.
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
    `delete from sys_usuario_tem_usuario where usuario_tem_usuario_usuario_id = 1;
     insert into sys_usuario_tem_usuario (usuario_tem_usuario_usuario_id, usuario_tem_usuario_chefe_equipe_id) values (1, 2);
     delete from sys_usuario_tem_projeto where usuario_tem_projeto_usuario_id = 2;
     insert into sys_usuario_tem_projeto (usuario_tem_projeto_usuario_id, usuario_tem_projeto_projeto_id) values (2, 174), (2, 999);
     update sys_plano set plano_inativo = 'N' where plano_id = 1`
  )
  for (const p of [198, 348]) tirar(p)
  dar(197)
}
const conferir = (token, dt = hoje, mve = 501) =>
  campo(token, 'carreteiro_precheck', { obra_siga_id: obraR, mve_id: mve, dt })
const umaViagem = (hora, mve = 501) =>
  fichaR({
    mveId: mve,
    viagens: [viagem({ mveId: mve, cargaHora: `${hora}:00`, descargaHora: `${hora}:30` })]
  })
const codigos = (r) => (r.j.bloqueios ?? []).map((b) => b.code).join(',')
const antesDoPerfil = fichas()
try {
  // apoio sem chefe: no SIGA não vê obra nem lança
  mysql('delete from sys_usuario_tem_usuario where usuario_tem_usuario_usuario_id = 1')
  const catSemChefe = await campo(apt, 'carreteiro_catalogo')
  const pacSemChefe = await campo(apt, 'carreteiro_pacote')
  const camSemChefe = await campo(apt, 'carreteiro_caminhoes', { obra_siga_id: obraR, dt: hoje })
  const preSemChefe = await conferir(apt)
  const envSemChefe = await enviar(apt, umaViagem(13))
  reporCadastro()
  check(
    'apoio sem chefe: sem obra no catálogo; a lista de caminhões, a conferência e o envio são recusados com o motivo',
    catSemChefe.status === 200 &&
      catSemChefe.j.obras?.length === 0 &&
      camSemChefe.status === 403 &&
      camSemChefe.j.error?.code === 'PERFIL_NAO_SUPORTADO' &&
      preSemChefe.j.ok === false &&
      codigos(preSemChefe) === 'PERFIL_NAO_SUPORTADO' &&
      envSemChefe.status === 403 &&
      envSemChefe.j.error?.code === 'PERFIL_NAO_SUPORTADO' &&
      /sem chefe/.test(envSemChefe.j.error?.message ?? ''),
    `${catSemChefe.j.obras?.length} / ${camSemChefe.status} ${camSemChefe.j.error?.code} / ${codigos(preSemChefe)} / ${envSemChefe.status} ${envSemChefe.j.error?.code} ${envSemChefe.j.error?.message}`
  )

  check(
    'apoio sem chefe: o pacote vem sem obra, sem caminhão e com o motivo (o app diz por que não há o que lançar)',
    pacSemChefe.status === 200 &&
      pacSemChefe.j.obras?.length === 0 &&
      pacSemChefe.j.caminhoes?.length === 0 &&
      igual(pacSemChefe.j.por_obra, {}) &&
      /sem chefe/.test(pacSemChefe.j.sem_acesso ?? ''),
    `${pacSemChefe.status} ${JSON.stringify(pacSemChefe.j).slice(0, 260)}`
  )

  // chefe de equipe: só as obras dos projetos dele (e o apoio segue o chefe)
  const chf = (
    await (
      await fetch(`${URL}/functions/v1/siga-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: ANON },
        body: JSON.stringify({ usuario: 'chefe', senha: 'senha-certa' })
      })
    ).json()
  ).access_token
  const catChefe = await campo(chf, 'carreteiro_catalogo')
  mysql(
    'delete from sys_usuario_tem_projeto where usuario_tem_projeto_usuario_id = 2 and usuario_tem_projeto_projeto_id = 174'
  )
  const catChefeFora = await campo(chf, 'carreteiro_catalogo')
  const pacChefe = await campo(chf, 'carreteiro_pacote')
  const catApoioFora = await campo(apt, 'carreteiro_catalogo')
  const pacApoioFora = await campo(apt, 'carreteiro_pacote')
  const preChefeFora = await conferir(chf)
  const envChefeFora = await enviar(chf, umaViagem(13))
  reporCadastro()
  check(
    'chefe de equipe: vê as obras dos projetos dele (a urbana tem outro chefe administrativo e vem); sem o projeto, nem ele nem o apoio veem obra, e o envio é recusado',
    catChefe.j.obras?.length === 2 &&
      catChefeFora.status === 200 &&
      catChefeFora.j.obras?.length === 0 &&
      catApoioFora.j.obras?.length === 0 &&
      codigos(preChefeFora) === 'PROJETO_NAO_AUTORIZADO' &&
      envChefeFora.status === 403 &&
      envChefeFora.j.error?.code === 'PROJETO_NAO_AUTORIZADO',
    `${catChefe.j.obras?.length} / ${catChefeFora.j.obras?.length} ${catApoioFora.j.obras?.length} / ${codigos(preChefeFora)} / ${envChefeFora.status} ${envChefeFora.j.error?.code}`
  )

  check(
    'chefe sem o projeto: o pacote dele e o do apoio vêm sem obra e sem caminhão, como o catálogo',
    pacChefe.status === 200 &&
      pacChefe.j.obras?.length === 0 &&
      pacChefe.j.caminhoes?.length === 0 &&
      pacChefe.j.permissoes?.chefeSessao === 2 &&
      pacApoioFora.j.obras?.length === 0 &&
      pacApoioFora.j.caminhoes?.length === 0,
    `${pacChefe.status} ${pacChefe.j.obras?.length} ${pacChefe.j.caminhoes?.length} / ${pacApoioFora.j.obras?.length}`
  )

  // permissão por método: a do formulário da tela Carreteiros (Inserir, Editar ou Clonar), em plano ativo
  tirar(197)
  const preSemMetodo = await conferir(apt)
  const pacSemMetodo = await campo(apt, 'carreteiro_pacote')
  const envSemMetodo = await enviar(apt, umaViagem(13))
  dar(198)
  const preSoEditar = await conferir(apt)
  const pacSoEditar = await campo(apt, 'carreteiro_pacote')
  mysql("update sys_plano set plano_inativo = 'S' where plano_id = 1")
  const prePlanoInativo = await conferir(apt)
  const pacPlanoInativo = await campo(apt, 'carreteiro_pacote')
  reporCadastro()
  check(
    'sem a permissão do formulário do Carreteiro no SIGA: a conferência diz o que falta e o envio é recusado; só com Editar passa; com o plano inativo a permissão não vale',
    preSemMetodo.j.ok === false &&
      codigos(preSemMetodo) === 'SEM_PERMISSAO_METODO' &&
      /Carreteiros/.test(preSemMetodo.j.bloqueios?.[0]?.message ?? '') &&
      envSemMetodo.status === 403 &&
      envSemMetodo.j.error?.code === 'SEM_PERMISSAO_METODO' &&
      preSoEditar.j.ok === true &&
      codigos(prePlanoInativo) === 'SEM_PERMISSAO_METODO',
    `${codigos(preSemMetodo)} ${preSemMetodo.j.bloqueios?.[0]?.message} / ${envSemMetodo.status} ${envSemMetodo.j.error?.code} / ${preSoEditar.j.ok} / ${codigos(prePlanoInativo)}`
  )

  check(
    'o pacote diz a permissão da tela Carreteiros como a conferência a vê: sem ela, só com Editar e com o plano inativo',
    pacSemMetodo.j.permissoes?.terceiro === false &&
      pacSoEditar.j.permissoes?.terceiro === true &&
      pacPlanoInativo.j.permissoes?.terceiro === false,
    `${pacSemMetodo.j.permissoes?.terceiro} / ${pacSoEditar.j.permissoes?.terceiro} / ${pacPlanoInativo.j.permissoes?.terceiro}`
  )

  // administrador temporário (permissão 348): age como administrador no módulo
  const antiga = new Date(Date.parse(`${hoje}T12:00:00Z`) - 280 * 86_400_000)
    .toISOString()
    .slice(0, 10)
  const preAntigaApoio = await conferir(apt, antiga)
  dar(348)
  const preAdm = await conferir(apt)
  const preAntigaAdm = await conferir(apt, antiga)
  mysql(
    'delete from sys_usuario_tem_projeto where usuario_tem_projeto_usuario_id = 2 and usuario_tem_projeto_projeto_id = 174'
  )
  const catAdm = await campo(apt, 'carreteiro_catalogo')
  const pacAdm = await campo(apt, 'carreteiro_pacote')
  const fAdm = umaViagem(14, 502)
  const envAdm = await enviar(apt, fAdm)
  const cabAdm = mysql(
    `select carreteiro_transferencia_id, carreteiro_transferencia_insercao_id, carreteiro_chefe_equipe_id from mvt_carreteiro where carreteiro_id = ${envAdm.j.carreteiroId ?? 0}`
  )
    .split('\t')
    .join('|')
  reporCadastro()
  const preDepois = await conferir(apt)
  check(
    'administrador temporário do Carreteiro: grava a transferência 2, não tem prazo retroativo e vê as obras do projeto mesmo sem o chefe ter o projeto; sem a permissão volta a ser apoio',
    codigos(preAntigaApoio) === 'PRAZO_RETROATIVO' &&
      preAdm.j.ok === true &&
      preAdm.j.transferenciaId === 2 &&
      preAntigaAdm.j.ok === true &&
      catAdm.j.obras?.length === 2 &&
      envAdm.status === 200 &&
      cabAdm === '2|2|2' &&
      preDepois.j.ok === true &&
      preDepois.j.transferenciaId === 10,
    `${codigos(preAntigaApoio)} / ${preAdm.j.ok} ${preAdm.j.transferenciaId} / ${preAntigaAdm.j.ok} ${codigos(preAntigaAdm)} / ${catAdm.j.obras?.length} / ${envAdm.status} ${JSON.stringify(envAdm.j).slice(0, 120)} ${cabAdm} / ${preDepois.j.transferenciaId}`
  )
  check(
    'administrador temporário: o pacote o trata como administrador (sem chefe na sessão) e traz as obras do projeto com os caminhões do chefe de cada uma',
    pacAdm.status === 200 &&
      pacAdm.j.permissoes?.admin === true &&
      pacAdm.j.permissoes?.chefeSessao === null &&
      pacAdm.j.obras?.length === 2 &&
      igual(pacAdm.j.por_obra?.[String(obraR)]?.caminhoes, [501, 502, 601]),
    `${pacAdm.status} ${JSON.stringify(pacAdm.j.permissoes)} ${pacAdm.j.obras?.length} ${JSON.stringify(pacAdm.j.por_obra).slice(0, 160)}`
  )
  // a ficha do administrador temporário não fica: as de antes são as que o próximo roteiro conta
  if (envAdm.j.carreteiroId) {
    mysql(
      `delete from mvt_carreteiro_rodoviario where carreteiro_rodoviario_carreteiro_id = ${envAdm.j.carreteiroId}; delete from mvt_carreteiro where carreteiro_id = ${envAdm.j.carreteiroId}`
    )
    sql(`delete from integracao_documento where id = '${fAdm.id}'`)
  }
  check(
    'as recusas de perfil e de permissão não gravaram nada',
    fichas() === antesDoPerfil,
    String(fichas())
  )
} finally {
  reporCadastro()
}

tirarSemente()
await modo('desligada')
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
