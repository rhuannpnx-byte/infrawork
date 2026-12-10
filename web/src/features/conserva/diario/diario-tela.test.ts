import { describe, expect, it } from 'vitest'
import type {
  DiarioObraStatus,
  DiarioEquipeDaObra,
  DiarioProposta,
  DiarioRetrato,
  ObraDiarioFoto
} from '@/types/diario'
import { tamanhoReduzido } from './imagens'
import {
  atividadesPorFrente,
  efetivoDoRelatorio,
  esc,
  montarHtmlRdo,
  quantidadeComUnidade,
  type RdoPdf
} from './pdf'
import {
  adicionarEquipe,
  aplicarMontagem,
  assinatura,
  gruposDaComposicao,
  resumoParaRelatorio,
  restaurarAdministracao,
  sugeridasForaDoDiario,
  temComposicao,
  textoDaProgramacao,
  tirarEquipe,
  totaisDaComposicao,
  candidatasForaDoDiario,
  choveuNoDia,
  descricaoDoDia,
  diasComSituacao,
  errosDoDiario,
  fonteDoPdf,
  formDaProposta,
  formDoDiario,
  formVazio,
  frasePorTentativa,
  hojeLocal,
  lancamentosPorDia,
  limitesDoMes,
  LIMITE_FOTOS_DIARIO,
  linhaEfetivo,
  moverFoto,
  numeroDoCampo,
  numeroNoMes,
  paraSalvar,
  resumoDoConector,
  resumoDoMes,
  rotuloContrato,
  semanasDoMes,
  situacaoDoDia,
  somarMes,
  type DiarioDoMes
} from './regras'

/** Um pedaço da proposta real de um dia de conserva (diario_montar), com os nomes trocados. */
const PROPOSTA: DiarioProposta = {
  obra: { id: 'o1', nome: 'Conserva teste', codigo: 'C-1', modalidade: 'conserva' },
  data: '2026-11-25',
  dia_semana: 3,
  diario: null,
  lancamentos: 37,
  clima: { manha: 'chuva', tarde: 'chuva', noite: null },
  chuva: { lancamentos: 3, frentes: ['LIMPEZA DE DRENAGEM'], locais: ['BR-060'] },
  chuva_mm: null,
  expediente_inicio: '07:00',
  expediente_fim: '15:00',
  expediente_origem: { tipo: 'calendario', horas: 8 },
  efetivo: [
    { funcao: 'Manual 01', quantidade: null, equipe_id: 'e1' },
    { funcao: 'Multi 01', quantidade: null, equipe_id: 'e2' }
  ],
  efetivo_origem: { tipo: 'equipes' },
  equipes: [],
  equipamentos: [
    {
      descricao: 'Trator (TP 01)',
      apelido: 'TP 01',
      equipamento_id: 'q1',
      quantidade: 1,
      horas: null,
      lancamentos: 1,
      frentes: ['ROC. MEC.']
    }
  ],
  atividades: [
    {
      frente: 'ROC. MEC.',
      frente_id: 'f1',
      servico: 'Roçada mecanizada',
      item_orcamentario_id: 'i1',
      local: 'BR-060',
      trecho_id: 't1',
      lado: 'LD',
      lado_rotulo: 'Sul',
      faixas: [{ km_inicial: 166, km_final: 170 }],
      km_texto: '166 a 170',
      quantidade: 1.6,
      unidade: 'ha',
      executor: 'TP 05',
      lancamentos: 1,
      chuva: false,
      obs: null
    },
    {
      frente: 'LIMPEZA DE DRENAGEM',
      servico: 'Limpeza de sarjeta',
      local: 'BR-060',
      lado: 'LE',
      lado_rotulo: 'Norte',
      faixas: [
        { km_inicial: 172.3, km_final: 176 },
        { km_inicial: 340.75, km_final: 344 }
      ],
      km_texto: '172,3 a 176; 340,75 a 344',
      quantidade: 300,
      unidade: 'm',
      executor: 'Manual 01',
      lancamentos: 2,
      chuva: true,
      obs: 'DESMOBILIZAÇÃO'
    }
  ],
  demandas: [],
  fotos: [
    {
      foto_id: 'ft1',
      storage_bucket: 'acompanhamento-fotos',
      storage_key: 'emp/o1/a.jpg',
      mime: 'image/jpeg',
      width: 1920,
      height: 1440,
      captured_at: '2026-11-25T12:30:00Z',
      hora: '09:30',
      lat: null,
      lng: null,
      papel: 'producao',
      producao_id: 'p1',
      demanda_item_id: null,
      servico: 'Roçada mecanizada',
      frente: 'ROC. MEC.',
      local: 'BR-060',
      km_texto: '166',
      lado_rotulo: 'Sul',
      executor: 'TP 05',
      demanda: null,
      legenda_sugerida: 'Roçada mecanizada · BR-060 km 166 · Sul',
      no_diario: false,
      legenda: null
    },
    {
      foto_id: 'ft2',
      storage_bucket: 'acompanhamento-fotos',
      storage_key: 'emp/o1/b.jpg',
      mime: 'image/jpeg',
      width: null,
      height: null,
      captured_at: '2026-11-25T18:00:00Z',
      hora: '15:00',
      lat: null,
      lng: null,
      papel: 'correcao',
      producao_id: null,
      demanda_item_id: 'di1',
      servico: 'SARJETA — LIMPAR',
      frente: null,
      local: 'BR-060',
      km_texto: '102',
      lado_rotulo: 'Sul',
      executor: null,
      demanda: 'TRO 1',
      legenda_sugerida: 'Correção TRO 1: SARJETA — LIMPAR · BR-060 km 102 · Sul',
      no_diario: false,
      legenda: null
    }
  ],
  fotos_total: 2,
  avisos: [],
  administracao: [],
  equipes_da_obra: [],
  programacao: []
}

const diarioDoMes = (
  data: string,
  situacao: 'rascunho' | 'aprovado',
  extra: Partial<DiarioDoMes> = {}
): DiarioDoMes => ({
  id: `d-${data}`,
  data,
  situacao,
  clima: { manha: null, tarde: null, noite: null },
  chuva_mm: null,
  atividades_total: 0,
  efetivo_total: 0,
  equipamentos_total: 0,
  fotos_total: 0,
  aprovado_em: null,
  aprovado_por_nome: null,
  externo_id: null,
  ...extra
})

describe('mês do diário', () => {
  it('monta as semanas de segunda a domingo, com os dias de fora vazios', () => {
    // 01/11/2026 é domingo
    const s = semanasDoMes('2026-11')
    expect(s[0]).toEqual([null, null, null, null, null, null, '2026-11-01'])
    expect(s.at(-1)).toEqual(['2026-11-30', null, null, null, null, null, null])
    expect(s.flat().filter(Boolean)).toHaveLength(30)
    expect(limitesDoMes('2028-02')).toEqual({ de: '2028-02-01', ate: '2028-02-29' })
    expect(somarMes('2026-12', 1)).toBe('2027-01')
    expect(somarMes('2026-01', -1)).toBe('2025-12')
  })

  it('pendente = dia antes de hoje com lançamento e sem diário aprovado (a régua do alerta)', () => {
    const hoje = '2026-11-26'
    const lanc = { n: 5, chuva: 0 }
    expect(situacaoDoDia('2026-11-24', null, lanc, hoje)).toMatchObject({
      situacao: 'sem_diario',
      pendente: true
    })
    expect(
      situacaoDoDia('2026-11-24', diarioDoMes('2026-11-24', 'rascunho'), lanc, hoje)
    ).toMatchObject({
      situacao: 'rascunho',
      pendente: true
    })
    expect(
      situacaoDoDia('2026-11-24', diarioDoMes('2026-11-24', 'aprovado'), lanc, hoje).pendente
    ).toBe(false)
    // hoje ainda não é pendente; dia sem lançamento também não
    expect(situacaoDoDia(hoje, null, lanc, hoje)).toMatchObject({ pendente: false, hoje: true })
    expect(situacaoDoDia('2026-11-20', null, undefined, hoje).pendente).toBe(false)
    expect(situacaoDoDia('2026-11-27', null, undefined, hoje).futuro).toBe(true)
    // aprovado e enviado ao sistema de diário
    expect(
      situacaoDoDia(
        '2026-11-24',
        diarioDoMes('2026-11-24', 'aprovado', { externo_id: 'r1' }),
        lanc,
        hoje
      ).situacao
    ).toBe('enviado')
  })

  it('chuva do dia: pelo diário (mm ou clima) ou, sem diário, pelos lançamentos', () => {
    expect(choveuNoDia(null, { n: 3, chuva: 1 })).toBe(true)
    expect(choveuNoDia(null, { n: 3, chuva: 0 })).toBe(false)
    expect(choveuNoDia(diarioDoMes('2026-11-01', 'rascunho', { chuva_mm: 12 }), undefined)).toBe(
      true
    )
    expect(
      choveuNoDia(
        diarioDoMes('2026-11-01', 'rascunho', {
          clima: { manha: 'bom', tarde: 'impraticavel', noite: null }
        }),
        undefined
      )
    ).toBe(true)
  })

  it('conta os lançamentos por dia e resume o mês', () => {
    const m = lancamentosPorDia([
      { data: '2026-11-03', chuva: true },
      { data: '2026-11-03', chuva: false },
      { data: '2026-11-04' }
    ])
    expect(m.get('2026-11-03')).toEqual({ n: 2, chuva: 1 })
    const dias = diasComSituacao(
      '2026-11',
      [diarioDoMes('2026-11-04', 'aprovado')],
      m,
      '2026-11-10'
    )
    expect(resumoDoMes(dias)).toEqual({
      aprovados: 1,
      rascunhos: 0,
      pendentes: 1,
      comLancamento: 2
    })
    expect(descricaoDoDia(dias[2]!, true)).toBe(
      '03/11/2026, terça-feira, sem diário, pendente, 2 lançamentos, com chuva'
    )
  })

  it('o número do diário no mês conta só os aprovados, em ordem de data', () => {
    const aprovados = ['2026-11-25', '2026-11-03', '2026-11-10', '2026-10-31']
    expect(numeroNoMes('2026-11-03', aprovados)).toBe(1)
    expect(numeroNoMes('2026-11-25', aprovados)).toBe(3)
    expect(numeroNoMes('2026-11-12', aprovados)).toBeNull()
  })

  it('hoje no fuso da obra', () => {
    // 02h de 26/11 em UTC ainda é 25/11 em Brasília
    expect(hojeLocal(new Date('2026-11-26T02:00:00Z'))).toBe('2026-11-25')
  })
})

describe('formulário do dia', () => {
  it('a proposta vira o formulário e volta para o diario_salvar sem perder ids, faixas e unidades', () => {
    const f = formDaProposta(PROPOSTA)
    // todas as fotos do dia já vêm no diário, na ordem da hora e com a legenda sugerida
    expect(f.fotos.map((x) => [x.foto_id, x.legenda])).toEqual([
      ['ft1', 'Roçada mecanizada · BR-060 km 166 · Sul'],
      ['ft2', 'Correção TRO 1: SARJETA — LIMPAR · BR-060 km 102 · Sul']
    ])
    expect(f.efetivo.map((l) => l.quantidade)).toEqual(['', ''])
    expect(f.atividades[0]!.quantidade).toBe('1,6')
    const p = paraSalvar(f, { data: '2026-11-25' })
    expect(p.data).toBe('2026-11-25')
    expect(p.clima).toEqual({ manha: 'chuva', tarde: 'chuva', noite: null })
    expect(p.expediente_inicio).toBe('07:00')
    expect(p.efetivo).toEqual([
      { equipe_id: 'e1', funcao: 'Manual 01', quantidade: null, vinculo: 'propria' },
      { equipe_id: 'e2', funcao: 'Multi 01', quantidade: null, vinculo: 'propria' }
    ])
    expect(p.equipamentos?.[0]).toMatchObject({
      descricao: 'Trator (TP 01)',
      apelido: 'TP 01',
      equipamento_id: 'q1',
      quantidade: 1,
      horas: null
    })
    expect(p.atividades?.[0]).toMatchObject({
      frente_id: 'f1',
      trecho_id: 't1',
      faixas: [{ km_inicial: 166, km_final: 170 }],
      quantidade: 1.6,
      unidade: 'ha',
      lado_rotulo: 'Sul'
    })
    // cada atividade com a sua unidade: nada se soma
    expect(p.atividades?.map((a) => `${a.quantidade} ${a.unidade}`)).toEqual(['1.6 ha', '300 m'])
    expect(p.ocorrencias).toBeNull()
    expect(p.fotos).toEqual([
      { foto_id: 'ft1', legenda: 'Roçada mecanizada · BR-060 km 166 · Sul', ordem: 1 },
      {
        foto_id: 'ft2',
        legenda: 'Correção TRO 1: SARJETA — LIMPAR · BR-060 km 102 · Sul',
        ordem: 2
      }
    ])
  })

  it('a proposta leva as fotos do dia até o limite do diário', () => {
    const muitas = Array.from({ length: LIMITE_FOTOS_DIARIO + 5 }, (_, i) => ({
      ...PROPOSTA.fotos[0]!,
      foto_id: `f${i}`
    }))
    const f = formDaProposta({ ...PROPOSTA, fotos: muitas })
    expect(f.fotos).toHaveLength(LIMITE_FOTOS_DIARIO)
    expect(f.fotos[0]!.foto_id).toBe('f0')
    expect(f.fotos.at(-1)!.foto_id).toBe(`f${LIMITE_FOTOS_DIARIO - 1}`)
  })

  it('a frase do envio avisa as fotos que ficaram por subir e as sem arquivo', () => {
    const base = {
      id: 'r1',
      numero: 72,
      enviado_em: '2026-12-03T19:05:52.714Z',
      ultima_tentativa: { em: '2026-12-03T19:05:52.714Z', ok: true }
    }
    expect(frasePorTentativa(base)?.tom).toBe('success')
    const pend = frasePorTentativa({ ...base, fotos_pendentes: 3 })
    expect(pend?.tom).toBe('warn')
    expect(pend?.texto).toMatch(/faltam 3 fotos: envie de novo para completar/)
    const sem = frasePorTentativa({ ...base, fotos_sem_arquivo: 1 })
    expect(sem?.tom).toBe('warn')
    expect(sem?.texto).toMatch(/Uma foto do diário estava sem o arquivo no sistema e não foi/)
  })

  it('o número do campo é o texto da máscara ("1234,5", sem milhar)', () => {
    expect(numeroDoCampo('1234,5')).toBe(1234.5)
    expect(numeroDoCampo('')).toBeNull()
    expect(numeroDoCampo('0')).toBe(0)
  })

  it('as fotos escolhidas vão na ordem da lista, com a legenda (vazia = sem legenda)', () => {
    const f = formDaProposta(PROPOSTA)
    const escolhidas = candidatasForaDoDiario(PROPOSTA.fotos, []).map((c) => ({
      foto_id: c.foto_id,
      legenda: c.legenda_sugerida ?? '',
      storage_bucket: c.storage_bucket,
      storage_key: c.storage_key,
      papel: c.papel,
      hora: c.hora,
      captured_at: c.captured_at,
      legenda_sugerida: c.legenda_sugerida,
      excluida: false
    }))
    const ordem = moverFoto(escolhidas, 'ft2', -1)
    expect(ordem.map((x) => x.foto_id)).toEqual(['ft2', 'ft1'])
    expect(moverFoto(ordem, 'ft2', -1).map((x) => x.foto_id)).toEqual(['ft2', 'ft1'])
    ordem[1]!.legenda = '  '
    const p = paraSalvar({ ...f, fotos: ordem }, { id: 'd1' })
    expect(p.id).toBe('d1')
    expect(p.data).toBeUndefined()
    expect(p.fotos).toEqual([
      {
        foto_id: 'ft2',
        legenda: 'Correção TRO 1: SARJETA — LIMPAR · BR-060 km 102 · Sul',
        ordem: 1
      },
      { foto_id: 'ft1', legenda: null, ordem: 2 }
    ])
    expect(candidatasForaDoDiario(PROPOSTA.fotos, ordem.slice(0, 1)).map((c) => c.foto_id)).toEqual(
      ['ft1']
    )
  })

  it('o diário gravado vira o formulário com as fotos na ordem gravada', () => {
    const gravadas = [
      {
        foto_id: 'ft1',
        ordem: 2,
        legenda: 'Segunda',
        storage_key: 'emp/o1/a.jpg',
        papel: 'producao',
        excluida: false
      },
      {
        foto_id: 'ft2',
        ordem: 1,
        legenda: null,
        storage_key: 'emp/o1/b.jpg',
        papel: 'correcao',
        excluida: true
      }
    ] as unknown as ObraDiarioFoto[]
    const f = formDoDiario(
      {
        clima: { manha: 'bom', tarde: null, noite: null },
        chuva_mm: 12.5,
        expediente_inicio: '07:00:00',
        expediente_fim: '16:00:00',
        efetivo: [{ funcao: 'Ajudante', quantidade: 4 }],
        equipamentos: [],
        atividades: [],
        ocorrencias: 'Chuva forte',
        comentarios: null
      },
      gravadas,
      PROPOSTA.fotos
    )
    expect(f.chuva_mm).toBe('12,5')
    expect(f.expediente_fim).toBe('16:00')
    expect(f.efetivo[0]!.quantidade).toBe('4')
    expect(f.fotos.map((x) => [x.foto_id, x.legenda, x.hora, x.excluida])).toEqual([
      ['ft2', '', '15:00', true],
      ['ft1', 'Segunda', '09:30', false]
    ])
    // sem mudança, a assinatura é a mesma (nada por salvar)
    expect(assinatura(f)).toBe(assinatura({ ...f }))
    expect(assinatura({ ...f, ocorrencias: 'Outra' })).not.toBe(assinatura(f))
  })

  it('montar de novo troca clima, equipamentos e atividades e mantém o resto', () => {
    const atual = {
      ...formVazio(),
      ocorrencias: 'Paralisação',
      efetivo: [linhaEfetivo({ funcao: 'Encarregado', quantidade: 1 })]
    }
    const novo = aplicarMontagem(atual, PROPOSTA)
    expect(novo.ocorrencias).toBe('Paralisação')
    expect(novo.efetivo.map((l) => l.funcao)).toEqual(['Encarregado'])
    expect(novo.atividades).toHaveLength(2)
    expect(novo.clima.manha).toBe('chuva')
    // o expediente vazio é preenchido pela proposta
    expect(novo.expediente_inicio).toBe('07:00')
  })

  it('confere os campos como o banco: função, pessoas, equipamento, atividade, chuva e expediente', () => {
    const f = formDaProposta(PROPOSTA)
    expect(errosDoDiario(f)).toEqual({})
    // para aprovar, o número de pessoas de cada função
    const aprovar = errosDoDiario(f, { aprovar: true })
    expect(Object.keys(aprovar)).toEqual([
      `efetivo.${f.efetivo[0]!.chave}.quantidade`,
      `efetivo.${f.efetivo[1]!.chave}.quantidade`
    ])
    const ruim = {
      ...f,
      chuva_mm: '1200',
      expediente_inicio: '',
      expediente_fim: '15:00',
      efetivo: [{ ...f.efetivo[0]!, funcao: ' ' }],
      equipamentos: [{ ...formDaProposta(PROPOSTA).equipamentos[0]!, descricao: '', apelido: '' }],
      atividades: [{ ...f.atividades[0]!, servico: '', frente: '', obs: '' }]
    }
    const e = errosDoDiario(ruim)
    expect(e.chuva_mm).toMatch(/1\.000 mm/)
    expect(e.expediente_inicio).toMatch(/início/)
    expect(e[`efetivo.${ruim.efetivo[0]!.chave}.funcao`]).toBe('Informe a função.')
    expect(e[`equipamentos.${ruim.equipamentos[0]!.chave}.descricao`]).toBe(
      'Informe o equipamento.'
    )
    expect(e[`atividades.${ruim.atividades[0]!.chave}.servico`]).toMatch(
      /serviço, a frente ou a observação/
    )
  })
})

describe('conector do sistema de diário', () => {
  it('a última tentativa em uma frase: gravado (com o número de lá) ou recusado (e o que ficou lá)', () => {
    const ok = frasePorTentativa({ id: 'r9', numero: 37, enviado_em: '2026-11-26T13:00:00Z' })
    expect(ok?.tom).toBe('success')
    expect(ok?.texto).toMatch(/relatório nº 37/)
    const recusado = frasePorTentativa({
      ultima_tentativa: {
        em: '2026-11-26T13:00:00Z',
        ok: false,
        codigo: 'LOGIN_RECUSADO',
        erro: 'Senha errada'
      }
    })
    expect(recusado?.tom).toBe('danger')
    expect(recusado?.texto).toMatch(/Senha errada/)
    expect(recusado?.texto).not.toMatch(/envie de novo/)
    const pelaMetade = frasePorTentativa({
      id: 'r9',
      numero: 37,
      ultima_tentativa: { em: '2026-11-26T13:00:00Z', ok: false, codigo: 'FOTO', erro: 'Foto' }
    })
    expect(pelaMetade?.tom).toBe('danger')
    expect(pelaMetade?.texto).toMatch(/relatório nº 37 lá ficou com o que foi gravado/)
    expect(frasePorTentativa(null)).toBeNull()
  })

  it('resume a situação do conector para o botão', () => {
    const base = {
      ok: true,
      habilitada: true,
      servidor: 'x',
      conexao: null,
      execucoes: []
    } as const
    expect(
      resumoDoConector({ ...base, conectada: false, vinculo: null } as DiarioObraStatus).texto
    ).toBe('não conectado')
    expect(
      resumoDoConector({
        ...base,
        conectada: true,
        vinculo: {
          externo_empresa_id: 'e',
          externo_empresa_nome: null,
          externo_obra_id: 'a',
          externo_obra_nome: null,
          ativo: true,
          updated_at: ''
        }
      } as DiarioObraStatus)
    ).toEqual({ texto: 'ligado', tom: 'success' })
  })
})

describe('PDF do diário', () => {
  const cab = {
    empresa: 'Construtora <Teste>',
    obra: { codigo: 'C-1', nome: 'Conserva teste' },
    contratos: ['10 — Rodovia A', '11 — Rodovia B'],
    geradoEm: '2026-11-26T13:00:00Z'
  }
  const rdo = (extra: Partial<RdoPdf> = {}): RdoPdf => {
    const p = paraSalvar(formDaProposta(PROPOSTA), { data: '2026-11-25' })
    return {
      data: '2026-11-25',
      numero: 12,
      situacao: 'aprovado',
      aprovado_em: '2026-11-26T12:00:00Z',
      aprovado_por_nome: 'Eng. Fulano',
      clima: p.clima as RdoPdf['clima'],
      chuva_mm: 12.5,
      expediente_inicio: '07:00:00',
      expediente_fim: '15:00:00',
      efetivo: [
        { funcao: 'Operador', quantidade: 4 },
        { funcao: 'Ajudante', quantidade: 6 }
      ],
      equipamentos: p.equipamentos!,
      atividades: p.atividades!,
      ocorrencias: 'Chuva <forte> às 13h',
      comentarios: null,
      demandas: [
        {
          demanda_item_id: 'di1',
          demanda_id: 'dm1',
          tipo: 'TRO',
          numero: '1',
          item: 2,
          grupo: null,
          elemento: 'SARJETA',
          acao: 'LIMPAR',
          detalhe: null,
          local: 'BR-060',
          km_texto: '102',
          lado: 'LD',
          lado_rotulo: 'Sul',
          atendido_em: '2026-11-25T18:00:00Z',
          atendido_por_nome: null,
          obs: 'Sarjeta limpa',
          fotos_correcao: 1,
          lancamentos: 1
        }
      ],
      fotos: [
        { src: 'data:image/jpeg;base64,AAAA', legenda: 'Roçada', hora: '09:30' },
        { src: null, legenda: null, hora: null }
      ],
      ...extra
    }
  }

  it('monta o RDO com cabeçalho, clima, efetivo, atividades por frente, demandas, fotos e assinaturas', () => {
    const html = montarHtmlRdo([rdo()], cab)
    expect(html).toMatch(/@page \{ size: A4 portrait/)
    expect(html).toContain('Construtora &lt;Teste&gt;')
    expect(html).toContain('RDO nº 12')
    expect(html).toContain('25/11/2026')
    expect(html).toContain('quarta-feira')
    expect(html).toContain('Contratos</th><td>10 — Rodovia A; 11 — Rodovia B')
    expect(html).toContain('12,5 mm')
    expect(html).toContain('07:00 às 15:00')
    expect(html).toMatch(/Total<\/td><td class="num">10</)
    // as frentes como grupos e cada quantidade com a sua unidade (sem total que junte ha e m)
    expect(html.indexOf('ROC. MEC.')).toBeLessThan(html.indexOf('LIMPEZA DE DRENAGEM'))
    expect(html).toContain('1,6 ha')
    expect(html).toContain('300 m')
    expect(html).not.toMatch(/301,6|1,6 ha.*Total/s)
    expect(html).toContain('172,3 a 176; 340,75 a 344')
    expect(html).toContain('TRO 1 · item 2')
    expect(html).toContain('Chuva &lt;forte&gt; às 13h')
    expect(html).toContain('grid-template-columns: 1fr 1fr')
    expect(html).toContain('1. Roçada · 09:30')
    expect(html).toContain('Foto indisponível')
    expect(html).toContain('Responsável da executora')
    expect(html).toContain('Fiscalização')
    expect(html).toContain('Aprovado por Eng. Fulano')
    expect(html).not.toContain('marca-rascunho" aria-hidden')
  })

  it('o rascunho sai com a marca, sem número; sem acesso às demandas a seção não sai', () => {
    const html = montarHtmlRdo([rdo({ situacao: 'rascunho', numero: null, demandas: null })], {
      ...cab,
      contratos: []
    })
    expect(html).toContain('<div class="marca-rascunho" aria-hidden="true">RASCUNHO</div>')
    expect(html).toContain('Rascunho: ainda não aprovado')
    expect(html).not.toContain('Demandas atendidas')
    expect(html).not.toContain('Contrato')
    expect(html).toMatch(/<div class="numero">RDO<\/div>/)
  })

  it('o período sai com sumário e um diário por página', () => {
    const html = montarHtmlRdo([rdo(), rdo({ data: '2026-11-26', numero: 13, fotos: [] })], cab, {
      periodo: { de: '2026-11-01', ate: '2026-11-30' }
    })
    expect(html).toContain('id="sumario"')
    expect(html).toContain('<a href="#rdo-2026-11-25">RDO nº 12</a>')
    expect(html).toContain('<a href="#rdo-2026-11-26">RDO nº 13</a>')
    expect(html.match(/class="rdo quebra"/g)).toHaveLength(2)
    expect(html).toContain('2 diários aprovados')
    expect(html).toContain('<title>Diário de obra C-1 01-11-2026 a 30-11-2026</title>')
  })

  it('o aprovado usa o retrato da aprovação (para todos os papéis); o rascunho, o que a tela leu', () => {
    const retrato: DiarioRetrato = {
      versao: 1,
      obra: { id: 'o1', codigo: 'C-1', nome: 'Conserva teste', empresa: 'Construtora A' },
      contratos: [{ id: 'c1', numero: '10', nome: 'Rodovia A', cliente: 'DNIT' }],
      contratos_origem: 'frentes',
      demandas: [{ ...rdo().demandas![0]!, hora: '15:00' }],
      aprovado_em: '2026-11-26T12:00:00Z',
      aprovado_por: 'u1',
      aprovado_por_nome: 'Eng. Fulano'
    }
    // o cliente não lê contratos nem demandas: a tela não tem nada disso
    const aoVivo = {
      empresa: null,
      obra: { codigo: 'C-1', nome: 'Conserva teste (renomeada)' },
      contratos: [],
      demandas: null,
      aprovado_em: '2026-11-26T12:00:00Z',
      aprovado_por_nome: null
    }
    const f = fonteDoPdf({ situacao: 'aprovado', retrato }, aoVivo)
    expect(f).toMatchObject({
      empresa: 'Construtora A',
      obra: { codigo: 'C-1', nome: 'Conserva teste' },
      contratos: ['10 — Rodovia A (DNIT)'],
      aprovado_por_nome: 'Eng. Fulano'
    })
    expect(f.demandas).toHaveLength(1)
    // o rascunho (mesmo com o retrato da aprovação anterior) e o aprovado sem retrato usam o que a tela leu
    expect(fonteDoPdf({ situacao: 'rascunho', retrato }, aoVivo)).toBe(aoVivo)
    expect(fonteDoPdf({ situacao: 'aprovado', retrato: null }, aoVivo)).toBe(aoVivo)
    expect(rotuloContrato({ numero: '11', nome: null, cliente: null })).toBe('11')

    // os contratos do diário valem na página dele; o sumário usa os do cabeçalho
    const html = montarHtmlRdo(
      [
        rdo({
          contratos: f.contratos,
          demandas: f.demandas,
          aprovado_por_nome: f.aprovado_por_nome
        })
      ],
      { ...cab, contratos: [] }
    )
    expect(html).toContain('Contrato</th><td>10 — Rodovia A (DNIT)')
    expect(html).toContain('TRO 1 · item 2')
    expect(html).toContain('<td class="nowrap">15:00</td>')
    expect(html).toContain('Aprovado por Eng. Fulano')
  })

  it('escapa o texto e agrupa as atividades pela frente, na ordem', () => {
    expect(esc('<script>"x"&\'')).toBe('&lt;script&gt;&quot;x&quot;&amp;&#39;')
    expect(quantidadeComUnidade(1234.5, 'm²')).toBe('1.234,5 m²')
    expect(quantidadeComUnidade(null, 'm')).toBe('—')
    expect(
      atividadesPorFrente([
        { frente: 'B', servico: '1' },
        { frente: null, servico: '2' },
        { frente: 'B', servico: '3' }
      ]).map((g) => [g.frente, g.linhas.length])
    ).toEqual([
      ['B', 2],
      ['Sem frente', 1]
    ])
  })

  it('reduz a foto para impressão mantendo a proporção', () => {
    expect(tamanhoReduzido(4000, 3000, 1100)).toEqual({ largura: 1100, altura: 825 })
    expect(tamanhoReduzido(800, 600, 1100)).toEqual({ largura: 800, altura: 600 })
    expect(tamanhoReduzido(1080, 1920, 1000)).toEqual({ largura: 563, altura: 1000 })
  })
})

describe('composição do diário (administração e equipes)', () => {
  const adm = [
    {
      categoria: 'mao_de_obra' as const,
      descricao: 'Engenheiro',
      quantidade: 1,
      vinculo: 'propria' as const
    },
    {
      categoria: 'mao_de_obra' as const,
      descricao: 'Motorista de prancha',
      quantidade: 1,
      vinculo: 'terceiros' as const
    },
    {
      categoria: 'equipamento' as const,
      descricao: 'Caminhão comboio',
      quantidade: 1,
      vinculo: null
    }
  ]
  const equipe = (id: string, nome: string, sugerida: boolean): DiarioEquipeDaObra => ({
    equipe_id: id,
    nome,
    tipo: 'ROÇADA MANUAL',
    frente_id: 'f1',
    encarregado_id: 'enc1',
    encarregado: 'Encarregado A',
    contrato_id: null,
    lancamentos: sugerida ? 2 : 0,
    demandas: 0,
    programacao: 0,
    sugerida,
    recursos: [
      {
        categoria: 'mao_de_obra' as const,
        descricao: 'Roçador',
        quantidade: 6,
        vinculo: 'propria' as const
      },
      {
        categoria: 'equipamento' as const,
        descricao: 'Roçadeira costal',
        quantidade: 6,
        vinculo: 'propria' as const
      }
    ]
  })
  const PROP_COMP: DiarioProposta = {
    ...PROPOSTA,
    efetivo: [
      { funcao: 'Engenheiro', quantidade: 1, vinculo: 'propria', grupo: 'administracao' },
      {
        funcao: 'Roçador',
        quantidade: 6,
        vinculo: 'propria',
        grupo: 'equipe',
        equipe_id: 'e1',
        equipe_nome: 'Roçada manual 01'
      }
    ],
    efetivo_origem: { tipo: 'composicao', equipes: 1 },
    equipamentos: [
      {
        descricao: 'Roçadeira costal',
        quantidade: 6,
        grupo: 'equipe',
        equipe_id: 'e1',
        equipe_nome: 'Roçada manual 01'
      }
    ],
    administracao: adm,
    equipes_da_obra: [
      equipe('e1', 'Roçada manual 01', true),
      equipe('e2', 'Roçada manual 02', true)
    ]
  }

  it('a proposta da composição vira blocos: a administração primeiro, depois as equipes', () => {
    const f = formDaProposta(PROP_COMP)
    expect(temComposicao(f)).toBe(true)
    const g = gruposDaComposicao(f)
    expect(g.map((x) => [x.tipo, x.titulo, x.efetivo.length, x.equipamentos.length])).toEqual([
      ['administracao', 'Administração da obra', 1, 0],
      ['equipe', 'Roçada manual 01', 1, 1]
    ])
    // sem composição, a administração aparece vazia para quem quer preencher
    expect(temComposicao(formDaProposta(PROPOSTA))).toBe(false)
  })

  it('pôr uma equipe traz os recursos do tipo; pôr de novo não duplica; tirar leva só ela', () => {
    const f = formDaProposta(PROP_COMP)
    expect(sugeridasForaDoDiario(f, PROP_COMP.equipes_da_obra).map((e) => e.equipe_id)).toEqual([
      'e2'
    ])
    const com = adicionarEquipe(f, PROP_COMP.equipes_da_obra[1]!)
    expect(com.efetivo).toHaveLength(3)
    expect(com.equipamentos).toHaveLength(2)
    expect(adicionarEquipe(com, PROP_COMP.equipes_da_obra[1]!)).toBe(com)
    expect(sugeridasForaDoDiario(com, PROP_COMP.equipes_da_obra)).toEqual([])
    const sem = tirarEquipe(com, 'e1')
    expect(gruposDaComposicao(sem).map((x) => x.titulo)).toEqual([
      'Administração da obra',
      'Roçada manual 02'
    ])
  })

  it('a estrutura padrão da administração troca só as linhas dela', () => {
    const f = restaurarAdministracao(formDaProposta(PROP_COMP), adm)
    const g = gruposDaComposicao(f)
    expect(g[0]!.efetivo.map((l) => [l.funcao, l.vinculo])).toEqual([
      ['Engenheiro', 'propria'],
      ['Motorista de prancha', 'terceiros']
    ])
    expect(g[0]!.equipamentos.map((l) => l.descricao)).toEqual(['Caminhão comboio'])
    expect(g[1]!.titulo).toBe('Roçada manual 01')
  })

  it('totais por vínculo e o relatório soma a mesma função das equipes (zero fica)', () => {
    let f = restaurarAdministracao(formDaProposta(PROP_COMP), adm)
    f = adicionarEquipe(f, PROP_COMP.equipes_da_obra[1]!)
    // desfalque no dia: a equipe 02 veio com 4 roçadores e sem roçadeira
    f = {
      ...f,
      efetivo: f.efetivo.map((l) => (l.extra.equipe_id === 'e2' ? { ...l, quantidade: '4' } : l)),
      equipamentos: f.equipamentos.map((l) =>
        l.extra.equipe_id === 'e2' ? { ...l, quantidade: '0' } : l
      )
    }
    expect(totaisDaComposicao(f)).toEqual({
      pessoas: 12,
      proprias: 11,
      terceiros: 1,
      equipamentos: 7,
      aInformar: 0
    })
    expect(resumoParaRelatorio(f)).toEqual({
      efetivo: [
        { funcao: 'Engenheiro', vinculo: 'propria', quantidade: 1 },
        { funcao: 'Motorista de prancha', vinculo: 'terceiros', quantidade: 1 },
        { funcao: 'Roçador', vinculo: 'propria', quantidade: 10 }
      ],
      equipamentos: [
        { descricao: 'Caminhão comboio', quantidade: 1 },
        { descricao: 'Roçadeira costal', quantidade: 6 }
      ]
    })
    // o grupo e a equipe vão junto para o diario_salvar
    const salvo = paraSalvar(f, { data: '2026-11-25' })
    expect(salvo.efetivo?.find((e) => e.funcao === 'Roçador')).toMatchObject({
      grupo: 'equipe',
      equipe_id: 'e1',
      vinculo: 'propria'
    })
  })

  it('montar de novo na composição mantém efetivo e equipamentos e troca as atividades', () => {
    const f = adicionarEquipe(formDaProposta(PROP_COMP), PROP_COMP.equipes_da_obra[1]!)
    const m = aplicarMontagem(f, { ...PROP_COMP, atividades: [] })
    expect(m.efetivo).toBe(f.efetivo)
    expect(m.equipamentos).toBe(f.equipamentos)
    expect(m.atividades).toEqual([])
  })

  it('o item da programação em uma linha', () => {
    expect(
      textoDaProgramacao({
        executor: 'Roçada mecanizada 01',
        frente: 'ROÇADA MECANIZADA',
        local: 'BR-060',
        km_inicial: 200,
        km_final: 205,
        lados: 'Sul / Norte'
      })
    ).toContain('Roçada mecanizada 01')
  })
})

describe('efetivo no PDF', () => {
  it('junta a mesma função e vínculo das equipes; zero fica, sem número vira traço', () => {
    expect(
      efetivoDoRelatorio([
        { funcao: 'Roçador', quantidade: 6, vinculo: 'propria' },
        { funcao: 'roçador ', quantidade: 4 },
        { funcao: 'Roçador', quantidade: 2, vinculo: 'terceiros' },
        { funcao: 'Sinaleiro', quantidade: 0 },
        { funcao: 'Ajudante', quantidade: null },
        { funcao: '  ', quantidade: 3 }
      ])
    ).toEqual([
      { funcao: 'Roçador', vinculo: 'propria', quantidade: 10 },
      { funcao: 'Roçador', vinculo: 'terceiros', quantidade: 2 },
      { funcao: 'Sinaleiro', vinculo: 'propria', quantidade: 0 },
      { funcao: 'Ajudante', vinculo: 'propria', quantidade: null }
    ])
  })
})
