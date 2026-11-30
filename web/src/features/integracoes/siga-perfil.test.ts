// O perfil do usuário no SIGA (_shared/siga-perfil.ts): a regra é a do SIGA web, lida do cadastro
// (sys_empresa_tem_usuario.empresa_tem_usuario_tp_acesso). Aqui a regra é provada com um SIGA de mentira em memória;
// as consultas de verdade são provadas contra a cópia local (scripts/siga-local/perfil-teste.mjs).
import { describe, expect, it } from 'vitest'
import {
  adminDoCadastro,
  nomeComoNoSiga,
  perfilDoCadastro,
  perfilNoModulo,
  perfilNoSiga,
  perfilTemMetodo,
  recusaDoPerfil,
  temProjeto,
  tpAcessoEfetivo,
  type PerfilSiga
} from '../../../supabase/functions/_shared/siga-perfil'
import type { ConexaoSiga } from '../../../supabase/functions/_shared/siga'

interface SigaDeMentira {
  /** sys_empresa_tem_usuario: [empresa, usuário, perfil] */
  empresas?: Array<[number, number, string]>
  /** sys_usuario_tem_usuario: [chefe, apoio], na ordem em que o SIGA as guarda */
  apoios?: Array<[number, number]>
  /** sys_usuario_tem_projeto: [usuário, projeto] */
  projetos?: Array<[number, number]>
  /** métodos que cada usuário tem, pela consulta de permissões: usuário → nomes */
  metodos?: Record<number, string[]>
}

/** Responde às quatro leituras do perfil como o MySQL responderia, e conta as consultas. */
function siga(d: SigaDeMentira): { con: ConexaoSiga; consultas: string[] } {
  const consultas: string[] = []
  const con = {
    query: (sql: string, p: unknown[] = []) => {
      consultas.push(sql)
      let linhas: unknown[] = []
      if (/from sys_empresa_tem_usuario/i.test(sql))
        linhas = (d.empresas ?? [])
          .filter(([, usuario]) => usuario === p[0])
          .slice(0, 2)
          .map(([empresa_id, , tp]) => ({ empresa_id, tp }))
      else if (/from sys_usuario_tem_usuario/i.test(sql))
        linhas = (d.apoios ?? [])
          .filter(([, apoio]) => apoio === p[0])
          .slice(0, 1)
          .map(([chefe]) => ({ chefe }))
      else if (/from sys_usuario_tem_projeto/i.test(sql))
        linhas = (d.projetos ?? [])
          .filter(([usuario]) => usuario === p[0])
          .map(([, projeto]) => ({ projeto }))
      else if (/from sys_plano_tem_permissao/i.test(sql))
        linhas = (d.metodos?.[Number(p[0])] ?? []).includes(String(p[2])) ? [{ 1: 1 }] : []
      else throw new Error(`consulta inesperada: ${sql}`)
      return Promise.resolve([linhas, []])
    }
  } as unknown as ConexaoSiga
  return { con, consultas }
}

const CHEFE = 2
const APOIO = 1
const base: SigaDeMentira = {
  empresas: [
    [1, APOIO, 'SU'],
    [1, CHEFE, 'CE'],
    [1, 7, 'AS'],
    [1, 8, 'AC'],
    [1, 9, 'SU'],
    [1, 10, 'AD'],
    [1, 11, 'UC'],
    [1, 12, 'CE'],
    [1, 13, 'CE'],
    [2, 13, 'AS']
  ],
  apoios: [[CHEFE, APOIO]],
  projetos: [
    [CHEFE, 174],
    [CHEFE, 999]
  ]
}

describe('perfil pelo cadastro do SIGA', () => {
  it('administrador do sistema e do contratante: todos os projetos, sem chefe', async () => {
    for (const id of [7, 8]) {
      const p = await perfilNoSiga(siga(base).con, id)
      expect(p).toMatchObject({
        papel: 'admin',
        chefeEfetivo: null,
        projetos: null,
        semAcesso: null,
        empresaId: 1
      })
      expect(adminDoCadastro(p)).toBe(true)
      expect(temProjeto(p, 174)).toBe(true)
      expect(temProjeto(p, 12345)).toBe(true)
    }
  })

  it('chefe de equipe: vale ele mesmo, com os projetos dele', async () => {
    const p = await perfilNoSiga(siga(base).con, CHEFE)
    expect(p).toMatchObject({
      tpAcesso: 'CE',
      papel: 'chefe',
      chefeEfetivo: CHEFE,
      projetos: [174, 999],
      semAcesso: null
    })
    expect(temProjeto(p, 174)).toBe(true)
    expect(temProjeto(p, 500)).toBe(false)
    expect(adminDoCadastro(p)).toBe(false)
  })

  it('chefe de equipe sem projeto não vira administrador: não tem projeto nenhum', async () => {
    const p = await perfilNoSiga(siga(base).con, 12)
    expect(p).toMatchObject({ papel: 'chefe', chefeEfetivo: 12, projetos: [], semAcesso: null })
    expect(temProjeto(p, 174)).toBe(false)
  })

  it('apoio: vale o chefe ligado, com os projetos do chefe', async () => {
    const p = await perfilNoSiga(siga(base).con, APOIO)
    expect(p).toMatchObject({
      tpAcesso: 'SU',
      papel: 'apoio',
      chefeEfetivo: CHEFE,
      projetos: [174, 999],
      semAcesso: null
    })
  })

  it('apoio com mais de um chefe: vale o primeiro, como o SIGA fixa ao entrar', async () => {
    const d = {
      ...base,
      apoios: [
        [12, APOIO],
        [CHEFE, APOIO]
      ] as Array<[number, number]>
    }
    const p = await perfilNoSiga(siga(d).con, APOIO)
    expect(p.chefeEfetivo).toBe(12)
    expect(p.projetos).toEqual([])
  })

  it('apoio sem chefe não vira administrador: sem projeto, sem obra e com o motivo', async () => {
    const p = await perfilNoSiga(siga(base).con, 9)
    expect(p).toMatchObject({ tpAcesso: 'SU', papel: 'apoio', chefeEfetivo: null, projetos: [] })
    expect(p.semAcesso).toMatch(/apoio sem chefe/i)
    expect(temProjeto(p, 174)).toBe(false)
    expect(recusaDoPerfil(p)).toMatchObject({ status: 403, code: 'PERFIL_NAO_SUPORTADO' })
  })

  it('perfis que o SIGA não usa (AD, UC) e usuário sem vínculo de empresa: sem acesso', async () => {
    for (const id of [10, 11, 99]) {
      const p = await perfilNoSiga(siga(base).con, id)
      expect(p).toMatchObject({ papel: 'sem_acesso', chefeEfetivo: null, projetos: [] })
      expect(p.semAcesso).toBeTruthy()
      expect(temProjeto(p, 174)).toBe(false)
    }
    expect((await perfilNoSiga(siga(base).con, 99)).tpAcesso).toBeNull()
  })

  it('usuário em mais de uma empresa: o SIGA não define o perfil, então fica sem acesso', async () => {
    const p = await perfilNoSiga(siga(base).con, 13)
    expect(p).toMatchObject({ papel: 'sem_acesso', tpAcesso: null, empresaId: null, projetos: [] })
    expect(p.semAcesso).toMatch(/mais de uma empresa/)
  })

  it('só lê o chefe de quem é apoio e os projetos de quem tem chefe efetivo', async () => {
    const admin = siga(base)
    await perfilNoSiga(admin.con, 7)
    expect(admin.consultas).toHaveLength(1)
    const chefe = siga(base)
    await perfilNoSiga(chefe.con, CHEFE)
    expect(chefe.consultas).toHaveLength(2)
    const apoio = siga(base)
    await perfilNoSiga(apoio.con, APOIO)
    expect(apoio.consultas).toHaveLength(3)
  })

  it('a regra sem banco: do vínculo e do chefe ligado sai o papel', () => {
    expect(perfilDoCadastro(5, [{ empresaId: 1, tpAcesso: 'CE' }], null)).toMatchObject({
      papel: 'chefe',
      chefeEfetivo: 5
    })
    // o chefe ligado só vale para quem é apoio
    expect(perfilDoCadastro(5, [{ empresaId: 1, tpAcesso: 'AS' }], 2)).toMatchObject({
      papel: 'admin',
      chefeEfetivo: null
    })
    expect(perfilDoCadastro(5, [], 2)).toMatchObject({ papel: 'sem_acesso', tpAcesso: null })
  })
})

describe('permissão por método e administrador temporário', () => {
  const comMetodos = (metodos: Record<number, string[]>): SigaDeMentira => ({ ...base, metodos })

  it('a permissão é lida na empresa do vínculo; sem vínculo não há onde ler', async () => {
    const s = siga(
      comMetodos({
        [CHEFE]: ['mvtCarreteiroActionIncluirFormulario'],
        99: ['mvtCarreteiroActionIncluirFormulario']
      })
    )
    const chefe = await perfilNoSiga(s.con, CHEFE)
    expect(await perfilTemMetodo(s.con, chefe, 'mvtCarreteiroActionIncluirFormulario')).toBe(true)
    expect(await perfilTemMetodo(s.con, chefe, 'mvtMveActionIncluirFormulario')).toBe(false)
    const semEmpresa = await perfilNoSiga(s.con, 99)
    expect(await perfilTemMetodo(s.con, semEmpresa, 'mvtCarreteiroActionIncluirFormulario')).toBe(
      false
    )
  })

  it('a consulta de permissão só vale em plano ativo, como a do SIGA', async () => {
    const s = siga(comMetodos({ [CHEFE]: ['x'] }))
    await perfilTemMetodo(s.con, await perfilNoSiga(s.con, CHEFE), 'x')
    const sql = s.consultas.at(-1) ?? ''
    expect(sql).toMatch(/pl\.plano_inativo = 'N'/)
    expect(sql).toMatch(/pl\.plano_deletado = 'N'/)
  })

  it('quem tem o administrador temporário do módulo age nele como administrador do sistema', async () => {
    const s = siga(comMetodos({ [APOIO]: ['mvtCarreteiroActionAdministradorTemporario'] }))
    const cadastro = await perfilNoSiga(s.con, APOIO)
    const noCarreteiro = await perfilNoModulo(s.con, cadastro, 'mvtCarreteiro')
    expect(noCarreteiro).toMatchObject({
      papel: 'admin',
      chefeEfetivo: null,
      projetos: null,
      semAcesso: null,
      adminTemporario: true
    })
    expect(tpAcessoEfetivo(noCarreteiro)).toBe('AS')
    expect(temProjeto(noCarreteiro, 12345)).toBe(true)
    // o cadastro continua o que é: a permissão do formulário segue sendo dele, não de administrador
    expect(noCarreteiro.tpAcesso).toBe('SU')
    expect(adminDoCadastro(noCarreteiro)).toBe(false)
  })

  it('o administrador temporário vale só no módulo da permissão', async () => {
    const s = siga(comMetodos({ [APOIO]: ['mvtCarreteiroActionAdministradorTemporario'] }))
    const cadastro = await perfilNoSiga(s.con, APOIO)
    for (const modulo of ['mvtMve', 'mvtEquipamentoPequeno'] as const) {
      const p = await perfilNoModulo(s.con, cadastro, modulo)
      expect(p).toMatchObject({ papel: 'apoio', chefeEfetivo: CHEFE, adminTemporario: false })
      expect(tpAcessoEfetivo(p)).toBe('SU')
    }
  })

  it('apoio sem chefe com o administrador temporário lança naquele módulo, como no SIGA', async () => {
    const s = siga(comMetodos({ 9: ['mvtMveActionAdministradorTemporario'] }))
    const cadastro = await perfilNoSiga(s.con, 9)
    expect(recusaDoPerfil(cadastro)).not.toBeNull()
    expect(recusaDoPerfil(await perfilNoModulo(s.con, cadastro, 'mvtMve'))).toBeNull()
    expect(recusaDoPerfil(await perfilNoModulo(s.con, cadastro, 'mvtCarreteiro'))).not.toBeNull()
  })

  it('administrador pelo cadastro não precisa da permissão para ser administrador', async () => {
    const s = siga(base)
    const p: PerfilSiga = await perfilNoModulo(s.con, await perfilNoSiga(s.con, 7), 'mvtMve')
    expect(p).toMatchObject({ papel: 'admin', adminTemporario: false })
    // nem consulta: a leitura do perfil foi a única
    expect(s.consultas).toHaveLength(1)
  })
})

describe('nome de quem lança', () => {
  it('vai como o SIGA o guarda ao entrar: sem os espaços das pontas e sem espaço repetido', () => {
    expect(nomeComoNoSiga('  Maria   da  Silva ')).toBe('Maria da Silva')
    expect(nomeComoNoSiga('Apontador01-6.508')).toBe('Apontador01-6.508')
    expect(nomeComoNoSiga(null)).toBe('')
  })
})
