import { describe, expect, it } from 'vitest'
import type { ObraModalidade } from '@/types/conserva'
import { moduloVisivel, visibleFor } from '@/types/module'
import { MODULES } from './modules'

// O menu que o administrador vê numa obra: módulos visíveis e, em cada um, as seções com os itens que sobram.
function menu(
  modalidade: ObraModalidade,
  extras: Record<string, boolean> = {}
): Record<string, Record<string, string[]>> {
  const capacidades = { conserva: true, integracao_siga: true, ...extras }
  const saida: Record<string, Record<string, string[]>> = {}
  for (const mod of MODULES) {
    if (!moduloVisivel(mod, 'adm', null, modalidade)) continue
    const secoes: Record<string, string[]> = {}
    for (const s of mod.sections) {
      const itens = visibleFor(s.items, 'adm', capacidades, modalidade, null)
      if (itens.length) secoes[s.title] = itens.map((i) => i.label)
    }
    saida[mod.key] = secoes
  }
  return saida
}

describe('menu por modalidade da obra', () => {
  it('a obra de conserva mostra só o que a conserva usa', () => {
    const m = menu('conserva')
    expect(Object.keys(m)).not.toContain('orcamento')
    expect(m.planejamento).toEqual({
      CONFIGURAÇÃO: ['Calendário', 'Locais e serviços', 'Parametrização'],
      ROTINAS: ['Demandas', 'Programação', 'Fila das equipes']
    })
    // de cima para baixo, na ordem em que a obra se monta: a configuração antes das rotinas
    expect(Object.keys(m.planejamento)).toEqual(['CONFIGURAÇÃO', 'ROTINAS'])
    expect(m.acompanhamento).toEqual({
      CONSERVA: ['Dashboard', 'Lançamentos', 'Diário', 'Fotos e mapa', 'Alertas'],
      ADMINISTRAÇÃO: ['Vínculo com o SIGA', 'Lançamentos no SIGA']
    })
  })

  it('a jornada das equipes só aparece com a capacidade, logo depois do Dashboard', () => {
    expect(menu('conserva', { jornada_equipes: true }).acompanhamento!.CONSERVA).toEqual([
      'Dashboard',
      'Jornada das equipes',
      'Lançamentos',
      'Diário',
      'Fotos e mapa',
      'Alertas'
    ])
    const comum = menu('obra', { jornada_equipes: true })
    expect(Object.values(comum).flatMap((s) => Object.values(s).flat())).not.toContain(
      'Jornada das equipes'
    )
  })

  it('o tempo de execução só aparece com a capacidade, depois da jornada das equipes', () => {
    expect(
      menu('conserva', { jornada_equipes: true, execucao_tarefas: true }).acompanhamento!.CONSERVA
    ).toEqual([
      'Dashboard',
      'Jornada das equipes',
      'Tempo de execução',
      'Lançamentos',
      'Diário',
      'Fotos e mapa',
      'Alertas'
    ])
    expect(menu('conserva').acompanhamento!.CONSERVA).not.toContain('Tempo de execução')
    const comum = menu('obra', { execucao_tarefas: true })
    expect(Object.values(comum).flatMap((s) => Object.values(s).flat())).not.toContain(
      'Tempo de execução'
    )
  })

  it('a obra comum segue com o orçamento e o cronograma, sem os itens da conserva', () => {
    const m = menu('obra')
    expect(Object.keys(m)).toEqual(
      expect.arrayContaining(['orcamento', 'planejamento', 'acompanhamento'])
    )
    expect(m.acompanhamento.CONSERVA).toBeUndefined()
    const todos = Object.values(m).flatMap((s) => Object.values(s).flat())
    expect(todos).toEqual(
      expect.arrayContaining(['Cronograma', 'Dashboard', 'Produção', 'Fotos e mapa', 'Alertas'])
    )
    expect(todos).not.toContain('Medição')
    expect(todos).not.toContain('Envio ao diário')
    expect(m.planejamento.CONFIGURAÇÃO).toEqual([
      'Parametrização',
      'Calendário',
      'Equipes',
      'Locais'
    ])
  })
})
