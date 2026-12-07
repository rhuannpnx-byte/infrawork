import { describe, expect, it } from 'vitest'
import type { OutCarreteiroSiga, SyncStatus } from '@/core/db/entities'
import {
  acertosDoServidor,
  aguardaParteDiaria,
  esperandoParaALista,
  fichasEsperando,
  naoGravadasParaALista,
  oQueAconteceria,
  oQueFalta,
} from './frotaPropria'
import type {
  EnvioCarreteiroResposta,
  FichaCarreteiroSigaDto,
  FichaPropriaNoServidor,
  FichasPropriasNoServidor,
} from './tipos'

const SEM_LINHA = 'A parte diária deste caminhão em 29/11/2026 ainda não foi lançada.'

function ficha(
  id: string,
  resposta: EnvioCarreteiroResposta | null,
  p: Partial<OutCarreteiroSiga> = {},
): OutCarreteiroSiga {
  return {
    id,
    obraId: 'obra-1',
    obraSigaId: 1,
    obraSigaNome: 'Obra rodoviária',
    tipo: 'R',
    mveId: 601,
    mvePrefixo: 'CB-10',
    mvePlaca: 'PRO1P10',
    proprio: true,
    dt: '2026-11-29',
    ficha: { viagens: [{ id: 'v1' }, { id: 'v2' }] } as unknown as FichaCarreteiroSigaDto,
    draftState: '{}',
    capturedAt: '2026-11-29T10:00:00.000Z',
    cadastradorNome: 'Apontador',
    syncStatus: 'SYNCED' as SyncStatus,
    resposta,
    ...p,
  }
}
const esperando = (motivo: string | null = SEM_LINHA): EnvioCarreteiroResposta => ({
  ok: true,
  proprio: true,
  aguardandoParteDiaria: true,
  motivo,
  viagensInseridas: 0,
})
const noServidor = (p: Partial<FichasPropriasNoServidor> = {}): FichasPropriasNoServidor => ({
  pendentes: [],
  recusadas: [],
  gravadas: [],
  ...p,
})
const guardada = (id: string, p: Partial<FichaPropriaNoServidor> = {}): FichaPropriaNoServidor => ({
  id,
  dtMovimentacao: '2026-11-29',
  mveId: 601,
  obraId: 1,
  ficha: null,
  viagens: 2,
  recebidaEm: '2026-11-29T10:00:01.000Z',
  motivo: SEM_LINHA,
  rotulo: '29/11/2026 · CB-10 (frota própria) · 2 viagens',
  ...p,
})

describe('ficha de frota própria aceita pelo servidor', () => {
  it('"aguardando a parte diária" é a ficha que o servidor guardou; simulada nunca espera', () => {
    expect(aguardaParteDiaria(esperando())).toBe(true)
    expect(aguardaParteDiaria({ ok: true, proprio: true, sigaMveId: 47 })).toBe(false)
    expect(aguardaParteDiaria({ ok: true, simulado: true, aguardandoParteDiaria: true })).toBe(
      false,
    )
    expect(aguardaParteDiaria({ ok: true, simulado: true, aguardariaParteDiaria: true })).toBe(
      false,
    )
    expect(aguardaParteDiaria(null)).toBe(false)
    expect(aguardaParteDiaria(undefined)).toBe(false)
  })

  it('o que falta é o motivo do servidor; sem ele, a frase geral', () => {
    expect(oQueFalta(esperando())).toBe(SEM_LINHA)
    expect(oQueFalta(esperando(null))).toBe('Falta a parte diária deste caminhão no dia da ficha.')
    expect(oQueFalta(esperando('  '))).toBe('Falta a parte diária deste caminhão no dia da ficha.')
  })

  it('simulação: diz o que aconteceria com a ficha do caminhão próprio, e nada sobre a de terceiro', () => {
    expect(
      oQueAconteceria({
        simulado: true,
        proprio: true,
        aguardariaParteDiaria: true,
        motivo: SEM_LINHA,
      }),
    ).toBe(`Se fosse gravada, ficaria aguardando a Parte Diária. ${SEM_LINHA}`)
    expect(
      oQueAconteceria({
        simulado: true,
        proprio: true,
        aguardariaParteDiaria: false,
        sigaMveId: 48,
      }),
    ).toBe('Se fosse gravada, as viagens entrariam na parte diária do dia, que já foi lançada.')
    expect(oQueAconteceria({ simulado: true, carreteiroId: null })).toBeNull()
    expect(oQueAconteceria(esperando())).toBeNull()
    expect(oQueAconteceria(null)).toBeNull()
  })

  it('do aparelho, só espera a ficha enviada que o servidor disse estar guardando', () => {
    const fila = [
      ficha('a', esperando()),
      ficha('b', { ok: true, proprio: true, sigaMveId: 47, numeroFicha: '00003' }),
      ficha('c', { ok: true, carreteiroId: 9, numeroFicha: '00001' }, { proprio: false }),
      ficha('d', null, { syncStatus: 'PENDING' }),
      // resposta velha numa ficha que voltou para a fila (não deveria existir): não conta
      ficha('e', esperando(), { syncStatus: 'REJEITADA' }),
    ]
    expect(fichasEsperando(fila).map((f) => f.id)).toEqual(['a'])
  })
})

describe('acerto com o servidor', () => {
  it('a que já entrou no SIGA recebe a resposta do envio (linha, número e valor) e deixa de esperar', () => {
    const resposta = {
      ok: true,
      proprio: true,
      sigaMveId: 47,
      numeroFicha: '00003',
      valorFicha: 162,
      viagensInseridas: 2,
    }
    const acertos = acertosDoServidor(
      [ficha('a', esperando())],
      noServidor({ gravadas: [{ id: 'a', resposta }] }),
    )
    expect(acertos).toEqual([{ id: 'a', resposta: { ...resposta, aguardandoParteDiaria: false } }])
    expect(aguardaParteDiaria(acertos[0]!.resposta)).toBe(false)
  })

  it('a que continua esperando acompanha o motivo; com o mesmo motivo, nada muda', () => {
    const novo = 'As linhas do dia já têm outra ficha de viagens. Falta uma fração para esta ficha.'
    const fila = [ficha('a', esperando()), ficha('b', esperando())]
    const acertos = acertosDoServidor(
      fila,
      noServidor({ pendentes: [guardada('a', { motivo: novo }), guardada('b')] }),
    )
    expect(acertos).toEqual([{ id: 'a', resposta: { ...esperando(), motivo: novo } }])
  })

  it('a que o servidor não conseguiu gravar deixa de esperar e guarda o porquê', () => {
    const acertos = acertosDoServidor(
      [ficha('a', esperando()), ficha('b', esperando())],
      noServidor({
        recusadas: [
          guardada('a', { resultado: 'Expirou: 60 dias sem a parte diária do dia.' }),
          guardada('b', { resultado: undefined, motivo: null }),
        ],
      }),
    )
    expect(
      acertos.map((a) => [a.id, a.resposta.aguardandoParteDiaria, a.resposta.naoGravada]),
    ).toEqual([
      ['a', false, 'Expirou: 60 dias sem a parte diária do dia.'],
      ['b', false, 'Recusada pelo servidor.'],
    ])
  })

  it('ficha que o servidor não citou, e ficha que não espera, ficam como estão', () => {
    const fila = [
      ficha('a', esperando()),
      ficha('b', { ok: true, proprio: true, sigaMveId: 47 }),
      ficha('c', null, { syncStatus: 'PENDING' }),
    ]
    expect(
      acertosDoServidor(
        fila,
        noServidor({
          // respostas sobre fichas que este aparelho não tem como esperando são ignoradas
          gravadas: [{ id: 'b', resposta: { ok: true } }],
          recusadas: [guardada('c', { resultado: 'x' })],
        }),
      ),
    ).toEqual([])
  })
})

describe('listas do módulo', () => {
  it('com a resposta do servidor, a lista é o retrato dele (inclui ficha de outro aparelho)', () => {
    const lista = esperandoParaALista(
      [ficha('a', esperando())],
      noServidor({
        pendentes: [
          guardada('a'),
          guardada('de-outro-aparelho', { rotulo: null, viagens: 1, motivo: null }),
        ],
      }),
    )
    expect(lista).toEqual([
      { id: 'a', titulo: '29/11/2026 · CB-10 (frota própria) · 2 viagens', detalhe: SEM_LINHA },
      {
        id: 'de-outro-aparelho',
        titulo: '29/11/2026 · frota própria · 1 viagem',
        detalhe: 'Falta a parte diária deste caminhão no dia da ficha.',
      },
    ])
    // o servidor diz que nada espera: a ficha do aparelho sai da lista mesmo antes de ser acertada
    expect(esperandoParaALista([ficha('a', esperando())], noServidor())).toEqual([])
  })

  it('sem rede, a lista é o que o aparelho sabe', () => {
    expect(
      esperandoParaALista(
        [ficha('a', esperando()), ficha('b', { ok: true, proprio: true, sigaMveId: 47 })],
        null,
      ),
    ).toEqual([
      {
        id: 'a',
        titulo: '29/11/2026 · CB-10 · PRO1P10 (frota própria) · 2 viagens',
        detalhe: SEM_LINHA,
      },
    ])
  })

  it('as que o servidor não conseguiu gravar só ele sabe: sem rede a lista fica vazia', () => {
    expect(naoGravadasParaALista(null)).toEqual([])
    expect(
      naoGravadasParaALista(
        noServidor({
          recusadas: [
            guardada('a', {
              resultado:
                'MEDICAO_GERADA: A medição do mês já foi gerada; não é possível incluir viagens em 29/11/2026.',
            }),
          ],
        }),
      ),
    ).toEqual([
      {
        id: 'a',
        titulo: '29/11/2026 · CB-10 (frota própria) · 2 viagens',
        detalhe:
          'MEDICAO_GERADA: A medição do mês já foi gerada; não é possível incluir viagens em 29/11/2026.',
      },
    ])
  })
})
