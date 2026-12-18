/**
 * worker.js — Cloudflare Worker para Feriados & Dias Úteis Pro API
 *
 * @license MIT
 * @see https://github.com/clepta2/feriados-pro
 */

import {
  listarFeriados,
  consultarData,
  contarDiasUteis,
  somarDiasUteis,
  proximosFeriados,
  feriadosProlongados,
  gerarIcs,
  listarCobertura,
  AVISO_DADOS_NAO_VERIFICADOS,
  hojeBrasilia,
  toIso
} from './feriados-engine.js';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
  'X-Content-Type-Options': 'nosniff'
};

// Antiabuso igual ao Worker publicado: leitura pública sem chave obrigatória,
// limite único por IP e nenhuma chave/prefixo eleva o limite.
const LIMITE_POR_MINUTO = 120;
const CACHE_PUBLICO = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400';

const minuteBuckets = new Map();
const BOOT_TIME = Date.now();

function aplicarRateLimit(ip) {
  const now = Date.now();
  let m = minuteBuckets.get(ip);
  if (!m || now > m.resetAt) {
    m = { count: 0, resetAt: now + 60000 };
    minuteBuckets.set(ip, m);
    if (minuteBuckets.size > 10000) {
      for (const [k, v] of minuteBuckets) if (now > v.resetAt) minuteBuckets.delete(k);
    }
  }
  if (m.count >= LIMITE_POR_MINUTO) {
    return { ok: false, resetEmSegundos: Math.max(1, Math.ceil((m.resetAt - now) / 1000)) };
  }
  m.count++;
  return { ok: true, restante: Math.max(0, LIMITE_POR_MINUTO - m.count) };
}

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS, ...extra }
  });
}

function lerParametros(url) {
  return Object.fromEntries(url.searchParams.entries());
}

function opcoesDe(p) {
  return {
    uf: p.uf || undefined,
    ibge: p.ibge || p.municipio || undefined,
    modo: p.modo === 'bancario' || p.bancario === 'true' || p.bancario === true ? 'bancario' : 'civil',
    sabadoUtil: p.sabadoUtil === 'true' || p.sabadoUtil === true
  };
}

var __headersInlineDefault = {
  async fetch(request) {
    const t0 = performance.now();
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/$/, '') || '/';

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });

    // API pública somente leitura: escrita não existe sem autorização.
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return json(
        { ok: false, error: 'Método não permitido. API pública somente leitura: use GET.' },
        405,
        { Allow: 'GET, HEAD, OPTIONS', 'Cache-Control': 'no-store' }
      );
    }

    const ip = request.headers.get('cf-connecting-ip') || 'anonymous_ip';
    const rate = aplicarRateLimit(ip);
    if (!rate.ok) {
      return json(
        { ok: false, error: 'RATE_LIMIT_EXCEEDED', message: `Limite de ${LIMITE_POR_MINUTO} requisições/minuto por IP excedido.` },
        429,
        { 'Retry-After': String(rate.resetEmSegundos), 'Cache-Control': 'no-store', 'X-RateLimit-Limit': String(LIMITE_POR_MINUTO), 'X-RateLimit-Remaining': '0' }
      );
    }

    const rh = {
      'X-RateLimit-Limit': String(LIMITE_POR_MINUTO),
      'X-RateLimit-Remaining': String(rate.restante),
      'Cache-Control': CACHE_PUBLICO
    };

    try {
      const p = lerParametros(url);
      const op = opcoesDe(p);

      if (path === '/' || path === '/health' || path === '/status' || path === '/api/feriados/health') {
        return json({
          ok: true,
          servico: 'Feriados & Dias Úteis Pro API',
          versao: '1.0.0',
          semChave: true,
          limitePorMinutoPorIp: LIMITE_POR_MINUTO,
          uptimeSegundos: Math.floor((Date.now() - BOOT_TIME) / 1000),
          hojeBrasilia: toIso(hojeBrasilia()),
          rotas: [
            'GET /api/feriados/:ano?uf=SP&ibge=3550308',
            'GET /api/feriados/hoje',
            'GET /api/feriados/data/:data',
            'GET /api/feriados/proximos?uf=SP&quantidade=5',
            'GET /api/feriados/dias-uteis?inicio=2026-01-01&fim=2026-12-31&uf=SP',
            'GET /api/feriados/prazo?data=2026-11-17&dias=15&modo=bancario',
            'GET /api/feriados/prolongados/:ano',
            'GET /api/feriados/:ano/calendario.ics',
            'GET /api/feriados/cobertura'
          ]
        }, 200, rh);
      }

      if (path === '/api/feriados/cobertura') return json({ ...listarCobertura(), aviso: AVISO_DADOS_NAO_VERIFICADOS }, 200, rh);

      if (path === '/api/feriados/hoje') return json(consultarData(hojeBrasilia(), op), 200, rh);

      const mData = path.match(/^\/api\/feriados\/(?:data|dia-util)\/([0-9\-]+)$/i);
      if (mData || path === '/api/feriados/data' || path === '/api/feriados/dia-util') {
        const bruto = decodeURIComponent(mData ? mData[1] : (p.data || ''));
        const data = /^\d{2}-\d{2}-\d{4}$/.test(bruto) ? bruto.split('-').join('/') : bruto;
        return json(consultarData(data || hojeBrasilia(), op), 200, rh);
      }

      if (path === '/api/feriados/proximos') {
        return json(proximosFeriados({ ...op, quantidade: p.quantidade || p.qtd, aPartirDe: p.aPartirDe || p.data, incluirFacultativos: p.facultativos === 'true' }), 200, rh);
      }

      if (path === '/api/feriados/dias-uteis' || path === '/api/feriados/contar') {
        if (!p.inicio || !p.fim) return json({ ok: false, erro: 'PARAMETROS_OBRIGATORIOS', mensagem: 'Informe "inicio" e "fim" (AAAA-MM-DD).' }, 400, { ...rh, 'Cache-Control': 'no-store' });
        return json(contarDiasUteis(p.inicio, p.fim, op), 200, rh);
      }

      if (path === '/api/feriados/prazo' || path === '/api/feriados/somar') {
        if (p.dias === undefined) return json({ ok: false, erro: 'PARAMETROS_OBRIGATORIOS', mensagem: 'Informe "dias" (inteiro) e opcionalmente "data".' }, 400, { ...rh, 'Cache-Control': 'no-store' });
        return json(somarDiasUteis(p.data || hojeBrasilia(), parseInt(p.dias, 10), op), 200, rh);
      }

      const mProl = path.match(/^\/api\/feriados\/prolongados(?:\/(\d{4}))?$/i);
      if (mProl) return json(feriadosProlongados(Number(mProl[1] || p.ano || hojeBrasilia().getUTCFullYear()), op), 200, rh);

      const mIcs = path.match(/^\/api\/feriados\/(\d{4})\/calendario\.ics$/i);
      if (mIcs) {
        return new Response(gerarIcs(Number(mIcs[1]), op), {
          headers: {
            'Content-Type': 'text/calendar; charset=utf-8',
            'Content-Disposition': `attachment; filename="feriados-${mIcs[1]}${op.uf ? '-' + op.uf.toLowerCase() : ''}.ics"`,
            'Cache-Control': CACHE_PUBLICO,
            ...CORS_HEADERS,
            ...rh
          }
        });
      }

      const mAno = path.match(/^\/api\/feriados(?:\/(\d{4}))?$/i);
      if (mAno) {
        const ano = Number(mAno[1] || p.ano || hojeBrasilia().getUTCFullYear());
        const feriados = listarFeriados(ano, { uf: op.uf, ibge: op.ibge, incluirFacultativos: p.facultativos !== 'false' });
        return json({
          ok: true,
          ano,
          uf: op.uf ? op.uf.toUpperCase() : null,
          ibge: op.ibge || null,
          total: feriados.length,
          totalFeriados: feriados.filter(f => f.tipo === 'feriado').length,
          ...(feriados.some(f => f.verificado === false) ? { aviso: AVISO_DADOS_NAO_VERIFICADOS } : {}),
          feriados
        }, 200, rh);
      }

      return json({ ok: false, erro: 'ROTA_NAO_ENCONTRADA', mensagem: `Rota "${path}" não existe. Consulte GET /health.` }, 404, { ...rh, 'Cache-Control': 'no-store' });
    } catch (e) {
      if (e instanceof RangeError) return json({ ok: false, erro: 'PARAMETRO_INVALIDO', mensagem: e.message }, 400, { ...rh, 'Cache-Control': 'no-store' });
      return json({ ok: false, erro: 'ERRO_INTERNO', mensagem: 'Falha inesperada ao processar a requisição.' }, 500, { ...rh, 'Cache-Control': 'no-store' });
    }
  }
};

// --- headers: nosniff/referrer/reset epoch/Allow em toda resposta ---
var __headersOrigDefault = __headersInlineDefault;
var __headersWrapper = {
  async fetch(request, env, ctx) {
    const res = await __headersOrigDefault.fetch(request, env, ctx);
    const headers = new Headers(res.headers);
    if (!headers.has("X-Content-Type-Options")) headers.set("X-Content-Type-Options", "nosniff");
    if (!headers.has("Referrer-Policy")) headers.set("Referrer-Policy", "no-referrer");
    const nowSec = Math.floor(Date.now() / 1000);
    const resetRaw = headers.get("X-RateLimit-Reset");
    if (!resetRaw) {
      const retry = Number(headers.get("Retry-After"));
      const delta = res.status === 429 && Number.isFinite(retry) && retry > 0 ? Math.ceil(retry) : 60;
      headers.set("X-RateLimit-Reset", String(nowSec + delta));
    } else if (/^\d+$/.test(resetRaw.trim())) {
      const n = Number(resetRaw.trim());
      if (n > 1e12) headers.set("X-RateLimit-Reset", String(Math.floor(n / 1000)));
      else if (n > 0 && n < 1e9) headers.set("X-RateLimit-Reset", String(nowSec + Math.ceil(n)));
    } else {
      const parsed = Date.parse(resetRaw);
      headers.set("X-RateLimit-Reset", String(Number.isFinite(parsed) ? Math.floor(parsed / 1000) : nowSec + 60));
    }
    if (headers.has("X-RateLimit-Limit") && !headers.has("X-RateLimit-Remaining")) {
      headers.set("X-RateLimit-Remaining", headers.get("X-RateLimit-Limit"));
    }
    if (res.status === 405 && !headers.has("Allow")) headers.set("Allow", "GET, HEAD, OPTIONS");
    const expose = new Set((headers.get("Access-Control-Expose-Headers") || "").split(",").map((x) => x.trim()).filter(Boolean));
    ["X-RateLimit-Limit","X-RateLimit-Remaining","X-RateLimit-Reset","X-RateLimit-Scope","Retry-After","Allow"].forEach((h) => expose.add(h));
    headers.set("Access-Control-Expose-Headers", [...expose].join(", "));
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  }
};
if (__headersOrigDefault && typeof __headersOrigDefault.scheduled === "function") {
  __headersWrapper.scheduled = (...args) => __headersOrigDefault.scheduled(...args);
}
export default __headersWrapper;
