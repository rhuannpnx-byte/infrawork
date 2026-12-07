import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(__dirname, '..')

/**
 * O que o engenheiro e o apoio fazem em cada módulo vem da matriz da empresa (Gerencial › Permissões, migração 0089),
 * pela `usePermissao(modulo)`. Comparar o perfil com 'engenheiro' ou 'apoio' na tela volta a escrever a regra fixa.
 *
 * Exceções: o próprio Gerencial (usuários, equipes do engenheiro: ali o perfil é o assunto), o menu (`requiredRoles`
 * diz de quem é o módulo, como o cliente só no Acompanhamento), o rótulo do seletor de obras, os tipos e a matriz.
 * `role === 'god' || role === 'adm'` (o administrador, sempre no máximo) e o cliente (fixo) não são cobrados.
 */
const PERMITIDOS = [
  /[\\/]app[\\/]routes[\\/]gerencial[\\/]/,
  /[\\/]features[\\/]gerencial[\\/]/,
  /[\\/]config[\\/]modules\.ts$/,
  /[\\/]components[\\/]modals[\\/]ProjectSwitcher\.tsx$/,
  /[\\/]lib[\\/]permissoes\.ts$/,
  /[\\/]types[\\/]/,
  /\.test\.tsx?$/
]

const PADROES = [
  // role === 'engenheiro', profile?.role !== 'apoio', s.profile.role === 'apoio'…
  /\brole\)?\??\s*[!=]==\s*'(?:engenheiro|apoio)'/g,
  /'(?:engenheiro|apoio)'\s*[!=]==\s*\w*role\b/g,
  // a lista do "editor" de antes da matriz
  /\[\s*'god',\s*'adm',\s*'engenheiro'\s*\]/g
]

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const p = join(dir, nome)
    if (statSync(p).isDirectory()) return arquivos(p)
    return /\.tsx?$/.test(nome) ? [p] : []
  })
}

describe('permissão pela matriz, não pelo perfil', () => {
  it('nenhuma tela compara o perfil com engenheiro ou apoio fora das exceções', () => {
    const out: string[] = []
    for (const p of arquivos(SRC)) {
      if (PERMITIDOS.some((r) => r.test(p))) continue
      readFileSync(p, 'utf-8')
        .split('\n')
        .forEach((linha, i) => {
          if (/^\s*(\/\/|\*|\/\*)/.test(linha)) return
          for (const padrao of PADROES)
            for (const m of linha.matchAll(padrao))
              out.push(`${p.slice(SRC.length + 1)}:${i + 1} ${m[0]}`)
        })
    }
    expect(out).toEqual([])
  })
})
