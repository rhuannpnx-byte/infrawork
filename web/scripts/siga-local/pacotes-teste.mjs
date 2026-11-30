// Os pacotes para uso sem sinal (`carreteiro_pacote` e `parte_diaria_pacote`, versão 2) contra a cópia local do SIGA:
//
//  1. o que o APARELHO monta com o pacote guardado é igual ao que o servidor responde nas leituras que as telas usavam
//     antes (`carreteiro_caminhoes`, `carreteiro_servicos`, `parte_diaria_contexto`). O código do app é o de verdade,
//     empacotado na hora por regras-do-app.mjs. Vale para hoje, para ontem e para o pacote baixado na véspera (o de
//     ontem tem de servir para hoje), e em estados montados só para isto: transferência de hoje com horímetro,
//     contrato que acabou ontem e linha de ontem lançada por outro chefe;
//  2. a escala: o administrador do SIGA vê a empresa inteira na Parte Diária. O roteiro cria equipamentos de mentira
//     (1.200 por padrão, metade com chefe que não tem o projeto), mede o tamanho e o tempo dos pacotes e confere o
//     tratamento (a lista só traz quem tem obra a lançar no projeto, o detalhe tem teto, o resto é contado).
//
// Não grava lançamento. O que o roteiro muda no cadastro de teste, ele repõe no fim (e apaga os equipamentos de
// mentira, pelos números, de 900001 em diante).
//   node scripts/siga-local/pacotes-teste.mjs <obra do InfraWork ligada ao projeto 174> [quantos equipamentos de mentira]
import { execFileSync } from 'node:child_process'
import { gzipSync } from 'node:zlib'
import { compararContextos, diferencasDeContexto, regrasDoApp } from './regras-do-app.mjs'

const URL = 'http://127.0.0.1:56421'
const ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
const OBRA = process.argv[2]
const ESCALA = Number(process.argv[3] ?? 1200)
if (!OBRA)
  throw new Error(
    'uso: node scripts/siga-local/pacotes-teste.mjs <obra do InfraWork ligada ao projeto 174> [quantos equipamentos de mentira]'
  )

let falhas = 0
const check = (nome, cond, info = '') => {
  console.log(`${cond ? '✓' : '✗'} ${nome}${info ? ` — ${info}` : ''}`)
  if (!cond) falhas++
}
const sql = (q) =>
  execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_infrawork-web', 'psql', '-U', 'postgres', '-At', '-F', '|', '-c', q],
    { encoding: 'utf8' }
  ).trim()
const mysql = (q) =>
  execFileSync(
    'docker',
    ['exec', 'sigateste', 'mysql', '-uroot', '-praiz-de-teste', 'siga', '-N', '-e', q],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }
  ).trim()
/** Chama a função e mede: o corpo, o tamanho em bytes (e comprimido) e o tempo. */
const pedir = async (token, corpo) => {
  const t0 = Date.now()
  const r = await fetch(`${URL}/functions/v1/siga-campo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${token}` },
    body: JSON.stringify(corpo)
  })
  const texto = await r.text()
  let j = {}
  try {
    j = JSON.parse(texto)
  } catch {
    /* corpo que não é JSON */
  }
  return {
    status: r.status,
    j,
    bytes: Buffer.byteLength(texto),
    gzip: gzipSync(texto).length,
    ms: Date.now() - t0
  }
}
const campo = (token, acao, extra = {}) => pedir(token, { acao, obra_id: OBRA, ...extra })
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const kb = (n) => `${(n / 1024).toFixed(1)} KB`
const curto = (v, n = 300) => (JSON.stringify(v) ?? '').slice(0, n)

// datas, no fuso de São Paulo (o do conector)
const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
const somar = (iso, dias) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + dias * 86_400_000).toISOString().slice(0, 10)
}
const ontem = somar(hoje, -1)
const amanha = somar(hoje, 1)

// cadastro do mvt-local.sql
const APOIO = 1 // o apontador01
const ESCAVADEIRA = 701
const MOTONIVELADORA = 702
const ROLO = 703 // contrato 1103
const BASE_FALSA = 900000 // os equipamentos de mentira vão de 900001 em diante
const colunas = (tabela) =>
  mysql(
    `select column_name from information_schema.columns where table_schema = 'siga' and table_name = '${tabela}' order by ordinal_position`
  )
    .split('\n')
    .filter(Boolean)
/** `insert … select` de uma linha de modelo, trocando algumas colunas (o resto vem igual ao modelo). */
const copiar = (tabela, modelo, trocas, de = '') => {
  const cols = colunas(tabela)
  const valores = cols.map((c) => (c in trocas ? `${trocas[c]} as ${c}` : `m.${c}`))
  return `insert into ${tabela} (${cols.join(', ')}) select ${valores.join(', ')} from ${tabela} m ${de} where ${modelo}`
}

const perfilAntes = mysql(
  `select empresa_tem_usuario_tp_acesso from sys_empresa_tem_usuario where empresa_tem_usuario_usuario_id = ${APOIO}`
)
const contratoAntes = mysql(
  `select contrato_item_dt_final from cdt_contrato_item where contrato_item_id = 1103`
)
function repor() {
  mysql(
    `update sys_empresa_tem_usuario set empresa_tem_usuario_tp_acesso = '${perfilAntes}' where empresa_tem_usuario_usuario_id = ${APOIO};
     update cdt_contrato_item set contrato_item_dt_final = '${contratoAntes}' where contrato_item_id = 1103;
     delete from cdt_mve_transferencia where mve_transferencia_id > ${BASE_FALSA};
     delete from cdt_contrato_item where contrato_item_id > ${BASE_FALSA};
     delete from mvt_mve where mve_id > ${BASE_FALSA};
     delete from cdt_mve where mve_id > ${BASE_FALSA}`
  )
}

async function roteiro() {
  repor()
  sql('delete from integracao_login_tentativa')
  const apt = (
    await (
      await fetch(`${URL}/functions/v1/siga-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: ANON },
        body: JSON.stringify({ usuario: 'apontador01', senha: 'senha-certa' })
      })
    ).json()
  ).access_token
  check('preparo: apontador com sessão', !!apt)
  if (!apt) return
  // a função recém-copiada pode responder 502 na primeira chamada, enquanto o runtime a carrega
  for (let i = 0; i < 8; i++) {
    const r = await campo(apt, 'parte_diaria_obras')
    if (r.status < 500 || r.j?.error?.code) break
    await new Promise((ok) => setTimeout(ok, 2500))
  }
  const app = await regrasDoApp()

  // ───────────── Carreteiro: o aparelho monta o que carreteiro_caminhoes e carreteiro_servicos respondem ─────────────
  const basico = (c) => ({
    id: c.id,
    prefixo: c.prefixo,
    placa: c.placa,
    marca: c.marca,
    modelo: c.modelo,
    proprio: c.proprio,
    capacidadeCarga: c.capacidadeCarga
  })
  const porId = (lista) => [...lista].sort((a, b) => a.id - b.id)
  /** Compara o pacote (baixado para `dtPacote`) com as leituras do servidor para a data `dt`. */
  const carreteiroIgual = async (dtPacote, dt, { caminhoes }) => {
    const r = await campo(apt, 'carreteiro_pacote', { dt: dtPacote })
    if (r.status !== 200) return { comparados: 0, diferencas: [`pacote: ${r.status} ${curto(r.j.error)}`], r }
    const p = app.lerPacoteCarreteiro(r.j)
    const diferencas = []
    let comparados = 0
    for (const obra of p.base.obras) {
      const local = app.caminhoesDaObra(p.base, p.caminhoes, obra.id, dt)
      if (caminhoes) {
        const s = await campo(apt, 'carreteiro_caminhoes', { obra_siga_id: obra.id, dt })
        comparados += 1
        if (
          !igual(local.chefe, s.j.chefe ?? null) ||
          !igual(porId(local.caminhoes.map(basico)), porId(s.j.caminhoes ?? []))
        )
          diferencas.push(
            `caminhões da obra ${obra.id} em ${dt}: servidor ${curto(s.j, 200)} ≠ aparelho ${curto({ chefe: local.chefe, caminhoes: local.caminhoes.map(basico) }, 200)}`
          )
      }
      for (const c of local.caminhoes) {
        const s = await campo(apt, 'carreteiro_servicos', { mve_id: c.id, dt })
        const doAparelho = app.servicosDoCaminhaoNaData(c, dt)
        comparados += 1
        if (!igual(doAparelho, s.j.servicos ?? []))
          diferencas.push(
            `serviços do caminhão ${c.prefixo} em ${dt}: servidor ${curto(s.j.servicos, 200)} ≠ aparelho ${curto(doAparelho, 200)}`
          )
      }
    }
    return { comparados, diferencas, r, p }
  }
  const relato = (x) =>
    `${x.comparados} comparações${x.diferencas.length ? ` · ${x.diferencas.length} diferença(s): ${x.diferencas.slice(0, 3).join(' · ').slice(0, 700)}` : ''}`
  const cHoje = await carreteiroIgual(hoje, hoje, { caminhoes: true })
  check(
    'Carreteiro, pacote de hoje: o chefe e os caminhões de cada obra e os serviços de cada caminhão, montados no aparelho, são os que o servidor responde',
    cHoje.comparados > 0 && cHoje.diferencas.length === 0,
    relato(cHoje)
  )
  const cOntem = await carreteiroIgual(hoje, ontem, { caminhoes: false })
  check(
    'Carreteiro, ficha de ontem com o pacote de hoje: os serviços de cada caminhão são os que o servidor responde para ontem',
    cOntem.comparados > 0 && cOntem.diferencas.length === 0,
    relato(cOntem)
  )
  const cVespera = await carreteiroIgual(ontem, hoje, { caminhoes: true })
  check(
    'Carreteiro, pacote baixado na véspera: serve para hoje (chefe, caminhões e serviços iguais aos do servidor hoje)',
    cVespera.comparados > 0 && cVespera.diferencas.length === 0,
    relato(cVespera)
  )
  const comServicoAmanha = (cHoje.p?.caminhoes ?? []).filter(
    (c) => app.servicosDoCaminhaoNaData(c, amanha).length > 0
  ).length
  check(
    'Carreteiro, amanhã e daqui a um mês: os caminhões do pacote de hoje têm serviço para lançar (a vigência dos contratos vem numa janela à frente)',
    comServicoAmanha === (cHoje.p?.caminhoes ?? []).length &&
      (cHoje.p?.caminhoes ?? []).every((c) => app.servicosDoCaminhaoNaData(c, somar(hoje, 30)).length > 0),
    `${comServicoAmanha} de ${(cHoje.p?.caminhoes ?? []).length} caminhões`
  )

  // ───────────── Parte Diária: o contexto montado no aparelho é o do servidor ─────────────
  const pd = (acao, extra) => campo(apt, acao, extra)
  const pdHoje = await compararContextos(pd, [hoje, ontem])
  check(
    'Parte Diária, pacote de hoje: o contexto de cada equipamento montado no aparelho é igual ao do servidor, hoje e ontem',
    pdHoje.comparados > 0 && pdHoje.diferencas.length === 0,
    relato(pdHoje)
  )
  /** O pacote baixado para `dtPacote` serve para lançar em `dt`? */
  const pdDaVespera = async (dtPacote, dt) => {
    const r = await pd('parte_diaria_pacote', { versao: 2, dt: dtPacote })
    if (r.status !== 200) return { comparados: 0, diferencas: [`pacote: ${r.status} ${curto(r.j.error)}`] }
    const pacote = app.lerPacotePd(r.j)
    const diferencas = []
    let comparados = 0
    for (const mve of pacote.mves) {
      const detalhe = pacote.detalhes[String(mve.id)]
      const s = await pd('parte_diaria_contexto', { mve_id: mve.id, dt })
      if (!detalhe || s.status !== 200) {
        diferencas.push(`${mve.prefixo}: sem detalhe (${!detalhe}) ou contexto recusado (${s.status})`)
        continue
      }
      const local = app.montarContextoLocal({ base: pacote.base, mve, detalhe, dt, hoje: dt })
      comparados += 1
      for (const x of diferencasDeContexto(app.lerContexto(s.j), local))
        diferencas.push(`${mve.prefixo} ${dt}: ${x}`)
    }
    return { comparados, diferencas }
  }
  // na virada do mês a lista de equipamentos do pacote de ontem é a do mês passado: aí a comparação não se aplica
  if (ontem.slice(0, 7) === hoje.slice(0, 7)) {
    const pdVespera = await pdDaVespera(ontem, hoje)
    check(
      'Parte Diária, pacote baixado na véspera: serve para hoje (o contexto de cada equipamento é igual ao do servidor hoje)',
      pdVespera.comparados > 0 && pdVespera.diferencas.length === 0,
      relato(pdVespera)
    )
  }

  // estados montados para a comparação (o roteiro da Parte Diária cobre linhas, frações, períodos, projeto sem chefe
  // e administrador temporário)
  mysql(
    copiar(
      'cdt_mve_transferencia',
      'm.mve_transferencia_id = 20',
      {
        mve_transferencia_id: BASE_FALSA + 1,
        mve_transferencia_dt: `'${hoje}'`,
        mve_transferencia_ultimo_hodometro: 1300
      }
    )
  )
  const pdTransferencia = await compararContextos(pd, [hoje, ontem])
  const cTransf = await pd('parte_diaria_contexto', { mve_id: ESCAVADEIRA })
  check(
    'Parte Diária, transferência de hoje com horímetro (1300): o aparelho sugere o mesmo início que o servidor, hoje e ontem',
    pdTransferencia.diferencas.length === 0 && cTransf.j.dia?.horimetroSugerido === 1300,
    `${relato(pdTransferencia)} · servidor sugere ${cTransf.j.dia?.horimetroSugerido}`
  )
  mysql(`delete from cdt_mve_transferencia where mve_transferencia_id > ${BASE_FALSA}`)

  mysql(`update cdt_contrato_item set contrato_item_dt_final = '${ontem}' where contrato_item_id = 1103`)
  const pdContrato = await compararContextos(pd, [hoje, ontem])
  const cRolo = await pd('parte_diaria_contexto', { mve_id: ROLO })
  check(
    'Parte Diária, contrato que acabou ontem: o aparelho bloqueia hoje e libera ontem, como o servidor',
    pdContrato.comparados > 0 && pdContrato.diferencas.length === 0,
    `${relato(pdContrato)} · servidor hoje: ${curto(cRolo.j.bloqueios ?? cRolo.j.error, 160)}`
  )
  mysql(
    `update cdt_contrato_item set contrato_item_dt_final = '${contratoAntes}' where contrato_item_id = 1103`
  )

  mysql(
    copiar('mvt_mve', 'm.mve_id = 1', {
      mve_id: BASE_FALSA + 1,
      mve_dt_movimentacao: `'${ontem}'`,
      mve_chefe_equipe_id: 4,
      mve_medicao_inicio: 520,
      mve_medicao_termino: 531
    })
  )
  const pdOutroChefe = await compararContextos(pd, [hoje, ontem])
  const cMot = await pd('parte_diaria_contexto', { mve_id: MOTONIVELADORA })
  check(
    'Parte Diária, linha de ontem lançada por outro chefe: o aparelho parte do mesmo término (531) e dá os mesmos modos do dia que o servidor',
    pdOutroChefe.diferencas.length === 0 && cMot.j.dia?.horimetroSugerido === 531,
    `${relato(pdOutroChefe)} · servidor sugere ${cMot.j.dia?.horimetroSugerido}`
  )
  mysql(`delete from mvt_mve where mve_id > ${BASE_FALSA}`)

  // ───────────── tamanhos, com o usuário de campo ─────────────
  const cPac = await campo(apt, 'carreteiro_pacote')
  const pV1 = await campo(apt, 'parte_diaria_pacote')
  const pV2 = await campo(apt, 'parte_diaria_pacote', { versao: 2 })
  console.log(
    `  medida, apontador: Carreteiro ${kb(cPac.bytes)} (${kb(cPac.gzip)} comprimido, ${cPac.ms} ms, ${cPac.j.caminhoes?.length} caminhões, ${cPac.j.equipamentos_carga?.length} equipamentos de carga) · Parte Diária v2 ${kb(pV2.bytes)} (${kb(pV2.gzip)} comprimido, ${pV2.ms} ms, ${pV2.j.mves?.length} equipamentos) · a v1 tinha ${kb(pV1.bytes)}`
  )

  // ───────────── escala: o administrador vê a empresa inteira ─────────────
  if (ESCALA > 0) {
    const n = `(with recursive s(n) as (select 1 union all select n + 1 from s where n < ${ESCALA}) select n from s) s`
    const chefe = 'if(s.n % 2 = 0, 2, 4)' // o 2 tem o projeto 174; o 4, não
    mysql(
      `set session cte_max_recursion_depth = 100000;
       ${copiar('cdt_mve', `m.mve_id = ${ESCAVADEIRA}`, { mve_id: `${BASE_FALSA} + s.n`, mve_prefixo: "concat('SX-', lpad(s.n, 4, '0'))", mve_chefe_equipe_id: chefe }, `join ${n}`)};
       ${copiar('cdt_mve_transferencia', 'm.mve_transferencia_id = 20', { mve_transferencia_id: `${BASE_FALSA} + s.n`, mve_transferencia_mve_id: `${BASE_FALSA} + s.n`, mve_transferencia_chefe_equipe_destino_id: chefe }, `join ${n}`)};
       ${copiar('cdt_contrato_item', 'm.contrato_item_id = 1101', { contrato_item_id: `${BASE_FALSA} + s.n`, contrato_item_mve_id: `${BASE_FALSA} + s.n` }, `join ${n}`)};
       ${copiar('mvt_mve', 'm.mve_id = 1', { mve_id: `${BASE_FALSA} + s.n`, mve_mve_id: `${BASE_FALSA} + s.n`, mve_dt_movimentacao: `'${ontem}'`, mve_chefe_equipe_id: chefe, mve_medicao_inicio: 1250, mve_medicao_termino: 1258 }, `join ${n}`)}`
    )
    mysql(
      `update sys_empresa_tem_usuario set empresa_tem_usuario_tp_acesso = 'AS' where empresa_tem_usuario_usuario_id = ${APOIO}`
    )
    const aV1 = await campo(apt, 'parte_diaria_pacote')
    const aV2 = await campo(apt, 'parte_diaria_pacote', { versao: 2 })
    const aCar = await campo(apt, 'carreteiro_pacote')
    const detalhes = Object.keys(aV2.j.detalhes ?? {}).length
    const maior = Math.max(0, ...Object.values(aV2.j.detalhes ?? {}).map((d) => JSON.stringify(d).length))
    console.log(
      `  medida, administrador com ${ESCALA} equipamentos a mais: Parte Diária v2 ${kb(aV2.bytes)} (${kb(aV2.gzip)} comprimido, ${aV2.ms} ms): ${aV2.j.mves?.length} na lista, ${detalhes} com detalhe (o maior com ${maior} bytes), ${aV2.j.detalhesCortados} sem detalhe pelo teto, ${aV2.j.foraDoProjeto} fora do projeto · a v1 (lista inteira, sem detalhe) ${kb(aV1.bytes)} (${kb(aV1.gzip)} comprimido, ${aV1.ms} ms, ${aV1.j.mves?.length} equipamentos) · Carreteiro ${kb(aCar.bytes)} (${kb(aCar.gzip)} comprimido, ${aCar.ms} ms, ${aCar.j.equipamentos_carga?.length} equipamentos de carga)`
    )
    const comObra = ESCALA / 2 + 10 // os de chefe com o projeto, mais os 10 do cadastro de teste
    check(
      `escala: o administrador vê ${ESCALA + 11} equipamentos no SIGA; a lista do pacote traz só os ${comObra} que têm obra a lançar neste projeto, e conta os outros`,
      aV2.status === 200 &&
        aV2.j.sessoes?.MVE?.admin === true &&
        aV1.j.mves?.length >= ESCALA &&
        aV2.j.mves?.length === comObra &&
        aV2.j.foraDoProjeto === aV1.j.mves.length - comObra,
      `${aV2.status} lista ${aV2.j.mves?.length}, fora ${aV2.j.foraDoProjeto}, a v1 lista ${aV1.j.mves?.length} ${curto(aV2.j.error)}`
    )
    check(
      'escala: o detalhe tem teto (600 equipamentos, os de mais lançamentos primeiro) e o que passou dele é contado, para a tela dizer',
      detalhes === Math.min(comObra, 600) && aV2.j.detalhesCortados === Math.max(0, comObra - 600),
      `${detalhes} com detalhe, ${aV2.j.detalhesCortados} sem`
    )
    check(
      'escala: o pacote inteiro cabe com folga no prazo do app (60 s) e fica abaixo de 3 MB',
      aV2.ms < 30_000 && aV2.bytes < 3_000_000,
      `${aV2.ms} ms, ${kb(aV2.bytes)}`
    )
    // com o detalhe, o aparelho monta o contexto do equipamento de mentira igual ao do servidor
    const pacote = app.lerPacotePd(aV2.j)
    const amostra = pacote.mves.filter((m) => m.id > BASE_FALSA).slice(0, 5)
    const diferencas = []
    for (const mve of amostra) {
      const s = await pd('parte_diaria_contexto', { mve_id: mve.id, dt: hoje })
      const detalhe = pacote.detalhes[String(mve.id)]
      if (s.status !== 200 || !detalhe) {
        diferencas.push(`${mve.prefixo}: ${s.status} ${curto(s.j.error)} detalhe ${!!detalhe}`)
        continue
      }
      const local = app.montarContextoLocal({ base: pacote.base, mve, detalhe, dt: hoje, hoje })
      for (const x of diferencasDeContexto(app.lerContexto(s.j), local))
        diferencas.push(`${mve.prefixo}: ${x}`)
    }
    check(
      'escala: como administrador, o contexto montado no aparelho para os equipamentos de mentira é igual ao do servidor (amostra de 5)',
      amostra.length === 5 && diferencas.length === 0,
      diferencas.slice(0, 3).join(' · ').slice(0, 700) || `${amostra.map((m) => m.prefixo).join(', ')}`
    )
    check(
      'escala: a lista de equipamentos de carga do Carreteiro traz só os da obra: dos equipamentos de mentira, os do chefe do projeto 174 (a metade), não os do chefe de fora',
      aCar.status === 200 &&
        (aCar.j.equipamentos_carga ?? []).filter((e) => e.id > BASE_FALSA).length === Math.floor(ESCALA / 2),
      `${aCar.status} ${aCar.j.equipamentos_carga?.length} equipamentos, ${kb(aCar.bytes)}`
    )
  }
}

try {
  await roteiro()
} catch (e) {
  falhas++
  console.log(`✗ o roteiro parou: ${e?.message ?? e}`)
} finally {
  try {
    repor()
    const sobras = mysql(
      `select concat((select count(*) from cdt_mve where mve_id > ${BASE_FALSA}), '/', (select count(*) from mvt_mve where mve_id > ${BASE_FALSA}), '/', (select count(*) from cdt_contrato_item where contrato_item_id > ${BASE_FALSA}), '/', (select count(*) from cdt_mve_transferencia where mve_transferencia_id > ${BASE_FALSA}))`
    )
    console.log(`limpeza: cadastro de teste reposto (sobras ${sobras}); perfil do apontador de volta a "${perfilAntes}"`)
    if (sobras !== '0/0/0/0') falhas++
  } catch (e) {
    falhas++
    console.log(`✗ a limpeza falhou: ${e?.message ?? e}`)
  }
}
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
