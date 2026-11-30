// As regras do app de campo, para os roteiros da cópia local do SIGA: o que o aparelho monta com os pacotes
// guardados (`campo/src/features/carreteiroSiga/pacoteCarreteiro.ts` e
// `campo/src/features/parteDiariaSiga/pacoteParteDiaria.ts` + `contextoLocal.ts`) tem de ser igual ao que o servidor
// responde nas leituras que as telas usavam antes (`carreteiro_caminhoes`, `carreteiro_servicos`,
// `parte_diaria_contexto`). Aqui o código do app é empacotado na hora (esbuild) e importado: é o mesmo código que
// roda no celular, não uma cópia.
import { build } from 'esbuild'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const AQUI = dirname(fileURLToPath(import.meta.url))
const CAMPO = resolve(AQUI, '../../../campo/src/features')

let carregado = null

/** As funções do app (lógica pura, sem banco e sem rede). */
export async function regrasDoApp() {
  if (carregado) return carregado
  const r = await build({
    stdin: {
      contents: `
        export { lerPacotePd } from './parteDiariaSiga/pacoteParteDiaria'
        export { montarContextoLocal } from './parteDiariaSiga/contextoLocal'
        export { lerContexto } from './parteDiariaSiga/leitura'
        export {
          lerPacoteCarreteiro,
          caminhoesDaObra,
          servicosDoCaminhaoNaData,
        } from './carreteiroSiga/pacoteCarreteiro'
      `,
      resolveDir: CAMPO,
      loader: 'ts'
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
    logLevel: 'silent'
  })
  const codigo = r.outputFiles[0].text
  carregado = await import(`data:text/javascript;base64,${Buffer.from(codigo).toString('base64')}`)
  return carregado
}

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const mesDe = (iso) => iso.slice(0, 7)

/**
 * Compara o contexto que o servidor respondeu (`parte_diaria_contexto`, lido como o app o lê) com o montado no
 * aparelho com o pacote. Devolve as diferenças (vazio = iguais). As linhas do mês são comparadas pelo que o app usa
 * delas: as do dia e a última até a data (a próxima linha herda dela); o pacote só guarda a cauda.
 */
export function diferencasDeContexto(servidor, local) {
  const d = []
  const comparar = (nome, a, b) => {
    if (!igual(a, b)) d.push(`${nome}: servidor ${JSON.stringify(a)} ≠ aparelho ${JSON.stringify(b)}`)
  }
  if (!servidor || !local) return [`sem contexto: servidor ${!!servidor}, aparelho ${!!local}`]
  comparar('tipo', servidor.tipo, local.tipo)
  comparar('modo', servidor.modo, local.modo)
  comparar('equipamento', servidor.mve.id, local.mve.id)
  comparar('mês', [servidor.mes, servidor.diasNoMes], [local.mes, local.diasNoMes])
  comparar('sessão', servidor.sessao, local.sessao)
  comparar('contrato do mês', servidor.contratoMes, local.contratoMes)
  comparar('itens de contrato do mês', servidor.contratos, local.contratos)
  comparar('transferência', servidor.transferencia, local.transferencia)
  comparar('obras', servidor.obras, local.obras)
  comparar('avisos', [...servidor.avisos].sort(), [...local.avisos].sort())
  comparar('bloqueios', servidor.bloqueios, local.bloqueios)
  if (servidor.tipo === 'MVE' && local.tipo === 'MVE') {
    comparar('configurações', servidor.configs, local.configs)
    comparar('dia', servidor.dia, local.dia)
    // a última linha até a data: é dela que a próxima linha herda obra, serviço, equipe e horas
    const ultima = (c) =>
      [...c.linhasMes]
        .filter((l) => l.dt <= c.dt && mesDe(l.dt) === c.mes)
        .sort((a, b) => a.dt.localeCompare(b.dt) || a.sigaMveId - b.sigaMveId)
        .pop() ?? null
    comparar('última linha do mês', ultima(servidor), ultima(local))
    // toda linha que o aparelho guarda do mês existe igual no servidor
    for (const l of local.linhasMes.filter((x) => mesDe(x.dt) === servidor.mes)) {
      const doServidor = servidor.linhasMes.find((x) => x.sigaMveId === l.sigaMveId)
      if (!igual(doServidor, l)) comparar(`linha ${l.sigaMveId}`, doServidor ?? null, l)
    }
  }
  if (servidor.tipo === 'EPP' && local.tipo === 'EPP') {
    comparar('períodos do mês', servidor.linhasMes, local.linhasMes)
    comparar('valor realizado no mês', servidor.valorRealizadoMes, local.valorRealizadoMes)
    comparar(
      'inserção',
      [servidor.podeInserir, servidor.motivo, servidor.message],
      [local.podeInserir, local.motivo, local.message]
    )
    comparar('último período de outro chefe', servidor.ultimaDtFinalOutroChefe, local.ultimaDtFinalOutroChefe)
  }
  return d
}

/**
 * Para todos os equipamentos do pacote da Parte Diária e para as datas dadas, compara o contexto do servidor com o
 * montado no aparelho. `pedir(acao, extra)` chama a função `siga-campo` com a sessão de quem lança. Devolve quantas
 * comparações fez e as diferenças.
 */
export async function compararContextos(pedir, datas) {
  const app = await regrasDoApp()
  const resposta = await pedir('parte_diaria_pacote', { versao: 2 })
  if (resposta.status !== 200) return { comparados: 0, diferencas: [`pacote: ${resposta.status} ${JSON.stringify(resposta.j.error)}`] }
  const pacote = app.lerPacotePd(resposta.j)
  const diferencas = []
  let comparados = 0
  for (const mve of pacote.mves) {
    const detalhe = pacote.detalhes[String(mve.id)]
    if (!detalhe) {
      diferencas.push(`${mve.prefixo}: sem detalhe no pacote`)
      continue
    }
    for (const dt of datas) {
      const r = await pedir('parte_diaria_contexto', { mve_id: mve.id, dt })
      if (r.status !== 200) {
        diferencas.push(`${mve.prefixo} ${dt}: o servidor recusou o contexto (${r.status} ${r.j.error?.code})`)
        continue
      }
      const servidor = app.lerContexto(r.j)
      const local = app.montarContextoLocal({ base: pacote.base, mve, detalhe, dt, hoje: pacote.base.hoje })
      comparados += 1
      for (const x of diferencasDeContexto(servidor, local)) diferencas.push(`${mve.prefixo} ${dt}: ${x}`)
    }
  }
  return { comparados, diferencas }
}
