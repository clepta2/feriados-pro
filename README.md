# 📅 Feriados & Dias Úteis Pro API • Calendário Nacional, Estadual, Municipal e Bancário

> **API e SDK no Cloudflare Workers para feriados nacionais, estaduais e municipais do Brasil, contagem de dias úteis (civil e bancário ANBIMA), cálculo de prazos e vencimentos e calendário `.ics`.**

[![CI](https://github.com/clepta2/feriados-pro/actions/workflows/ci.yml/badge.svg)](https://github.com/clepta2/feriados-pro/actions/workflows/ci.yml)
[![JavaScript](https://img.shields.io/badge/JavaScript-ES%20Modules-yellow.svg)](#)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-orange.svg)](#)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Version](https://img.shields.io/badge/Version-1.0.0-informational.svg)](package.json)

---

## 🧭 Visão Geral

1. **Feriados nacionais** conforme a Lei 662/1949, a Lei 6.802/1980 e a Lei 14.759/2023 (Consciência Negra, a partir de 2024).
2. **Datas móveis** (Carnaval, Sexta-feira Santa, Páscoa e Corpus Christi) calculadas pelo algoritmo de Meeus/Jones/Butcher, válidas de 1900 a 2199.
3. **Feriados estaduais** das 27 UFs e **municipais** das principais capitais (por código IBGE).
4. **Dia útil civil ou bancário**: o modo `bancario` segue o calendário ANBIMA, que inclui Carnaval e Corpus Christi.
5. **Prazos e vencimentos**: soma ou subtrai N dias úteis e lista os feriados pulados.
6. **Calendário iCalendar (RFC 5545)** para assinar no Google Agenda, Outlook ou Apple.

## ⚠️ Status dos dados

| Dado | Status |
|---|---|
| Feriados nacionais fixos (Lei 662/1949, 6.802/1980, 14.759/2023) | Conforme a legislação federal citada |
| Datas móveis (Páscoa, Carnaval, Sexta-feira Santa, Corpus Christi) | Calculadas por algoritmo; conferidas por testes com datas de Páscoa conhecidas |
| **Feriados estaduais (27 UFs)** | **NÃO verificados** com a legislação de cada UF. Cada item sai com `verificado: false` |
| **Feriados municipais (14 capitais)** | **NÃO verificados** com a legislação municipal. Cada item sai com `verificado: false` |
| Calendário bancário (ANBIMA) | Segue a regra de Carnaval e Corpus Christi; **não** foi comparado com a tabela publicada pela ANBIMA |

Quando a resposta inclui feriados estaduais ou municipais, a API devolve o campo `aviso`. Não use esses dados para decisões legais ou financeiras sem confirmar na fonte oficial. Decretos extraordinários e feriados de outros municípios não são cobertos.

---

## 🛡️ Acesso e antiabuso

- Leitura pública **sem chave obrigatória** em `https://feriados-pro-api.lukbras847.workers.dev`.
- Limite antiabuso de **120 requisições/minuto por IP**, cache de borda e `405` para métodos de escrita indevidos.
- Chave falsa/prefixo inventado não eleva limite; escrita retorna `405` com `Allow: GET, HEAD, OPTIONS`.

---

## 🚀 Endpoints REST

Parâmetros comuns: `uf` (ex.: `SP`) e `municipio` (código IBGE, ex.: `3550308`).

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/feriados?ano=` | Lista os feriados do ano (aceita `uf`, `municipio` e `bancario`) |
| GET | `/api/feriados/{ano}` | Feriados e pontos facultativos do ano (aceita `uf`, `municipio`, `bancario` e `formato`) |
| GET | `/api/feriados/{ano}.ics` | Calendário iCalendar do ano |
| GET | `/api/feriados/bancarios/{ano}` | Feriados bancários do ano |
| GET | `/api/feriados/bancarios/{ano}.ics` | Calendário bancário em iCalendar |
| GET | `/api/feriados/federal/{ano}` | Feriados e pontos facultativos federais do ano |
| GET | `/api/feriados/dias-uteis?ano=&mes=` | Dias úteis do período (ou `?data=` para consultar um dia) |
| GET | `/api/feriados/dias-uteis/{ano}` | Dias úteis do ano |
| GET | `/api/feriados/proximos` | Próximos feriados |
| GET | `/api/feriados/prazo-processual?inicio=&dias=` | Conta prazo processual em dias úteis (CPC); com `?data=` sozinho, diz se o dia conta |

```bash
curl "https://feriados-pro-api.lukbras847.workers.dev/api/feriados/prazo-processual?inicio=2026-11-18&dias=5&uf=SP"
```

---

## 💻 SDK

```javascript
import { FeriadosPro } from 'feriados-pro';

const venc = await FeriadosPro.prazo('2026-11-18', 5, { modo: 'bancario' });
console.log(venc.dataFinal); // 2026-11-26

const sp = await FeriadosPro.listar(2026, { ibge: '3550308' });
```

---

## 🧪 Testes

```bash
npm test
```

## 📄 Licença

MIT — consulte [LICENSE](LICENSE).
