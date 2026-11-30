// Senhas que o app não pode repassar para a tela de login do SIGA.
//
// Quem confere a senha do apontador é o próprio SIGA (`sys_login`, método `AutenticarAcesso`). Lido no código dele em
// 29/11/2026: além da senha do usuário, essa tela aceita uma senha de suporte que muda com a data e vale para
// QUALQUER usuário. Se ela chegasse lá vinda daqui, abriria no app a conta de qualquer pessoa do SIGA. Por isso ela é
// recusada antes, como senha errada. Arquivo sem dependências, para o teste do web poder importá-lo.

/** O SIGA tira os espaços das pontas e junta os repetidos de todo valor digitado, antes de comparar. */
const semEspacos = (texto: string): string => texto.replace(/\s+/g, '')

/**
 * O SIGA decifra, antes de usar, todo valor que esteja no formato cifrado dele: o texto em base64 que, decodificado,
 * começa e termina com "@". Uma senha nesse formato chegaria lá como outra coisa, que daqui não dá para saber qual é.
 * A decodificação imita a do PHP, que ignora o que não é do alfabeto do base64.
 */
export function estaNoFormatoCifradoDoSiga(texto: string): boolean {
  const limpo = texto.replace(/[^A-Za-z0-9+/]/g, '')
  const util = limpo.slice(0, limpo.length - (limpo.length % 4 === 1 ? 1 : 0))
  if (util.length < 2) return false
  try {
    const decodificado = atob(util + '='.repeat((4 - (util.length % 4)) % 4))
    return decodificado.startsWith('@') && decodificado.endsWith('@')
  } catch {
    return false
  }
}

/** A senha de suporte do SIGA (qualquer data), ou um valor que o SIGA decifraria antes de conferir. */
export function senhaQueNaoVaiAoSiga(senha: string): boolean {
  if (estaNoFormatoCifradoDoSiga(senha)) return true
  return /^sw\d{8}$/i.test(semEspacos(senha))
}
