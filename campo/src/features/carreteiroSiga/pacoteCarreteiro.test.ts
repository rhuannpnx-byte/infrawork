import { describe, expect, it } from 'vitest'
import {
  caminhoesDaObra,
  conferenciaLocal,
  itensDoPacoteCarreteiro,
  lerPacoteCarreteiro,
  partesDoPacoteCarreteiro,
  servicosDoCaminhaoNaData,
  servicosNaData,
} from './pacoteCarreteiro'

/** `carreteiro_pacote` como o servidor responde (com campos que o app não lê também). */
const item = (p: Record<string, unknown> = {}) => ({
  id: 901,
  nome: 'Transporte de material de jazida',
  inativo: false,
  unidade: 'm³xkm',
  material: 'Cascalho',
  contratoItemId: 1001,
  contratoGarantia: 5,
  contratoPreco: 2.5,
  contratoDtInicio: '2026-01-01',
  contratoDtFinal: '2026-11-30',
  bloqueioCubagem: false,
  ...p,
})
const bruto = {
  ok: true,
  versao: 1,
  modo: 'ligada',
  hoje: '2026-11-30',
  dt: '2026-11-30',
  projeto_id: 174,
  sem_acesso: null,
  permissoes: { admin: false, chefeSessao: 2, terceiro: true, proprio: true, inibeRetroativo: false, diasRetroativo: 270 },
  obras: [
    { id: 1, codigo: '6.508', nome: 'Obra rodoviária', tipo: 'R', tipoNome: 'Rodoviária' },
    { id: 2, codigo: '6.508-U', nome: 'Travessia', tipo: 'U', tipoNome: 'Urbana' },
    { id: 3, codigo: '6.508-X', nome: 'Canteiro', tipo: null, tipoNome: 'Edificação' },
  ],
  locais_carga: [{ id: 301, origem: 'J', nome: 'Jazida — J1' }],
  destinos_rodoviario: [{ id: 401, nome: 'Pista', deposito: 'P' }],
  destinos_urbana: [{ id: 451, nome: 'Rua A', deposito: 'R', bairro: 'Centro', rua: 'A' }],
  por_obra: {
    '1': { chefe: { id: 2, nome: 'Chefe' }, caminhoes: [502, 501, 601, 999] },
    '2': { chefe: null, caminhoes: [] },
    '3': { chefe: null, recusa: { code: 'PROJETO_NAO_AUTORIZADO', message: 'Sem permissão para projeto 9.' }, caminhoes: [] },
  },
  caminhoes: [
    {
      id: 501,
      prefixo: 'CT-01',
      placa: 'abc1d23',
      marca: 'Volvo',
      modelo: 'FMX',
      proprio: false,
      capacidadeCarga: 14,
      medicaoGerada: false,
      transferencia: { id: 10, dt: '2026-01-01', destinoId: 2 },
      itens: [
        // o mesmo serviço em dois itens vigentes em novembro e um que só vale a partir de dezembro
        item({ contratoItemId: 1009 }),
        item({ contratoItemId: 1001 }),
        item({ contratoItemId: 1020, contratoDtInicio: '2026-12-01', contratoDtFinal: '2027-12-31', contratoPreco: 3 }),
        item({ id: 904, nome: 'Transporte de cascalho', contratoItemId: 1007, contratoDtFinal: '2027-12-31', bloqueioCubagem: true }),
        item({ id: 905, nome: 'Serviço desativado', contratoItemId: 1008, contratoDtFinal: '2027-12-31', inativo: true }),
        { id: 906, nome: 'sem item de contrato' },
      ],
    },
    { id: 502, prefixo: 'CT-02', placa: null, proprio: false, capacidadeCarga: null, medicaoGerada: true, transferencia: { id: 11, dt: '2026-11-20', destinoId: 7 }, itens: [] },
    { id: 601, prefixo: 'CB-10', proprio: true, capacidadeCarga: '12.00', medicaoGerada: false, transferencia: null, itens: [item({ contratoItemId: 1006, contratoDtFinal: '2027-12-31' })] },
    { prefixo: 'sem id' },
  ],
  equipamentos_carga: [
    { id: 701, prefixo: 'ES 12', descricao: 'Caterpillar 320' },
    { id: 702, prefixo: 'MN 07', descricao: null },
    { prefixo: 'sem id' },
  ],
}

describe('pacote do Carreteiro', () => {
  const p = lerPacoteCarreteiro(bruto)

  it('leitura: a base, os caminhões e os equipamentos; o que não tem o mínimo fica de fora', () => {
    expect(p.base).toMatchObject({
      versao: 1,
      modo: 'ligada',
      dt: '2026-11-30',
      projeto_id: 174,
      semAcesso: null,
      permissoes: { chefeSessao: 2, terceiro: true, diasRetroativo: 270 },
    })
    expect(p.base.obras).toHaveLength(3)
    expect(p.base.porObra['3']).toEqual({ chefe: null, recusa: 'Sem permissão para projeto 9.', caminhoes: [] })
    expect(p.caminhoes.map((c) => [c.id, c.placa, c.capacidadeCarga, c.itens.length])).toEqual([
      [501, 'ABC1D23', 14, 5],
      [502, null, null, 0],
      [601, null, 12, 1],
    ])
    expect(p.equipamentos).toEqual([
      { id: 701, prefixo: 'ES 12', descricao: 'Caterpillar 320' },
      { id: 702, prefixo: 'MN 07', descricao: null },
    ])
    // resposta vazia (servidor antigo, ou algo no caminho): tudo vazio, sem quebrar
    expect(lerPacoteCarreteiro({ ok: true })).toMatchObject({
      base: { modo: 'desligada', obras: [], porObra: {} },
      caminhoes: [],
      equipamentos: [],
    })
  })

  it('no aparelho fica em três partes, e as contagens contam só as obras que recebem ficha', () => {
    expect(partesDoPacoteCarreteiro(p).map((x) => x.parte)).toEqual(['base', 'caminhoes', 'equip_carga'])
    expect(itensDoPacoteCarreteiro(p)).toEqual({ obras: 2, caminhoes: 3, equipamentosDeCarga: 2 })
  })

  it('serviços do caminhão na data: um por serviço, o item de maior número, com a contagem dos vigentes e a capacidade', () => {
    const ct01 = p.caminhoes[0]!
    const emNovembro = servicosDoCaminhaoNaData(ct01, '2026-11-30')
    expect(emNovembro.map((s) => [s.id, s.contratoItemId, s.contratoItensVigentes, s.capacidadeCarga])).toEqual([
      [905, 1008, 1, 14],
      [904, 1007, 1, 14],
      [901, 1009, 2, 14],
    ])
    // para a tela saem os inativos
    expect(servicosNaData(emNovembro, '2026-11-30').map((s) => s.id)).toEqual([904, 901])
  })

  it('virada do mês: a lista guardada em novembro dá os serviços de dezembro, pelo item que passa a valer', () => {
    const ct01 = p.caminhoes[0]!
    const emDezembro = servicosNaData(servicosDoCaminhaoNaData(ct01, '2026-12-01'), '2026-12-01')
    expect(emDezembro.map((s) => [s.id, s.contratoItemId, s.contratoPreco, s.contratoItensVigentes])).toEqual([
      [904, 1007, 2.5, 1],
      [901, 1020, 3, 1],
    ])
    // depois de todos os contratos: nenhum serviço (não oferece o que o servidor recusaria)
    expect(servicosDoCaminhaoNaData(ct01, '2028-01-01')).toEqual([])
  })

  it('caminhões da obra: o chefe e a lista em ordem de prefixo; caminhão citado que não veio é ignorado', () => {
    const r = caminhoesDaObra(p.base, p.caminhoes, 1, '2026-11-30')
    expect(r).toMatchObject({ naLista: true, chefe: { id: 2, nome: 'Chefe' }, semChefe: null, recusa: null })
    expect(r.caminhoes.map((c) => c.prefixo)).toEqual(['CB-10', 'CT-01', 'CT-02'])
  })

  it('obra sem chefe na data: a frase do SIGA, com a data da ficha; obra recusada; obra fora do pacote', () => {
    expect(caminhoesDaObra(p.base, p.caminhoes, 2, '2026-12-01')).toMatchObject({
      naLista: true,
      chefe: null,
      caminhoes: [],
      semChefe: 'A obra selecionada não possue chefe de equipe vinculado, no dia 01/12/2026',
    })
    expect(caminhoesDaObra(p.base, p.caminhoes, 3, '2026-11-30')).toMatchObject({
      naLista: true,
      recusa: 'Sem permissão para projeto 9.',
    })
    expect(caminhoesDaObra(p.base, p.caminhoes, 77, '2026-11-30')).toMatchObject({ naLista: false, caminhoes: [] })
  })

  describe('conferência do cabeçalho com o que está guardado (sem rede)', () => {
    const [ct01, ct02, cb10] = p.caminhoes

    it('caminhão em ordem: nenhum aviso', () => {
      expect(conferenciaLocal(p.base, ct01, '2026-11-30')).toEqual([])
      expect(conferenciaLocal(p.base, cb10, '2026-11-30')).toEqual([])
    })

    it('medição do mês gerada, caminhão transferido e sem contrato na data: avisa (não trava)', () => {
      const avisos = conferenciaLocal(p.base, ct02, '2026-11-30')
      expect(avisos).toHaveLength(3)
      expect(avisos[0]).toContain('medição do mês deste caminhão já foi gerada')
      expect(avisos[1]).toContain('foi transferido')
      expect(avisos[2]).toContain('não tem contrato de carreteiro vigente em 30/11/2026')
      // a medição gerada que o pacote diz é a do mês dele: em dezembro não vale
      expect(conferenciaLocal(p.base, ct02, '2026-12-01').some((a) => a.includes('medição'))).toBe(false)
    })

    it('administrador não tem trava de medição nem de transferência', () => {
      const admin = { ...p.base, permissoes: { ...p.base.permissoes, admin: true, chefeSessao: null } }
      expect(conferenciaLocal(admin, ct02, '2026-11-30')).toHaveLength(1)
    })

    it('sem a permissão da tela: a frase do servidor, a de Carreteiros ou a da MVE conforme o caminhão', () => {
      const sem = { ...p.base, permissoes: { ...p.base.permissoes, terceiro: false, proprio: false } }
      expect(conferenciaLocal(sem, ct01, '2026-11-30')[0]).toContain('tela Carreteiros')
      expect(conferenciaLocal(sem, cb10, '2026-11-30')[0]).toContain('tela MVE')
    })

    it('usuário sem acesso no SIGA: o motivo; caminhão que não está no pacote: nada a dizer', () => {
      const semAcesso = { ...p.base, semAcesso: 'Usuário de apoio sem chefe de equipe ligado no SIGA.' }
      expect(conferenciaLocal(semAcesso, null, '2026-11-30')).toEqual([
        'Usuário de apoio sem chefe de equipe ligado no SIGA.',
      ])
      expect(conferenciaLocal(p.base, undefined, '2026-11-30')).toEqual([])
    })
  })
})
