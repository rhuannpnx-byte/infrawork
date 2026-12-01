import type { VeiculoDto } from '@/types/dtos'

/** Escavadeiras e carregadeiras carregam o caminhão ("Carregado por"); os demais tipos transportam. */
const MAQUINAS_DE_CARGA = new Set(['escavadeira', 'retroescavadeira', 'carregadeira'])

export const ehMaquinaDeCarga = (v: Pick<VeiculoDto, 'tipo'>): boolean =>
  MAQUINAS_DE_CARGA.has(v.tipo)

/** Trator (roçadeira da conserva, migração 0078): é escolhido pelo apelido na Produção; não carrega nem transporta. */
export const ehTrator = (v: Pick<VeiculoDto, 'tipo'>): boolean => v.tipo === 'trator'

/** O veículo transporta (entra como caminhão na ficha de viagens)? Máquina de carga e trator não. */
export const transporta = (v: Pick<VeiculoDto, 'tipo'>): boolean =>
  !ehMaquinaDeCarga(v) && !ehTrator(v)

export const rotuloVeiculo = (v: Pick<VeiculoDto, 'prefixo' | 'placa'>): string =>
  `${v.prefixo}${v.placa ? ` · ${v.placa}` : ''}`
