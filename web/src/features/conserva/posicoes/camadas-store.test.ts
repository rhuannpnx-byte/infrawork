import { describe, expect, it } from 'vitest'
import { CAMADAS_PADRAO, camadasValidas } from './camadas-store'

describe('camadas da página Posições', () => {
  it('o rastro vem desligado para quem nunca mexeu', () => {
    expect(CAMADAS_PADRAO).toEqual(['equipes', 'demandas', 'programacao'])
    expect(camadasValidas(undefined)).toEqual(CAMADAS_PADRAO)
    expect(camadasValidas('rastro')).toEqual(CAMADAS_PADRAO)
  })

  it('guarda a escolha de cada pessoa, só com as camadas que existem', () => {
    expect(camadasValidas(['rastro', 'equipes'])).toEqual(['equipes', 'rastro'])
    expect(camadasValidas(['equipes', 'equipes', 'satelite'])).toEqual(['equipes'])
    // desligar tudo é uma escolha: não volta ao padrão
    expect(camadasValidas([])).toEqual([])
  })
})
