import { describe, expect, it } from 'vitest'
import { textoLocalFoto } from './foto-local'
import type { ObraTrecho } from '@/types/gerencial'

const local = (p: Partial<ObraTrecho>): ObraTrecho =>
  ({
    id: 't1',
    nome: 'Vicinal',
    tipo: 'eixo',
    unidade_espaco_padrao: 'km',
    unidade_custom_label: null,
    unidade_custom_divisor_m: null,
    marcador_valor_inicial: 0,
    geometry_sentido: 'natural',
    comprimento_m: 54880,
    geometry_comprimento_m: null,
    ...p
  }) as ObraTrecho

describe('local da foto', () => {
  it('escreve a estaca na unidade e na numeração do local, como a marca d’água do app', () => {
    const km = new Map([['t1', local({ marcador_valor_inicial: 388 })]])
    expect(textoLocalFoto({ trecho_id: 't1', posicao_m: 200, local_nome: 'Vicinal' }, km)).toBe(
      'Vicinal · km 388,200'
    )
    const est = new Map([['t1', local({ unidade_espaco_padrao: 'estaca' })]])
    expect(textoLocalFoto({ trecho_id: 't1', posicao_m: 2508.5, local_nome: null }, est)).toBe(
      'Vicinal · EST 125+8,50'
    )
    // eixo invertido: a numeração desce no sentido do desenho
    const inv = new Map([
      ['t1', local({ marcador_valor_inicial: 100, geometry_sentido: 'invertido' })]
    ])
    expect(textoLocalFoto({ trecho_id: 't1', posicao_m: 1500, local_nome: null }, inv)).toBe(
      'Vicinal · km 98,500'
    )
  })

  it('área, eixo sem estaca ou local fora do cadastro: só o nome; sem local, nada', () => {
    const area = new Map([['t1', local({ tipo: 'area', nome: 'Pátio' })]])
    expect(textoLocalFoto({ trecho_id: 't1', posicao_m: 10, local_nome: 'Pátio' }, area)).toBe(
      'Pátio'
    )
    const km = new Map([['t1', local({})]])
    expect(textoLocalFoto({ trecho_id: 't1', posicao_m: null, local_nome: null }, km)).toBe(
      'Vicinal'
    )
    expect(textoLocalFoto({ trecho_id: 't9', posicao_m: 10, local_nome: 'Ponte' }, km)).toBe(
      'Ponte'
    )
    expect(textoLocalFoto({ trecho_id: null, posicao_m: null, local_nome: null }, km)).toBeNull()
  })
})
