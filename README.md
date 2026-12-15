# Feriados & Dias Úteis Pro

API em Cloudflare Worker e SDK em JavaScript para consultar feriados do
Brasil, verificar se uma data é dia útil, contar dias úteis, calcular prazos
e vencimentos, listar feriados prolongados e gerar calendário `.ics`.

> **Estado atual: sem deployment vivo conhecido.** Numa varredura somente
> leitura das contas Cloudflare conectadas (2026-12-15) não foi encontrado
> nenhum Worker nem zona de feriados. Portanto **não há host/URL de produção
> para divulgar** e os exemplos abaixo usam um host placeholder. A decisão de
> em qual conta o Worker deve viver — ou de criar um preview numa conta
> livre — está pendente do dono do projeto. Este repositório contém o código;
> ele não prova, por si só, que exista um serviço no ar.

## O que o código faz

- **Feriados nacionais fixos** conforme a Lei 662/1949, a Lei 6.802/1980 e a
  Lei 14.759/2023 (Consciência Negra, a partir de 2024), mais pontos
  facultativos nacionais (Carnaval, Quarta-feira de Cinzas, Corpus Christi,
  vésperas de Natal e Ano Novo, entre outros).
- **Datas móveis** (Carnaval, Sexta-feira Santa, Páscoa e Corpus Christi)
  calculadas pelo algoritmo de Meeus/Jones/Butcher; o ano aceito vai de
  **1900 a 2199**.
- **Feriados estaduais** das 27 UFs e **municipais de 14 capitais** (por
  código IBGE), conforme as tabelas em `feriados-engine.js`.
- **Dia útil civil ou bancário**: no modo `bancario`, fins de semana,
  feriados nacionais, Carnaval (segunda e terça) e Corpus Christi não são
  dias úteis, e os parâmetros `uf`/`ibge` são ignorados.
- **Prazos**: soma ou subtrai N dias úteis (de -5000 a 5000) e lista os
  feriados pulados.
- **Feriados prolongados**: fins de semana de 3 dias e emendas possíveis
  (feriado em terça ou quinta).
- **Calendário iCalendar** (`.ics`, RFC 5545) do ano.

### Limites dos dados (leia antes de usar)

| Dado | Estado |
|---|---|
| Nacionais fixos | Conforme a legislação federal citada acima |
| Datas móveis | Calculadas por algoritmo |
| Estaduais (27 UFs) | **Não verificados** com a legislação de cada UF; cada item sai com `verificado: false` |
| Municipais (14 capitais) | **Não verificados** com a legislação municipal; cada item sai com `verificado: false` |
| Modo bancário | Segue a regra Carnaval + Corpus Christi; **não** foi comparado com a tabela publicada pela ANBIMA |

Quando a resposta inclui feriados estaduais ou municipais, ela traz o campo
`aviso`. Não use esses dados para decisões legais ou financeiras sem
confirmar na fonte oficial. Decretos extraordinários e feriados de municípios
fora das 14 capitais não são cobertos. A rota `GET /api/feriados/cobertura`
lista exatamente o que a base contém.

## Linguagem e estrutura

JavaScript (ES modules), sem dependências declaradas no `package.json`.

| Arquivo | Papel |
|---|---|
| `worker.js` | Worker HTTP: rotas, parâmetros, rate limit em memória, CORS |
| `feriados-engine.js` | Motor de cálculo e tabelas (nacionais, estaduais, municipais) |
| `feriados-pro.js` | SDK cliente (`FeriadosPro`) que chama a API por HTTP |
| `index.html` | Página estática do projeto |
| `test.js` | Testes (`npm test`) |
| `wrangler.toml` | Configuração do Worker (`name = "feriados-pro-api"`) |

## Uso local

```bash
git clone https://github.com/clepta2/feriados-pro.git
cd feriados-pro
npm test
```

O motor funciona offline, sem nenhum host, importando direto do repositório:

```javascript
import { listarFeriados, somarDiasUteis } from './feriados-engine.js';

const sp = listarFeriados(2026, { uf: 'SP', ibge: '3550308' });
const vencimento = somarDiasUteis('2026-11-18', 5, { modo: 'bancario' });
console.log(vencimento.dataFinal);
```

Para rodar o Worker localmente é preciso o Wrangler
(`npx wrangler dev`, com `main = "worker.js"` já definido no
`wrangler.toml`). Publicar (`wrangler deploy`) só deve ser feito pelo dono,
depois de decidir a conta de destino — ver "Estado atual" acima.

### SDK HTTP

O SDK chama uma instância da API; como não há deployment conhecido, informe
explicitamente o `baseUrl` da sua própria instância. **Não confie no
`baseUrl` padrão que está no código**: ele aponta para um host que não foi
localizado na varredura das contas conectadas.

```javascript
import { FeriadosPro } from './feriados-pro.js';

// Placeholder: troque pelo host da sua instância, quando ela existir.
FeriadosPro.configure({ baseUrl: 'https://SEU-HOST-EXEMPLO.invalid' });

const lista = await FeriadosPro.listar(2026, { uf: 'SP', ibge: '3550308' });
const prazo = await FeriadosPro.prazo('2026-11-18', 5, { modo: 'bancario' });
const uteis = await FeriadosPro.contarDiasUteis('2026-01-01', '2026-12-31', { uf: 'SP' });
```

Métodos do SDK: `listar`, `consultarData`, `hoje`, `proximos`,
`contarDiasUteis`, `prazo`, `prolongados` e `urlCalendarioIcs`.

## Rotas HTTP

Parâmetros comuns (query string): `uf` (ex.: `SP`), `ibge` (código do
município, ex.: `3550308`; `municipio` também é aceito), `modo`
(`civil` | `bancario`), `bancario=true` (equivalente a `modo=bancario`) e
`sabadoUtil=true` (sábado conta como dia útil no modo civil).

| Método | Rota | Descrição |
|---|---|---|
| GET | `/health` (também `/`, `/status`, `/api/feriados/health`) | Estado do serviço e lista de rotas |
| GET | `/api/feriados/cobertura` | UFs e capitais cobertas, com o `aviso` de dados não verificados |
| GET | `/api/feriados/:ano` | Feriados e pontos facultativos do ano; `facultativos=false` omite os facultativos. Sem `:ano`, usa o ano atual (Brasília) |
| GET | `/api/feriados/hoje` | Se hoje (horário de Brasília) é dia útil |
| GET | `/api/feriados/data/:data` | Consulta uma data (`AAAA-MM-DD` ou `DD-MM-AAAA`); alias `/api/feriados/dia-util/:data` |
| GET | `/api/feriados/proximos` | Próximos feriados; `quantidade` de 1 a 50 (padrão 5), `aPartirDe`, `facultativos=true` |
| GET | `/api/feriados/dias-uteis` | Conta dias úteis entre `inicio` e `fim` (inclusivo, intervalo máximo de 30 anos); alias `/api/feriados/contar` |
| GET | `/api/feriados/prazo` | Soma `dias` dias úteis a `data` (negativo subtrai; padrão: hoje); alias `/api/feriados/somar` |
| GET | `/api/feriados/prolongados/:ano` | Feriados prolongados e emendas possíveis do ano |
| GET | `/api/feriados/:ano/calendario.ics` | Calendário iCalendar do ano (`text/calendar`) |

Exemplos (host placeholder — não é um endereço real):

```bash
curl "https://SEU-HOST-EXEMPLO.invalid/api/feriados/2026?uf=SP&ibge=3550308"
curl "https://SEU-HOST-EXEMPLO.invalid/api/feriados/prazo?data=2026-11-18&dias=5&modo=bancario"
curl "https://SEU-HOST-EXEMPLO.invalid/api/feriados/dias-uteis?inicio=2026-01-01&fim=2026-12-31&uf=SP"
```

Respostas são JSON. A listagem do ano tem a forma:

```json
{
  "ok": true,
  "ano": 2026,
  "uf": "SP",
  "ibge": "3550308",
  "total": 0,
  "totalFeriados": 0,
  "aviso": "…presente quando há item estadual/municipal não verificado…",
  "feriados": [
    {
      "data": "2026-01-01",
      "diaSemana": "quinta-feira",
      "nome": "Confraternização Universal",
      "tipo": "feriado",
      "abrangencia": "nacional"
    }
  ]
}
```

Erros também são JSON (`{ "ok": false, "erro": "…", "mensagem": "…" }`):
`400` para parâmetro obrigatório ausente ou inválido (ano fora de
1900–2199, UF inválida, data inválida, intervalo acima de 30 anos, `dias`
fora de -5000–5000), `404` para rota inexistente, `429` para limite de
requisições (com `Retry-After`) e `500` para falha interna.

## Acesso e antiabuso

**Desenho alvo** (o que vale quando houver deployment):

- Leitura pública **sem chave obrigatória**: ninguém precisa de cadastro
  para consultar.
- Proteção é antiabuso por cota: limite por IP, com `429` e `Retry-After`
  ao exceder. A cota é sempre do IP — **chave falsa ou inventada não eleva
  limite nenhum**.
- Se um dia existir chave opcional para cota maior, ela só será aceita em
  header, nunca na query string, e só valerá se constar de um segredo do
  servidor.
- Rota pública é somente leitura: nenhum método altera ou apaga dados.

**Divergência honesta do código atual:** o `worker.js` de hoje ainda não
implementa esse desenho. Ele reconhece planos pelo prefixo do token
(qualquer token com o prefixo certo eleva a cota, sem conferir segredo),
aceita token na query string, aceita `POST` nas rotas e o `/health` expõe
lista de rotas, plano ativo e uptime. O rate limit atual é em memória por
instância do Worker (não é um limite global). **Não publique este Worker
como está**; corrigir esses pontos faz parte da pendência de deployment.

## Pendências conhecidas

1. Decidir a conta Cloudflare do Worker (ou autorizar preview em conta
   livre) e só então divulgar host.
2. Implementar o desenho antiabuso acima no `worker.js` antes de publicar.
3. Corrigir o `baseUrl` padrão do SDK (`feriados-pro.js`) quando houver
   host real — ou removê-lo.
4. Conferir feriados estaduais e municipais com a legislação oficial de
   cada UF/município (hoje `verificado: false`).
5. Revisar arquivos fora deste README que ainda carregam marca antiga.

## Licença

MIT — o arquivo [LICENSE](LICENSE) está no repositório e o campo `license`
do `package.json` também declara MIT.
