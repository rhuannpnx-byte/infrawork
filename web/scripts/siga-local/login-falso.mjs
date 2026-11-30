// Tela de login de mentira do SIGA, para o stack local: aceita os usuários da cópia local com a senha "senha-certa".
// Imita o que o login de verdade faz e que o app precisa tratar (lido no código do SIGA web):
//   - tira os espaços das pontas e junta os repetidos antes de comparar;
//   - aceita, para qualquer usuário, a senha de suporte (prefixo fixo + data de hoje);
//   - responde com `type` ("warning" na senha errada, "error" na falha do sistema: usuário "quebrado").
//   node login-falso.mjs [porta]
import { createServer } from 'node:http'

const PORTA = Number(process.argv[2] ?? 5599)
const USUARIOS = new Set(['apontador01', 'chefe', 'desligado', 'fantasma', 'quebrado'])
const semEspacoRepetido = (t) =>
  t
    .split(' ')
    .filter((p) => p.length > 0)
    .join(' ')
const hoje = () => new Date().toISOString().slice(0, 10).replaceAll('-', '')
createServer((req, res) => {
  const partes = []
  req.on('data', (c) => partes.push(c))
  req.on('end', () => {
    const corpo = Buffer.concat(partes).toString('utf8')
    const campo = (nome) =>
      corpo.match(new RegExp(`name="${nome}"\\r\\n\\r\\n([^\\r]*)`))?.[1] ?? ''
    const login = semEspacoRepetido(campo('login_login'))
    const senha = semEspacoRepetido(campo('login_senha'))
    const pedido =
      req.method === 'POST' &&
      req.url === '/action/action.php' &&
      campo('metodo') === 'AutenticarAcesso'
    let resposta = { code: 1, type: 'warning', message: 'Senha incorreta', closeModal: false }
    if (pedido && login === 'quebrado')
      resposta = {
        code: 1,
        type: 'error',
        message: 'Ocorreu uma falha no sistema.',
        closeModal: false
      }
    else if (pedido && USUARIOS.has(login) && (senha === 'senha-certa' || senha === `sw${hoje()}`))
      resposta = { code: 1030 }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(resposta))
  })
}).listen(PORTA, '0.0.0.0', () => console.log('login falso do SIGA na porta', PORTA))
