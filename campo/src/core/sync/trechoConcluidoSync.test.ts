import { describe, expect, it, vi } from 'vitest'

vi.mock('@/core/db/dexie', () => ({ db: {} }))
vi.mock('@/core/api/endpoints', () => ({ syncEndpoints: {} }))
vi.mock('@/core/auth/SessionStore', () => ({ sessionStore: {} }))

import type { OutProgramacao } from '@/core/db/entities'
import {
  ESPERA_MAXIMA_MS,
  paraDto,
  selecionarParaEnvio,
  type FilaDoTrecho,
} from './trechoConcluidoSync'

const AGORA = new Date('2026-12-10T15:00:00.000Z').getTime()

const conclusao = (p: Partial<OutProgramacao> = {}): OutProgramacao => ({
  id: 'c1',
  obraId: 'o1',
  itemId: 't1',
  concluidoEm: '2026-12-10T14:55:00.000Z',
  rotulo: 'Roçada manual · BR-060 km 393,6 → 385',
  texto: null,
  capturedAt: '2026-12-10T14:55:00.000Z',
  cadastradorNome: 'Equipe',
  syncStatus: 'PENDING',
  ...p,
})

const filas = (f: Partial<FilaDoTrecho>): Map<string, FilaDoTrecho> =>
  new Map([['t1', { producoes: [], fotos: [], ...f }]])

describe('o "concluir" do trecho programado', () => {
  it('vai como concluir, com o trecho, a obra e a hora em que a equipe concluiu', () => {
    expect(paraDto(conclusao())).toEqual({
      app_uuid: 'c1',
      item_id: 't1',
      obra_id: 'o1',
      tipo: 'concluir',
      em: '2026-12-10T14:55:00.000Z',
    })
  })

  it('espera os lançamentos e as fotos do trecho que ainda estão na fila', () => {
    const c = conclusao()
    expect(selecionarParaEnvio([c], filas({ producoes: ['PENDING'] }), AGORA)).toEqual([])
    expect(
      selecionarParaEnvio([c], filas({ producoes: ['SYNCED'], fotos: ['PENDING'] }), AGORA),
    ).toEqual([])
    expect(
      selecionarParaEnvio([c], filas({ producoes: ['SYNCED'], fotos: ['FAILED'] }), AGORA),
    ).toEqual([])
    expect(
      selecionarParaEnvio([c], filas({ producoes: ['SYNCING'], fotos: ['SYNCED'] }), AGORA),
    ).toEqual([])
  })

  it('vai quando tudo do trecho já subiu, ou quando o aparelho não tem mais nada dele', () => {
    const c = conclusao()
    expect(
      selecionarParaEnvio(
        [c],
        filas({ producoes: ['SYNCED', 'SYNCED'], fotos: ['SYNCED'] }),
        AGORA,
      ),
    ).toEqual([c])
    expect(selecionarParaEnvio([c], new Map(), AGORA)).toEqual([c])
  })

  it('o lançamento que o servidor recusou não segura a conclusão', () => {
    const c = conclusao()
    expect(
      selecionarParaEnvio(
        [c],
        filas({ producoes: ['REJEITADA', 'SYNCED'], fotos: ['SYNCED'] }),
        AGORA,
      ),
    ).toEqual([c])
  })

  it('depois de um dia vai assim mesmo', () => {
    const velha = conclusao({ capturedAt: new Date(AGORA - ESPERA_MAXIMA_MS).toISOString() })
    expect(
      selecionarParaEnvio([velha], filas({ producoes: ['PENDING'], fotos: ['FAILED'] }), AGORA),
    ).toEqual([velha])
  })

  it('cada trecho espera só o que é dele', () => {
    const a = conclusao({ id: 'c1', itemId: 't1' })
    const b = conclusao({ id: 'c2', itemId: 't2' })
    const f = new Map<string, FilaDoTrecho>([
      ['t1', { producoes: ['PENDING'], fotos: [] }],
      ['t2', { producoes: ['SYNCED'], fotos: ['SYNCED'] }],
    ])
    expect(selecionarParaEnvio([a, b], f, AGORA)).toEqual([b])
  })
})
