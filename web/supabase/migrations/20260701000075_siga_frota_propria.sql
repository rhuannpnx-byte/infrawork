-- 0075: Carreteiro de frota própria do SIGA no app de campo (etapa G3 do plano de 29/11/2026).
-- A ficha de viagens do caminhão próprio não tem cabeçalho no SIGA: as viagens são filhas da linha do dia da Parte
-- Diária. Quando a ficha chega antes da parte diária, o conector a guarda em integracao_documento com o estado
-- 'aguardando' (que já existia) e a grava sozinho quando a linha do dia aparece.
-- Faltava um estado para a espera que termina sem gravar: a ficha que passa 60 dias sem a parte diária do dia (a
-- validade do Monito) ou que o SIGA recusa na hora de anexar (medição do mês gerada, contrato que deixou de valer).
-- Ela passa a 'recusado', com o motivo em resposta->'error', e continua à vista no app e em Lançamentos no SIGA.
-- Nada mais muda: a tabela continua sendo gravada só pelo conector (siga_documento_gravar) e lida por quem acompanha
-- a obra e por quem enviou.

alter table public.integracao_documento
  drop constraint chk_integracao_documento_estado,
  add constraint chk_integracao_documento_estado
    check (estado in ('enviado', 'simulado', 'aguardando', 'recusado'));

comment on column public.integracao_documento.estado is
  'enviado (gravado no SIGA), simulado (conferido, sem gravar), aguardando (ficha de frota própria guardada até a parte diária do dia existir) ou recusado (a espera terminou sem gravar: expirou ou o SIGA recusou; o motivo está em resposta->error).';
