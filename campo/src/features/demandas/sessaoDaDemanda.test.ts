import { describe, expect, it } from 'vitest'
import type { LocalDto } from '@/types/dtos'
import { sugestaoDaDemanda } from './sessaoDaDemanda'

const br452: LocalDto = {
  id: 'br452',
  nome: 'BR-452',
  tipo: 'eixo',
  ordem: 1,
  comprimento_m: 200_000,
  geometry_comprimento_m: 200_000,
  unidade_espaco_padrao: 'km',
  unidade_custom_label: null,
  unidade_custom_divisor_m: null,
  marcador_valor_inicial: 0,
  geometry_sentido: 'natural',
  lado_rotulos: { LD: 'Leste', CC: 'Canteiro central', LE: 'Oeste' },
}

describe('"Lançar a produção" do item: o formulário vem com o local, o km e o lado', () => {
  it('faixa: km inicial e final no texto que o campo aceita; o lado com o nome do local', () => {
    expect(
      sugestaoDaDemanda({ trechoId: 'br452', posicaoInicioM: 100_200, posicaoFimM: 100_900, lado: 'LD' }, [br452]),
    ).toEqual({
      localId: 'br452',
      // o nome do local como o formulário mostra (com o intervalo de km)
      localNome: 'BR-452 (km 0 – km 200)',
      estacaInicial: '100+200',
      estacaFinal: '100+900',
      lado: 'LD',
      ladoNome: 'Leste',
    })
  })

  it('ponto (sem o km final) e lado que o local não tem: só o que vale', () => {
    const r = sugestaoDaDemanda({ trechoId: 'br452', posicaoInicioM: 50_300, posicaoFimM: null, lado: 'CC' }, [
      { ...br452, lado_rotulos: { LD: 'Leste', LE: 'Oeste' } },
    ])
    expect(r).toMatchObject({ estacaInicial: '50+300', estacaFinal: '', lado: null, ladoNome: null })
  })

  it('item sem local, ou local que o catálogo não tem: nada a sugerir', () => {
    expect(sugestaoDaDemanda({ trechoId: null, posicaoInicioM: 1, posicaoFimM: null, lado: null }, [br452])).toBeNull()
    expect(sugestaoDaDemanda({ trechoId: 'outro', posicaoInicioM: 1, posicaoFimM: null, lado: null }, [br452])).toBeNull()
    expect(sugestaoDaDemanda(null, [br452])).toBeNull()
  })
})
