/**
 * Abre a planilha de produção sem estourar a memória. A do contrato 10 tem 3 MB de nomes definidos (quase todos
 * #REF!) e formata as colunas até o fim da folha (`<col min="14" max="16384" style=…>`); o ExcelJS expande os
 * dois célula a célula e a leitura passa de 3 GB. Antes de entregar ao ExcelJS, os nomes definidos e os vínculos
 * externos saem e as faixas de coluna são cortadas em 60 colunas. Os dados e as fórmulas ficam como estão.
 */
import ExcelJS from 'exceljs'
import JSZip from 'jszip'

const MAX_COLUNA = 60

export async function abrirPlanilhaConserva(
  buf: ArrayBuffer | Uint8Array
): Promise<ExcelJS.Workbook> {
  const zip = await JSZip.loadAsync(buf)
  // nomes definidos (a original tem 3 MB deles, quase todos #REF!) e vínculos externos não entram na leitura: o
  // ExcelJS expande cada intervalo nomeado célula a célula
  const wbXml = await zip.file('xl/workbook.xml')?.async('string')
  if (wbXml) {
    const limpo = wbXml
      .replace(/<definedNames>[\s\S]*?<\/definedNames>/, '')
      .replace(/<externalReferences>[\s\S]*?<\/externalReferences>/, '')
    if (limpo !== wbXml) zip.file('xl/workbook.xml', limpo)
  }
  for (const nome of Object.keys(zip.files)) {
    if (!/^xl\/worksheets\/sheet\d+\.xml$/.test(nome)) continue
    const xml = await zip.file(nome)!.async('string')
    const novo = xml.replace(/<col\b([^>]*?)\/>/g, (tag, attrs: string) => {
      const min = Number(/\bmin="(\d+)"/.exec(attrs)?.[1] ?? 0)
      const max = Number(/\bmax="(\d+)"/.exec(attrs)?.[1] ?? 0)
      if (max <= MAX_COLUNA) return tag
      if (min > MAX_COLUNA) return ''
      return tag.replace(/\bmax="\d+"/, `max="${MAX_COLUNA}"`)
    })
    if (novo !== xml) zip.file(nome, novo)
  }
  const wb = new ExcelJS.Workbook()
  const saida = await zip.generateAsync({ type: 'arraybuffer' })
  await wb.xlsx.load(saida)
  return wb
}
