-- 0081 — Prontidão da obra de conserva. (A 0080 é a do envio das medidas ao SIGA.)
--
-- A obra de conserva não tem planilha de venda com composição, cronograma nem linha de base: o que ela precisa
-- para lançar é outro, e obra_prontidao passa a responder pela modalidade. Etapas da conserva:
--   frentes       contratos e frentes de serviço (pendente sem frente ativa; aviso em frente sem serviço)
--   medicao       serviços e a forma de medir (pendente sem serviço; aviso em serviço fora das frentes)
--   equipes       como em qualquer obra
--   locais        eixos com lados e traçado (pendente sem eixo, ou sem lados quando algum serviço pede o lado;
--                 aviso em eixo sem lados ou sem traçado quando algum serviço pede o lado ou a posição do celular)
--   equipamentos  equipamentos com apelido (pendente quando há frente por equipamento e nenhum equipamento ativo;
--                 aviso em equipamento sem equipe)
--   transporte, campo, siga e producao: como em qualquer obra. Em obra ligada ao SIGA, o serviço de frente sem
--   vínculo com um serviço de lá entra como pendência (o lançamento dele é recusado).
-- A obra de modalidade 'obra' responde exatamente como antes.

create or replace function public.obra_prontidao(_obra_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
declare
  v_plano record;
  v_ref uuid;
  v_ref_vigente boolean;
  etapas jsonb := '[]'::jsonb;
  n int; n2 int; n3 int; itens jsonb; v_ultima date;
  v_aponta boolean;
  v_siga boolean;
  v_conserva boolean;
  n4 int; n5 int; itens2 jsonb; v_txt text;
begin
  if not public.chamada_autorizada(_obra_id, 'ver') then
    raise exception 'Sem acesso a esta obra' using errcode = '42501';
  end if;
  select aponta_encarregado, modalidade = 'conserva' into v_aponta, v_conserva from obras where id = _obra_id;
  v_conserva := coalesce(v_conserva, false);

  if not v_conserva then
    -- 1. planilha de venda
    select count(*) into n from item_orcamentario where obra_id = _obra_id and tipo = 'receita';
    select count(*) into n2 from item_orcamentario r
     where r.obra_id = _obra_id and r.tipo = 'receita'
       and not exists (select 1 from item_orc_alocacao a where a.receita_id = r.id);
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'descricao', descricao) order by ordem, codigo), '[]')
      into itens from (select r.id, r.codigo, r.descricao, r.ordem from item_orcamentario r
                        where r.obra_id = _obra_id and r.tipo = 'receita'
                          and not exists (select 1 from item_orc_alocacao a where a.receita_id = r.id)
                        order by r.ordem, r.codigo limit 30) x;
    etapas := etapas || jsonb_build_object(
      'chave', 'orcamento', 'titulo', 'Planilha de venda',
      'situacao', case when n = 0 then 'pendente' when n2 > 0 then 'aviso' else 'ok' end,
      'resumo', case when n = 0 then 'Importe a planilha orçamentária da obra.'
                     when n2 > 0 then n2 || ' de ' || n || ' itens da planilha não estão em nenhum serviço: não entram em custo, plano nem produção.'
                     else 'Itens: ' || n || ', todos dentro de serviços.' end,
      'rota', '/orcamento/obra/plan-orc', 'itens', itens);

    -- 2. serviços com composição (sem ela o serviço não tem custo nem produção e some do lançamento)
    select count(*) into n from item_orcamentario where obra_id = _obra_id and tipo = 'servico_grupo' and indireto_id is null;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'descricao', descricao) order by ordem, codigo), '[]'), count(*)
      into itens, n2
      from (select i.id, i.codigo, i.descricao, i.ordem from item_orcamentario i
             where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null
               and (i.servico_id is null
                    or not (exists (select 1 from cpu c where c.servico_id = i.servico_id)
                            or exists (select 1 from servico_cpu_link l where l.servico_id = i.servico_id)))) x;
    etapas := etapas || jsonb_build_object(
      'chave', 'composicoes', 'titulo', 'Serviços com composição',
      'situacao', case when n = 0 then 'pendente' when n2 > 0 then 'pendente' else 'ok' end,
      'resumo', case when n = 0 then 'Agrupe os itens da planilha em serviços.'
                     when n2 > 0 then n2 || ' de ' || n || ' serviços sem composição: sem custo, sem produção por dia e fora da lista de lançamento.'
                     else 'Serviços: ' || n || ', todos com composição.' end,
      'rota', case when n = 0 then '/orcamento/obra/plan-orc' else '/orcamento/servicos' end, 'itens', itens);
  else
    -- conserva 1. contratos e frentes de serviço
    select count(*) into n from obra_contrato where obra_id = _obra_id and ativo;
    select count(*) into n2 from obra_frente where obra_id = _obra_id and ativa;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', nome) order by ordem, nome), '[]'), count(*)
      into itens, n3
      from obra_frente f
     where f.obra_id = _obra_id and f.ativa
       and not exists (select 1 from obra_frente_servico fs where fs.frente_id = f.id);
    etapas := etapas || jsonb_build_object(
      'chave', 'frentes', 'titulo', 'Contratos e frentes de serviço',
      'situacao', case when n2 = 0 then 'pendente' when n3 > 0 then 'aviso' else 'ok' end,
      'resumo', case when n2 = 0 then 'Cadastre os contratos e as frentes de serviço da obra.'
                     when n3 > 0 then n3 || ' de ' || n2 || ' frentes sem serviço: não aparecem no lançamento.'
                     else 'Frentes: ' || n2 || '; contratos: ' || n || '.' end,
      'rota', '/acompanhamento/conserva/cadastro', 'itens', itens);

    -- conserva 2. serviços e a forma de medir
    select count(*) into n from item_orcamentario
     where obra_id = _obra_id and tipo = 'servico_grupo' and indireto_id is null and servico_id is not null;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'descricao', descricao) order by ordem, codigo), '[]'), count(*)
      into itens, n2
      from (select i.id, i.codigo, i.descricao, i.ordem from item_orcamentario i
             where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null and i.servico_id is not null
               and not exists (select 1 from obra_frente_servico fs join obra_frente f on f.id = fs.frente_id
                                where fs.item_orcamentario_id = i.id and f.ativa)) x;
    select string_agg(rotulo || ': ' || qtd, '; ' order by ord) into v_txt
      from (select case m when 'extensao_largura' then 'extensão × largura' when 'extensao' then 'extensão'
                          when 'dimensoes' then 'dimensões' when 'contagem' then 'contagem' else 'quantidade' end as rotulo,
                   count(*) as qtd,
                   case m when 'extensao_largura' then 1 when 'extensao' then 2 when 'dimensoes' then 3
                          when 'contagem' then 4 else 5 end as ord
              from (select coalesce(p.modo_medicao, 'quantidade') as m
                      from item_orcamentario i
                      left join servico_parametro p on p.item_orcamentario_id = i.id
                     where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null
                       and i.servico_id is not null) s
             group by m) g;
    etapas := etapas || jsonb_build_object(
      'chave', 'medicao', 'titulo', 'Serviços e forma de medir',
      'situacao', case when n = 0 then 'pendente' when n2 > 0 then 'aviso' else 'ok' end,
      'resumo', case when n = 0 then 'Cadastre os serviços da obra com a unidade e a forma de medir de cada um.'
                     when n2 > 0 then n2 || ' de ' || n || ' serviços fora das frentes: não aparecem no lançamento por frente.'
                     else 'Serviços: ' || n || ' (' || v_txt || ').' end,
      'rota', '/acompanhamento/conserva/cadastro', 'itens', itens);
  end if;

  -- 3. equipes (a obra que não aponta o encarregado no lançamento não é cobrada por equipe sem encarregado)
  select count(*), count(*) filter (where encarregado_id is null and v_aponta) into n, n2
    from equipe where obra_id = _obra_id and ativo and not is_sistema;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', nome) order by ordem, nome), '[]') into itens
    from equipe where obra_id = _obra_id and ativo and not is_sistema and encarregado_id is null and v_aponta;
  etapas := etapas || jsonb_build_object(
    'chave', 'equipes', 'titulo', 'Equipes e encarregados',
    'situacao', case when n = 0 then 'pendente' when n2 > 0 then 'aviso' else 'ok' end,
    'resumo', case when n = 0 and v_aponta then 'Cadastre as equipes da obra e o encarregado de cada uma.'
                   when n = 0 then 'Cadastre as equipes da obra.'
                   when n2 > 0 then n2 || ' de ' || n || ' equipes sem encarregado: o lançamento pede o encarregado à mão.'
                   when not v_aponta then 'Equipes: ' || n || '. O lançamento pede só a equipe.'
                   else 'Equipes: ' || n || ', todas com encarregado.' end,
    'rota', '/acompanhamento/equipes', 'itens', itens);

  if not v_conserva then
    -- 4. locais (eixos e áreas): exigidos quando algum serviço pede local ou quando o plano usa quantidades por local
    select count(*) into n from obra_trecho where obra_id = _obra_id;
    select count(*) into n2 from servico_parametro where obra_id = _obra_id and exige_local;
    etapas := etapas || jsonb_build_object(
      'chave', 'locais', 'titulo', 'Locais da obra',
      'situacao', case when n > 0 then 'ok' when n2 > 0 then 'pendente' else 'opcional' end,
      'resumo', case when n > 0 then 'Locais: ' || n || ' (eixos e áreas).'
                     when n2 > 0 then 'Serviços que exigem local no lançamento: ' || n2 || ', mas a obra não tem locais.'
                     else 'Opcional: cadastre os eixos e as áreas para planejar e lançar por estaca.' end,
      'rota', '/planejamento/trechos', 'itens', '[]'::jsonb);

    -- 5. plano: o plano em edição ou, sem ele, a referência; serviços sem tarefa ou com quantidade a menos
    select p.* into v_plano from planejamento p where p.obra_id = _obra_id and not p.is_baseline order by p.created_at desc limit 1;
    if v_plano.id is null then
      select p.* into v_plano from planejamento p where p.id = public.planejamento_referencia(_obra_id);
    end if;
    if v_plano.id is null then
      etapas := etapas || jsonb_build_object(
        'chave', 'plano', 'titulo', 'Plano com todos os serviços', 'situacao', 'pendente',
        'resumo', 'Crie o plano em edição com a data de início da obra.',
        'rota', '/planejamento/cronograma', 'itens', '[]'::jsonb);
    else
      select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'descricao', descricao,
                                                   'planejado', planejado, 'orcado', orcado) order by ordem, codigo), '[]'),
             count(*)
        into itens, n
        from (select i.id, i.codigo, i.descricao, i.ordem, coalesce(i.quantidade_referencia, 0) as orcado,
                     coalesce((select sum(t.quantidade_alocada) from planejamento_tarefa t
                                where t.planejamento_id = v_plano.id and t.item_orcamentario_id = i.id), 0) as planejado
                from item_orcamentario i
               where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null and i.servico_id is not null) x
       where planejado < orcado - 0.0005;
      etapas := etapas || jsonb_build_object(
        'chave', 'plano', 'titulo', 'Plano com todos os serviços',
        'situacao', case when n > 0 then 'pendente' else 'ok' end,
        'resumo', case when n > 0 then 'Serviços com quantidade fora do plano "' || v_plano.nome || '": ' || n || '.'
                       else 'Plano "' || v_plano.nome || '" cobre a quantidade de todos os serviços.' end,
        'rota', '/planejamento/cronograma', 'itens', itens, 'plano_id', v_plano.id);

      -- 6. cronograma calculado (só o plano em edição muda; a linha de base é travada já calculada)
      etapas := etapas || jsonb_build_object(
        'chave', 'cronograma', 'titulo', 'Cronograma calculado',
        'situacao', case when v_plano.is_baseline or (v_plano.calculo_rev is not distinct from v_plano.dados_rev and not v_plano.recalculo_pendente)
                         then 'ok' else 'pendente' end,
        'resumo', case when v_plano.is_baseline then 'Linha de base travada já calculada.'
                       when v_plano.calculo_rev is null then 'O plano "' || v_plano.nome || '" ainda não foi calculado: abra o cronograma.'
                       when v_plano.calculo_rev is distinct from v_plano.dados_rev or v_plano.recalculo_pendente
                         then 'O plano "' || v_plano.nome || '" mudou desde o último cálculo: abra o cronograma para recalcular.'
                       else 'Datas do plano "' || v_plano.nome || '" em dia com os dados.' end,
        'rota', '/planejamento/cronograma', 'itens', '[]'::jsonb);
    end if;

    -- 7. linha de base vigente (régua do previsto)
    v_ref := public.planejamento_referencia(_obra_id);
    select vigente into v_ref_vigente from planejamento where id = v_ref;
    etapas := etapas || jsonb_build_object(
      'chave', 'linha_base', 'titulo', 'Linha de base vigente',
      'situacao', case when v_ref is null then 'pendente' when not v_ref_vigente then 'aviso' else 'ok' end,
      'resumo', case when v_ref is null then 'Trave o plano como linha de base e torne-a vigente: sem ela não há previsto.'
                     when not v_ref_vigente then 'Sem linha de base vigente: o previsto usa a última que foi vigente.'
                     else 'Previsto pela linha de base "' || (select nome from planejamento where id = v_ref) || '".' end,
      'rota', '/planejamento/cronograma', 'itens', '[]'::jsonb);
  else
    -- conserva 4. locais: eixos com os lados e o traçado
    select count(*), count(*) filter (where lado_rotulos is null), count(*) filter (where geometry_campo is null)
      into n, n2, n3
      from obra_trecho where obra_id = _obra_id and tipo = 'eixo';
    select count(*) filter (where pede_lado), count(*) filter (where pede_gps) into n4, n5
      from servico_parametro where obra_id = _obra_id;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', descricao) order by ordem, nome), '[]') into itens
      from (select t.id, t.ordem, t.nome,
                   t.nome || ' (' || concat_ws(' e ',
                     case when t.lado_rotulos is null and n4 > 0 then 'sem lados' end,
                     case when t.geometry_campo is null and n5 > 0 then 'sem traçado' end) || ')' as descricao
              from obra_trecho t
             where t.obra_id = _obra_id and t.tipo = 'eixo'
               and ((t.lado_rotulos is null and n4 > 0) or (t.geometry_campo is null and n5 > 0))) x;
    etapas := etapas || jsonb_build_object(
      'chave', 'locais', 'titulo', 'Locais com eixo e lados',
      'situacao', case when n = 0 or (n4 > 0 and n2 = n) then 'pendente'
                       when (n4 > 0 and n2 > 0) or (n5 > 0 and n3 > 0) then 'aviso' else 'ok' end,
      'resumo', case when n = 0 then 'Cadastre as rodovias (eixos) da obra, com os lados e o traçado.'
                     when n4 > 0 and n2 = n then 'Serviços que pedem o lado: ' || n4 || ', mas nenhum eixo tem os lados cadastrados.'
                     when (n4 > 0 and n2 > 0) or (n5 > 0 and n3 > 0) then concat_ws(' ',
                       case when n4 > 0 and n2 > 0 then n2 || ' de ' || n || ' eixos sem os lados: não recebem lançamento de serviço que pede o lado.' end,
                       case when n5 > 0 and n3 > 0 then n3 || ' de ' || n || ' eixos sem traçado: o app não calcula o km pela posição do celular.' end)
                     else 'Eixos: ' || n || '; com lados: ' || (n - n2) || '; com traçado: ' || (n - n3) || '.' end,
      'rota', '/planejamento/trechos', 'itens', itens);

    -- conserva 5. equipamentos com apelido (o que a frente por equipamento escolhe no lançamento)
    select count(*), count(*) filter (where equipe_id is null) into n, n2
      from obra_equipamento where obra_id = _obra_id and ativo;
    select count(*) into n3 from obra_frente where obra_id = _obra_id and ativa and executor = 'equipamento';
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', apelido) order by apelido), '[]') into itens
      from obra_equipamento where obra_id = _obra_id and ativo and equipe_id is null;
    etapas := etapas || jsonb_build_object(
      'chave', 'equipamentos', 'titulo', 'Equipamentos da obra',
      'situacao', case when n = 0 and n3 > 0 then 'pendente' when n = 0 then 'opcional'
                       when n2 > 0 then 'aviso' else 'ok' end,
      'resumo', case when n = 0 and n3 > 0 then 'Frentes que lançam por equipamento: ' || n3 || ', mas a obra não tem equipamento com apelido.'
                     when n = 0 then 'Opcional: cadastre os equipamentos da obra com o apelido usado no campo.'
                     when n2 > 0 then n2 || ' de ' || n || ' equipamentos sem equipe: o lançamento pede a equipe à mão.'
                     else 'Equipamentos: ' || n || ', todos com equipe.' end,
      'rota', '/acompanhamento/conserva/cadastro', 'itens', itens);
  end if;

  -- 8. lançamento por viagens: origens e destinos que fecham a DMT
  select count(*) into n from servico_parametro where obra_id = _obra_id and modo_lancamento = 'viagens';
  if n > 0 then
    select count(*) into n2 from transporte_local where obra_id = _obra_id and ativo;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', nome) order by nome), '[]'), count(*) into itens, n3
      from transporte_local l
     where l.obra_id = _obra_id and l.ativo and l.tipo <> 'pista'
       and (l.trecho_id is null or l.estaca_acesso_m is null)
       and not exists (select 1 from transporte_rota r where r.origem_id = l.id or r.destino_id = l.id);
    etapas := etapas || jsonb_build_object(
      'chave', 'transporte', 'titulo', 'Origens e destinos das viagens',
      'situacao', case when n2 = 0 or n3 > 0 then 'pendente' else 'ok' end,
      'resumo', case when n2 = 0 then 'Serviços lançados por viagens: ' || n || ', mas a obra não tem origens e destinos.'
                     when n3 > 0 then 'Locais sem estaca de acesso nem distância fixa: ' || n3 || '; a viagem com eles é recusada no campo.'
                     else 'Origens e destinos: ' || n2 || ', todos com DMT calculável.' end,
      'rota', '/acompanhamento/transporte', 'itens', itens);
  end if;

  -- 9. quem lança no campo
  select count(*) into n from obra_permissoes op join profiles p on p.id = op.user_id
   where op.obra_id = _obra_id and p.ativo and p.role = 'apontador';
  etapas := etapas || jsonb_build_object(
    'chave', 'campo', 'titulo', 'Apontadores no app de campo',
    'situacao', case when n > 0 then 'ok' else 'opcional' end,
    'resumo', case when n > 0 then 'Apontadores com acesso à obra: ' || n || '.'
                   else 'Opcional: libere a obra para os apontadores que lançam pelo app de campo.' end,
    'rota', '/gerencial/usuarios', 'itens', '[]'::jsonb);

  -- 10. vínculo com o SIGA (só em obra ligada a um projeto de lá)
  v_siga := exists (select 1 from integracao_obra where obra_id = _obra_id);
  if v_siga then
    select count(*) filter (where tipo = 'servico'), count(*) into n, n2 from vw_siga_pendencias where obra_id = _obra_id;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', descricao) order by ord), '[]') into itens
      from (select tipo || ':' || externo_id as id,
                   case tipo when 'servico' then 'Serviço' when 'equipe' then 'Equipe'
                             when 'encarregado' then 'Encarregado' else 'Local' end
                   || ': ' || coalesce(externo_nome, externo_id::text) || ' (lançamentos: ' || lancamentos || ')' as descricao,
                   row_number() over (order by (tipo = 'servico') desc, lancamentos desc, externo_id) as ord
              from vw_siga_pendencias where obra_id = _obra_id
             order by 3 limit 30) x;
    -- conserva: o serviço de frente sem serviço do SIGA ligado não lança (a trava da produção recusa)
    n4 := 0; itens2 := '[]'::jsonb;
    if v_conserva then
      select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', descricao) order by ordem, codigo), '[]'), count(*)
        into itens2, n4
        from (select i.id, i.ordem, i.codigo, 'Serviço sem vínculo: ' || i.descricao as descricao
                from item_orcamentario i
               where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null
                 and exists (select 1 from obra_frente_servico fs join obra_frente f on f.id = fs.frente_id
                              where fs.item_orcamentario_id = i.id and f.ativa)
                 and not exists (select 1 from integracao_de_para d
                                  where d.obra_id = _obra_id and d.tipo = 'servico' and d.interno_id = i.id
                                    and not d.ignorado)) x;
    end if;
    etapas := etapas || jsonb_build_object(
      'chave', 'siga', 'titulo', 'Vínculo com o SIGA',
      'situacao', case when n > 0 or n4 > 0 then 'pendente' when n2 > 0 then 'aviso' else 'ok' end,
      'resumo', case when n4 > 0 then 'Serviços das frentes sem serviço do SIGA ligado: ' || n4 || '; o lançamento deles é recusado.'
                     when n > 0 then 'Serviços do SIGA sem vínculo: ' || n || '; a produção deles não entra no previsto e realizado.'
                     when n2 > 0 then 'Equipes, encarregados ou locais do SIGA sem vínculo: ' || n2 || '.'
                     else 'Tudo que veio do SIGA está vinculado.' end,
      'rota', '/acompanhamento/siga', 'itens', itens2 || itens);
  end if;

  -- 11. produção
  select count(*), max(data) into n, v_ultima from acompanhamento_producao where obra_id = _obra_id;
  etapas := etapas || jsonb_build_object(
    'chave', 'producao', 'titulo', 'Produção lançada',
    'situacao', case when n > 0 then 'ok' else 'pendente' end,
    'resumo', case when n > 0 then 'Lançamentos: ' || n || '; o último em ' || to_char(v_ultima, 'DD/MM/YYYY') || '.'
                   when v_siga then 'Nenhuma produção veio do SIGA ainda.'
                   else 'Nenhuma produção lançada ainda.' end,
    'rota', case when v_siga then '/acompanhamento/siga' when v_conserva then '/acompanhamento/conserva'
                 else '/acompanhamento/lancar' end, 'itens', '[]'::jsonb);

  return jsonb_build_object(
    'etapas', etapas,
    'pendentes', (select count(*) from jsonb_array_elements(etapas) e where e->>'situacao' = 'pendente'),
    'avisos', (select count(*) from jsonb_array_elements(etapas) e where e->>'situacao' = 'aviso'));
end
$$;
