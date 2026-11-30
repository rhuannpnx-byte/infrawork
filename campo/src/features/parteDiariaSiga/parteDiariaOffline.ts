import { db } from '@/core/db/dexie'
import type { OutParteDiariaSiga } from '@/core/db/entities'
import { lerParte, trocarParte } from '@/core/offline/pacotes'
import {
  PARTE_BASE,
  PARTE_RESUMO,
  parteDoDetalhe,
  type BaseDoPacotePd,
  type DetalheDoEquipamento,
  type LinhaMveDoPacote,
  type ResumoDoPacote,
} from './pacoteParteDiaria'
import { mesDe } from './parteDiariaRegras'
import type { ApoioOffline } from './parteDiariaSigaStore'
import type { EnvioParteDiariaResposta, ResumoDiaMve } from './tipos'

/**
 * O que o aparelho sabe do dia de um equipamento ALÉM do pacote guardado: os lançamentos dele que ainda estão na
 * fila deste aparelho (o SIGA ainda não os conhece, mas a próxima linha tem de partir deles) e, depois de um envio
 * que gravou no SIGA, o que acabou de entrar lá.
 *
 * O pacote (`core/offline`, `pacoteParteDiaria.ts`) é o retrato do SIGA de quando foi baixado. Com ele o aparelho
 * monta o contexto do equipamento (`contextoLocal.ts`); aqui esse retrato é encadeado com o que o próprio aparelho
 * lançou depois: o horímetro inicial passa a ser o término do último lançamento e o dia vira "frações".
 */

// ---------------------------------------------------------------------------
//  Fila do aparelho e resumo do pacote
// ---------------------------------------------------------------------------

/**
 * Lançamentos do equipamento ainda na fila deste aparelho e, para o equipamento que o pacote não detalha, o resumo
 * do dia (horímetro inicial e situação). null quando não há nenhum dos dois.
 */
export async function carregarApoioOffline(
  obraId: string,
  mveId: number,
  dt: string,
): Promise<ApoioOffline | null> {
  const cache = (await lerParte<ResumoDoPacote>(obraId, 'parte_diaria', PARTE_RESUMO)) ?? null
  // Resumo do dia pedido; faltando, o mais novo ANTERIOR a ele (o último término conhecido ainda vale como início).
  // Resumo de dia POSTERIOR não serve: pode incluir linhas lançadas depois do dia que se quer lançar.
  const resumo =
    [cache ? { dt: cache.dt, porMve: cache.porMve } : null, cache?.ontem ?? null]
      .filter((c): c is { dt: string; porMve: Record<string, ResumoDiaMve> } => !!c && c.dt <= dt)
      .sort((a, b) => b.dt.localeCompare(a.dt))[0] ?? null
  const r = resumo?.porMve[String(mveId)] ?? null
  let pendentesHoje = 0
  let ultimoTerminoPendente: number | null = null
  try {
    const fila = await db.out_parte_diaria_siga.where('mveId').equals(mveId).toArray()
    for (const item of fila) {
      // pendente de dia ANTERIOR também empurra o início (lançou ontem sem rede e agora lança hoje)
      if (item.obraId !== obraId || !item.mve || item.dt > dt) continue
      if (item.syncStatus === 'SYNCED' || item.syncStatus === 'REJEITADA') continue
      if (item.dt === dt) pendentesHoje += item.mve.linhas.length
      for (const l of item.mve.linhas) {
        if (ultimoTerminoPendente == null || l.medicaoTermino > ultimoTerminoPendente) {
          ultimoTerminoPendente = l.medicaoTermino
        }
      }
    }
  } catch {
    /* fila indisponível: segue só com o resumo */
  }
  if (!r && pendentesHoje === 0 && ultimoTerminoPendente == null) return null
  return {
    horimetroSugerido: r?.horimetroSugerido ?? null,
    formularioMedicao: r?.formularioMedicao ?? null,
    // resumo de ontem: o último término continua valendo como início de hoje, mas as linhas dele eram de ontem
    linhasHoje: r && resumo?.dt === dt ? r.linhasHoje : 0,
    referencia: r ? (resumo?.dt ?? null) : null,
    pendentesHoje,
    ultimoTerminoPendente,
  }
}

// ---------------------------------------------------------------------------
//  Depois de um envio que gravou no SIGA
// ---------------------------------------------------------------------------

interface LinhaDoRascunho {
  id?: string
  obraNome?: string
  servico?: { nome?: string; grupoId?: number | null } | null
}

/** As linhas do rascunho guardado com o envio, para tirar os nomes (o que foi ao servidor só leva os números). */
function linhasDoRascunho(item: OutParteDiariaSiga): Map<string, LinhaDoRascunho> {
  try {
    const estado = JSON.parse(item.draftState) as { linhas?: LinhaDoRascunho[] }
    return new Map((estado.linhas ?? []).filter((l) => !!l.id).map((l) => [String(l.id), l]))
  } catch {
    return new Map()
  }
}

/**
 * O servidor gravou o lançamento no SIGA: o pacote guardado do equipamento ficou velho. Em vez de baixar tudo de
 * novo, o aparelho acrescenta ao detalhe do equipamento o que acabou de entrar: as linhas do dia (o próximo
 * lançamento sem sinal vira fração e parte do término certo) ou o período do pequeno porte. O próximo download
 * troca tudo pelo que o SIGA disser. Não serve para lançamento só simulado: ele não muda nada no SIGA.
 */
export async function registrarGravacao(
  item: OutParteDiariaSiga,
  resposta: EnvioParteDiariaResposta | null = null,
): Promise<void> {
  try {
    const base = await lerParte<BaseDoPacotePd>(item.obraId, 'parte_diaria', PARTE_BASE)
    const linhas = item.mve?.linhas ?? []
    if (linhas.length > 0) {
      const nomes = linhasDoRascunho(item)
      const chefeDaLinha = resposta?.chefeEquipeId ?? null
      const novas: LinhaMveDoPacote[] = linhas.map((l, i) => {
        const doServidor = resposta?.linhas?.find((x) => x.id === l.id)
        const rascunho = nomes.get(l.id)
        return {
          // sem o número do SIGA (resposta antiga), um número negativo: só precisa ordenar depois das que já havia
          sigaMveId: doServidor?.sigaMveId ?? resposta?.sigaMveIds?.[i] ?? -(Date.now() + i),
          dt: item.dt,
          obraId: l.obraId,
          obraCodigo: rascunho?.obraNome?.split(' · ')[0] ?? null,
          servicoId: l.servicoExecutadoId,
          servicoNome: rascunho?.servico?.nome ?? null,
          servicoGrupoId: rascunho?.servico?.grupoId ?? null,
          inicio: doServidor?.medicaoInicio ?? l.medicaoInicio ?? 0,
          termino: doServidor?.medicaoTermino ?? l.medicaoTermino,
          chapa: l.chapa,
          equipeId: l.equipeId,
          hInicio: l.hInicio,
          hFim: l.hFim,
          chefeEquipeId: chefeDaLinha,
          transferenciaId: resposta?.transferenciaId ?? null,
          medicaoGerada: false,
        }
      })
      const chefeSessao = base?.sessoes.MVE?.chefeSessaoId ?? null
      await trocarParte<DetalheDoEquipamento>(
        item.obraId,
        'parte_diaria',
        parteDoDetalhe(item.mveId),
        (d) => ({
          ...d,
          linhas: [...d.linhas.filter((x) => !novas.some((n) => n.sigaMveId === x.sigaMveId)), ...novas].sort(
            (a, b) => a.dt.localeCompare(b.dt) || a.sigaMveId - b.sigaMveId,
          ),
          ultimoDtChefe:
            chefeSessao != null && chefeDaLinha === chefeSessao && (d.ultimoDtChefe ?? '') < item.dt
              ? item.dt
              : d.ultimoDtChefe,
        }),
      )
      // o resumo do dia (o que vale para o equipamento que o pacote não detalha) também passa a ter o que entrou
      const ultimo = Math.max(...linhas.map((l) => l.medicaoTermino))
      const chave = String(item.mveId)
      const comOQueEntrou = (dia: { dt: string; porMve: Record<string, ResumoDiaMve> }) => {
        const r = dia.porMve[chave]
        if (!r || dia.dt < item.dt) return dia
        return {
          ...dia,
          porMve: {
            ...dia.porMve,
            [chave]: {
              ...r,
              horimetroSugerido:
                r.formularioMedicao === 'P' ? null : Math.max(r.horimetroSugerido ?? 0, ultimo),
              linhasHoje: r.linhasHoje + (dia.dt === item.dt ? linhas.length : 0),
            },
          },
        }
      }
      await trocarParte<ResumoDoPacote>(item.obraId, 'parte_diaria', PARTE_RESUMO, (r) => ({
        ...comOQueEntrou({ dt: r.dt, porMve: r.porMve }),
        ontem: r.ontem ? comOQueEntrou(r.ontem) : null,
      }))
    }
    const epp = item.epp
    // o período só entra no detalhe se for do mês do pacote (os períodos guardados são os desse mês)
    if (epp && base && mesDe(epp.dtInicial) === mesDe(base.dt)) {
      const rascunho = (() => {
        try {
          return (
            JSON.parse(item.draftState) as {
              epp?: { obraNome?: string; servico?: { nome?: string; isento?: boolean } | null }
            }
          ).epp
        } catch {
          return undefined
        }
      })()
      await trocarParte<DetalheDoEquipamento>(
        item.obraId,
        'parte_diaria',
        parteDoDetalhe(item.mveId),
        (d) => ({
          ...d,
          periodos: [
            ...d.periodos.filter((x) => x.sigaEppId !== (resposta?.sigaEppId ?? 0)),
            {
              sigaEppId: resposta?.sigaEppId ?? -Date.now(),
              obraId: epp.obraId,
              obraCodigo: rascunho?.obraNome?.split(' · ')[0] ?? null,
              servicoId: epp.servicoExecutadoId,
              servicoNome: rascunho?.servico?.nome ?? null,
              dtInicial: epp.dtInicial,
              dtFinal: epp.dtFinal,
              valor: resposta?.valor ?? 0,
              isento: rascunho?.servico?.isento ?? false,
              // o preço do item de contrato que o servidor usou (entra na prévia do mês do próximo período)
              pup: d.contratos.find((c) => c.contratoItemId === resposta?.contratoItemId)?.pup ?? null,
              chefeEquipeId: resposta?.chefeEquipeId ?? null,
              medicaoGerada: false,
            },
          ].sort((a, b) => a.dtInicial.localeCompare(b.dtInicial) || a.sigaEppId - b.sigaEppId),
        }),
      )
    }
  } catch (e) {
    console.warn('[parteDiariaOffline] falha ao atualizar o que estava guardado:', e)
  }
}
