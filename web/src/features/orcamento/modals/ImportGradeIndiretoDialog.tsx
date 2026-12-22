import { useRef, type ReactNode } from 'react'
import { ImportTemplateDialog } from '@/components/import/ImportTemplateDialog'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { useEmpresaAtual } from '@/hooks/useEmpresaAtual'
import type { GradeIndireto } from '@/lib/indireto/grade'
import type { AncoraMeses } from '@/lib/indireto/meses'
import { formatNumber } from '@/lib/format'
import { ROTULO_REGRA } from '@/lib/indireto/efetivo'
import { contar } from '@/lib/rotulos'
import { downloadBlob } from '@/lib/xlsx/download'
import type { ImportAcao, ParsedRow } from '@/lib/xlsx/types'
import {
  exportarGradeIndireto,
  gerarModeloGradeIndireto,
  gradeIndiretoParaEnvio,
  parseGradeIndireto,
  type LinhaGradeIndireto,
  type ResultadoGradeIndireto
} from '@/lib/xlsx/templates/indireto-grade'
import type { Indireto, Recurso } from '@/types/orcamento'
import { useSalvarGradeIndireto } from '../hooks/indireto'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  item: Pick<Indireto, 'id' | 'obra_id' | 'codigo' | 'descricao'>
  /** a grade como está na tela (meses, grupos e linhas atuais) */
  grade: GradeIndireto
  ancora: AncoraMeses | null
  recursos: Recurso[]
  /** Grava o que a tela ainda tem na fila e devolve a versão atual da grade (a importação grava sobre ela). */
  antesDeGravar: () => Promise<number>
  /** Depois de gravar: a tela relê a grade. */
  aoImportar: () => void
}

interface Opcoes {
  /** a grade fica igual ao arquivo (a linha que não está nele sai, e o grupo também) */
  substituir: boolean
  /** recurso que não está no cadastro é criado com o grupo, a unidade e o preço da planilha */
  criarRecursos: boolean
  /** planilha de planejamento: mão de obra e equipamento com o mesmo nome no cadastro entram ao preço do cadastro */
  ligarCadastro: boolean
}

const MOTIVO_NOVO = 'recurso novo: entra só com "Criar os recursos que faltam"'
const FORMATO: Record<ResultadoGradeIndireto['formato'], string> = {
  modelo: 'Modelo do InfraWork',
  'modelo-anterior': 'Modelo anterior do InfraWork (sem grupos)',
  planejamento: 'Planilha de planejamento (aba do indireto)'
}

const recursoNovo = (r: ParsedRow<LinhaGradeIndireto>): boolean =>
  r.data.tipo === 'linha' && !r.data.avulsa && !r.data.recurso_id

/** O que vai para a gravação: os títulos e as linhas com quantidade (o recurso novo, só com a opção de criar). */
const paraEnviar = (
  rows: ParsedRow<LinhaGradeIndireto>[],
  o: Opcoes
): ParsedRow<LinhaGradeIndireto>[] =>
  rows.filter(
    (r) =>
      r.acao !== 'erro' &&
      (r.data.tipo === 'grupo' ||
        (r.motivo !== 'linha zerada' && (!recursoNovo(r) || o.criarRecursos)))
  )

/**
 * Importa a composição mês a mês: o modelo do InfraWork (o mesmo arquivo da exportação), o modelo anterior ou a aba
 * do indireto de uma planilha de planejamento. A prévia mostra os grupos e as linhas que entram e os erros por linha;
 * a gravação é uma chamada só de `indireto_grade_salvar`.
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
  const lido = useRef<ResultadoGradeIndireto | null>(null)
  const ctx = {
    empresaNome: empresa?.nome ?? '',
    obraCodigo: scope.obraId === item.obra_id ? (scope.obra?.codigo ?? '') : '',
    obraNome: scope.obraId === item.obra_id ? (scope.obra?.nome ?? '') : ''
  }

  return (
    <ImportTemplateDialog<LinhaGradeIndireto, Opcoes>
      open={open}
      onOpenChange={onOpenChange}
      titulo="Importar a composição mês a mês"
      entidadeLabel="linhas"
      gerarModelo={() => gerarModeloGradeIndireto(ctx, grade.meses, ancora)}
      nomeArquivoModelo="modelo-indireto-mes-a-mes.xlsx"
      extraDownload={{
        label: 'Exportar a grade atual',
        descricao: 'A grade como está, com os grupos e os subtotais: edite e importe de volta',
        baixar: async () =>
          downloadBlob(
            await exportarGradeIndireto(ctx, grade, ancora, item),
            `indireto-${item.codigo.replace(/[^\w.-]+/g, '_')}-mes-a-mes.xlsx`
          )
      }}
      parse={(wb) => {
        const p = parseGradeIndireto(wb, { meses: grade.meses, recursos, grade })
        // recurso que não está no cadastro só entra com a opção de criar: a prévia mostra "Ignorar" até marcar
        const rows = p.rows.map((r) =>
          r.acao !== 'erro' && recursoNovo(r)
            ? { ...r, acao: 'pular' as ImportAcao, motivo: MOTIVO_NOVO }
            : r
        )
        const ajustado: ResultadoGradeIndireto = {
          ...p,
          rows,
          errosGerais: [
            {
              sheet: rows[0]?.sheet ?? '',
              row: 0,
              code: 'FORMATO',
              msg: `Arquivo lido como: ${FORMATO[p.formato]}.`,
              nivel: 'aviso'
            },
            ...p.errosGerais
          ]
        }
        lido.current = ajustado
        return ajustado
      }}
      previewColumns={[
        { key: 'item', header: 'Item', render: (r) => r.data.item ?? '', width: 64 },
        {
          key: 'descricao',
          header: 'Descrição',
          render: (r) =>
            r.data.tipo === 'grupo' ? (
              <span className="font-semibold">{r.data.descricao}</span>
            ) : (
              <span className={r.data.subgrupo ? 'pl-6' : 'pl-3'}>{r.data.descricao || '—'}</span>
            )
        },
        {
          key: 'tipo',
          header: 'Tipo',
          render: (r) =>
            r.data.tipo === 'grupo'
              ? r.data.subgrupo
                ? 'Subgrupo'
                : 'Grupo'
              : (r.data.avulsa
                  ? r.data.sugerido
                    ? `Avulsa (cadastro: ${r.data.sugerido.rotulo})`
                    : 'Avulsa'
                  : r.data.recurso_id
                    ? `Cadastro${r.data.codigo ? ` ${r.data.codigo}` : ''}`
                    : 'Recurso novo') + (r.data.conta_efetivo ? ' · pessoas do efetivo' : ''),
          width: 170
        },
        {
          key: 'unidade',
          header: 'Und',
          render: (r) => (r.data.tipo === 'grupo' ? '' : r.data.unidade || '—'),
          width: 56
        },
        {
          key: 'preco',
          header: 'Preço unit.',
          render: (r) =>
            r.data.tipo === 'grupo' || r.data.preco === null ? '' : formatNumber(r.data.preco, 2),
          align: 'right',
          width: 96
        },
        {
          key: 'meses',
          header: 'Meses',
          render: (r) =>
            r.data.tipo === 'grupo' || r.data.regra
              ? ''
              : Object.keys(r.data.qtd).length.toLocaleString('pt-BR'),
          align: 'right',
          width: 60
        },
        {
          key: 'qtd',
          header: 'Quant.',
          render: (r) =>
            r.data.tipo === 'grupo'
              ? ''
              : r.data.regra
                ? `pelo efetivo (${ROTULO_REGRA[r.data.regra].toLowerCase()})`
                : formatNumber(
                    Object.values(r.data.qtd).reduce((s, v) => s + v, 0),
                    4
                  ),
          align: 'right',
          width: 128
        }
      ]}
      opcoes={{
        inicial: { substituir: true, criarRecursos: false, ligarCadastro: false },
        render: (v, set, rows) => {
          const validas = rows.filter((r) => r.acao !== 'erro')
          const envio = gradeIndiretoParaEnvio(paraEnviar(rows, v), grade.meses, grade, {
            ligarCadastro: v.ligarCadastro
          })
          const saem = envio.ficamDeFora
          const novos = rows.filter((r) => r.acao === 'pular' && recursoNovo(r)).length
          const sugeridos = validas.filter((r) => r.data.avulsa && r.data.sugerido).length
          const caixa = (
            marcado: boolean,
            mudar: (b: boolean) => void,
            titulo: string,
            texto: string
          ): ReactNode => (
            <label className="flex cursor-pointer items-start gap-1.5">
              <input
                type="checkbox"
                checked={marcado}
                onChange={(e) => mudar(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
              />
              <span>
                {titulo}
                <span className="block text-text-muted">{texto}</span>
              </span>
            </label>
          )
          return (
            <div className="space-y-2 text-sm text-text">
              {caixa(
                v.substituir,
                (b) => set({ ...v, substituir: b }),
                'Substituir a grade inteira',
                v.substituir
                  ? saem.length > 0
                    ? `A grade fica igual ao arquivo: ${contar(saem.length, 'linha sai', 'linhas saem')} (${saem
                        .slice(0, 4)
                        .map((i) => (i.codigo ? `${i.codigo} ${i.nome}` : i.nome))
                        .join(
                          ', '
                        )}${saem.length > 4 ? '…' : ''}), e os grupos que não estão no arquivo também.`
                    : 'A grade fica igual ao arquivo.'
                  : 'Só as linhas do arquivo mudam; as outras ficam como estão.'
              )}
              {caixa(
                v.criarRecursos,
                (b) => set({ ...v, criarRecursos: b }),
                'Criar os recursos que faltam',
                novos > 0
                  ? `${contar(novos, 'linha tem recurso', 'linhas têm recursos')} que não está no cadastro: com esta opção, ${novos === 1 ? 'ele é criado' : 'eles são criados'} com o grupo, a unidade e o preço da planilha.`
                  : 'Todos os recursos do arquivo já estão no cadastro.'
              )}
              {sugeridos > 0 &&
                caixa(
                  v.ligarCadastro,
                  (b) => set({ ...v, ligarCadastro: b }),
                  'Ligar mão de obra e equipamento ao cadastro',
                  `${contar(sugeridos, 'linha tem', 'linhas têm')} o mesmo nome de um recurso de mão de obra ou equipamento do cadastro. Com esta opção, ${sugeridos === 1 ? 'ela entra' : 'elas entram'} ao preço do cadastro, e a quantidade do mês é o número de pessoas ou equipamentos. Sem ela, entram com o valor da planilha.`
                )}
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
            'O arquivo tem linhas com erro. Para substituir a grade inteira, corrija o arquivo (senão as linhas com erro sairiam da grade), ou desmarque "Substituir a grade inteira" para gravar só as linhas válidas.'
          )
        const enviar = paraEnviar(rows, o)
        const linhas = enviar.filter((r) => r.data.tipo === 'linha')
        if (linhas.length === 0)
          throw new Error(
            'Nenhuma linha para gravar. Marque "Criar os recursos que faltam" ou corrija o arquivo.'
          )
        const meses = Math.max(grade.meses, p?.meses ?? grade.meses)
        const envio = gradeIndiretoParaEnvio(enviar, meses, grade, {
          ligarCadastro: o.ligarCadastro
        })
        const t0 = performance.now()
        const rev = await antesDeGravar()
        const r = await salvar.mutateAsync({
          id: item.id,
          obra_id: item.obra_id,
          rev,
          meses: meses > grade.meses ? meses : undefined,
          modo: o.substituir ? 'substituir' : 'mesclar',
          criar_recursos: o.criarRecursos,
          grupos: envio.grupos,
          insumos: envio.insumos
        })
        if (!r.ok)
          throw new Error(
            'A grade mudou enquanto a importação era preparada (outra pessoa ou outra aba gravou). Feche, confira a grade e importe de novo.'
          )
        aoImportar()
        return {
          ok: true,
          stats: {
            grupos: envio.grupos.length,
            linhas: linhas.length,
            recursos_criados: r.recursos_criados,
            sairam: o.substituir ? envio.ficamDeFora.length : 0,
            ignoradas: rows.length - enviar.length
          },
          erros: [],
          avisos: enviar.flatMap((x) => x.avisos.map((a) => `Linha ${x.row}: ${a.msg}`)),
          duracao_ms: performance.now() - t0
        }
      }}
      resultadoMetrics={(r) => [
        { label: 'Grupos', value: r.stats.grupos ?? 0 },
        { label: 'Linhas gravadas', value: r.stats.linhas ?? 0 },
        { label: 'Recursos criados', value: r.stats.recursos_criados ?? 0 },
        { label: 'Linhas que saíram', value: r.stats.sairam ?? 0 },
        { label: 'Linhas ignoradas', value: r.stats.ignoradas ?? 0 }
      ]}
    />
  )
}
