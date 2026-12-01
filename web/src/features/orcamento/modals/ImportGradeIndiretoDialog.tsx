import { useMemo, useRef, type ReactNode } from 'react'
import { ImportTemplateDialog } from '@/components/import/ImportTemplateDialog'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { useEmpresaAtual } from '@/hooks/useEmpresaAtual'
import type { GradeIndireto } from '@/lib/indireto/grade'
import type { AncoraMeses } from '@/lib/indireto/meses'
import { formatNumber } from '@/lib/format'
import { contar } from '@/lib/rotulos'
import { downloadBlob } from '@/lib/xlsx/download'
import type { ImportAcao, ParseResult, ParsedRow } from '@/lib/xlsx/types'
import {
  exportarGradeIndireto,
  gerarModeloGradeIndireto,
  gradeIndiretoParaEnvio,
  parseGradeIndireto,
  type LinhaGradeIndireto
} from '@/lib/xlsx/templates/indireto-grade'
import { RECURSO_GRUPO_LABEL, type Indireto, type Recurso } from '@/types/orcamento'
import { useSalvarGradeIndireto } from '../hooks/indireto'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  item: Pick<Indireto, 'id' | 'obra_id' | 'codigo' | 'descricao'>
  /** a grade como está na tela (meses e insumos atuais) */
  grade: GradeIndireto
  ancora: AncoraMeses | null
  recursos: Recurso[]
  /** Grava o que a tela ainda tem na fila e devolve a versão atual da grade (a importação grava sobre ela). */
  antesDeGravar: () => Promise<number>
  /** Depois de gravar: a tela relê a grade. */
  aoImportar: () => void
}

interface Opcoes {
  /** a grade fica igual ao arquivo (o insumo que não está nele sai) */
  substituir: boolean
  /** recurso que não está no cadastro é criado com o grupo, a unidade e o custo da planilha */
  criarRecursos: boolean
}

const MOTIVO_NOVO = 'recurso novo: entra só com "Criar os recursos que faltam"'

/**
 * Importa a composição mês a mês de uma planilha no modelo do InfraWork (o mesmo arquivo da exportação). A prévia
 * mostra o que entra e os erros por linha; a gravação é uma chamada só de `indireto_grade_salvar`.
 */
export function ImportGradeIndiretoDialog({
  open,
  onOpenChange,
  item,
  grade,
  ancora,
  recursos,
  antesDeGravar,
  aoImportar
}: Props): ReactNode {
  const scope = useCurrentScope()
  const empresa = useEmpresaAtual()
  const salvar = useSalvarGradeIndireto()
  const lido = useRef<ParseResult<LinhaGradeIndireto> | null>(null)
  const ctx = {
    empresaNome: empresa?.nome ?? '',
    obraCodigo: scope.obraId === item.obra_id ? (scope.obra?.codigo ?? '') : '',
    obraNome: scope.obraId === item.obra_id ? (scope.obra?.nome ?? '') : ''
  }
  const nomeNaGrade = useMemo(
    () =>
      new Map(
        grade.insumos.map((i) => [i.recurso_id, i.codigo ? `${i.codigo} ${i.nome}` : i.nome])
      ),
    [grade.insumos]
  )

  return (
    <ImportTemplateDialog<LinhaGradeIndireto, Opcoes>
      open={open}
      onOpenChange={onOpenChange}
      titulo="Importar a composição mês a mês"
      entidadeLabel="insumos"
      gerarModelo={() => gerarModeloGradeIndireto(ctx, grade.meses, ancora)}
      nomeArquivoModelo="modelo-indireto-mes-a-mes.xlsx"
      extraDownload={{
        label: 'Exportar a grade atual',
        descricao: 'A grade como está, no formato do modelo: edite e importe de volta',
        baixar: async () =>
          downloadBlob(
            await exportarGradeIndireto(ctx, grade, ancora, item),
            `indireto-${item.codigo.replace(/[^\w.-]+/g, '_')}-mes-a-mes.xlsx`
          )
      }}
      parse={(wb) => {
        const p = parseGradeIndireto(wb, {
          meses: grade.meses,
          recursos,
          insumosNaGrade: grade.insumos
        })
        // recurso que não está no cadastro só entra com a opção de criar: a prévia mostra "Ignorar" até marcar
        const rows = p.rows.map((r) =>
          r.acao !== 'erro' && !r.data.recurso_id
            ? { ...r, acao: 'pular' as ImportAcao, motivo: MOTIVO_NOVO }
            : r
        )
        const ajustado = { ...p, rows }
        lido.current = ajustado
        return ajustado
      }}
      previewColumns={[
        {
          key: 'grupo',
          header: 'Grupo',
          render: (r) => RECURSO_GRUPO_LABEL[r.data.grupo] ?? r.data.grupo,
          width: 110
        },
        { key: 'codigo', header: 'Código', render: (r) => r.data.codigo ?? '—', width: 90 },
        { key: 'nome', header: 'Insumo', render: (r) => r.data.nome || '—' },
        { key: 'unidade', header: 'Unidade', render: (r) => r.data.unidade || '—', width: 70 },
        {
          key: 'meses',
          header: 'Meses',
          render: (r) => Object.keys(r.data.qtd).length.toLocaleString('pt-BR'),
          align: 'right',
          width: 70
        },
        {
          key: 'qtd',
          header: 'Qtd. total',
          render: (r) =>
            formatNumber(
              Object.values(r.data.qtd).reduce((s, v) => s + v, 0),
              4
            ),
          align: 'right',
          width: 100
        }
      ]}
      opcoes={{
        inicial: { substituir: true, criarRecursos: false },
        render: (v, set, rows) => {
          const noArquivo = new Set(
            rows.filter((r) => r.acao !== 'erro' && r.data.recurso_id).map((r) => r.data.recurso_id)
          )
          const saem = grade.insumos.filter((i) => !noArquivo.has(i.recurso_id))
          const novos = rows.filter((r) => r.acao === 'pular').length
          return (
            <div className="space-y-2 text-sm text-text">
              <label className="flex cursor-pointer items-start gap-1.5">
                <input
                  type="checkbox"
                  checked={v.substituir}
                  onChange={(e) => set({ ...v, substituir: e.target.checked })}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
                />
                <span>
                  Substituir a grade inteira
                  <span className="block text-text-muted">
                    {v.substituir
                      ? saem.length > 0
                        ? `A grade fica igual ao arquivo: ${contar(saem.length, 'insumo sai', 'insumos saem')} (${saem
                            .slice(0, 4)
                            .map((i) => nomeNaGrade.get(i.recurso_id))
                            .join(', ')}${saem.length > 4 ? '…' : ''}).`
                        : 'A grade fica igual ao arquivo.'
                      : 'Só os insumos do arquivo mudam; os outros ficam como estão.'}
                  </span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-1.5">
                <input
                  type="checkbox"
                  checked={v.criarRecursos}
                  onChange={(e) => set({ ...v, criarRecursos: e.target.checked })}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
                />
                <span>
                  Criar os recursos que faltam
                  <span className="block text-text-muted">
                    {novos > 0
                      ? `${contar(novos, 'linha tem recurso', 'linhas têm recursos')} que não está no cadastro: com esta opção, ${novos === 1 ? 'ele é criado' : 'eles são criados'} com o grupo, a unidade e o custo unitário da planilha.`
                      : 'Todos os recursos do arquivo já estão no cadastro.'}
                  </span>
                </span>
              </label>
            </div>
          )
        }
      }}
      acaoEfetiva={(acao, o) => (acao === 'pular' && o.criarRecursos ? 'criar' : acao)}
      aplicar={async (rows: ParsedRow<LinhaGradeIndireto>[], o) => {
        const p = lido.current
        const comErro =
          (p?.rows.some((r) => r.acao === 'erro') ?? false) ||
          (p?.errosGerais.some((e) => e.nivel === 'erro') ?? false)
        if (o.substituir && comErro)
          throw new Error(
            'O arquivo tem linhas com erro. Para substituir a grade inteira, corrija o arquivo (senão os insumos dessas linhas sairiam da grade), ou desmarque "Substituir a grade inteira" para gravar só as linhas válidas.'
          )
        const enviar = rows.filter((r) => r.data.recurso_id || o.criarRecursos)
        if (enviar.length === 0)
          throw new Error(
            'Nenhum insumo para gravar. Marque "Criar os recursos que faltam" ou corrija o arquivo.'
          )
        const t0 = performance.now()
        const rev = await antesDeGravar()
        const r = await salvar.mutateAsync({
          id: item.id,
          obra_id: item.obra_id,
          rev,
          modo: o.substituir ? 'substituir' : 'mesclar',
          criar_recursos: o.criarRecursos,
          insumos: gradeIndiretoParaEnvio(enviar, grade.meses)
        })
        if (!r.ok)
          throw new Error(
            'A grade mudou enquanto a importação era preparada (outra pessoa ou outra aba gravou). Feche, confira a grade e importe de novo.'
          )
        aoImportar()
        const noArquivo = new Set(enviar.map((x) => x.data.recurso_id).filter(Boolean))
        const sairam = o.substituir
          ? grade.insumos.filter((i) => !noArquivo.has(i.recurso_id)).length
          : 0
        return {
          ok: true,
          stats: {
            insumos: enviar.length,
            recursos_criados: r.recursos_criados,
            sairam,
            ignoradas: rows.length - enviar.length
          },
          erros: [],
          avisos: enviar.flatMap((x) => x.avisos.map((a) => `Linha ${x.row}: ${a.msg}`)),
          duracao_ms: performance.now() - t0
        }
      }}
      resultadoMetrics={(r) => [
        { label: 'Insumos gravados', value: r.stats.insumos ?? 0 },
        { label: 'Recursos criados', value: r.stats.recursos_criados ?? 0 },
        { label: 'Insumos que saíram', value: r.stats.sairam ?? 0 },
        { label: 'Linhas ignoradas', value: r.stats.ignoradas ?? 0 }
      ]}
    />
  )
}
