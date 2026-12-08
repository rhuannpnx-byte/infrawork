import { describe, expect, it } from 'vitest'
import {
  LARGURA_MINIMA,
  assinaturaCabecalho,
  comLargura,
  encherLargura,
  larguraPorColuna,
  normalizarRota
} from './colunas-ajustaveis'

describe('largura das colunas', () => {
  it('a rota vale para a tela, sem o id da obra ou do registro', () => {
    expect(normalizarRota('/gerencial/obras/45d4b153-a49f-4c52-906b-9f654fd423d0')).toBe(
      '/gerencial/obras/:id'
    )
    expect(normalizarRota('/orcamento/obra/plan-orc/')).toBe('/orcamento/obra/plan-orc')
    expect(normalizarRota('/')).toBe('/')
  })

  it('números do cabeçalho (contagens, datas) não mudam a assinatura', () => {
    expect(assinaturaCabecalho(['Serviços (24)', ' Data  12/11 '])).toBe(
      assinaturaCabecalho(['Serviços (3)', 'Data 01/02'])
    )
    expect(assinaturaCabecalho(['Código', 'Nome'])).not.toBe(
      assinaturaCabecalho(['Nome', 'Código'])
    )
  })

  it('a célula que junta colunas divide a largura entre elas', () => {
    expect(
      larguraPorColuna([
        { largura: 200, span: 1 },
        { largura: 240, span: 2 }
      ])
    ).toEqual([200, 120, 120])
  })

  it('a tabela que ocupa a largura toda mede para baixo, para a soma não passar da área', () => {
    expect(larguraPorColuna([{ largura: 120.6, span: 1 }])).toEqual([121])
    expect(
      larguraPorColuna(
        [
          { largura: 120.6, span: 1 },
          { largura: 99.999, span: 1 }
        ],
        (n) => Math.floor(n + 0.01)
      )
    ).toEqual([120, 100])
  })

  it('estreitar uma coluna com a tabela cheia passa a sobra para a vizinha', () => {
    // 1ª coluna de 300 para 250 numa área de 1000: a 2ª fica com os 50
    expect(encherLargura([250, 300, 400], 0, 1000)).toEqual([250, 350, 400])
    // a última coluna não tem vizinha à direita: a da esquerda fica com a sobra
    expect(encherLargura([300, 300, 350], 2, 1000)).toEqual([300, 350, 350])
    // colunas que somam a área ou mais: nada muda (a tabela rola)
    expect(encherLargura([300, 300, 450], 0, 1000)).toEqual([300, 300, 450])
    expect(encherLargura([300], 0, 1000)).toEqual([300])
  })

  it('nenhuma coluna fica abaixo do mínimo', () => {
    expect(larguraPorColuna([{ largura: 10, span: 1 }])).toEqual([LARGURA_MINIMA])
    expect(comLargura([100, 100], 1, 5)).toEqual([100, LARGURA_MINIMA])
    expect(comLargura([100, 100], 0, 180.4)).toEqual([180, 100])
  })
})
