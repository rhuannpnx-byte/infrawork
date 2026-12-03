/**
 * O relatório do sistema de diário de obra montado do diário do InfraWork (`_shared/diario-app.ts`, usado pela Edge
 * Function diario-obra na prévia e no envio).
 */
import { describe, expect, it } from 'vitest'
import {
  chave,
  climaDoApp,
  corpoDaAtividade,
  corpoDaCriacao,
  dataDoApp,
  dataIso,
  descricaoDaAtividade,
  descricaoDaHora,
  foraDoModelo,
  hora,
  itensDoCadastro,
  montarRelatorioDoApp,
  paragrafos,
  prepararParaSalvar,
  relatorioAtualizado,
  resumoDoRelatorio,
  secoesDoModelo,
  type DiarioDoDia
} from '../../../../supabase/functions/_shared/diario-app'

const DIA: DiarioDoDia = {
  id: 'd1',
  data: '2026-11-25',
  clima: { manha: 'bom', tarde: 'chuva', noite: null },
  chuva_mm: 12.5,
  expediente_inicio: '07:00:00',
  expediente_fim: '16:48:00',
  efetivo: [
    { funcao: 'Operador de trator', quantidade: 2 },
    { funcao: 'Ajudante', quantidade: 0 },
    { funcao: 'operador de TRATOR ', quantidade: 1 },
    { funcao: 'Encarregado', quantidade: '1' }
  ],
  equipamentos: [
    { descricao: 'Trator com roçadeira', quantidade: 1, horas: 8 },
    { descricao: 'Trator com roçadeira', quantidade: 1, horas: 7.5 },
    { apelido: 'MF 4292 (TP 03)', quantidade: null, horas: null }
  ],
  atividades: [
    {
      servico: 'Roçada mecanizada',
      frente: 'Roçada 01',
      local: 'BR-060',
      km_texto: '190,4 a 190,9',
      lado_rotulo: 'Sul',
      quantidade: 0.4812,
      unidade: 'ha',
      executor: 'Equipe 01',
      chuva: true
    },
    { frente: 'Limpeza', quantidade: 0, unidade: 'm' }
  ],
  ocorrencias: 'Chuva forte à tarde.\n\nParada de 1 h.',
  comentarios: null,
  demandas: [
    {
      tipo: 'TRO',
      numero: '22712026',
      item: 1,
      elemento: 'Sarjeta',
      acao: 'limpeza',
      local: 'BR-060',
      km_texto: '191',
      lado_rotulo: 'Norte',
      hora: '10:15',
      atendido_por_nome: 'Fulano'
    }
  ]
}

describe('formatos', () => {
  it('datas e horas no formato de lá', () => {
    expect(dataDoApp('2026-11-25')).toBe('25/11/2026')
    expect(dataIso('25/11/2026')).toBe('2026-11-25')
    expect(dataIso('2026-11-25T10:00:00Z')).toBe('2026-11-25')
    expect(dataIso(5)).toBeNull()
    expect(hora('7:05:00')).toBe('07:05')
    expect(hora('25:00')).toBeNull()
    expect(descricaoDaHora('08:00')).toBe('8h')
    expect(descricaoDaHora('00:30')).toBe('30min')
    expect(descricaoDaHora('09:48')).toBe('9h e 48min')
  })

  it('a chave compara sem acento, caixa nem espaço sobrando', () => {
    expect(chave('  Roçada   Mecanizada ')).toBe(chave('rocada mecanizada'))
  })

  it('parágrafos viram itens', () => {
    expect(paragrafos('a\n\n  b  \n\n\n')).toEqual(['a', 'b'])
    expect(paragrafos(null)).toEqual([])
  })

  it('o clima de cada período no par de lá; sem condição, desligado', () => {
    expect(climaDoApp('bom')).toEqual({ clima: 'Claro', condicao: 'Praticável', ativo: true })
    expect(climaDoApp('impraticavel')).toEqual({
      clima: 'Chuvoso',
      condicao: 'Impraticável',
      ativo: true
    })
    expect(climaDoApp(null).ativo).toBe(false)
  })

  it('a descrição da atividade junta serviço, local, km e lado', () => {
    expect(descricaoDaAtividade(DIA.atividades[0]!)).toBe(
      'Roçada mecanizada — BR-060 km 190,4 a 190,9 (Sul)'
    )
    expect(descricaoDaAtividade({})).toBe('Atividade')
  })
})

describe('montarRelatorioDoApp', () => {
  const cadastros = {
    maoDeObra: [{ _id: 'mdo-1', descricao: 'Operador de Trator' }],
    equipamentos: [{ _id: 'eqp-1', descricao: 'trator com roçadeira' }]
  }
  const fotos = [
    { foto_id: 'f2', legenda: ' Depois ', ordem: 2 },
    { foto_id: 'f1', legenda: null, ordem: 1 }
  ]
  const r = montarRelatorioDoApp(DIA, fotos, cadastros)

  it('horário com as horas trabalhadas', () => {
    expect(r.data).toBe('25/11/2026')
    expect(r.horarioDeTrabalho).toEqual({
      expedienteInicio: '07:00',
      expedienteFim: '16:48',
      intervaloInicio: null,
      intervaloFim: null,
      horasTrabalhadas: '09:48'
    })
    expect(r.clima.indicePluviometrico).toBe(12.5)
    expect(r.clima.tarde.clima).toBe('Chuvoso')
    expect(r.clima.noite.ativo).toBe(false)
  })

  it('mão de obra: sem quantidade fica fora, mesma função se soma e liga ao cadastro de lá', () => {
    expect(r.maoDeObra).toEqual([
      {
        descricao: 'Operador de trator',
        quantidade: 3,
        horas: null,
        cadastro: { _id: 'mdo-1', descricao: 'Operador de Trator' }
      },
      { descricao: 'Encarregado', quantidade: 1, horas: null, cadastro: null }
    ])
  })

  it('equipamentos: mesma descrição soma quantidade e horas; sem descrição, o apelido', () => {
    expect(r.equipamentos).toEqual([
      {
        descricao: 'Trator com roçadeira',
        quantidade: 2,
        horas: 15.5,
        cadastro: { _id: 'eqp-1', descricao: 'trator com roçadeira' }
      },
      { descricao: 'MF 4292 (TP 03)', quantidade: 1, horas: null, cadastro: null }
    ])
  })

  it('atividades do dia em andamento e as demandas atendidas como concluídas', () => {
    expect(r.atividades).toHaveLength(3)
    expect(r.atividades[0]).toEqual({
      descricao: 'Roçada mecanizada — BR-060 km 190,4 a 190,9 (Sul)',
      observacao: 'Executado por Equipe 01. Frente Roçada 01. Com chuva.',
      realizado: 0.48,
      unidade: 'ha',
      status: 2
    })
    // sem quantidade, sem produção
    expect(r.atividades[1]).toMatchObject({ descricao: 'Limpeza', realizado: null, unidade: null })
    expect(r.atividades[2]).toEqual({
      descricao: 'Atendimento TRO 22712026 item 1 — Sarjeta: limpeza — BR-060 km 191 (Norte)',
      observacao: 'Atendido às 10:15 por Fulano.',
      realizado: null,
      unidade: null,
      status: 3
    })
  })

  it('ocorrências por parágrafo e fotos na ordem do diário', () => {
    expect(r.ocorrencias).toEqual(['Chuva forte à tarde.', 'Parada de 1 h.'])
    expect(r.comentarios).toEqual([])
    expect(r.fotos).toEqual([
      { foto_id: 'f1', descricao: null },
      { foto_id: 'f2', descricao: 'Depois' }
    ])
  })
})

describe('corpos das chamadas', () => {
  const r = montarRelatorioDoApp(DIA, [], { maoDeObra: [], equipamentos: [] })

  it('a criação não copia nada do relatório anterior de lá', () => {
    const c = corpoDaCriacao(r, 'mod-1')
    expect(c).toMatchObject({
      modeloDeRelatorioId: 'mod-1',
      data: '25/11/2026',
      copiarInformacoes: false
    })
    expect(Object.values(c.copiar as Record<string, boolean>).every((v) => v === false)).toBe(true)
  })

  it('a atividade leva a produção quando tem quantidade e unidade', () => {
    const a = corpoDaAtividade(r.atividades[0]!, 'uuid-1')
    expect(a).toMatchObject({
      tarefaId: 'uuid-1',
      maisOpcoes: true,
      controleDeProducao: { ativo: true, unidade: 'ha', realizado: 0.48 },
      status: { id: 2, descricao: 'Em Andamento' }
    })
    const d = corpoDaAtividade(r.atividades[2]!, 'uuid-2')
    expect(d).toMatchObject({ maisOpcoes: false, status: { id: 3, descricao: 'Concluída' } })
    expect((d.controleDeProducao as Record<string, unknown>).ativo).toBe(false)
  })

  it('o relatório atualizado troca horário, clima, mão de obra e equipamentos e mantém o resto de lá', () => {
    const existente = {
      _id: 'rel-1',
      numero: 7,
      clima: { manha: { clima: 'Nublado' }, extra: 1 },
      maoDeObra: { personalizada: [{ x: 1 }], padrao: [{ _id: 'velho' }] },
      equipamentos: [{ _id: 'velho' }],
      assinaturas: ['a']
    }
    const novo = relatorioAtualizado(
      existente,
      montarRelatorioDoApp(DIA, [], { maoDeObra: [], equipamentos: [] }),
      {
        maoDeObra: new Map([
          [chave('Operador de trator'), { _id: 'mdo-1', descricao: 'Operador de trator' }]
        ]),
        equipamentos: new Map([
          [chave('Trator com roçadeira'), { _id: 'eqp-1', descricao: 'Trator com roçadeira' }]
        ])
      }
    )
    expect(novo.assinaturas).toEqual(['a'])
    expect((novo.clima as Record<string, unknown>).extra).toBe(1)
    expect((novo.clima as Record<string, { clima: string }>).manha.clima).toBe('Claro')
    const mao = novo.maoDeObra as Record<string, unknown>
    expect(mao.personalizada).toEqual([{ x: 1 }])
    expect(mao.opcaoSelecionada).toBe('padrao')
    // a linha sem item no cadastro (Encarregado) não entra: o envio cria o item antes
    expect(mao.padrao).toEqual([
      {
        _id: 'mdo-1',
        descricao: 'Operador de trator',
        quantidade: 3,
        ativo: true,
        categoria: { _id: null, descricao: null }
      }
    ])
    expect(novo.equipamentos).toEqual([
      {
        _id: 'eqp-1',
        descricao: 'Trator com roçadeira',
        quantidade: 2,
        ativo: true,
        horario: {
          inicio: null,
          fim: null,
          total: '15:30',
          segundos: 55800,
          descricao: '15h e 30min'
        }
      }
    ])
  })

  it('preparar para salvar faz o que o app de lá faz antes do PUT', () => {
    const e = prepararParaSalvar({
      modeloDeRelatorio: { descricao: '  ' },
      maoDeObra: { padrao: [{ quantidade: '3' }] },
      equipamentos: [{ quantidade: 2.7 }],
      prazo: { aVencer: null },
      atividades: [{ tarefaId: 't1' }, { descricao: '' }, { descricao: 'x' }]
    })
    expect(e.modeloDeRelatorio).toEqual({ descricao: 'Relatório Diário de Obra (RDO)' })
    expect(e.maoDeObra).toEqual({ opcaoSelecionada: 'padrao', padrao: [{ quantidade: 3 }] })
    expect(e.equipamentos).toEqual([{ quantidade: 2 }])
    expect(e.prazo).toEqual({ aVencer: 0, contratual: 0, decorrido: 0 })
    expect(e.atividades).toEqual([{ tarefaId: 't1' }, { descricao: 'x' }])
  })
})

describe('leitura das respostas de lá', () => {
  it('itens do cadastro em lista direta, em um campo ou em data', () => {
    const lista = [{ _id: 'a', descricao: 'A' }, { id: 'b', nome: 'B' }, { _id: 'c' }, null]
    expect(itensDoCadastro(lista).map((i) => i._id)).toEqual(['a', 'b'])
    expect(itensDoCadastro({ padrao: lista }, 'padrao')).toHaveLength(2)
    expect(itensDoCadastro({ data: lista })).toHaveLength(2)
    expect(itensDoCadastro('x')).toEqual([])
  })

  it('o resumo do relatório', () => {
    expect(
      resumoDoRelatorio({
        _id: 'r1',
        numero: 12,
        data: '25/11/2026',
        status: { descricao: 'Aprovado' }
      })
    ).toEqual({ id: 'r1', numero: 12, data: '2026-11-25', situacao: 'Aprovado' })
  })

  it('as seções fora do modelo de lá', () => {
    const r = montarRelatorioDoApp(DIA, [{ foto_id: 'f1', legenda: null }], {
      maoDeObra: [],
      equipamentos: []
    })
    expect(secoesDoModelo(null)).toBeNull()
    expect(foraDoModelo(r, null)).toEqual([])
    const s = secoesDoModelo({
      itens: { equipamento: false, galeriaDeFoto: false, comentario: false }
    })
    // comentário desligado, mas o diário não tem comentário: não avisa
    expect(foraDoModelo(r, s)).toEqual(['Equipamentos', 'Galeria de fotos'])
  })
})
