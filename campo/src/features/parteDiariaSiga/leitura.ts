import type {
  ConfigParteDiariaDto,
  ContextoParteDiaria,
  ContratoDoMes,
  ContratoMes,
  DiaMve,
  EquipeParte,
  LinhaEppSiga,
  LinhaMveSiga,
  ModoParteDiaria,
  MveParte,
  MvesParteDiaria,
  ObraParte,
  PacoteParteDiaria,
  ResumoDiaMve,
  ServicoParteDto,
  SessaoParte,
} from './tipos'

/**
 * Respostas da função `siga-campo` → os tipos que o app usa. Lógica pura.
 *
 * O servidor é quem manda, mas o app não pode quebrar em campo por um campo que faltou ou veio de outro jeito: lista
 * que não veio entra vazia, número que veio em texto vira número e item sem o mínimo (o id, o tipo) é deixado de fora.
 */

type Bruto = Record<string, unknown>

const objeto = (v: unknown): Bruto =>
  v != null && typeof v === 'object' && !Array.isArray(v) ? (v as Bruto) : {}
const itens = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const texto = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
const sim = (v: unknown): boolean => v === true || v === 'S'
function numero(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}
const presentes = <T>(lista: (T | null)[]): T[] => lista.filter((x): x is T => x != null)

export function lerModo(v: unknown): ModoParteDiaria {
  return v === 'simulacao' || v === 'ligada' ? v : 'desligada'
}

function lerSessao(v: unknown): SessaoParte {
  const s = objeto(v)
  return {
    usuarioId: numero(s.usuarioId),
    perfil: texto(s.perfil),
    admin: sim(s.admin),
    chefeSessaoId: numero(s.chefeSessaoId),
  }
}

export function lerMve(v: unknown): MveParte | null {
  const m = objeto(v)
  const id = numero(m.id)
  const tipo = m.tipo
  if (id == null || (tipo !== 'M' && tipo !== 'M+C' && tipo !== 'E')) return null
  const mveTp = m.mveTp
  return {
    id,
    prefixo: texto(m.prefixo),
    marca: texto(m.marca),
    modelo: texto(m.modelo),
    subgrupo: texto(m.subgrupo),
    tipo,
    mveTp: mveTp === 'M' || mveTp === 'V' || mveTp === 'E' ? mveTp : null,
    medicaoGerada: sim(m.medicaoGerada),
    qtdMovimentacao: numero(m.qtdMovimentacao) ?? 0,
  }
}

export function lerObra(v: unknown): ObraParte | null {
  const o = objeto(v)
  const id = numero(o.id)
  if (id == null) return null
  return {
    id,
    codigo: texto(o.codigo) ?? String(id),
    nome: texto(o.nome),
    projetoId: numero(o.projetoId),
    projetoCmve: sim(o.projetoCmve),
  }
}

export function lerServico(v: unknown): ServicoParteDto | null {
  const s = objeto(v)
  const id = numero(s.id)
  if (id == null) return null
  return {
    id,
    nome: texto(s.nome) ?? `Serviço ${id}`,
    isento: sim(s.isento),
    grupoId: numero(s.grupoId),
    grupoNome: texto(s.grupoNome),
    inativo: sim(s.inativo),
  }
}

export function lerEquipe(v: unknown): EquipeParte | null {
  const e = objeto(v)
  const id = numero(e.id)
  if (id == null) return null
  return {
    id,
    nome: texto(e.nome) ?? `Equipe ${id}`,
    encarregadoId: numero(e.encarregadoId),
    encarregadoNome: texto(e.encarregadoNome),
  }
}

function lerContrato(v: unknown): ContratoMes | null {
  if (v == null || typeof v !== 'object') return null
  const c = objeto(v)
  return {
    contratoItemId: numero(c.contratoItemId),
    garantia: numero(c.garantia),
    pup: numero(c.pup),
    formularioMedicao: c.formularioMedicao === 'P' ? 'P' : 'MVE',
    unidade: texto(c.unidade),
    dtInicio: texto(c.dtInicio),
    dtFinal: texto(c.dtFinal),
  }
}

/** Item de contrato do mês, com o projeto dele (sem o número do item não serve). */
function lerContratoDoMes(v: unknown): ContratoDoMes | null {
  const c = objeto(v)
  const contratoItemId = numero(c.contratoItemId)
  if (contratoItemId == null) return null
  return {
    contratoItemId,
    projetoId: numero(c.projetoId),
    projetoCmve: sim(c.projetoCmve),
    servicoId: numero(c.servicoId),
    dtInicio: texto(c.dtInicio),
    dtFinal: texto(c.dtFinal),
    pup: numero(c.pup),
  }
}

function lerLinhaMve(v: unknown): LinhaMveSiga | null {
  const l = objeto(v)
  const sigaMveId = numero(l.sigaMveId)
  const dt = texto(l.dt)
  if (sigaMveId == null || dt == null) return null
  return {
    sigaMveId,
    dt,
    obraId: numero(l.obraId),
    obraCodigo: texto(l.obraCodigo),
    servicoId: numero(l.servicoId),
    servicoNome: texto(l.servicoNome),
    servicoGrupoId: numero(l.servicoGrupoId),
    inicio: numero(l.inicio) ?? 0,
    termino: numero(l.termino) ?? 0,
    chapa: texto(l.chapa),
    equipeId: numero(l.equipeId),
    hInicio: texto(l.hInicio),
    hFim: texto(l.hFim),
  }
}

function lerLinhaEpp(v: unknown): LinhaEppSiga | null {
  const l = objeto(v)
  const sigaEppId = numero(l.sigaEppId)
  const dtInicial = texto(l.dtInicial)
  const dtFinal = texto(l.dtFinal)
  if (sigaEppId == null || dtInicial == null || dtFinal == null) return null
  return {
    sigaEppId,
    obraId: numero(l.obraId),
    obraCodigo: texto(l.obraCodigo),
    servicoId: numero(l.servicoId),
    servicoNome: texto(l.servicoNome),
    dtInicial,
    dtFinal,
    valor: numero(l.valor) ?? 0,
    isento: sim(l.isento),
    pup: numero(l.pup),
  }
}

function lerConfigs(v: unknown): ConfigParteDiariaDto {
  const c = objeto(v)
  return {
    difKm: numero(c.difKm),
    difHora: numero(c.difHora),
    horaInicioFim: numero(c.horaInicioFim),
    diasRetroativo: numero(c.diasRetroativo),
  }
}

const MOTIVOS = ['TRANSFERENCIA', 'MEDICAO_GERADA', 'FORA_CONTRATO', 'OUTRO_CHEFE'] as const
type Motivo = (typeof MOTIVOS)[number]
const lerMotivo = (v: unknown): Motivo | null =>
  (MOTIVOS as readonly unknown[]).includes(v) ? (v as Motivo) : null

function lerDia(v: unknown): DiaMve {
  const d = objeto(v)
  const modo = d.modo
  return {
    modo: modo === 'FRACOES' || modo === 'BLOQUEADO' ? modo : 'DIA_NOVO',
    motivo: lerMotivo(d.motivo),
    message: texto(d.message),
    linhasHoje: presentes(itens(d.linhasHoje).map(lerLinhaMve)),
    horimetroSugerido: numero(d.horimetroSugerido),
    contratoDia: lerContrato(d.contratoDia),
    hodometroTransferenciaNoDia: numero(d.hodometroTransferenciaNoDia),
    hodometroTransferenciaDiaSeguinte: numero(d.hodometroTransferenciaDiaSeguinte),
  }
}

/** `parte_diaria_mves` */
export function lerMves(corpo: unknown): MvesParteDiaria {
  const r = objeto(corpo)
  const dt = texto(r.dt) ?? ''
  return {
    modo: lerModo(r.modo),
    hoje: texto(r.hoje) ?? '',
    dt,
    mes: texto(r.mes) ?? dt.slice(0, 7),
    sessao: lerSessao(r.sessao),
    items: presentes(itens(r.items).map(lerMve)),
  }
}

/** `parte_diaria_contexto`. null quando a resposta não diz de que tipo é o equipamento (não dá para lançar com ela). */
export function lerContexto(corpo: unknown): ContextoParteDiaria | null {
  const r = objeto(corpo)
  const mve = lerMve(r.mve)
  const dt = texto(r.dt)
  if ((r.tipo !== 'MVE' && r.tipo !== 'EPP') || !mve || !dt) return null
  const transferencia = objeto(r.transferencia)
  const transferenciaDt = texto(transferencia.dt)
  const base = {
    modo: lerModo(r.modo),
    hoje: texto(r.hoje) ?? '',
    dt,
    mes: texto(r.mes) ?? dt.slice(0, 7),
    diasNoMes: numero(r.diasNoMes) ?? 30,
    sessao: lerSessao(r.sessao),
    mve,
    contratoMes: lerContrato(r.contratoMes),
    contratos: presentes(itens(r.contratos).map(lerContratoDoMes)),
    transferencia: transferenciaDt ? { id: numero(transferencia.id), dt: transferenciaDt } : null,
    obras: presentes(itens(r.obras).map(lerObra)),
    avisos: itens(r.avisos).filter((a): a is string => typeof a === 'string' && a !== ''),
    bloqueios: presentes(
      itens(r.bloqueios).map((b) => {
        const o = objeto(b)
        const message = texto(o.message)
        return message ? { code: texto(o.code) ?? 'BLOQUEIO', message } : null
      }),
    ),
  }
  if (r.tipo === 'MVE') {
    return {
      ...base,
      tipo: 'MVE',
      configs: lerConfigs(r.configs),
      linhasMes: presentes(itens(r.linhasMes).map(lerLinhaMve)),
      dia: lerDia(r.dia),
    }
  }
  return {
    ...base,
    tipo: 'EPP',
    linhasMes: presentes(itens(r.linhasMes).map(lerLinhaEpp)),
    valorRealizadoMes: numero(r.valorRealizadoMes) ?? 0,
    // só não deixa inserir quando o servidor diz que não
    podeInserir: r.podeInserir !== false,
    motivo: lerMotivo(r.motivo),
    message: texto(r.message),
    ultimaDtFinalOutroChefe: texto(r.ultimaDtFinalOutroChefe),
  }
}

const lerIds = (v: unknown): number[] => presentes(itens(v).map(numero))

function lerMapa<T>(v: unknown, ler: (item: unknown) => T): Record<string, T> {
  const saida: Record<string, T> = {}
  for (const [chave, valor] of Object.entries(objeto(v))) saida[chave] = ler(valor)
  return saida
}

function lerResumo(v: unknown): ResumoDiaMve {
  const r = objeto(v)
  const f = r.formularioMedicao
  return {
    horimetroSugerido: numero(r.horimetroSugerido),
    formularioMedicao: f === 'MVE' || f === 'P' ? f : null,
    linhasHoje: numero(r.linhasHoje) ?? 0,
  }
}

/** `parte_diaria_pacote` */
export function lerPacote(corpo: unknown): PacoteParteDiaria {
  const r = objeto(corpo)
  const dt = texto(r.dt) ?? ''
  const ontem = objeto(r.resumoOntem)
  const ontemDt = texto(ontem.dt)
  return {
    modo: lerModo(r.modo),
    hoje: texto(r.hoje) ?? '',
    dt,
    mes: texto(r.mes) ?? dt.slice(0, 7),
    mves: presentes(itens(r.mves).map(lerMve)),
    obras: presentes(itens(r.obras).map(lerObra)),
    servicos: presentes(itens(r.servicos).map(lerServico)),
    universais: lerIds(r.universais),
    servicosPorSubgrupo: lerMapa(r.servicosPorSubgrupo, lerIds),
    servicosPorObra: lerMapa(r.servicosPorObra, lerIds),
    subgrupoPorMve: lerMapa(r.subgrupoPorMve, numero),
    equipesPorProjeto: lerMapa(r.equipesPorProjeto, (v) => presentes(itens(v).map(lerEquipe))),
    resumoDia:
      r.resumoDia != null && typeof r.resumoDia === 'object'
        ? lerMapa(r.resumoDia, lerResumo)
        : null,
    resumoOntem: ontemDt ? { dt: ontemDt, porMve: lerMapa(ontem.porMve, lerResumo) } : null,
  }
}

/** Lista `{ items }` das leituras de obras, serviços e equipes. */
export function lerItens<T>(corpo: unknown, ler: (item: unknown) => T | null): T[] {
  return presentes(itens(objeto(corpo).items).map(ler))
}
