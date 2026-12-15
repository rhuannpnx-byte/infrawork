import { describe, expect, it, vi } from 'vitest'

vi.mock('@/core/db/dexie', () => ({ db: {} }))
vi.mock('@/core/api/endpoints', () => ({ syncEndpoints: {}, catalogEndpoints: {} }))
vi.mock('@/core/auth/SessionStore', () => ({ sessionStore: {} }))

import type { CatJornada, OutJornada } from '@/core/db/entities'
import type { JornadaDto } from '@/types/jornada'
import { comJornadaAceita, paraDto } from './jornadaSync'

const jornada = (p: Partial<OutJornada> = {}): OutJornada => ({
  id: 'j1',
  obraId: 'o1',
  equipeId: 'e1',
  equipeNome: 'Roçada 01',
  encarregadoNome: 'José',
  data: '2026-12-15',
  abertaEm: '2026-12-15T10:12:00.000Z',
  efetivo: [{ categoria: 'mao_de_obra', descricao: 'Roçador', quantidade: 6, padrao: 8 }],
  fotoId: 'f1',
  lat: -16.7,
  lng: -49.3,
  trechoId: 't1',
  posicaoM: 196400,
  localTexto: 'BR-452 km 196,4',
  capturedAt: '2026-12-15T10:12:00.000Z',
  cadastradorNome: 'José',
  syncStatus: 'PENDING',
  ...p,
})

describe('envio da abertura de jornada', () => {
  it('vai com a equipe, o dia, o efetivo, a selfie e o local', () => {
    expect(paraDto(jornada())).toEqual({
      id: 'j1',
      obra_id: 'o1',
      equipe_id: 'e1',
      data: '2026-12-15',
      aberta_em: '2026-12-15T10:12:00.000Z',
      efetivo: [{ categoria: 'mao_de_obra', descricao: 'Roçador', quantidade: 6, padrao: 8 }],
      foto_app_uuid: 'f1',
      lat: -16.7,
      lng: -49.3,
      trecho_id: 't1',
      posicao_m: 196400,
      local_texto: 'BR-452 km 196,4',
    })
  })

  it('sem o local, a posição no eixo não vai', () => {
    expect(paraDto(jornada({ trechoId: null })).posicao_m).toBeNull()
  })

  it('a jornada aceita entra na lista guardada, só na equipe dela e só se for do dia da lista', () => {
    const cat: CatJornada = {
      obraId: 'o1',
      ligado: true,
      hoje: '2026-12-15',
      fetchedAt: 0,
      equipes: [
        { equipe_id: 'e1', nome: 'Roçada 01', tipo: null, encarregado: null, padrao: [], jornada: null },
        { equipe_id: 'e2', nome: 'Roçada 02', tipo: null, encarregado: null, padrao: [], jornada: null },
      ],
    }
    const aceita = { id: 'j1', obra_id: 'o1', equipe_id: 'e1', data: '2026-12-15' } as JornadaDto
    const r = comJornadaAceita(cat, [aceita, { ...aceita, equipe_id: 'e2', data: '2026-12-14' }])
    expect(r.equipes[0].jornada).toBe(aceita)
    expect(r.equipes[1].jornada).toBeNull()
  })
})
