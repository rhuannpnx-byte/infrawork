// API de mentira do sistema de diário de obra (diariodeobra.app), para o stack local: responde as rotas de leitura
// conhecidas com dados de exemplo e confere o cabeçalho `token`. A gravação de relatório não é documentada lá, então
// aqui também não existe (POST e PUT respondem 405), como hoje a função diario-obra espera.
//
//   node scripts/diario-local/api-falsa.mjs [porta]        (padrão 5598)
//
// A função lê a URL base de DIARIO_OBRA_API_URL; no stack local, no arquivo passado em `functions serve --env-file`:
//   DIARIO_OBRA_API_URL=http://host.docker.internal:5598/
// Token aceito: "token-de-teste-diario" (ou o de DIARIO_FALSO_TOKEN). Outro token: 401.
// Também pode ser usada de dentro de um roteiro: `import { iniciarApiFalsa } from './api-falsa.mjs'`.
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const TOKEN_FALSO = process.env.DIARIO_FALSO_TOKEN ?? 'token-de-teste-diario'
export const PORTA_PADRAO = 5598

const EMPRESA = {
  _id: 'emp-teste-1',
  nome: 'Construtora de Teste (diário falso)',
  cnpj: '00.000.000/0001-00'
}
const CADASTROS = {
  funcoes: [
    { _id: 'fun-1', nome: 'Operador de trator' },
    { _id: 'fun-2', nome: 'Ajudante' },
    { _id: 'fun-3', nome: 'Encarregado' }
  ],
  equipamentos: [
    { _id: 'eqp-1', nome: 'Trator com roçadeira' },
    { _id: 'eqp-2', nome: 'Caminhão basculante' }
  ],
  condicoesClimaticas: [
    { _id: 'cli-1', nome: 'Bom' },
    { _id: 'cli-2', nome: 'Nublado' },
    { _id: 'cli-3', nome: 'Chuva' },
    { _id: 'cli-4', nome: 'Impraticável' }
  ]
}
const OBRAS = [
  { _id: 'obra-100', nome: 'Conserva BR-060 (teste)', status: 'Em andamento', endereco: 'BR-060, GO' },
  { _id: 'obra-200', nome: 'Conserva BR-452 (teste)', status: 'Em andamento', endereco: 'BR-452, GO' }
]
const TAREFAS = [
  { _id: 'tar-1', descricao: 'Roçada mecanizada', unidade: 'ha' },
  { _id: 'tar-2', descricao: 'Limpeza de drenagem', unidade: 'm' }
]
const relatorio = (obra, n, data) => ({
  _id: `${obra}-rel-${n}`,
  numero: n,
  data,
  status: 'Aprovado',
  clima: { manha: 'Bom', tarde: 'Nublado', noite: null },
  maoDeObra: [{ funcao: 'Operador de trator', quantidade: 4 }],
  equipamentos: [{ descricao: 'Trator com roçadeira', quantidade: 2, horas: 8 }],
  atividades: [{ descricao: 'Roçada mecanizada km 190 a 192', porcentagem: null }],
  ocorrencias: [{ descricao: 'Sem ocorrências' }],
  comentarios: [],
  fotos: [{ legenda: 'Roçada', url: 'https://exemplo.invalido/foto.jpg' }]
})
const RELATORIOS = {
  'obra-100': [relatorio('obra-100', 1, '2026-08-28'), relatorio('obra-100', 2, '2026-08-29'), relatorio('obra-100', 3, '2026-08-30')],
  'obra-200': []
}

function responder(res, status, corpo) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(corpo))
}

function tratar(req, res, registro) {
  const url = new URL(req.url ?? '/', 'http://local')
  const partes = url.pathname.split('/').filter(Boolean)
  registro?.push({ metodo: req.method, caminho: url.pathname, consulta: url.search, com_token: !!req.headers.token })
  if (req.headers.token !== TOKEN_FALSO) return responder(res, 401, { mensagem: 'Token inválido' })
  if (req.method !== 'GET') return responder(res, 405, { mensagem: 'Método não suportado' })
  if (partes[0] !== 'v1') return responder(res, 404, { mensagem: 'Rota não encontrada' })
  const [, recurso, obraId, sub, subId] = partes
  if (recurso === 'empresa' && partes.length === 2) return responder(res, 200, EMPRESA)
  if (recurso === 'cadastros' && partes.length === 2) return responder(res, 200, CADASTROS)
  if (recurso !== 'obras') return responder(res, 404, { mensagem: 'Rota não encontrada' })
  if (!obraId) return responder(res, 200, OBRAS)
  const obra = OBRAS.find((o) => o._id === obraId)
  if (!obra) return responder(res, 404, { mensagem: 'Obra não encontrada' })
  if (!sub) return responder(res, 200, obra)
  if (sub === 'lista-de-tarefas') {
    if (!subId) return responder(res, 200, TAREFAS)
    const t = TAREFAS.find((x) => x._id === subId)
    return t ? responder(res, 200, t) : responder(res, 404, { mensagem: 'Tarefa não encontrada' })
  }
  if (sub === 'relatorios') {
    const todos = RELATORIOS[obraId] ?? []
    if (subId) {
      const r = todos.find((x) => x._id === subId)
      return r ? responder(res, 200, r) : responder(res, 404, { mensagem: 'Relatório não encontrado' })
    }
    const ordem = url.searchParams.get('ordem') === 'asc' ? 1 : -1
    const limite = Math.max(1, Math.min(100, Number(url.searchParams.get('limite') ?? 10) || 10))
    const lista = [...todos].sort((a, b) => (a.data < b.data ? -ordem : a.data > b.data ? ordem : 0)).slice(0, limite)
    return responder(res, 200, lista.map(({ _id, numero, data, status }) => ({ _id, numero, data, status })))
  }
  return responder(res, 404, { mensagem: 'Rota não encontrada' })
}

/** Sobe a API falsa. Devolve o servidor e a lista das chamadas recebidas (para o roteiro conferir). */
export function iniciarApiFalsa(porta = PORTA_PADRAO, host = '0.0.0.0') {
  const chamadas = []
  const servidor = createServer((req, res) => {
    req.resume()
    req.on('end', () => tratar(req, res, chamadas))
  })
  return new Promise((ok, falha) => {
    servidor.once('error', falha)
    servidor.listen(porta, host, () => ok({ servidor, chamadas, fechar: () => new Promise((f) => servidor.close(() => f())) }))
  })
}

if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  const porta = Number(process.argv[2] ?? PORTA_PADRAO)
  iniciarApiFalsa(porta).then(() => console.log('API falsa do sistema de diário de obra na porta', porta))
}
