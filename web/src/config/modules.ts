import type { ModuleConfig } from '@/types/module'

/**
 * Catálogo de módulos do app: a única fonte da navegação. A barra de módulos (ícones), o menu do módulo (páginas),
 * a busca, os atalhos "g + letra" e o título da aba do navegador saem daqui. Página nova entra num `sections`.
 */

/**
 * Prefixos de rota renderizados SEM o chrome (rail/sidebar/abas) — ex.: a tela
 * de lançamento de produção em celular.
 */
export const BARE_ROUTE_PREFIXES: string[] = ['/lancar']

export const MODULES: ModuleConfig[] = [
  {
    key: 'gerencial',
    title: 'Gerencial',
    icon: 'shield',
    shortcut: 'g g',
    routePrefix: '/gerencial',
    category: 'system',
    requiredRoles: ['god', 'adm', 'engenheiro'],
    sections: [
      {
        title: 'CADASTROS',
        items: [
          {
            icon: 'building-2',
            label: 'Empresas',
            route: '/gerencial/empresas',
            requiredRoles: ['god']
          },
          { icon: 'users', label: 'Usuários', route: '/gerencial/usuarios' },
          {
            icon: 'folder',
            label: 'Obras',
            route: '/gerencial/obras',
            requiredRoles: ['god', 'adm']
          },
          {
            icon: 'truck',
            label: 'Frota',
            route: '/gerencial/frota'
          },
          {
            icon: 'plug',
            label: 'Integrações',
            route: '/gerencial/integracoes',
            requiredRoles: ['god', 'adm']
          }
        ]
      },
      {
        title: 'CONFIGURAÇÕES',
        requiredRoles: ['god', 'adm'],
        items: [
          {
            icon: 'key-round',
            label: 'Permissões',
            route: '/gerencial/permissoes',
            requiredRoles: ['god', 'adm']
          },
          {
            icon: 'palette',
            label: 'Layout',
            route: '/gerencial/layout',
            requiredRoles: ['god', 'adm']
          }
        ]
      }
    ]
  },
  {
    key: 'orcamento',
    title: 'Orçamento',
    icon: 'calculator',
    shortcut: 'g o',
    routePrefix: '/orcamento',
    category: 'engineering',
    // a obra de conserva não usa o orçamento: o preço fica no contrato
    ocultoNaModalidade: ['conserva'],
    requiredRoles: ['god', 'adm', 'engenheiro', 'apoio'],
    sections: [
      {
        title: 'OBRA',
        items: [
          {
            icon: 'layout-dashboard',
            label: 'Visão geral',
            route: '/orcamento/obra',
            ocultoNaModalidade: ['biblioteca'],
            requiresObra: true
          },
          {
            icon: 'list-tree',
            label: 'Planilha orçamentária',
            route: '/orcamento/obra/plan-orc',
            ocultoNaModalidade: ['biblioteca'],
            requiresObra: true
          },
          {
            icon: 'trending-up',
            label: 'Lucratividade',
            route: '/orcamento/obra/lucratividade',
            ocultoNaModalidade: ['biblioteca'],
            requiresObra: true
          }
        ]
      },
      {
        title: 'ALTERAÇÕES DO CONTRATO',
        items: [
          {
            icon: 'file-plus',
            label: 'Aditivos',
            route: '/orcamento/obra/aditivos',
            ocultoNaModalidade: ['biblioteca'],
            requiresObra: true
          },
          {
            icon: 'percent',
            label: 'Reajustes',
            route: '/orcamento/obra/reajustes',
            ocultoNaModalidade: ['biblioteca'],
            requiresObra: true
          },
          {
            icon: 'file-lock',
            label: 'Planilha inicial',
            route: '/orcamento/obra/planilha-inicial',
            ocultoNaModalidade: ['biblioteca'],
            requiresObra: true
          }
        ]
      },
      {
        title: 'CATÁLOGOS DA OBRA',
        items: [
          {
            icon: 'package',
            label: 'Recursos',
            route: '/orcamento/recursos',
            requiresObra: true
          },
          {
            icon: 'list-tree',
            label: 'Serviços',
            route: '/orcamento/servicos',
            requiresObra: true
          },
          {
            icon: 'calculator',
            label: 'Composições',
            route: '/orcamento/composicoes',
            requiresObra: true
          },
          {
            icon: 'briefcase',
            label: 'Indireto',
            route: '/orcamento/obra/indireto',
            ocultoNaModalidade: ['biblioteca'],
            requiresObra: true
          },
          {
            icon: 'percent',
            label: 'Taxas',
            route: '/orcamento/taxas',
            ocultoNaModalidade: ['biblioteca'],
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio'],
            nivelMinimo: { modulo: 'orcamento', nivel: 'editar' }
          }
        ]
      },
      {
        // as equipes padrão da empresa, para trazer para a obra (0117); dentro da biblioteca, a faixa do topo volta
        title: 'EMPRESA',
        items: [
          {
            icon: 'library-big',
            label: 'Biblioteca de equipes',
            route: '/orcamento/biblioteca',
            ocultoNaModalidade: ['biblioteca']
          }
        ]
      }
    ]
  },
  {
    key: 'planejamento',
    title: 'Planejamento',
    icon: 'calendar',
    shortcut: 'g p',
    routePrefix: '/planejamento',
    category: 'engineering',
    // a biblioteca de equipes só tem o cadastro do orçamento
    ocultoNaModalidade: ['biblioteca'],
    requiredRoles: ['god', 'adm', 'engenheiro', 'apoio'],
    sections: [
      {
        title: 'GERAL',
        items: [
          {
            icon: 'layout-dashboard',
            label: 'Visão geral',
            route: '/planejamento',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true
          },
          {
            icon: 'chart-gantt',
            label: 'Cronograma',
            route: '/planejamento/cronograma',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true
          }
        ]
      },
      {
        title: 'CONFIGURAÇÃO',
        items: [
          {
            icon: 'sliders-horizontal',
            label: 'Parametrização',
            route: '/planejamento/parametrizacao',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true
          },
          {
            icon: 'calendar-days',
            label: 'Calendário',
            route: '/planejamento/calendario',
            requiresObra: true
          },
          {
            icon: 'users',
            label: 'Equipes',
            route: '/planejamento/equipes',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true
          },
          {
            icon: 'route',
            label: 'Locais',
            route: '/planejamento/trechos',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true
          },
          // obra de conserva, na ordem em que se monta: o calendário, os locais (com as quantidades) e o cadastro dos
          // serviços, e a parametrização (contratos, tipos de equipe com os serviços, organograma e tipos de demanda)
          {
            icon: 'route',
            label: 'Locais e serviços',
            route: '/planejamento/trechos',
            modalidade: ['conserva'],
            requiresObra: true
          },
          {
            icon: 'sliders-horizontal',
            label: 'Parametrização',
            route: '/planejamento/parametrizacao',
            modalidade: ['conserva'],
            requiresObra: true
          }
        ]
      },
      {
        // obra de conserva: o que se repete toda semana (as demandas do cliente distribuídas às equipes e a
        // programação semanal de cada equipe), depois da configuração de que dependem
        title: 'ROTINAS',
        items: [
          {
            icon: 'clipboard-check',
            label: 'Demandas',
            route: '/planejamento/rotinas/demandas',
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio'],
            requer: 'conserva',
            modalidade: ['conserva']
          },
          {
            icon: 'calendar-range',
            label: 'Programação',
            route: '/planejamento/rotinas/programacao',
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio'],
            requer: 'conserva',
            modalidade: ['conserva']
          },
          {
            icon: 'list-ordered',
            label: 'Fila das equipes',
            route: '/planejamento/rotinas/fila',
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio'],
            requer: 'conserva',
            modalidade: ['conserva']
          }
        ]
      },
      {
        title: 'ANÁLISE',
        items: [
          {
            icon: 'chart-spline',
            label: 'Tempo-caminho',
            route: '/planejamento/tempo-caminho',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true
          },
          {
            icon: 'trending-up',
            label: 'Curva S',
            route: '/planejamento/curva-s',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true
          },
          {
            icon: 'bar-chart-3',
            label: 'Histograma de recursos',
            route: '/planejamento/recursos',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true
          },
          {
            icon: 'git-compare',
            label: 'Comparar planos',
            route: '/planejamento/comparar',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true
          }
        ]
      }
    ]
  },
  {
    key: 'acompanhamento',
    title: 'Acompanhamento',
    icon: 'activity',
    shortcut: 'g a',
    routePrefix: '/acompanhamento',
    category: 'engineering',
    alerta: 'alertas-da-obra',
    // a biblioteca de equipes só tem o cadastro do orçamento
    ocultoNaModalidade: ['biblioteca'],
    requiredRoles: ['god', 'adm', 'engenheiro', 'apoio', 'cliente'],
    sections: [
      {
        title: 'OBRA',
        items: [
          // Itens SEM requiredRoles são visíveis ao Cliente (Calendário, Fotos e mapa,
          // Previsto e realizado, e a Produção, em Controles). Os demais excluem 'cliente'
          // explicitamente — ambiente do cliente é só acompanhamento da obra.
          {
            icon: 'gauge',
            label: 'Dashboard',
            route: '/acompanhamento',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio']
          },
          {
            icon: 'calendar-days',
            label: 'Calendário',
            route: '/acompanhamento/calendario',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true
          },
          {
            icon: 'trending-up',
            label: 'Valor agregado',
            route: '/acompanhamento/valor-agregado',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio']
          },
          {
            icon: 'map-pin',
            label: 'Fotos e mapa',
            route: '/acompanhamento/fotos',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true
          },
          {
            icon: 'scale',
            label: 'Previsto e realizado',
            route: '/acompanhamento/comparativo',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true
          },
          {
            icon: 'bar-chart-3',
            label: 'Performance',
            route: '/acompanhamento/performance',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio']
          }
        ]
      },
      {
        // O que se lança e se confere no dia a dia. O lançamento de produção é um modal da página Produção.
        title: 'CONTROLES',
        items: [
          {
            icon: 'list-checks',
            label: 'Produção',
            route: '/acompanhamento/producao',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true
          },
          {
            icon: 'truck',
            label: 'Viagens',
            route: '/acompanhamento/viagens',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio']
          },
          {
            icon: 'package',
            label: 'Estoque',
            route: '/acompanhamento/estoque',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio']
          },
          {
            // só para empresa com o SIGA: fichas de carreteiro e partes diárias enviadas pelo app de campo
            icon: 'clipboard-pen',
            label: 'Lançamentos no SIGA',
            route: '/acompanhamento/siga-lancamentos',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio'],
            requer: 'integracao_siga'
          }
        ]
      },
      {
        // obra de conserva (contrato recorrente): só com a capacidade da empresa e a obra nessa modalidade. O cliente
        // da obra entra na seção só pelo Diário e pelas Fotos e mapa (as outras entradas têm os papéis delas)
        title: 'CONSERVA',
        requiredRoles: ['god', 'adm', 'engenheiro', 'apoio', 'cliente'],
        items: [
          {
            // programação cumprida, atendimento das demandas, deslocamento, equipes e o diagrama da rodovia
            icon: 'gauge',
            label: 'Dashboard',
            route: '/acompanhamento/conserva/painel',
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio'],
            requer: 'conserva',
            modalidade: ['conserva']
          },
          {
            // o mapa com os aparelhos das equipes, as demandas e a programação, agora ou na linha do tempo; só com a
            // posição dos aparelhos ligada para a empresa
            icon: 'locate-fixed',
            label: 'Posições',
            route: '/acompanhamento/conserva/posicoes',
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio'],
            requer: 'posicao_aparelhos',
            modalidade: ['conserva']
          },
          {
            // quem abriu a jornada no app em cada dia: a selfie da equipe e o efetivo lançado (o que vai ao diário);
            // só com a abertura de jornada ligada para a empresa
            icon: 'user-check',
            label: 'Jornada das equipes',
            route: '/acompanhamento/conserva/jornadas',
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio'],
            requer: 'jornada_equipes',
            modalidade: ['conserva']
          },
          {
            // as tarefas iniciadas pelas equipes no app: o tempo efetivo, as pausas e a produção de cada uma; só com
            // a tarefa em andamento ligada para a empresa
            icon: 'timer',
            label: 'Tempo de execução',
            route: '/acompanhamento/conserva/tempos',
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio'],
            requer: 'execucao_tarefas',
            modalidade: ['conserva']
          },
          {
            icon: 'tractor',
            label: 'Lançamentos',
            route: '/acompanhamento/conserva',
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio'],
            requer: 'conserva',
            modalidade: ['conserva']
          },
          {
            // o diário vale para qualquer obra; a entrada fica na conserva por enquanto (a rota abre também na obra
            // que já tem diário). O cliente da obra lê os aprovados e baixa o PDF. Com o conector do sistema de diário,
            // quem edita o Acompanhamento vê também a aba do envio.
            icon: 'notebook-pen',
            label: 'Diário',
            route: '/acompanhamento/conserva/diario',
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio', 'cliente'],
            requer: 'conserva',
            modalidade: ['conserva']
          },
          {
            // na obra de conserva, as fotos e os alertas ficam junto do dia a dia (nas outras, em Obra e Administração)
            icon: 'map-pin',
            label: 'Fotos e mapa',
            route: '/acompanhamento/fotos',
            requiresObra: true,
            modalidade: ['conserva']
          },
          {
            icon: 'alert-triangle',
            label: 'Alertas',
            route: '/acompanhamento/alertas',
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio'],
            modalidade: ['conserva']
          }
        ]
      },
      {
        title: 'ADMINISTRAÇÃO',
        requiredRoles: ['god', 'adm', 'engenheiro', 'apoio'],
        items: [
          {
            icon: 'users',
            label: 'Equipes e encarregados',
            route: '/acompanhamento/equipes',
            // na conserva as equipes e os encarregados são montados no organograma (Planejamento › Parametrização)
            ocultoNaModalidade: ['conserva'],
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio']
          },
          {
            icon: 'map-pinned',
            label: 'Origens e destinos',
            route: '/acompanhamento/transporte',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio']
          },
          {
            icon: 'alert-triangle',
            label: 'Alertas',
            route: '/acompanhamento/alertas',
            ocultoNaModalidade: ['conserva'],
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio']
          },
          {
            // só para empresa cuja produção vem do SIGA
            icon: 'plug',
            label: 'Vínculo com o SIGA',
            route: '/acompanhamento/siga',
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio'],
            nivelMinimo: { modulo: 'acompanhamento', nivel: 'editar' },
            requer: 'integracao_siga'
          },
          {
            icon: 'clipboard-pen',
            label: 'Lançamentos no SIGA',
            route: '/acompanhamento/siga-lancamentos',
            requiresObra: true,
            requiredRoles: ['god', 'adm', 'engenheiro', 'apoio'],
            requer: 'integracao_siga',
            modalidade: ['conserva']
          }
        ]
      }
    ]
  }
]

/** Início: módulo sem páginas (não abre o menu do módulo). */
export const MODULO_INICIO: ModuleConfig = {
  key: 'home',
  title: 'Início',
  icon: 'home',
  shortcut: 'g h',
  routePrefix: '/',
  sections: []
}

/** Grupos da barra de módulos, de cima para baixo, separados por uma linha. */
export const GRUPOS_BARRA: { key: string; modulos: string[] }[] = [
  { key: 'inicio', modulos: ['home'] },
  { key: 'obra', modulos: ['orcamento', 'planejamento', 'acompanhamento'] },
  { key: 'sistema', modulos: ['gerencial'] }
]

export function getModuleByRoute(pathname: string): ModuleConfig | undefined {
  return MODULES.find((m) => pathname.startsWith(m.routePrefix))
}

export function getModuleByKey(key: string): ModuleConfig | undefined {
  return MODULES.find((m) => m.key === key)
}

export function isBareRoute(pathname: string): boolean {
  return BARE_ROUTE_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'))
}
