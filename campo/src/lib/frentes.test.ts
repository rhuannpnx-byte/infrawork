import { describe, expect, it } from 'vitest'
import type { CatalogoDto, FrenteDto, ServicoDto } from '@/types/dtos'
import {
  equipamentosDaObra,
  ladosDoLocal,
  locaisComEixo,
  nomeNaFrente,
  obraComFrentes,
  precisaDosEixos,
  servicosLancaveis,
} from './frentes'

const sv = (id: string, extra: Partial<ServicoDto> = {}): ServicoDto => ({
  id,
  codigo: id.toUpperCase(),
  descricao: `Serviço ${id}`,
  unidade: 'm',
  modo_lancamento: 'quantidade',
  controla_material: false,
  material: null,
  material_obrigatorio: false,
  habilita_obs: true,
  exige_local: false,
  ...extra,
})
const frente = (servicos: string[], rotulos: Record<string, string> = {}): FrenteDto => ({
  id: 'f1',
  nome: 'Remendos',
  layout: 'dimensoes',
  executor: 'equipe',
  contrato: null,
  servicos,
  rotulos,
})
const cat = (c: Partial<CatalogoDto>) => ({ obra: { id: 'o', codigo: 'O', nome: 'O', empresa_id: 'e' }, servicos: [], ...c }) as CatalogoDto

describe('obra com frentes', () => {
  it('é conserva ou tem frentes; o catálogo antigo (sem as chaves novas) é obra comum', () => {
    expect(obraComFrentes(cat({}))).toBe(false)
    expect(obraComFrentes(cat({ obra: { id: 'o', codigo: 'O', nome: 'O', empresa_id: 'e', modalidade: 'conserva' } }))).toBe(true)
    expect(obraComFrentes(cat({ frentes: [frente([])] }))).toBe(true)
    expect(obraComFrentes(null)).toBe(false)
  })

  it('precisa dos eixos na obra com frentes ou quando algum serviço pede o GPS', () => {
    expect(precisaDosEixos(cat({}))).toBe(false)
    expect(precisaDosEixos(cat({ servicos_medida: [sv('a', { modo_medicao: 'extensao' })] }))).toBe(false)
    expect(precisaDosEixos(cat({ servicos_medida: [sv('a', { modo_medicao: 'extensao', pede_gps: true })] }))).toBe(true)
    expect(precisaDosEixos(cat({ frentes: [frente([])] }))).toBe(true)
  })

  it('serviços lançáveis: a lista antiga + os com forma de medir, sem os de viagens; com frente, só os dela na ordem dela', () => {
    const c = cat({
      servicos: [sv('q1'), sv('v1', { modo_lancamento: 'viagens' })],
      servicos_medida: [sv('m1', { modo_medicao: 'dimensoes' }), sv('m2', { modo_medicao: 'extensao' })],
    })
    expect(servicosLancaveis(c).map((s) => s.id)).toEqual(['q1', 'm1', 'm2'])
    expect(servicosLancaveis(c, frente(['m2', 'q1', 'v1', 'sumiu'])).map((s) => s.id)).toEqual(['m2', 'q1'])
    // obra comum, catálogo antigo: exatamente a lista antiga de quantidade
    expect(servicosLancaveis(cat({ servicos: [sv('q1'), sv('v1', { modo_lancamento: 'viagens' })] })).map((s) => s.id)).toEqual(['q1'])
    expect(nomeNaFrente(sv('m1'), frente(['m1'], { m1: 'Remendo' }))).toBe('Remendo')
    expect(nomeNaFrente(sv('m1'), null)).toBe('Serviço m1')
  })

  it('lados do local na ordem LD, CC, LE; sem lados, nada', () => {
    expect(ladosDoLocal({ lado_rotulos: { LE: 'Norte', LD: 'Sul' } })).toEqual([
      { chave: 'LD', nome: 'Sul' },
      { chave: 'LE', nome: 'Norte' },
    ])
    expect(ladosDoLocal({ lado_rotulos: null })).toEqual([])
    expect(ladosDoLocal(null)).toEqual([])
  })

  it('locais com eixo e equipamentos (tratores primeiro, pelo apelido com número)', () => {
    const c = cat({
      locais: [
        { id: 'a', tipo: 'eixo', eixo_versao: 'v' },
        { id: 'b', tipo: 'eixo', eixo_versao: null },
        { id: 'c', tipo: 'area', eixo_versao: null },
      ] as CatalogoDto['locais'],
      equipamentos: [
        { id: '1', apelido: 'TP 10', prefixo: 'x', tipo: 'trator', modelo: null, equipe_id: null },
        { id: '2', apelido: 'PC 01', prefixo: 'y', tipo: 'outro', modelo: null, equipe_id: null },
        { id: '3', apelido: 'TP 9', prefixo: 'z', tipo: 'trator', modelo: null, equipe_id: null },
      ],
    })
    expect(locaisComEixo(c).map((l) => l.id)).toEqual(['a'])
    expect(equipamentosDaObra(c).map((e) => e.apelido)).toEqual(['TP 9', 'TP 10', 'PC 01'])
  })
})
