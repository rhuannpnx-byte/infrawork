import { describe, expect, it } from 'vitest'
import type { ObraModalidade } from '@/types/conserva'
import { moduloVisivel, visibleFor } from '@/types/module'
import { MODULES } from './modules'

// O menu que o administrador vê numa obra: módulos visíveis e, em cada um, as seções com os itens que sobram.
function menu(modalidade: ObraModalidade): Record<string, Record<string, string[]>> {
  const capacidades = { conserva: true, integracao_siga: true }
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
      CONFIGURAÇÃO: ['Calendário', 'Locais e serviços', 'Parametrização']
    })
    expect(m.acompanhamento).toEqual({
      CONSERVA: [
        'Lançamentos',
        'Demandas',
        'Programação',
        'Diário',
        'Diagrama da rodovia',
        'Fotos e mapa',
        'Alertas'
      ],
      ADMINISTRAÇÃO: ['Equipes e encarregados', 'Vínculo com o SIGA', 'Lançamentos no SIGA']
    })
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
