// Gera `src/lib/__fixtures__/eixos-br060-br452.json`, o arquivo de teste dos eixos reais da conserva (BR-060 e BR-452
// da cópia local da 6.508), como `campo_eixos` devolveria depois de gravar os marcos de km das placas por
// `trecho_marcos_salvar`. Tudo numa transação desfeita no fim (rollback): o banco local não muda.
// A pasta dos marcos tem `marcos-BR-060.json` e `marcos-BR-452.json` ([{ km, lat, lng }], tirados do KMZ do cliente).
//   node scripts/gerar-fixture-eixos.mjs <pasta dos marcos> src/lib/__fixtures__/eixos-br060-br452.json
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const [PASTA, SAIDA] = process.argv.slice(2)
const marcos = (br) =>
  JSON.parse(readFileSync(`${PASTA}/marcos-${br}.json`, 'utf8')).map((m) => ({ km: m.km, lat: m.lat, lng: m.lng }))
const lit = (v) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`
const sqlTexto = `
begin;
select public.trecho_marcos_salvar(t.id, case t.nome when 'BR-060' then ${lit(marcos('BR-060'))} else ${lit(marcos('BR-452'))} end)
  from obra_trecho t join obras o on o.id = t.obra_id where o.codigo = '6.508' and t.nome in ('BR-060', 'BR-452');
select jsonb_agg(jsonb_build_object(
         'nome', t.nome,
         'lado_rotulos', case t.nome when 'BR-060' then '{"LD":"Sul","CC":"Canteiro central","LE":"Norte"}'::jsonb
                                    else '{"LD":"Leste","CC":"Canteiro central","LE":"Oeste"}'::jsonb end,
         'marcador_valor_inicial', t.marcador_valor_inicial,
         'unidade_espaco_padrao', t.unidade_espaco_padrao,
         'trecho_id', t.id,
         'versao', public.fn_eixo_versao(t.id),
         'passo_m', (t.geometry_campo->>'passo_m')::numeric,
         'pontos', t.geometry_campo->'pontos',
         'comprimento_m', t.comprimento_m,
         'geometry_comprimento_m', t.geometry_comprimento_m,
         'geometry_sentido', t.geometry_sentido,
         'marcos', coalesce((
           select jsonb_agg(jsonb_build_object('km', m.km, 'dist_m', m.dist_m, 'posicao_m', m.posicao_m) order by m.dist_m, m.km)
             from public.obra_trecho_marco m
            where m.trecho_id = t.id and m.posicao_m between -0.005 and t.comprimento_m + 0.005), '[]'::jsonb))
       order by t.nome)
  from obra_trecho t join obras o on o.id = t.obra_id where o.codigo = '6.508' and t.nome in ('BR-060', 'BR-452');
rollback;`
const out = execFileSync('docker', ['exec', '-i', 'supabase_db_infrawork-web', 'psql', '-U', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1'], {
  input: sqlTexto,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
const linha = out.split('\n').find((l) => l.startsWith('[{'))
if (!linha) throw new Error(`sem resposta: ${out.slice(0, 500)}`)
const eixos = JSON.parse(linha)
// as placas (km, lat, lng) como vieram, para o teste conferir por uma conta independente da projeção
for (const e of eixos) e.placas = marcos(e.nome).map((m) => [m.km, m.lat, m.lng])
writeFileSync(SAIDA, JSON.stringify(eixos))
for (const e of eixos)
  console.log(e.nome, 'pontos', e.pontos.length, 'marcos', e.marcos.length, 'comprimento', e.comprimento_m, 'versao', e.versao)
console.log('bytes', Buffer.byteLength(JSON.stringify(eixos)))
