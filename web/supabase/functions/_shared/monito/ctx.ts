// A conexão com o SIGA da requisição em curso, para o código portado do Monito.
// Lá existe um pool único (um SIGA só). Aqui cada empresa tem a sua credencial e cada requisição abre a sua
// conexão; o AsyncLocalStorage entrega essa conexão a `pool()` sem misturar requisições que rodam ao mesmo tempo.

import { AsyncLocalStorage } from 'node:async_hooks'
import type mysql from 'npm:mysql2@3.11.5/promise'

const emCurso = new AsyncLocalStorage<mysql.Connection>()

/** Roda `f` com `con` como a conexão do SIGA de tudo que for chamado dentro dela. */
export function comConexao<T>(con: mysql.Connection, f: () => Promise<T>): Promise<T> {
  return emCurso.run(con, f)
}

/** A conexão da requisição (no Monito, o pool). */
export function pool(): mysql.Connection {
  const con = emCurso.getStore()
  if (!con) throw new Error('Sem conexão com o SIGA neste contexto')
  return con
}

/** Transação na conexão da requisição: confirma se `fn` termina, desfaz se ela falha. */
export async function withTransaction<T>(fn: (conn: mysql.Connection) => Promise<T>): Promise<T> {
  const conn = pool()
  await conn.beginTransaction()
  try {
    const resultado = await fn(conn)
    await conn.commit()
    return resultado
  } catch (err) {
    await conn.rollback().catch(() => undefined)
    throw err
  }
}

/** A hora do servidor do SIGA, como o `NOW()` dele a escreve: é a que vai em *_cadastrador_dh. */
export async function agoraNoSiga(conn: mysql.Connection): Promise<string> {
  const [linhas] = await conn.query("SELECT DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s') AS agora")
  return String((linhas as Array<{ agora: string }>)[0].agora)
}
