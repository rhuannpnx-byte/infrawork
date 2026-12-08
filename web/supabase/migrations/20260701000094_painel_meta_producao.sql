-- Visão estratégica do app › Produção diária: a meta e o desvio à meta.
--
-- A produção diária (`producao.servicos`) passa a trazer a `meta` de cada serviço: a produção diária da composição
-- (vw_servico_vivo.producao_diaria_qtde), a mesma da coluna Meta da tela Equipes e da aderência do web. É a meta de
-- UMA equipe por dia; o app multiplica pelas equipes que produziram em cada dia (produtividade = composição × equipes).
-- Só a função muda: assinatura, dono e permissões continuam os da base.

create or replace function public.campo_painel(_obra_id uuid) returns jsonb
    language plpgsql stable security definer
    set search_path to 'public'
    as $$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  desde date := hoje - 89;
  v jsonb;
begin
  v := public.campo_painel_base(_obra_id) - 'versao' - 'gerado_em';

  with
  prod as (
    select p.data, p.item_orcamentario_id as s, p.equipe_id as e, p.encarregado_id as n,
           sum(p.quantidade * p.fator_conversao) as q
      from public.acompanhamento_producao p
     where p.obra_id = _obra_id and p.data between desde and hoje and p.item_orcamentario_id is not null
     group by 1, 2, 3, 4
    having sum(p.quantidade * p.fator_conversao) > 0
  )
  select v || jsonb_build_object('producao', jsonb_build_object(
    'desde', desde,
    'dias', coalesce((select jsonb_agg(jsonb_build_object('d', data, 's', s, 'e', e, 'n', n, 'q', round(q, 4))
                                       order by data, s) from prod), '[]'::jsonb),
    'servicos', coalesce((select jsonb_object_agg(i.id, jsonb_build_object(
                                   'codigo', i.codigo, 'descricao', i.descricao, 'unidade', i.unidade_referencia,
                                   'meta', nullif(vv.producao_diaria_qtde, 0)))
                            from public.item_orcamentario i
                            left join public.vw_servico_vivo vv on vv.servico_id = i.servico_id
                           where i.id in (select s from prod)), '{}'::jsonb),
    'equipes', coalesce((select jsonb_object_agg(eq.id, eq.nome)
                           from public.equipe eq where eq.id in (select e from prod)), '{}'::jsonb),
    'encarregados', coalesce((select jsonb_object_agg(enc.id, coalesce(enc.apelido, enc.nome))
                                from public.encarregado enc where enc.id in (select n from prod)), '{}'::jsonb)
  )) into v;

  return v || jsonb_build_object('versao', md5(v::text), 'gerado_em', now());
end $$;
