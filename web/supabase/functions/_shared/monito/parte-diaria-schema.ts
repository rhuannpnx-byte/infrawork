// Portado do Monito Mobile (backend/src/schemas/parteDiaria.ts). Mantido o mais próximo possível do original, para as regras
// continuarem sendo as mesmas que já gravam no SIGA em produção; mudou só o encanamento (imports e conexão). A equipe
// passou a ser obrigatória em toda linha, como o SIGA web exige ao salvar a grade do mês: ver `equipeId`.
import { z } from 'npm:zod@3.23.8';

/**
 * Payloads do `POST /sync/parte-diaria/mve` e `/epp` (ESTUDO §6.3/6.4, só inserção).
 * Datas 'YYYY-MM-DD'; horas 'HH:MM' estritas (§3.5 #6).
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

export const linhaMveSchema = z.object({
  id: z.string().uuid(),
  obraId: z.number().int().positive(),
  servicoExecutadoId: z.number().int().positive(),
  /**
   * Obrigatória em toda linha (principal e fração). O formato ainda aceita vazio de propósito: quem cobra é a regra
   * (`validarLinhaMve`), para a recusa voltar com a linha e o campo e o app reabrir nele.
   */
  equipeId: z.number().int().positive().nullable().optional(),
  /** Número da ficha de papel (só MVE "M+C"). */
  ficha: z.string().max(10).nullable().optional(),
  /** Informativo — o servidor recalcula o início (sugerido + encadeado). */
  medicaoInicio: z.number().nullable().optional(),
  medicaoTermino: z.number().nonnegative(),
  chapa: z.string().regex(/^\d{1,10}$/).nullable().optional(),
  hInicio: z.string().regex(HORA),
  hFim: z.string().regex(HORA),
  observacao: z.string().max(2000).nullable().optional(),
});

export const lancamentoMveSchema = z.object({
  id: z.string().uuid(),
  mveId: z.number().int().positive(),
  dtMovimentacao: z.string().regex(ISO_DATE),
  capturedAt: z.string().datetime({ offset: true }),
  /** DIA_NOVO = hoje sem linha no SIGA (1ª linha principal); FRACOES = todas são frações. */
  modo: z.enum(['DIA_NOVO', 'FRACOES']),
  /** O início que o operador viu no contexto (formulário MVE). Divergência → 409. */
  horimetroInicialEsperado: z.number().nullable().optional(),
  linhas: z.array(linhaMveSchema).min(1).max(10),
});

export const lancamentoEppSchema = z.object({
  id: z.string().uuid(),
  mveId: z.number().int().positive(),
  obraId: z.number().int().positive(),
  servicoExecutadoId: z.number().int().positive(),
  dtInicial: z.string().regex(ISO_DATE),
  dtFinal: z.string().regex(ISO_DATE),
  observacao: z.string().max(2000).nullable().optional(),
  capturedAt: z.string().datetime({ offset: true }),
});

export type LinhaMveDto = z.infer<typeof linhaMveSchema>;
export type LancamentoMveDto = z.infer<typeof lancamentoMveSchema>;
export type LancamentoEppDto = z.infer<typeof lancamentoEppSchema>;
