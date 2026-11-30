import { useState } from 'react'
import { PickerSheet } from '@/features/common/PickerSheet'
import { PickerField } from '@/features/common/fields'
import type { EquipamentoDeCarga } from './pacoteCarreteiro'
import { rotuloDoEquipamento, useEquipamentosDeCarga } from './useEquipamentosDeCarga'

/**
 * Equipamento de carga: a máquina que carregou o caminhão ("PF Equip Carga" do SIGA web). Só existe na ficha sem NF
 * e é opcional. O campo abre uma folha com a mesma lista que o SIGA oferece (o cadastro de equipamentos ativos),
 * guardada no aparelho com o pacote do Carreteiro; "Deixar em branco" tira o que estava escolhido.
 */
export function EquipamentoDeCargaField({
  obraId,
  id,
  nome,
  onChange,
  erro,
  hint = 'Opcional: a máquina que carregou o caminhão.',
}: {
  /** obra do InfraWork (a do pacote guardado) */
  obraId: string | null | undefined
  id: number | null
  nome: string | null
  onChange: (id: number | null, nome: string | null) => void
  /** recusa do servidor sobre o equipamento escolhido */
  erro?: string | null
  hint?: string
}) {
  const [aberto, setAberto] = useState(false)
  const lista = useEquipamentosDeCarga(obraId, aberto)
  return (
    <>
      <PickerField
        label="Equipamento de carga"
        value={id != null ? (nome ?? `Equipamento ${id}`) : 'Não informado'}
        onClick={() => setAberto(true)}
        opcional={id == null}
        hint={hint}
        erro={erro}
      />
      {aberto && (
        <PickerSheet<EquipamentoDeCarga>
          open
          title="Equipamento de carga"
          items={lista.itens}
          label={(e) => e.prefixo}
          sublabel={(e) => e.descricao}
          onPick={(e) => {
            onChange(e.id, rotuloDoEquipamento(e))
            setAberto(false)
          }}
          onDismiss={() => setAberto(false)}
          searchHint="Buscar por prefixo, marca ou modelo"
          emptyMessage={
            lista.loading
              ? 'Lendo os equipamentos guardados…'
              : 'Nenhum equipamento desta obra guardado no aparelho. Se faltar, conecte-se à internet para atualizar; a viagem pode ser lançada sem o equipamento de carga.'
          }
          header={
            id != null ? (
              <div className="px-4 pb-2">
                <button
                  type="button"
                  onClick={() => {
                    onChange(null, null)
                    setAberto(false)
                  }}
                  className="inline-flex min-h-touch items-center text-sm font-medium text-accent"
                >
                  Deixar em branco
                </button>
              </div>
            ) : null
          }
        />
      )}
    </>
  )
}
