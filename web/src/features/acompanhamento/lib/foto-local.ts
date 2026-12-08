import { formatMarcador, metrosToMarcador } from '@/lib/format/posicao'
import { ctxObraTrecho } from '@/features/planejamento/lib/trecho'
import type { FotoEnriquecida } from '@/types/acompanhamento'
import type { ObraTrecho } from '@/types/gerencial'

/**
 * O local da foto para ler, como a marca d'água do app escreve: "Vicinal · km 12,346", "BR-060 · EST 617+5,50".
 * Área, ou eixo sem estaca, só o nome; sem local, null. A estaca sai na unidade e na numeração do local; sem o
 * cadastro do local à mão, o nome que a galeria trouxe.
 */
export function textoLocalFoto(
  f: Pick<FotoEnriquecida, 'trecho_id' | 'posicao_m' | 'local_nome'>,
  locais: ReadonlyMap<string, ObraTrecho>
): string | null {
  if (!f.trecho_id) return null
  const t = locais.get(f.trecho_id)
  const nome = t?.nome ?? f.local_nome ?? null
  if (!nome) return null
  const pos = f.posicao_m == null ? null : Number(f.posicao_m)
  if (!t || t.tipo === 'area' || pos == null || !Number.isFinite(pos)) return nome
  const ctx = ctxObraTrecho(t)
  let km = ''
  if (t.unidade_espaco_padrao === 'km') {
    const v = metrosToMarcador(pos, ctx)
    if (Number.isFinite(v) && v >= 0)
      km = `km ${v.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`
  } else {
    km = formatMarcador(pos, ctx)
    if (km && t.unidade_espaco_padrao === 'm') km = `${km} m`
  }
  return km ? `${nome} · ${km}` : nome
}
