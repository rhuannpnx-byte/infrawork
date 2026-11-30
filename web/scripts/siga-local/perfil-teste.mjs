// O perfil do usuário no SIGA, no stack local (cópia local do SIGA + login falso na 5599): as obras que a entrada
// pelo SIGA (siga-login) e a conferência da rodada automática liberam seguem o perfil do cadastro de lá
// (sys_empresa_tem_usuario): administrador, chefe de equipe, apoio de um chefe; apoio sem chefe e perfil sem acesso
// entram e não recebem obra. O roteiro muda o cadastro dos usuários de teste (1, apoio do chefe 2) e o repõe no fim.
//   node scripts/siga-local/perfil-teste.mjs <obra do InfraWork ligada ao projeto 174>
import { execFileSync } from 'node:child_process'

const URL = 'http://127.0.0.1:56421'
const ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
const OBRA = process.argv[2]
if (!OBRA)
  throw new Error(
    'uso: node scripts/siga-local/perfil-teste.mjs <obra do InfraWork ligada ao projeto 174>'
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
    { encoding: 'utf8' }
  ).trim()
const mysql = (q) =>
  execFileSync(
    'docker',
    ['exec', 'sigateste', 'mysql', '-uroot', '-praiz-de-teste', 'siga', '-N', '-e', q],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
  ).trim()
// A chave de serviço do stack local (a de demonstração do Supabase CLI), lida do próprio runtime das funções.
const chaveDeServico = () =>
  process.env.SUPABASE_SERVICE_ROLE_KEY ??
  execFileSync(
    'docker',
    ['exec', 'supabase_edge_runtime_infrawork-web', 'printenv', 'SUPABASE_SERVICE_ROLE_KEY'],
    { encoding: 'utf8' }
  ).trim()

const APOIO = 1 // apontador01, apoio do chefe
const CHEFE = 2 // chefe, com os projetos 174 e 999

/** Entra pelo SIGA e devolve o que ficou no InfraWork: os projetos do vínculo e se a obra está liberada. */
const situacao = (externoId) => {
  const [projetos, nome] = sql(
    `select coalesce(iu.projetos::text, 'todos'), iu.externo_nome from integracao_usuario iu
      where iu.externo_id = ${externoId} and iu.integracao_id = (select integracao_id from integracao_obra where obra_id = '${OBRA}')`
  ).split('|')
  const obra =
    sql(
      `select count(*) from obra_permissoes op join integracao_usuario iu on iu.user_id = op.user_id
        where iu.externo_id = ${externoId} and op.obra_id = '${OBRA}'`
    ) === '1'
  return { projetos, nome, obra }
}
const entrar = async (usuario, externoId) => {
  const r = await fetch(`${URL}/functions/v1/siga-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON },
    body: JSON.stringify({ usuario, senha: 'senha-certa' })
  })
  const j = await r.json().catch(() => ({}))
  return { status: r.status, token: j.access_token ?? null, ...situacao(externoId) }
}
const resumo = (r) => `${r.status} projetos=${r.projetos} obra=${r.obra}`

// o cadastro de teste, como o mvt-local.sql o deixa
const repor = () =>
  mysql(
    `delete from sys_empresa_tem_usuario where empresa_tem_usuario_usuario_id in (${APOIO}, ${CHEFE});
     insert into sys_empresa_tem_usuario values (1, ${APOIO}, 'SU'), (1, ${CHEFE}, 'CE');
     delete from sys_empresa where empresa_id = 2;
     delete from sys_usuario_tem_usuario where usuario_tem_usuario_usuario_id = ${APOIO};
     insert into sys_usuario_tem_usuario (usuario_tem_usuario_usuario_id, usuario_tem_usuario_chefe_equipe_id) values (${APOIO}, ${CHEFE});
     delete from sys_usuario_tem_projeto where usuario_tem_projeto_usuario_id in (${APOIO}, ${CHEFE});
     insert into sys_usuario_tem_projeto (usuario_tem_projeto_usuario_id, usuario_tem_projeto_projeto_id) values (${CHEFE}, 174), (${CHEFE}, 999);
     update sys_usuario set usuario_nome = 'Apontador01-6.508', usuario_inativo = 'N' where usuario_id = ${APOIO}`
  )
const perfilDoApoio = (tp) =>
  mysql(
    `update sys_empresa_tem_usuario set empresa_tem_usuario_tp_acesso = '${tp}' where empresa_tem_usuario_usuario_id = ${APOIO}`
  )

async function roteiro() {
  // a função recém-copiada pode responder 502 na primeira chamada, enquanto o runtime a carrega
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
  repor()

  // ── cada perfil, na entrada ──
  const apoio = await entrar('apontador01', APOIO)
  check(
    'apoio: entra e recebe as obras dos projetos do chefe dele',
    apoio.status === 200 && !!apoio.token && apoio.projetos === '{174,999}' && apoio.obra,
    resumo(apoio)
  )
  const chefe = await entrar('chefe', CHEFE)
  check(
    'chefe de equipe: entra e recebe as obras dos projetos dele',
    chefe.status === 200 && chefe.projetos === '{174,999}' && chefe.obra,
    resumo(chefe)
  )

  mysql(`delete from sys_usuario_tem_usuario where usuario_tem_usuario_usuario_id = ${APOIO}`)
  const semChefe = await entrar('apontador01', APOIO)
  check(
    'apoio sem chefe: entra, mas não vira administrador: sem projeto e sem obra',
    semChefe.status === 200 && semChefe.projetos === '{}' && !semChefe.obra,
    resumo(semChefe)
  )
  repor()

  mysql(
    `delete from sys_usuario_tem_projeto where usuario_tem_projeto_usuario_id = ${CHEFE} and usuario_tem_projeto_projeto_id = 174`
  )
  const chefeSemProjeto = await entrar('chefe', CHEFE)
  const apoioSemProjeto = await entrar('apontador01', APOIO)
  check(
    'chefe sem o projeto da obra: nem ele nem o apoio dele recebem a obra',
    chefeSemProjeto.projetos === '{999}' &&
      !chefeSemProjeto.obra &&
      apoioSemProjeto.projetos === '{999}' &&
      !apoioSemProjeto.obra,
    `${resumo(chefeSemProjeto)} / ${resumo(apoioSemProjeto)}`
  )
  mysql(`delete from sys_usuario_tem_projeto where usuario_tem_projeto_usuario_id = ${CHEFE}`)
  const chefeSemNenhum = await entrar('chefe', CHEFE)
  check(
    'chefe de equipe sem projeto nenhum não vira administrador',
    chefeSemNenhum.status === 200 && chefeSemNenhum.projetos === '{}' && !chefeSemNenhum.obra,
    resumo(chefeSemNenhum)
  )
  repor()

  const admins = []
  for (const tp of ['AS', 'AC']) {
    perfilDoApoio(tp)
    admins.push(await entrar('apontador01', APOIO))
  }
  check(
    'administrador do sistema e do contratante: todos os projetos',
    admins.every((a) => a.status === 200 && a.projetos === 'todos' && a.obra),
    admins.map(resumo).join(' / ')
  )
  const semUso = []
  for (const tp of ['AD', 'UC']) {
    perfilDoApoio(tp)
    semUso.push(await entrar('apontador01', APOIO))
  }
  check(
    'perfis que o SIGA não usa (AD e UC): sem projeto e sem obra',
    semUso.every((a) => a.status === 200 && a.projetos === '{}' && !a.obra),
    semUso.map(resumo).join(' / ')
  )
  mysql(`delete from sys_empresa_tem_usuario where empresa_tem_usuario_usuario_id = ${APOIO}`)
  const semEmpresa = await entrar('apontador01', APOIO)
  mysql(
    `insert into sys_empresa (empresa_id, empresa_tp) values (2, 'c');
     insert into sys_empresa_tem_usuario values (1, ${APOIO}, 'AS'), (2, ${APOIO}, 'AS')`
  )
  const duasEmpresas = await entrar('apontador01', APOIO)
  check(
    'sem vínculo de empresa, ou com dois (o SIGA só define o perfil de quem tem um): sem projeto e sem obra',
    semEmpresa.projetos === '{}' &&
      !semEmpresa.obra &&
      duasEmpresas.projetos === '{}' &&
      !duasEmpresas.obra,
    `${resumo(semEmpresa)} / ${resumo(duasEmpresas)}`
  )
  repor()

  // ── a conferência da rodada automática (função siga, ação sincronizar, com a chave de serviço) ──
  const servico = chaveDeServico()
  const rodada = () =>
    fetch(`${URL}/functions/v1/siga`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: ANON,
        Authorization: `Bearer ${servico}`
      },
      body: JSON.stringify({ acao: 'sincronizar' })
    }).then((r) => r.status)
  await entrar('apontador01', APOIO)
  mysql(`delete from sys_usuario_tem_usuario where usuario_tem_usuario_usuario_id = ${APOIO}`)
  const r1 = await rodada()
  const tirou = situacao(APOIO)
  repor()
  const r2 = await rodada()
  const devolveu = situacao(APOIO)
  check(
    'rodada automática: o apoio que ficou sem chefe perde a obra com a sessão aberta, e a recebe de volta quando o chefe volta',
    r1 === 200 &&
      tirou.projetos === '{}' &&
      !tirou.obra &&
      r2 === 200 &&
      devolveu.projetos === '{174,999}' &&
      devolveu.obra,
    `${r1} projetos=${tirou.projetos} obra=${tirou.obra} / ${r2} projetos=${devolveu.projetos} obra=${devolveu.obra}`
  )

  // ── o nome de quem lança ──
  mysql(
    `update sys_usuario set usuario_nome = '  Apontador01   6.508 ' where usuario_id = ${APOIO}`
  )
  const comEspacos = await entrar('apontador01', APOIO)
  check(
    'o nome vai como o SIGA o guarda ao entrar: sem os espaços das pontas e sem espaço repetido',
    comEspacos.nome === 'Apontador01 6.508',
    JSON.stringify(comEspacos.nome)
  )
}

try {
  await roteiro()
} catch (e) {
  falhas++
  console.log(`✗ o roteiro parou: ${e?.message ?? e}`)
} finally {
  // o cadastro de teste de volta ao que era, e os dois usuários com as obras deles
  try {
    repor()
    const a = await entrar('apontador01', APOIO)
    const c = await entrar('chefe', CHEFE)
    check(
      'limpeza: o cadastro de teste voltou, e os dois usuários entram com as obras de antes',
      a.projetos === '{174,999}' &&
        a.obra &&
        a.nome === 'Apontador01-6.508' &&
        c.projetos === '{174,999}' &&
        c.obra,
      `${resumo(a)} ${a.nome} / ${resumo(c)}`
    )
  } catch (e) {
    falhas++
    console.log(`✗ a limpeza falhou: ${e?.message ?? e}`)
  }
}
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK')
process.exit(falhas ? 1 : 0)
