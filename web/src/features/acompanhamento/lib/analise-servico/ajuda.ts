// Os textos do botão (i) de cada conceito do painel do serviço. Cópia idêntica no web e no app (veja tipos.ts).

export type Conceito =
  | 'atraso_previsto'
  | 'acumulado'
  | 'periodo'
  | 'produtividade'
  | 'ponte'
  | 'dia_parado'
  | 'ja_concluido'
  | 'dia_a_mais'
  | 'equipe'
  | 'plano_x_meta'
  | 'meta_das_equipes'
  | 'rendimento'
  | 'ritmo'
  | 'media'
  | 'meta'
  | 'situacao'
  | 'perda'
  | 'rendimento_por_dono'

export const AJUDA: Record<Conceito, { titulo: string; texto: string }> = {
  atraso_previsto: {
    titulo: 'Atraso previsto',
    texto:
      'Quantos dias depois do fim da linha de base o serviço termina se mantiver a média dos últimos 15 dias. A conta anda só pelos dias em que o serviço pode trabalhar: os dias programados no plano e, depois do fim previsto, os dias úteis do calendário da obra. A seta mostra quanto o atraso mudou em relação a 15 dias de trabalho atrás.',
  },
  acumulado: {
    titulo: 'Acumulado',
    texto:
      'O executado do início do serviço até o fim do período, contra o que a linha de base previa até a mesma data. O percentual é sobre o total do serviço; o traço marca o previsto.',
  },
  periodo: {
    titulo: 'Período',
    texto:
      'O executado dentro do período escolhido, contra o que a linha de base previa para os mesmos dias. O dia de hoje só entra depois do lançamento.',
  },
  produtividade: {
    titulo: 'Produtividade',
    texto:
      'Produção por equipe por dia trabalhado no período, contra a meta da composição (a produção diária de uma equipe).',
  },
  ponte: {
    titulo: 'Do plano ao real',
    texto:
      'Explica a diferença entre o previsto e o executado no período, em quantidade: primeiro o que se perdeu em dias parados, depois por trabalhar com menos equipes do que o plano e, por fim, no rendimento de quem trabalhou. A soma sempre fecha.',
  },
  dia_parado: {
    titulo: 'Dia parado',
    texto: 'O previsto dos dias programados no plano em que não houve produção.',
  },
  ja_concluido: {
    titulo: 'Já concluído',
    texto: 'O previsto dos dias em que o serviço já estava terminado. Não é perda.',
  },
  dia_a_mais: {
    titulo: 'Dia a mais',
    texto: 'A meta das equipes nos dias com produção que o plano não programava.',
  },
  equipe: {
    titulo: 'Equipe a menos ou a mais',
    texto:
      'O que muda por trabalhar com menos (ou mais) equipes do que o plano previa, nos dias em que houve produção.',
  },
  plano_x_meta: {
    titulo: 'Plano diferente da meta',
    texto:
      'O plano pede por equipe um valor diferente da meta da composição, por causa do coeficiente da tarefa, de dia com jornada parcial ou do fator de produtividade do mês. Não é perda nem ganho: é a diferença entre as duas réguas.',
  },
  meta_das_equipes: {
    titulo: 'Meta das equipes',
    texto:
      'A meta da composição vezes as equipes que trabalharam, somada nos dias com produção. É o que as equipes em campo deveriam ter produzido.',
  },
  rendimento: {
    titulo: 'Rendimento',
    texto: 'A diferença entre o produzido e a meta das equipes que trabalharam.',
  },
  ritmo: {
    titulo: 'Ritmo',
    texto:
      'Cada coluna é um dia de trabalho. O contorno é a meta das equipes que trabalharam; o preenchido é o produzido, um bloco por equipe; o tracejado é o que o plano pede; a linha é a média dos últimos 15 dias. Coluna vazia é dia parado.',
  },
  media: {
    titulo: 'Média de 15 dias',
    texto:
      'A produção dos últimos 15 dias em que o serviço podia trabalhar, dividida por esses dias. Dia parado conta como zero; quebra prevista no plano fica de fora; o dia de hoje só entra depois do lançamento.',
  },
  meta: {
    titulo: 'Meta',
    texto: 'A produção diária da composição do serviço, de uma equipe.',
  },
  situacao: {
    titulo: 'Situação',
    texto:
      'Compara o executado com o previsto até hoje e mostra onde o serviço está. O atraso previsto mostra onde ele termina no ritmo de agora; os dois podem divergir.',
  },
  perda: {
    titulo: 'Perda no período',
    texto:
      'Quanto do previsto do período ficou sem fazer, separado em dia parado, equipe a menos e rendimento.',
  },
  rendimento_por_dono: {
    titulo: 'Rendimento por equipe',
    texto:
      'O degrau Rendimento do período aberto por quem produziu: cada equipe que trabalhou num dia tem a meta de uma equipe. O encarregado leva a parte da meta da equipe proporcional ao que lançou com ela. A soma é o Rendimento.',
  },
}
