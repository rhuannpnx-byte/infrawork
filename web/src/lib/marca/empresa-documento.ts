/**
 * A identidade visual de uma empresa para documento impresso (PDF e planilha): o nome, a logo (ou o ícone, sem logo) e a cor
 * de destaque já ajustada para ler sobre o papel. Vem do Layout da empresa dona da obra (`empresa_marca`, 0097), não
 * da marca de quem está usando: o administrador geral que exporta pela obra de um cliente gera o documento do cliente.
 * Sem layout cadastrado, vale o padrão do sistema.
 */
import iconePadrao from '@/assets/infrawork-icon.png'
import { supabase } from '@/lib/supabase/client'
import { ACENTO_PADRAO, oklchCss, oklchParaHex, tonsDaMarca } from './cores'
import { comoDataUrl, NOME_PADRAO, pastaDaMarca } from './local'

export interface MarcaDoDocumento {
  /** o nome da empresa (ou do sistema) */
  nome: string
  /** logo horizontal para fundo claro, em data URL */
  logo: string | null
  /** ícone quadrado, em data URL (vai quando não há logo) */
  icone: string | null
  /** cor de destaque no papel, em oklch() */
  acento: string
  /** a mesma cor em '#rrggbb' (planilha do Excel) */
  acentoHex: string
}

interface LinhaMarca {
  nome: string
  cor: string
  versao: string
  logo: boolean
}

const URL_SUPABASE = import.meta.env.VITE_SUPABASE_URL as string

const imagem = (url: string): Promise<string | null> => comoDataUrl(url).catch(() => null)

/** A cor de destaque no papel: o acento do tema claro (contraste conferido sobre fundo claro). */
export function acentoNoPapel(
  cor: string | null | undefined
): Pick<MarcaDoDocumento, 'acento' | 'acentoHex'> {
  const tons = cor ? tonsDaMarca(cor) : null
  const o = tons?.claro.accent ?? ACENTO_PADRAO
  return { acento: oklchCss(o), acentoHex: oklchParaHex(o) }
}

export async function marcaDoDocumento(
  empresaId: string | null | undefined
): Promise<MarcaDoDocumento> {
  let linha: LinhaMarca | null = null
  if (empresaId) {
    const { data } = await supabase
      .from('empresa_marca')
      .select('nome, cor, versao, logo')
      .eq('empresa_id', empresaId)
      .maybeSingle()
    linha = (data as LinhaMarca | null) ?? null
  }
  if (!linha || !empresaId)
    return {
      nome: NOME_PADRAO,
      logo: null,
      icone: await imagem(iconePadrao),
      ...acentoNoPapel(null)
    }
  const pasta = pastaDaMarca(URL_SUPABASE, empresaId, linha.versao)
  const logo = linha.logo ? await imagem(`${pasta}/logo.png`) : null
  return {
    nome: linha.nome,
    logo,
    icone: logo ? null : await imagem(`${pasta}/icone-512.png`),
    ...acentoNoPapel(linha.cor)
  }
}
