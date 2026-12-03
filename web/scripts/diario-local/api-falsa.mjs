// API de mentira do sistema de diário de obra (diariodeobra.app), para o stack local. Imita a API do app web de lá
// (v2, lida do app em 03/12/2026): login com e-mail e senha, empresas, obras em andamento com o modelo de relatório,
// cadastros de equipamentos e de mão de obra, e o relatório diário com atividades, ocorrências, comentários e fotos.
// Os dados ficam em memória (cada `iniciarApiFalsa` começa do zero).
//
//   node scripts/diario-local/api-falsa.mjs [porta]        (padrão 5598)
//
// A função lê a URL base de DIARIO_OBRA_API_URL; no stack local, no arquivo passado em `functions serve --env-file`:
//   DIARIO_OBRA_API_URL=http://host.docker.internal:5598/
// (com ou sem /v2 no fim: aqui os dois caminhos valem, e o envio de fotos usa a mesma URL).
// Conta aceita: EMAIL_FALSO / SENHA_FALSA (ou DIARIO_FALSO_EMAIL / DIARIO_FALSO_SENHA). Outra: 403, como lá.
// Também pode ser usada de dentro de um roteiro: `import { iniciarApiFalsa } from './api-falsa.mjs'`.
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const EMAIL_FALSO = process.env.DIARIO_FALSO_EMAIL ?? 'diario@teste.local'
export const SENHA_FALSA = process.env.DIARIO_FALSO_SENHA ?? 'Senha-diario-1'
export const PORTA_PADRAO = 5598
const TOKEN = 'token-sessao-diario-falso'

const EMPRESAS = [
  { _id: 'emp-teste-1', nome: 'Construtora de Teste (diário falso)' },
  { _id: 'emp-teste-2', nome: 'Consórcio de Teste (diário falso)' }
]
const ITENS_MODELO = {
  horarioDeTrabalho: true,
  condicaoClimatica: true,
  maoDeObra: true,
  equipamento: true,
  atividade: true,
  ocorrencia: true,
  controleDeMaterial: false,
  comentario: true,
  checklist: false,
  galeriaDeFoto: true,
  video: false,
  anexo: false,
  assinatura: false
}

const dataBr = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const dataIso = (br) => (/^\d{2}\/\d{2}\/\d{4}$/.test(br ?? '') ? `${br.slice(6, 10)}-${br.slice(3, 5)}-${br.slice(0, 2)}` : br)

function estadoInicial() {
  const obras = {
    'emp-teste-1': [
      {
        _id: 'obra-100',
        nome: 'Conserva BR-060 (teste)',
        status: { id: 1, descricao: 'Em andamento' },
        modelosDeRelatorios: [{ _id: 'mod-100', descricao: 'RDO Conserva', principal: true }]
      },
      {
        _id: 'obra-200',
        nome: 'Conserva BR-452 (teste)',
        status: { id: 1, descricao: 'Em andamento' },
        modelosDeRelatorios: [{ _id: 'mod-200', descricao: 'RDO Simplificado', principal: true }]
      }
    ],
    'emp-teste-2': [
      {
        _id: 'obra-300',
        nome: 'Duplicação GO-070 (teste)',
        status: { id: 1, descricao: 'Em andamento' },
        modelosDeRelatorios: [{ _id: 'mod-300', descricao: 'RDO', principal: true }]
      }
    ]
  }
  const modelos = {
    'obra-100': [{ _id: 'mod-100', descricao: 'RDO Conserva', itens: { ...ITENS_MODELO } }],
    // o modelo simplificado não tem equipamentos nem fotos
    'obra-200': [{ _id: 'mod-200', descricao: 'RDO Simplificado', itens: { ...ITENS_MODELO, equipamento: false, galeriaDeFoto: false } }],
    'obra-300': [{ _id: 'mod-300', descricao: 'RDO', itens: { ...ITENS_MODELO } }]
  }
  const equipamentos = {
    'emp-teste-1': [
      { _id: 'eqp-1', descricao: 'Trator com roçadeira', quantidade: 1, ativo: true },
      { _id: 'eqp-2', descricao: 'Caminhão basculante', quantidade: 1, ativo: true }
    ],
    'emp-teste-2': []
  }
  const maoDeObra = {
    'emp-teste-1': [
      { _id: 'mdo-1', descricao: 'Operador de trator', quantidade: 1, ativo: true, categoria: { _id: 'cat-1', descricao: 'Operação' } },
      { _id: 'mdo-2', descricao: 'Ajudante', quantidade: 1, ativo: true, categoria: { _id: null, descricao: null } }
    ],
    'emp-teste-2': []
  }
  const relatorios = { 'obra-100': [], 'obra-200': [], 'obra-300': [] }
  // a obra-100 já tem três relatórios feitos no app
  for (const [n, d] of [
    [1, '2026-08-28'],
    [2, '2026-08-29'],
    [3, '2026-08-30']
  ])
    relatorios['obra-100'].push(novoRelatorio('obra-100', 'mod-100', n, d, `obra-100-rel-${n}`))
  return { obras, modelos, equipamentos, maoDeObra, relatorios, fotos: 0 }
}

function novoRelatorio(obra, modelo, numero, dataIsoDia, id = randomUUID()) {
  return {
    _id: id,
    obra: { _id: obra },
    numero,
    data: dataBr(dataIsoDia),
    dataFim: null,
    status: { id: 1, descricao: 'Preenchendo Relatório' },
    prazo: { contratual: null, decorrido: null, aVencer: null },
    horarioDeTrabalho: { expedienteInicio: null, expedienteFim: null, intervaloInicio: null, intervaloFim: null, horasTrabalhadas: null },
    clima: {
      indicePluviometrico: null,
      manha: { clima: 'Claro', condicao: 'Praticável', ativo: true },
      tarde: { clima: 'Claro', condicao: 'Praticável', ativo: true },
      noite: { clima: 'Claro', condicao: 'Praticável', ativo: false }
    },
    maoDeObra: { padrao: [], personalizada: [], opcaoSelecionada: 'padrao' },
    equipamentos: [],
    atividades: [],
    ocorrencias: [],
    comentarios: [],
    galeriaDeFotos: [],
    anexos: [],
    controleDeMaterial: { recebido: [], utilizado: [] },
    videos: [],
    checklist: [],
    modeloDeRelatorio: { descricao: null, itens: { ...ITENS_MODELO }, modeloDeRelatorioObra: { _id: modelo, descricao: null } }
  }
}

function responder(res, status, corpo) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(corpo ?? null))
}

const resumo = ({ _id, numero, data, dataFim, status }) => ({ _id, numero, data, dataFim, status })

function tratar(req, res, corpoBruto, estado, registro) {
  const url = new URL(req.url ?? '/', 'http://local')
  const partes = url.pathname.split('/').filter(Boolean)
  if (partes[0] === 'v2') partes.shift()
  const multipart = /multipart\/form-data/.test(req.headers['content-type'] ?? '')
  let corpo = null
  if (!multipart && corpoBruto.length) {
    try {
      corpo = JSON.parse(corpoBruto.toString('utf8'))
    } catch {
      return responder(res, 400, { mensagem: 'JSON inválido' })
    }
  }
  registro?.push({
    metodo: req.method,
    caminho: '/' + partes.join('/'),
    consulta: url.search,
    com_token: req.headers.token === TOKEN,
    app_iss: req.headers['app-iss'] ?? null,
    corpo: multipart ? { multipart: true, bytes: corpoBruto.length, arquivo: /name="arquivo"/.test(corpoBruto.toString('latin1')) } : corpo
  })

  // login
  if (partes[0] === 'login' && partes.length === 1) {
    if (req.method !== 'POST') return responder(res, 405, { mensagem: 'Método não suportado' })
    if (corpo?.email !== EMAIL_FALSO || corpo?.senha !== SENHA_FALSA)
      return responder(res, 403, { mensagem: 'Email ou Senha inválido.', retorno: null })
    return responder(res, 200, { empresaId: 'emp-teste-1', usuarioId: 'usr-1', token: TOKEN, empresasVinculadas: EMPRESAS })
  }
  if (req.headers.token !== TOKEN) return responder(res, 401, { mensagem: 'Sessão expirada' })
  if (partes[0] !== 'empresas' || !EMPRESAS.some((e) => e._id === partes[1]))
    return responder(res, 404, { mensagem: 'Rota não encontrada' })
  const emp = partes[1]
  const [recurso, obraId, sub, relId, item, itemId] = partes.slice(2)
  const metodo = req.method

  if (recurso === 'obras-em-andamento' && metodo === 'GET') return responder(res, 200, estado.obras[emp])
  if (recurso === 'equipamentos' && !obraId) {
    if (metodo === 'GET') return responder(res, 200, estado.equipamentos[emp])
    if (metodo === 'POST') {
      if (!corpo?.descricao) return responder(res, 400, { mensagem: 'Informe a descrição' })
      const novo = { ...corpo, _id: `eqp-${randomUUID().slice(0, 8)}` }
      estado.equipamentos[emp].push(novo)
      return responder(res, 200, novo)
    }
  }
  if (recurso === 'mao-de-obra' && metodo === 'GET')
    return responder(res, 200, { categorias: [{ _id: 'cat-1', descricao: 'Operação' }], padrao: estado.maoDeObra[emp], personalizada: [] })
  if (recurso === 'mao-de-obra-padrao' && metodo === 'POST') {
    if (!corpo?.descricao) return responder(res, 400, { mensagem: 'Informe a descrição' })
    const novo = { ...corpo, _id: `mdo-${randomUUID().slice(0, 8)}` }
    estado.maoDeObra[emp].push(novo)
    return responder(res, 200, novo)
  }
  if (recurso !== 'obras') return responder(res, 404, { mensagem: 'Rota não encontrada' })
  const obra = estado.obras[emp].find((o) => o._id === obraId)
  if (!obra) return responder(res, 404, { mensagem: 'Obra não encontrada' })
  if (sub === 'modelos-de-relatorios' && metodo === 'GET') return responder(res, 200, estado.modelos[obraId] ?? [])
  if (sub !== 'relatorios') return responder(res, 404, { mensagem: 'Rota não encontrada' })
  const todos = estado.relatorios[obraId]

  if (!relId) {
    if (metodo === 'GET') {
      const ordem = url.searchParams.get('ordem') === 'asc' ? 1 : -1
      const limite = Math.max(1, Math.min(100, Number(url.searchParams.get('limite') ?? 10) || 10))
      const ini = url.searchParams.get('dataInicio')
      const fim = url.searchParams.get('dataFim')
      const lista = todos
        .filter((r) => (!ini || dataIso(r.data) >= ini) && (!fim || dataIso(r.data) <= fim))
        .sort((a, b) => (dataIso(a.data) < dataIso(b.data) ? -ordem : dataIso(a.data) > dataIso(b.data) ? ordem : (a.numero - b.numero) * ordem))
        .slice(0, limite)
      return responder(res, 200, lista.map(resumo))
    }
    if (metodo === 'POST') {
      const iso = dataIso(corpo?.data)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso ?? '')) return responder(res, 400, { mensagem: 'Data inválida' })
      const modelo = obra.modelosDeRelatorios.find((m) => m._id === corpo?.modeloDeRelatorioId)
      if (!modelo) return responder(res, 400, { mensagem: 'Modelo de relatório não encontrado' })
      const jaTem = todos.find((r) => dataIso(r.data) === iso)
      if (jaTem && url.searchParams.get('criar-novo') !== 'true') return responder(res, 200, { ...resumo(jaTem), relatorioJaExiste: true })
      const numero = todos.reduce((m, r) => Math.max(m, r.numero), 0) + 1
      const r = novoRelatorio(obraId, modelo._id, numero, iso)
      todos.push(r)
      return responder(res, 200, r)
    }
    return responder(res, 405, { mensagem: 'Método não suportado' })
  }

  const rel = todos.find((r) => r._id === relId)
  if (!rel) return responder(res, 404, { mensagem: 'Relatório não encontrado' })
  if (!item) {
    if (metodo === 'GET') return responder(res, 200, rel)
    if (metodo === 'PUT') {
      if (!corpo || typeof corpo !== 'object') return responder(res, 400, { mensagem: 'Corpo vazio' })
      // como lá: com salvarItem=false o PUT não mexe nas atividades nem nas ocorrências (têm rota própria)
      const { atividades: _a, ocorrencias: _o, comentarios: _c, galeriaDeFotos: _g, _id: _i, numero: _n, ...resto } = corpo
      Object.assign(rel, resto)
      return responder(res, 200, { ...resumo(rel), dataAtualizada: false })
    }
    if (metodo === 'DELETE') {
      todos.splice(todos.indexOf(rel), 1)
      return responder(res, 200, { ok: true })
    }
    return responder(res, 405, { mensagem: 'Método não suportado' })
  }

  const colecao = { atividade: ['atividades', 'tarefaId'], ocorrencia: ['ocorrencias', '_id'], comentario: ['comentarios', '_id'] }[item]
  if (colecao) {
    const [campo, chaveId] = colecao
    const lista = rel[campo]
    if (!itemId && metodo === 'POST') {
      if (!corpo?.descricao) return responder(res, 400, { mensagem: 'Informe a descrição' })
      const novo = { ...corpo, [chaveId]: corpo[chaveId] || randomUUID() }
      if (item === 'comentario') novo.dataHora = new Date().toISOString()
      lista.push(novo)
      return responder(res, 200, novo)
    }
    const i = lista.findIndex((x) => x[chaveId] === itemId)
    if (i < 0) return responder(res, 404, { mensagem: 'Item não encontrado' })
    if (metodo === 'PUT') {
      lista[i] = { ...lista[i], ...corpo, [chaveId]: itemId }
      return responder(res, 200, lista[i])
    }
    if (metodo === 'DELETE') {
      lista.splice(i, 1)
      return responder(res, 200, { ok: true })
    }
    return responder(res, 405, { mensagem: 'Método não suportado' })
  }

  if (item === 'fotos') {
    const desc = url.searchParams.get('descricao')
    if (!itemId && metodo === 'POST') {
      if (!multipart || !/name="arquivo"/.test(corpoBruto.toString('latin1')))
        return responder(res, 400, { mensagem: 'Envie a foto no campo "arquivo"' })
      estado.fotos += 1
      const foto = {
        arquivo: `foto-${estado.fotos}.jpg`,
        descricao: desc || null,
        url: `https://fotos.exemplo.invalido/foto-${estado.fotos}.jpg`,
        urlMiniatura: `https://fotos.exemplo.invalido/mini-foto-${estado.fotos}.jpg`,
        tamanho: corpoBruto.length
      }
      rel.galeriaDeFotos.push(foto)
      return responder(res, 200, foto)
    }
    const i = rel.galeriaDeFotos.findIndex((f) => f.arquivo === itemId)
    if (i < 0) return responder(res, 404, { mensagem: 'Foto não encontrada' })
    if (metodo === 'PUT') {
      if (desc !== null) rel.galeriaDeFotos[i].descricao = desc
      return responder(res, 200, rel.galeriaDeFotos[i])
    }
    if (metodo === 'DELETE') {
      rel.galeriaDeFotos.splice(i, 1)
      return responder(res, 200, { ok: true })
    }
  }
  return responder(res, 404, { mensagem: 'Rota não encontrada' })
}

/**
 * Sobe a API falsa. Devolve o servidor, a lista das chamadas recebidas e o estado (obras, cadastros e relatórios),
 * para o roteiro conferir o que chegou.
 */
export function iniciarApiFalsa(porta = PORTA_PADRAO, host = '0.0.0.0') {
  const chamadas = []
  const estado = estadoInicial()
  const servidor = createServer((req, res) => {
    const pedacos = []
    req.on('data', (c) => pedacos.push(c))
    req.on('end', () => tratar(req, res, Buffer.concat(pedacos), estado, chamadas))
  })
  return new Promise((ok, falha) => {
    servidor.once('error', falha)
    servidor.listen(porta, host, () =>
      ok({ servidor, chamadas, estado, fechar: () => new Promise((f) => servidor.close(() => f())) })
    )
  })
}

if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  const porta = Number(process.argv[2] ?? PORTA_PADRAO)
  iniciarApiFalsa(porta).then(() =>
    console.log(`API falsa do sistema de diário de obra na porta ${porta} (conta ${EMAIL_FALSO} / ${SENHA_FALSA})`)
  )
}
