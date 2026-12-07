/**
 * A migração 0089 (permissões por perfil) trocou a chave de permissão de várias funções do banco no corpo vigente
 * delas: o que é do Acompanhamento passou de 'planejar'/'orcamento' para 'gerir', o "só o que lançou" passou a seguir
 * o nível (não o perfil), e copiar/travar plano deixou de exigir o perfil fixo. Uma migração depois da 0089 que
 * redefina uma dessas funções a partir de um texto antigo traria a regra antiga de volta sem ninguém notar.
 *
 * Este teste lê a lista (função → trecho antigo) do próprio bloco da 0089 e falha se uma migração posterior redefinir
 * a função com o trecho antigo. Ao redefinir: use a chave nova (chamada_autorizada(obra, 'gerir'), 'cadastro',
 * 'operacao', nivel_modulo('acompanhamento')…).
 */
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const DIR = resolve(__dirname, '../supabase/migrations')
const ARQ_0089 = '20260701000089_permissoes_por_perfil.sql'

function numero(arquivo: string): number {
  return Number(/^\d{8}(\d{6})_/.exec(arquivo)?.[1] ?? 0)
}

/** função → expressões do trecho antigo (as do bloco de reapontamento da 0089). */
function reapontadas(): Map<string, RegExp[]> {
  const sql = readFileSync(resolve(DIR, ARQ_0089), 'utf-8')
  const out = new Map<string, RegExp[]>()
  for (const m of sql.matchAll(/\('(\w+)',\s*\$p\$(.*?)\$p\$/g)) {
    const lista = out.get(m[1]) ?? []
    lista.push(new RegExp(m[2], 'i'))
    out.set(m[1], lista)
  }
  return out
}

/** Os corpos de `create or replace function public.<nome>(` num arquivo, até o fim do bloco. */
function definicoes(sql: string, nome: string): string[] {
  const out: string[] = []
  const inicio = new RegExp(
    `create\\s+(?:or\\s+replace\\s+)?function\\s+(?:public\\.)?"?${nome}"?\\s*\\(`,
    'gi'
  )
  for (const m of sql.matchAll(inicio)) {
    const resto = sql.slice(m.index)
    const fim = /\n\s*(\$\$|\$function\$)\s*;/i.exec(resto)
    out.push(fim ? resto.slice(0, fim.index) : resto)
  }
  return out
}

describe('chaves de permissão da 0089', () => {
  const lista = reapontadas()

  it('a lista do reapontamento foi lida da 0089', () => {
    expect(lista.size).toBeGreaterThanOrEqual(35)
    for (const f of [
      'programacao_salvar',
      'medicao_fechar',
      'campo_sync_producao',
      'planejamento_promover'
    ])
      expect(lista.has(f), f).toBe(true)
  })

  it('o detector acha a chave antiga na definição de antes da 0089', () => {
    const anteriores = readdirSync(DIR).filter(
      (a) => a.endsWith('.sql') && numero(a) < numero(ARQ_0089)
    )
    const achou = (fn: string): boolean =>
      anteriores.some((arquivo) =>
        definicoes(readFileSync(resolve(DIR, arquivo), 'utf-8'), fn).some((corpo) =>
          (lista.get(fn) ?? []).some((r) => r.test(corpo))
        )
      )
    expect(achou('programacao_salvar')).toBe(true)
    expect(achou('medicao_fechar')).toBe(true)
  })

  it('nenhuma migração depois da 0089 redefine uma função reapontada com a chave antiga', () => {
    const erros: string[] = []
    const posteriores = readdirSync(DIR)
      .filter((a) => a.endsWith('.sql') && numero(a) > numero(ARQ_0089))
      .sort()
    for (const arquivo of posteriores) {
      const sql = readFileSync(resolve(DIR, arquivo), 'utf-8')
      for (const [fn, antigos] of lista)
        for (const corpo of definicoes(sql, fn))
          for (const antigo of antigos)
            if (antigo.test(corpo)) erros.push(`${arquivo}: ${fn} voltou a ter "${antigo.source}"`)
    }
    expect(erros).toEqual([])
  })
})
