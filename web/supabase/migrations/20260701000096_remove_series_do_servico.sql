-- 0096: o painel do serviço foi retirado (08/12/2026) e as telas voltaram à versão anterior. Sai a função de leitura
-- que só ele usava (0095); nada mais no web, no app de campo ou no MCP a chama.

drop function if exists public.acompanhamento_series(uuid);
