// Feriados Pro API — público somente leitura, sem chave obrigatória.
// Antiabuso: Rate Limiting binding (120/min por IP, aproximado por colo Cloudflare, compartilhado entre isolates) + bucket local só p/ headers X-RateLimit-Remaining/Reset e fallback se binding ausente/falhar. Cache de borda real, 405, sem chave.
const buckets = new Map();
const CORS = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET, HEAD, OPTIONS","Access-Control-Allow-Headers":"Content-Type","Access-Control-Max-Age":"86400","Access-Control-Expose-Headers":"X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-RateLimit-Scope, X-Edge-Cache, Retry-After"};
function json(obj,status=200,extra={}){return new Response(JSON.stringify(obj,null,2),{status,headers:{"Content-Type":"application/json; charset=utf-8","X-Content-Type-Options":"nosniff",...CORS,...extra}})}
function easter(y){const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),month=Math.floor((h+l-7*m+114)/31),day=((h+l-7*m+114)%31)+1;return new Date(Date.UTC(y,month-1,day))}
function iso(d){return d.toISOString().slice(0,10)}
function add(d,n){const x=new Date(d);x.setUTCDate(x.getUTCDate()+n);return x}
function holidays(year){
 const e=easter(year);
 const list=[
  [`${year}-01-01`,"Confraternização Universal","nacional"],
  [iso(add(e,-48)),"Carnaval (segunda-feira)","ponto_facultativo"],
  [iso(add(e,-47)),"Carnaval (terça-feira)","ponto_facultativo"],
  [iso(add(e,-2)),"Sexta-feira Santa","nacional"],
  [iso(e),"Páscoa","nacional"],
  [`${year}-04-21`,"Tiradentes","nacional"],
  [`${year}-05-01`,"Dia do Trabalhador","nacional"],
  [iso(add(e,60)),"Corpus Christi","ponto_facultativo"],
  [`${year}-09-07`,"Independência do Brasil","nacional"],
  [`${year}-10-12`,"Nossa Senhora Aparecida","nacional"],
  [`${year}-11-02`,"Finados","nacional"],
  [`${year}-11-15`,"Proclamação da República","nacional"],
  [`${year}-11-20`,"Dia Nacional de Zumbi e da Consciência Negra","nacional"],
  [`${year}-12-25`,"Natal","nacional"],
 ];
 return list.map(([data,nome,tipo])=>({data,nome,tipo})).sort((a,b)=>a.data.localeCompare(b.data));
}
function rate(request){
 const ip=request.headers.get("CF-Connecting-IP")||"unknown";
 const now=Date.now(),win=60000,limit=120;
 let b=buckets.get(ip);
 if(!b||now>b.reset){b={count:0,reset:now+win};buckets.set(ip,b)}
 b.count++;
 if(buckets.size>5000)buckets.clear();
 return {ok:b.count<=limit,limit,remaining:Math.max(0,limit-b.count),reset:Math.ceil(b.reset/1000),retry:Math.max(1,Math.ceil((b.reset-now)/1000))};
}
const __hdrOrig={
 async fetch(request,env,ctx){
  const url=new URL(request.url);
  const path=url.pathname.replace(/\/+$/,"")||"/";
  const rl=rate(request);
  let rlScope="isolate-fallback";
  if(env&&env.RATE_LIMITER&&typeof env.RATE_LIMITER.limit==="function"){
   try{
    const ip=request.headers.get("CF-Connecting-IP")||"unknown";
    const {success}=await env.RATE_LIMITER.limit({key:"feriados:"+ip});
    rlScope="colo";
    if(!success){rl.ok=false;rl.remaining=0;rl.retry=60}
   }catch(e){/* binding indisponivel: vale o bucket local, nunca ilimitado */}
  }
  const rlHeaders={"X-RateLimit-Limit":String(rl.limit),"X-RateLimit-Remaining":String(rl.remaining),"X-RateLimit-Reset":String(rl.reset),"X-RateLimit-Scope":rlScope};
  if(!rl.ok)return json({ok:false,code:"RATE_LIMITED",error:"Limite temporário excedido."},429,{...rlHeaders,"Retry-After":String(rl.retry),"Cache-Control":"no-store"});
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:{...CORS,...rlHeaders,"Cache-Control":"no-store"}});
  if(!["GET","HEAD"].includes(request.method))return json({ok:false,code:"METHOD_NOT_ALLOWED",error:"Método não permitido. API pública somente leitura: use GET."},405,{Allow:"GET, HEAD, OPTIONS","Cache-Control":"no-store",...rlHeaders});
  const cache=caches.default;
  const canon=path==="/api/feriados"?(url.searchParams.get("ano")?path+"?ano="+encodeURIComponent(url.searchParams.get("ano")):path):path;
  const cacheKey=new Request(url.origin+"/v3"+canon,{method:"GET"}); // v3: invalida entradas anteriores aos campos de escopo/fonte (2026-12-15)
  const hit=await cache.match(cacheKey);
  if(hit){const h=new Headers(hit.headers);h.set("X-Edge-Cache","HIT");for(const[k,v]of Object.entries(rlHeaders))h.set(k,v);return new Response(request.method==="HEAD"?null:hit.body,{status:hit.status,headers:h})}
  let res;
  const cacheHeaders={"Cache-Control":"public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400","X-Edge-Cache":"MISS",...rlHeaders};
  if(path==="/"||path==="/health"){
   const h=path==="/health"?{"Cache-Control":"public, max-age=30, s-maxage=30, stale-while-revalidate=30","X-Edge-Cache":"MISS",...rlHeaders}:cacheHeaders;
   res=json({ok:true,service:"Feriados Pro API",status:"online",semChave:true,rotas:["GET /api/feriados?ano=2026","GET /api/feriados/2026","GET /api/feriados/proximos"],descricao:"Datas de feriados nacionais do Brasil e de 3 pontos facultativos federais, calculadas por regra fixa e pela Páscoa (Computus gregoriano). Sem consulta a calendário externo a cada pedido.",cobertura:{datasPorAno:14,anosAceitos:"1900-2200",escopo:"10 feriados nacionais (1/1, Sexta-feira Santa, 21/4, 1/5, 7/9, 12/10, 2/11, 15/11, 20/11, 25/12), 3 pontos facultativos federais (Carnaval segunda e terça, Corpus Christi) e o domingo de Páscoa como data de referência",naoInclui:["feriados estaduais e municipais","Quarta-feira de Cinzas e vésperas de Natal/Ano Novo (ponto facultativo parcial)","emendas e outros pontos facultativos da portaria anual do governo federal (ex.: Dia do Servidor Público)"],avisoAnos:"A mesma lista atual é projetada para qualquer ano de 1900 a 2200: não é o calendário histórico de cada época (ex.: 20/11 só virou feriado nacional pela Lei 14.759/2023, valendo a partir de 2024) nem garantia de anos futuros, pois lei nova pode criar ou remover data."},tipos:{nacional:"feriado nacional, exceto a Páscoa: o domingo de Páscoa não é feriado nacional nem ponto facultativo e segue na lista com tipo nacional só por compatibilidade de contrato, como referência das datas móveis",ponto_facultativo:"ponto facultativo no serviço público federal, não é feriado nacional: empresa privada, estado e município podem funcionar, e lei local pode tornar a data feriado (ex.: Corpus Christi em vários municípios)",sextaFeiraSanta:"tratada como feriado nacional na lista anual do governo federal; o fundamento citado é a Lei 9.093/1995 (feriado religioso), não a lista civil da Lei 662/1949"},fonte:{calculo:"datas fixas embutidas no código + datas móveis derivadas da Páscoa calculada (Carnaval -48/-47 dias, Sexta-feira Santa -2, Corpus Christi +60)",baseLegalCitada:["Lei 662/1949 com Lei 10.607/2002","Lei 6.802/1980 (12/10)","Lei 9.093/1995 (Sexta-feira Santa)","Lei 14.759/2023 (20/11)","portaria anual do governo federal para pontos facultativos, não consultada em tempo de pedido"],conferidoEm:"2026-12-15",vinculoOficial:false,aviso:"Serviço independente, sem vínculo com órgão público. Para decisão trabalhista ou prazo legal, confira a lei e a portaria do ano no Diário Oficial e a lei do seu estado/município."},acesso:{semChaveObrigatoria:true,somenteLeitura:true,cota:"120 pedidos/min por IP, aproximada por colo (Rate Limiting binding); X-RateLimit-Remaining/Reset são estimativa do bucket local, não contador global",cache:"raiz e ano: public max-age=3600 s-maxage=86400 stale-while-revalidate=86400; health: 30s; proximos: max-age/s-maxage=3600 stale=300; erros e escrita: no-store",escrita:"POST/PUT/PATCH/DELETE retornam 405 com Allow: GET, HEAD, OPTIONS"},proximos:{quantidade:10,incluiHoje:true,hojeEm:"UTC, não no fuso de Brasília: perto da meia-noite o campo hoje pode diferir da data local"},exemplos:["GET /api/feriados?ano=2026","GET /api/feriados/2027","GET /api/feriados/proximos"]},200,h);
  }else if(path==="/api/feriados"||/^\/api\/feriados\/\d{4}$/.test(path)){
   const raw=path.split("/").pop().match(/^\d{4}$/)?path.split("/").pop():(url.searchParams.get("ano")||String(new Date().getUTCFullYear()));
   const ano=Number(raw);
   if(!Number.isInteger(ano)||ano<1900||ano>2200)res=json({ok:false,code:"INVALID_YEAR",error:"Ano inválido (1900-2200)."},422,{"Cache-Control":"no-store",...rlHeaders});
   else res=json({ok:true,ano,total:holidays(ano).length,feriados:holidays(ano),avisos:["total conta as 14 datas da lista (10 feriados nacionais, 3 pontos facultativos federais e o domingo de Páscoa, que não é feriado); não inclui feriados estaduais/municipais nem todos os pontos facultativos da portaria anual.","A lista atual é projetada para o ano pedido (1900-2200), sem reconstruir o calendário histórico da época. Escopo, fonte e base legal: GET /"]},200,cacheHeaders);
  }else if(path==="/api/feriados/proximos"){
   const today=iso(new Date());const y=Number(today.slice(0,4));
   const next=[...holidays(y),...holidays(y+1)].filter(h=>h.data>=today).slice(0,10);
   res=json({ok:true,hoje:today,proximos:next,hojeEm:"UTC (pode diferir da data em Brasília perto da meia-noite)",avisos:["Até 10 datas a partir de hoje (UTC), incluindo hoje; a lista inclui o domingo de Páscoa, que não é feriado, e não inclui feriados estaduais/municipais. Escopo e fonte: GET /"]},200,{"Cache-Control":"public, max-age=3600, s-maxage=3600, stale-while-revalidate=300","X-Edge-Cache":"MISS",...rlHeaders});
  }else{
   res=json({ok:false,code:"NOT_FOUND",error:"Endpoint não encontrado.",rotas:["GET /health","GET /api/feriados?ano=2026","GET /api/feriados/2026","GET /api/feriados/proximos"]},404,{"Cache-Control":"no-store",...rlHeaders});
  }
  if(res.status===200&&ctx&&ctx.waitUntil)ctx.waitUntil(cache.put(cacheKey,res.clone()));
  if(request.method==="HEAD")return new Response(null,{status:res.status,headers:res.headers});
  return res;
 }
};

// --- headers 20261216 (lote maputo2): nosniff + referrer + Reset epoch + Allow no 405 ---
// Nao exige chave: chave falsa nao eleva limite (bucket/limite sao por IP).
const __hdrBuckets = new Map();
function __hdrEpoch(v) {
  const nowSec = Math.floor(Date.now() / 1000);
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return Math.ceil((nowSec + 1) / 60) * 60;
  if (n < 1000000000) return nowSec + Math.ceil(n); // era "segundos restantes"
  if (n <= nowSec) return Math.ceil((nowSec + 1) / 60) * 60;
  return Math.ceil(n);
}
export default {
  async fetch(request, env, ctx) {
    const LIMIT = 120;
    let qr = null;
    if (false && request.method !== "OPTIONS") {
      const ip = request.headers.get("cf-connecting-ip") || "sem-ip";
      const win = Math.floor(Date.now() / 60000);
      const key = ip + ":" + win;
      const n = (__hdrBuckets.get(key) || 0) + 1;
      __hdrBuckets.set(key, n);
      if (__hdrBuckets.size > 5000) { for (const k of __hdrBuckets.keys()) if (!k.endsWith(":" + win)) __hdrBuckets.delete(k); while (__hdrBuckets.size > 5000) __hdrBuckets.delete(__hdrBuckets.keys().next().value); }
      qr = { remaining: Math.max(0, LIMIT - n), reset: (win + 1) * 60 };
      if (n > LIMIT) {
        return new Response(JSON.stringify({ ok: false, code: "RATE_LIMITED", error: "Limite de " + LIMIT + " pedidos/min por IP excedido." }), {
          status: 429,
          headers: { "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization, x-api-key",
            "Access-Control-Expose-Headers": "X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-RateLimit-Scope, Retry-After",
            "Cache-Control": "no-store", "Retry-After": String(Math.max(1, qr.reset - Math.floor(Date.now() / 1000))),
            "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
            "X-RateLimit-Limit": String(LIMIT), "X-RateLimit-Remaining": "0",
            "X-RateLimit-Reset": String(qr.reset), "X-RateLimit-Scope": "isolate" }
        });
      }
    }
    let res;
    try { res = await __hdrOrig.fetch(request, env, ctx); }
    catch (_) {
      res = new Response(JSON.stringify({ ok: false, code: "INTERNAL_ERROR", error: "Erro interno temporario." }),
        { status: 500, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
    }
    if (res.status === 101) return res;
    const headers = new Headers(res.headers);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "no-referrer");
    if (!headers.has("Access-Control-Allow-Origin")) headers.set("Access-Control-Allow-Origin", "*");
    if (qr) {
      headers.set("X-RateLimit-Limit", String(LIMIT));
      headers.set("X-RateLimit-Remaining", String(qr.remaining));
      headers.set("X-RateLimit-Reset", String(qr.reset));
      headers.set("X-RateLimit-Scope", "isolate");
    } else {
      if (!headers.has("X-RateLimit-Limit")) headers.set("X-RateLimit-Limit", String(LIMIT));
      if (!headers.has("X-RateLimit-Remaining")) headers.set("X-RateLimit-Remaining", String(request.method === "OPTIONS" ? LIMIT : Math.max(0, LIMIT - 1)));
      headers.set("X-RateLimit-Reset", String(__hdrEpoch(headers.get("X-RateLimit-Reset"))));
      if (!headers.has("X-RateLimit-Scope")) headers.set("X-RateLimit-Scope", "isolate-fallback");
    }
    if (headers.has("X-DailyLimit-Reset")) headers.set("X-DailyLimit-Reset", String(__hdrEpoch(headers.get("X-DailyLimit-Reset"))));
    const expose = new Set((headers.get("Access-Control-Expose-Headers") || "").split(",").map(x => x.trim()).filter(Boolean));
    ["X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset", "X-RateLimit-Scope", "Retry-After"].forEach(h => expose.add(h));
    headers.set("Access-Control-Expose-Headers", [...expose].join(", "));
    if (res.status === 405 && !headers.has("Allow")) headers.set("Allow", "GET, HEAD, OPTIONS");
    if (!headers.has("Cache-Control")) headers.set("Cache-Control", "no-store");
    const noBody = [204, 205, 304].includes(res.status) || request.method === "HEAD";
    if (!noBody || res.status === 304) headers.delete("Content-Length");
    return new Response(noBody ? null : res.body, { status: res.status, statusText: res.statusText, headers });
  }
};
