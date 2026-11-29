// Tela de login de mentira do SIGA, para o stack local: aceita os usuários da cópia local com a senha "senha-certa".
//   node login-falso.mjs [porta]
import { createServer } from 'node:http'

const PORTA = Number(process.argv[2] ?? 5599)
const USUARIOS = new Set(['apontador01', 'chefe', 'desligado', 'fantasma'])
createServer((req, res) => {
  const partes = []
  req.on('data', (c) => partes.push(c))
  req.on('end', () => {
    const corpo = Buffer.concat(partes).toString('utf8')
    const campo = (nome) => corpo.match(new RegExp(`name="${nome}"\\r\\n\\r\\n([^\\r]*)`))?.[1] ?? ''
    const ok =
      req.method === 'POST' &&
      req.url === '/action/action.php' &&
      campo('metodo') === 'AutenticarAcesso' &&
      USUARIOS.has(campo('login_login')) &&
      campo('login_senha') === 'senha-certa'
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(ok ? { code: 1030 } : { code: 1, message: 'Senha incorreta' }))
  })
}).listen(PORTA, '0.0.0.0', () => console.log('login falso do SIGA na porta', PORTA))
