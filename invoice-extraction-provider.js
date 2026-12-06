'use strict';

const schema={type:'object',properties:{supplierName:{type:'string',nullable:true},customerNumber:{type:'string',nullable:true},invoiceNumber:{type:'string',nullable:true},invoiceDate:{type:'string',nullable:true},deliveryDate:{type:'string',nullable:true},netAmount:{type:'number',nullable:true},vatAmount:{type:'number',nullable:true},grossAmount:{type:'number',nullable:true},tenderedAmount:{type:'number',nullable:true},supplierCountry:{type:'string',nullable:true},vatBreakdown:{type:'array',nullable:true,items:{type:'object',properties:{rate:{type:'number',nullable:true},net:{type:'number',nullable:true},vat:{type:'number',nullable:true}},required:['rate','net','vat']}},currency:{type:'string',nullable:true},documentKind:{type:'string',nullable:true},pageNumber:{type:'integer',nullable:true},pageCount:{type:'integer',nullable:true},relatedDocumentNumbers:{type:'array',nullable:true,items:{type:'string'}},lines:{type:'array',items:{type:'object',properties:{supplierArticleCode:{type:'string',nullable:true},originalDescription:{type:'string',nullable:true},suggestedInventoryName:{type:'string',nullable:true},quantity:{type:'number',nullable:true},packageUnit:{type:'string',nullable:true},packageContent:{type:'number',nullable:true},packageContentUnit:{type:'string',nullable:true},unitPrice:{type:'number',nullable:true},lineTotal:{type:'number',nullable:true},vatRate:{type:'number',nullable:true}},required:['supplierArticleCode','originalDescription','suggestedInventoryName','quantity','packageUnit','packageContent','packageContentUnit','unitPrice','lineTotal','vatRate']}}},required:['supplierName','customerNumber','invoiceNumber','invoiceDate','deliveryDate','netAmount','vatAmount','grossAmount','currency','lines']};
// Belegart: Lieferscheine/Bestellnachweise sind keine Rechnungen (kein Vorsteuerabzug) — Sammelrechnungen nennen die enthaltenen Lieferscheine
// Fehler aus dem November-Abgleich: «Gegeben» als Summe gelesen, NL-BTW als Vorsteuer, Kartenbeleg als zweite Ausgabe
const AMOUNT_HINT='grossAmount = Rechnungs-/Bonsumme (SUMME, Gesamt, Total, Zu zahlen, Rechnungsbetrag) — NIEMALS «Gegeben», «Bar», «Bargeld», «Rückgeld», «EC/Karte bezahlt» oder einen aufgerundeten Zahlbetrag. tenderedAmount = «Gegeben/Bar»-Betrag, falls aufgedruckt (nur zur Kontrolle), sonst null. vatAmount = nur die ausgewiesene Steuer aus dem MwSt-/BTW-Block. Steht kein MwSt-Betrag da, aber je Position ein MwSt-Kennzeichen (Spalte «St»/«Kz», Legende z. B. «19,00=1  7,00=2»; «2A» = wie 2; Leergut/Pfand «VOLLE MWST» oder «L» = 19 %) und die Preise sind netto (Handelshof-Lieferschein): vatRate jeder Position aus dem Kennzeichen, lineTotal = Netto der Position (Rückgaben negativ), netAmount = Summe Netto, vatAmount = Summe(Netto je Satz × Satz) laut Fußzeile «Netto/Warenwert» je Kennzeichen, grossAmount = Gesamtbetrag. vatBreakdown = Steuer-Aufstellung aus dem Summenblock, je Steuersatz eine Zeile: rate (Prozent, z. B. 7 oder 19), net (Netto/Warenwert dieses Satzes, Leergut/Rückgaben eingerechnet, negativ möglich), vat (ausgewiesene Steuer dieses Satzes, falls gedruckt, sonst null); keine Aufstellung → leer. supplierCountry = ISO-Land des Geschäfts aus Adresse/USt-ID (DE, NL, BE …); niederländische Bons («BTW», «Totaal», NL-Adresse) = NL. ';
const DOC_KIND_HINT=AMOUNT_HINT+'documentKind: INVOICE (normale Rechnung), COLLECTIVE_INVOICE (Sammelrechnung über mehrere Lieferungen/Lieferscheine), DELIVERY_NOTE (Lieferschein/Tageslieferschein, oft mit Hinweis «keine Rechnung im Sinne des UStG»), ORDER_CONFIRMATION (Bestellnachweis/Auftragsbestätigung ohne Preise), CREDIT_NOTE (Gutschrift an uns, z. B. Altfett-Vergütung, Retoure), PAYMENT_SLIP (nur Kartenzahlungsbeleg/«Kundenbeleg» EC/Kreditkarte/girocard ohne Artikel). invoiceNumber = Belegnummer genau dieses Dokuments. relatedDocumentNumbers: bei einer Sammelrechnung die Belegnummern aller enthaltenen Lieferscheine/Teilrechnungen (nur Ziffern/Buchstaben, ohne Präfix), sonst leer. Bei einer Sammelrechnung: Beträge = Gesamtsumme der Sammelrechnung, lines = Positionen der beigefügten Lieferscheine (jede Position genau einmal). pageNumber/pageCount: aus dem Aufdruck «Seite X von Y» genau dieser Datei (sonst null). Enthält die Datei nur eine Folgeseite ohne Positionen (nur Summen/Zahlung), lines = [] lassen, aber Rechnungsnummer, Datum und Netto/MwSt/Brutto trotzdem übernehmen.';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const transientStatus=status=>status===408||status===429||status===503||(status>=500&&status<=599);
const cents=value=>Math.round(Number(value)*100)/100;
function validateExtraction(parsed){
  const lines=Array.isArray(parsed?.lines)?parsed.lines:[],lineChecks=lines.map(line=>{const qty=Number(line?.quantity),price=Number(line?.unitPrice),total=Number(line?.lineTotal);if(![qty,price,total].every(Number.isFinite))return {status:'UNVERIFIABLE'};return {status:Math.abs(cents(qty*price)-cents(total))<=0.02?'VALID':'DISCREPANCY',expected:cents(qty*price),extracted:cents(total)}}),lineTotalSum=cents(lines.reduce((sum,line)=>sum+(Number.isFinite(Number(line?.lineTotal))?Number(line.lineTotal):0),0)),net=Number(parsed?.netAmount),vat=Number(parsed?.vatAmount),gross=Number(parsed?.grossAmount),netCheck=Number.isFinite(net)?{status:Math.abs(lineTotalSum-cents(net))<=0.02?'VALID':'DISCREPANCY',expected:lineTotalSum,extracted:cents(net)}:{status:'UNVERIFIABLE'},grossCheck=Number.isFinite(net)&&Number.isFinite(vat)&&Number.isFinite(gross)?{status:Math.abs(cents(net+vat)-cents(gross))<=0.02?'VALID':'DISCREPANCY',expected:cents(net+vat),extracted:cents(gross)}:{status:'UNVERIFIABLE'},vatByRate={};for(const line of lines){const rate=Number(line?.vatRate),total=Number(line?.lineTotal);if(Number.isFinite(rate)&&Number.isFinite(total))vatByRate[rate]=cents((vatByRate[rate]||0)+total*rate/100)}const calculatedVat=cents(Object.values(vatByRate).reduce((sum,value)=>sum+value,0)),vatCheck=Number.isFinite(vat)?{status:Math.abs(calculatedVat-cents(vat))<=0.02?'VALID':'DISCREPANCY',expected:calculatedVat,extracted:cents(vat)}:{status:'UNVERIFIABLE'};return {lineChecks,lineTotalSum,netCheck,grossCheck,vatCheck,suspicious:lineChecks.filter(x=>x.status==='DISCREPANCY').length>Math.max(1,Math.ceil(lines.length*.2))||[netCheck,grossCheck,vatCheck].some(x=>x.status==='DISCREPANCY')};
}
// Mehrseitige PDFs und gescannte Kassenbon-Seiten brauchen bei Gemini oft über 60 s → Standard 120 s (NARA_GEMINI_TIMEOUT_MS)
const GEMINI_TIMEOUT_MS=()=>Math.max(5000,Number(process.env.NARA_GEMINI_TIMEOUT_MS)||120000);
// Gesamtzeit je Beleg (alle Schlüssel + beide Modelle zusammen). Ohne Grenze lief ein hängender Beleg 4 Schlüssel × 2 Modelle × 120 s
// und alle anderen warteten dahinter. Lesen 180 s + Einstufung 60 s ≈ höchstens 4 Minuten je Datei.
const INVOICE_BUDGET_MS=()=>Math.max(10000,Number(process.env.NARA_INVOICE_BUDGET_MS)||180000);
const JSON_BUDGET_MS=()=>Math.max(5000,Number(process.env.NARA_GEMINI_JSON_BUDGET_MS)||60000);
const budgetTimeout=()=>Object.assign(new Error('Zeitbudget für diesen Beleg aufgebraucht.'),{code:'GEMINI_TIMEOUT',budget:true,transient:false});
async function requestModel(model,body,key,attempt,timeoutMs=GEMINI_TIMEOUT_MS()){
  const started=Date.now(),bodyBytes=Buffer.byteLength(JSON.stringify(body));
  console.log('[NARA][INVOICE_TIMING] gemini_attempt_start model='+model+' attempt='+attempt+' bodyBytes='+bodyBytes+' timeoutMs='+timeoutMs);
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
    const r=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent',{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},body:JSON.stringify(body),signal:controller.signal});
    let payload=null;try{payload=await r.json()}catch{}
    if(!r.ok){console.log('[NARA][INVOICE_TIMING] gemini_attempt_end model='+model+' attempt='+attempt+' status='+r.status+' ms='+(Date.now()-started));const e=new Error('Gemini-Anfrage fehlgeschlagen ('+r.status+')'+(payload?.error?.message?': '+payload.error.message:''));e.status=r.status;e.transient=transientStatus(r.status);throw e}
    console.log('[NARA][INVOICE_TIMING] gemini_attempt_end model='+model+' attempt='+attempt+' status='+r.status+' ms='+(Date.now()-started));
    return payload;
  }catch(error){
    if(error.name==='AbortError'){console.log('[NARA][INVOICE_TIMING] gemini_attempt_timeout model='+model+' attempt='+attempt+' ms='+(Date.now()-started));throw Object.assign(new Error('Gemini-Anfrage Timeout nach '+Math.round(timeoutMs/1000)+' Sekunden.'),{code:'GEMINI_TIMEOUT',transient:false})}
    if(Number.isInteger(error?.status)){
      console.info('[NARA][GEMINI_PROVIDER_STATUS]',{model,attempt,status:error.status,ms:Date.now()-started});
      throw error;
    }
    const cause=error?.cause||{};
    console.info('[NARA][INVOICE_TIMING] gemini_attempt_'+attempt+'='+(Date.now()-started)+'ms status=NETWORK_ERROR code='+(cause.code||error.code||'UNKNOWN'));
    console.info('[NARA][GEMINI_NETWORK_ERROR]',{name:error?.name||'Error',message:error?.message||'fetch failed',causeCode:cause.code||null,errno:cause.errno||null,syscall:cause.syscall||null,hostname:cause.hostname||null,address:cause.address||null,port:cause.port||null,causeMessage:cause.message||null});
    error.code=error.code||'GEMINI_NETWORK';error.transient=true;throw error;
  }finally{clearTimeout(timer)}
}
async function requestWithRetry(model,body,key,maxAttempts=2,deadline=Infinity,clock=Date.now){
  let last;
  for(let attempt=0;attempt<maxAttempts;attempt++){
    const left=deadline-clock();if(left<5000)throw budgetTimeout();
    try{return await requestModel(model,body,key,attempt+1,Math.min(GEMINI_TIMEOUT_MS(),left))}catch(error){last=error;const retryableStatus=error.status===503||(error.status>=500&&error.status<=599);if(!error.transient||error.status===429||(!retryableStatus&&error.code!=='GEMINI_NETWORK')||attempt===maxAttempts-1)throw error;const delay=250+Math.floor(Math.random()*500);console.log('[NARA][INVOICE_TIMING] retry model='+model+' nextAttempt='+(attempt+2)+' delayMs='+delay);await sleep(delay)}
  }
  throw last;
}
// Mehrere Gemini-Schlüssel: GEMINI_API_KEY (Pflicht) + GEMINI_API_KEY_2 … _9. Ist ein Schlüssel am Limit (429)
// oder ungültig (401/403), kommt der nächste dran; der erschöpfte pausiert. 503/Netz/Timeout verbrennen keinen Schlüssel.
// Schlüssel werden nie geloggt, nur ihre Nummer (key#2).
const KEY_COOLDOWN_MS={429:10*60*1000,401:60*60*1000,403:60*60*1000};
const keyCooldown=new Map();
function geminiKeys(env=process.env){
  const first=String(env.GEMINI_API_KEY||'').trim();if(!first)return [];
  const out=[first];for(let i=2;i<=9;i++){const k=String(env['GEMINI_API_KEY_'+i]||'').trim();if(k&&!out.includes(k))out.push(k)}
  return out;
}
async function requestWithKeys(model,body,keys,now=Date.now,deadline=Infinity,send=requestWithRetry){
  let last=null,tried=0,jumped=false;
  for(let i=0;i<keys.length;i++){
    if(deadline-now()<5000)throw last&&last.code==='GEMINI_TIMEOUT'?last:budgetTimeout();
    // Limits gelten bei Gemini je Modell: Pause gilt für (Modell, Schlüssel), damit das Eskalationsmodell den Schlüssel noch nutzen kann.
    const key=keys[i],slot=model+'|'+key,until=Math.max(keyCooldown.get(slot)||0,keyCooldown.get('*|'+key)||0);
    if(until>now()){console.log('[NARA][GEMINI_KEYS] skip key#'+(i+1)+' (pausiert noch '+Math.ceil((until-now())/60000)+' min)');continue}
    tried++;
    try{const res=await send(model,body,key,2,deadline,now);if(i>0)console.log('[NARA][GEMINI_KEYS] ok key#'+(i+1)+' model='+model);return res}
    catch(error){
      const pause=KEY_COOLDOWN_MS[error?.status];
      // Zeitlimit: nicht jeden Schlüssel durchprobieren (jeder wartet wieder bis zum Limit) — einmal direkt zum letzten (bezahlten) Schlüssel, dann aufgeben
      if(error?.code==='GEMINI_TIMEOUT'){
        if(error.budget||jumped||i>=keys.length-1)throw error;
        jumped=true;last=error;console.log('[NARA][GEMINI_KEYS] key#'+(i+1)+' GEMINI_TIMEOUT -> einmal key#'+keys.length);i=keys.length-2;continue;
      }
      // 503/5xx, Zeitlimit, Netz: Schlüssel NICHT pausieren, aber den nächsten (z. B. bezahlten) Schlüssel probieren, statt sofort aufzugeben
      const passOn=!pause&&(Number(error?.status)>=500||error?.code==='GEMINI_TIMEOUT'||error?.code==='GEMINI_NETWORK');
      if(passOn&&i<keys.length-1){last=error;console.log('[NARA][GEMINI_KEYS] key#'+(i+1)+' '+(error.status||error.code)+' -> nächster Schlüssel');continue}
      if(!pause)throw error;
      keyCooldown.set(error.status===429?slot:'*|'+key,now()+pause);last=error;
      console.log('[NARA][GEMINI_KEYS] key#'+(i+1)+' status='+error.status+' -> pausiert '+Math.round(pause/60000)+' min'+(i<keys.length-1?', nächster Schlüssel':''));
    }
  }
  if(last)throw last;
  throw Object.assign(new Error('Alle Gemini-Schlüssel pausieren gerade (Limit).'),{status:429,code:'GEMINI_ALL_KEYS_PAUSED',transient:false,tried});
}
// Folgeseite einer mehrseitigen Rechnung (z. B. «Seite 2 von 2» nur mit Summen): keine Positionen, aber Nummer + Betrag — gilt als lesbar und wird im Doc-Router zur ersten Seite gelegt
const isContinuation=p=>!!p&&(!Array.isArray(p.lines)||!p.lines.length)&&Number(p.pageNumber)>1&&!!String(p.invoiceNumber||'').trim()&&p.grossAmount!=null&&p.grossAmount!==''&&Number.isFinite(Number(p.grossAmount))&&Number(p.grossAmount)>0;
// Reihenfolge: bisherige Kette (Gemini bzw. Claude, je nach .env). Scheitert sie, liest GLM-4.6V-Flash (Z.ai, kostenlos) als Reserve,
// sofern GLM_API_KEY gesetzt ist. NARA_INVOICE_PROVIDER=glm macht GLM zum ersten Leser (zum Ausprobieren).
// Rechnungen lesen: Gemini zuerst (Gratis-Schlüssel 1–3, dann bezahlter _4 …). Claude nur, wenn NARA_INVOICE_PROVIDER=claude
// oder gar kein Gemini-Schlüssel da ist (Wunsch des Inhabers: «erst Gemini gratis, zuletzt bezahlt, kein Claude»).
const useClaudeForInvoices=()=>{const p=String(process.env.NARA_INVOICE_PROVIDER||'').toLowerCase();return p==='claude'||(p!=='gemini'&&p!=='glm'&&!String(process.env.GEMINI_API_KEY||'').trim())};
const glmKey=()=>String(process.env.GLM_API_KEY||process.env.ZAI_API_KEY||'').trim();
const usableResult=p=>!!p&&((Array.isArray(p.lines)&&p.lines.length>0)||isContinuation(p));
async function extract(args){
  const glmFirst=String(process.env.NARA_INVOICE_PROVIDER||'').toLowerCase()==='glm';
  if(glmFirst&&glmKey()){try{const p=await withRetry(()=>extractGlm(args));if(usableResult(p))return p;console.warn('[NARA][GLM_INVOICE] keine Positionen, weiter mit Gemini/Claude')}catch(e){console.warn('[NARA][GLM_INVOICE] Fehler, weiter mit Gemini/Claude:',e.code||e.message)}}
  try{return await extractChain(args)}
  catch(chainError){
    if(glmFirst||!glmKey())throw chainError;
    console.warn('[NARA][GLM_INVOICE] Hauptleser gescheitert ('+(chainError.code||chainError.message)+') → GLM-4.6V-Flash');
    try{const p=await withRetry(()=>extractGlm(args));if(usableResult(p)||String(p.invoiceNumber||'').trim())return p}catch(e){console.warn('[NARA][GLM_INVOICE] auch gescheitert:',e.code||e.message)}
    throw chainError;
  }
}
// GLM-4.6V-Flash über die OpenAI-kompatible Z.ai-Schnittstelle. PDF als «file» (data-URL), Bilder als «image_url». Antwort = JSON im Text.
const GLM_PROMPT='Lies diese Eingangsrechnung eines Restaurants in Deutschland. Extrahiere ausschließlich sichtbare Daten, erfinde niemals Werte, fehlende Werte = null. Jede Rechnungsposition als eigene Zeile (auch Pfand, Rabatt, Fracht). suggestedInventoryName: kurzer Inventarname (2–5 Wörter, ohne Marke/Packungsgröße). Zahlen als JSON-Zahlen (deutsches Komma → Punkt). Datum als YYYY-MM-DD. vatRate als Prozentzahl (7, 19, 0). '+DOC_KIND_HINT+'\nAntworte NUR mit einem JSON-Objekt (kein Text, kein Markdown) mit genau diesen Feldern: supplierName, customerNumber, invoiceNumber, invoiceDate, deliveryDate, netAmount, vatAmount, grossAmount, tenderedAmount, supplierCountry, currency, documentKind, pageNumber, pageCount, relatedDocumentNumbers, lines[] mit supplierArticleCode, originalDescription, suggestedInventoryName, quantity, packageUnit, packageContent, packageContentUnit, unitPrice, lineTotal, vatRate.';
const jsonFromText=t=>{const s=String(t||'');const a=s.indexOf('{'),b=s.lastIndexOf('}');if(a<0||b<=a)return null;try{return JSON.parse(s.slice(a,b+1))}catch{return null}};
async function extractGlm({files=[],mimeTypes=[]},fetchImpl=fetch){
  const key=glmKey();if(!key)throw Object.assign(new Error('GLM API ist nicht konfiguriert.'),{code:'GLM_MISSING_KEY'});
  const started=Date.now(),model=process.env.NARA_GLM_MODEL||'glm-4.6v-flash';
  // Z.ai erlaubt «file» und «image_url» nicht gemischt → PDF(s) als file, sonst Bilder
  const pdf=files.map((data,i)=>({data,mime:mimeTypes[i]||'image/jpeg'})),hasPdf=pdf.some(f=>f.mime==='application/pdf');
  const parts=(hasPdf?pdf.filter(f=>f.mime==='application/pdf').map(f=>({type:'file',file:{file_data:'data:application/pdf;base64,'+f.data}})):pdf.map(f=>({type:'image_url',image_url:{url:'data:'+f.mime+';base64,'+f.data}})));
  const body={model,messages:[{role:'user',content:[...parts,{type:'text',text:GLM_PROMPT}]}],temperature:0.1,max_tokens:8000,thinking:{type:'disabled'}};
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),120000);
  try{
    const r=await fetchImpl(String(process.env.GLM_BASE_URL||'https://api.z.ai/api/paas/v4').replace(/\/+$/,'')+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+key},body:JSON.stringify(body),signal:controller.signal});
    let payload=null;try{payload=await r.json()}catch{}
    console.log('[NARA][GLM_INVOICE] status='+r.status+' model='+model+' files='+files.length+' ms='+(Date.now()-started));
    if(!r.ok)throw Object.assign(new Error('GLM HTTP '+r.status+(payload?.error?.message?': '+String(payload.error.message).slice(0,200):'')),{status:r.status,code:'GLM_HTTP_'+r.status,retryAfter:Number(r.headers&&r.headers.get&&r.headers.get('retry-after'))||0});
    const parsed=jsonFromText(payload?.choices?.[0]?.message?.content);
    if(!parsed||typeof parsed!=='object')throw Object.assign(new Error('GLM lieferte kein JSON.'),{code:'GLM_EMPTY'});
    if(!Array.isArray(parsed.lines))parsed.lines=[];
    parsed.lines=parsed.lines.filter(l=>l&&typeof l==='object');
    Object.defineProperty(parsed,'__validation',{value:validateExtraction(parsed),enumerable:false});
    Object.defineProperty(parsed,'__provider',{value:'glm:'+model,enumerable:false});
    return parsed;
  }catch(error){if(error.name==='AbortError')error=Object.assign(new Error('GLM Timeout'),{code:'GLM_TIMEOUT'});throw error}
  finally{clearTimeout(timer)}
}
async function extractChain({files=[],mimeTypes=[]}){
  const totalStarted=Date.now(),prepStarted=Date.now();
  let claudeError=null,claudeEmpty=null;
  if(process.env.ANTHROPIC_API_KEY&&useClaudeForInvoices()){
    try{const parsed=await withRetry(()=>extractClaude({files,mimeTypes}));if((Array.isArray(parsed.lines)&&parsed.lines.length)||isContinuation(parsed))return parsed;claudeEmpty=parsed;console.warn('[NARA][CLAUDE_INVOICE] keine Positionen, Fallback Gemini')}catch(error){claudeError=error;console.warn('[NARA][CLAUDE_INVOICE] Fehler, Fallback Gemini:',error.code||error.message);if(!process.env.GEMINI_API_KEY)throw claudeFail(error)}
  }
  // Gemini nur als Reserve: scheitert sie auch, zählt der Claude-Fehler (sonst stünde irreführend «GEMINI_UNAVAILABLE» da)
  if(claudeError||claudeEmpty){try{return await extractGemini({files,mimeTypes,totalStarted,prepStarted})}catch(gemErr){if(claudeError)throw claudeFail(claudeError,gemErr);
    // Folgeseite ohne Positionen (nur Kopf/Summen, «Seite 2» nicht erkannt): Claudes Teil-Ergebnis behalten → Doc-Router hängt sie über die Rechnungsnummer an Seite 1
    if(String(claudeEmpty.invoiceNumber||'').trim()){console.warn('[NARA][CLAUDE_INVOICE] ohne Positionen übernommen (Folgeseite?)');return claudeEmpty}
    const e=Object.assign(new Error('Keine Positionen erkannt.'),{code:'CLAUDE_NO_LINES',cause:gemErr});throw e}}
  return extractGemini({files,mimeTypes,totalStarted,prepStarted});
}
// Claude kurz überlastet (429/5xx/529) oder Zeitlimit → warten und erneut versuchen (Retry-After wird beachtet, max. 60 s)
const RETRY={delays:[5000,20000]};
const transient=e=>!!e&&([408,409,429,500,502,503,504,529].includes(Number(e.status))||e.code==='CLAUDE_TIMEOUT'||e.code==='CLAUDE_EMPTY'||e.code==='GLM_TIMEOUT'||/fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND/i.test(String(e.message||'')));
async function withRetry(fn){for(let k=0;;k++){try{return await fn()}catch(e){if(!transient(e)||k>=RETRY.delays.length)throw e;const wait=Math.min(60000,Math.max(RETRY.delays[k],(Number(e.retryAfter)||0)*1000));console.warn('[NARA][CLAUDE_INVOICE] '+(e.code||e.status)+' → Wiederholung in '+Math.round(wait/1000)+' s');await new Promise(r=>setTimeout(r,wait))}}}
// Fehlercode für die Inbox: Claude-Code + kurzer Grund (z. B. «credit balance is too low») + Gemini-Code, damit man sieht, woran es liegt
const claudeFail=(error,gemErr)=>{const c=error&&error.status?'CLAUDE_HTTP_'+error.status:(error&&error.code)||'CLAUDE_UNAVAILABLE',why=String((error&&error.message)||'').replace(/^Claude HTTP \d+:?\s*/,'').replace(/\s+/g,' ').slice(0,60),g=gemErr?(gemErr.code||(gemErr.status?'GEMINI_HTTP_'+gemErr.status:'GEMINI_FAILED')):'';return Object.assign(new Error('AI invoice reading is temporarily unavailable. Your invoice data has not been changed. Please try again shortly.'),{code:c+(why?' ('+why+')':'')+(g?' | '+g:''),cause:error})};
async function extractGemini({files=[],mimeTypes=[],totalStarted=Date.now(),prepStarted=Date.now()}){
  const keys=geminiKeys();
  if(!keys.length)throw Object.assign(new Error('Gemini API ist noch nicht konfiguriert.'),{code:'MISSING_KEY'});
  const parts=[{text:'Extrahiere ausschließlich sichtbare Rechnungsdaten. Erfinde niemals Werte. Fehlende Werte null. Bewahre Artikelcodes und Originalbeschreibungen. Erzeuge zusätzlich pro Zeile suggestedInventoryName: einen kurzen, eindeutigen und aussagekräftigen Inventarnamen aus 2 bis 5 Wörtern ohne Marke, Werbewörter, Halal- oder Tiefkühlhinweise und ohne Packungsgröße. Deutsche Dezimalzahlen als JSON-Zahlen. Konvertiere 2.5 kg explizit zu 2500 g und 10 L explizit zu 10000 ml, niemals kg zu ml. '+DOC_KIND_HINT+' Antworte nur JSON gemäß Schema.'}];
  files.forEach((data,i)=>parts.push({inline_data:{mime_type:mimeTypes[i],data}}));
  const body={contents:[{role:'user',parts}],generationConfig:{responseMimeType:'application/json',responseSchema:schema}};
  console.log('[NARA][INVOICE_TIMING] preprocessing='+(Date.now()-prepStarted)+'ms files='+files.length+' base64Bytes='+files.reduce((sum,file)=>sum+String(file||'').length,0));
  // Use stable multimodal models available on the Gemini API free tier.
  const primary=process.env.GEMINI_FAST_MODEL||'gemini-flash-lite-latest',escalation=process.env.GEMINI_ESCALATION_MODEL||'gemini-flash-latest';
  const parseResponse=response=>{const txt=response?.candidates?.[0]?.content?.parts?.map(x=>x.text||'').join('')||'';const parseStarted=Date.now();try{const parsed=JSON.parse(txt);Object.defineProperty(parsed,'__validation',{value:validateExtraction(parsed),enumerable:false});console.info('[NARA][GEMINI_ITEMS_COUNT]',Array.isArray(parsed?.lines)?parsed.lines.length:0);console.log('[NARA][INVOICE_TIMING] parsing='+(Date.now()-parseStarted)+'ms');return parsed}catch{console.log('[NARA][INVOICE_TIMING] parsing='+(Date.now()-parseStarted)+'ms error=json');return null}};
  const usable=parsed=>isContinuation(parsed)||(Array.isArray(parsed?.lines)&&parsed.lines.length>0&&parsed.lines.every(line=>line&&typeof line==='object'));
  let parsed=null,fastError=null,primaryCandidate=null;
  const deadline=totalStarted+INVOICE_BUDGET_MS();
  try{parsed=parseResponse(await requestWithKeys(primary,body,keys,Date.now,deadline));}catch(error){fastError=error}
  primaryCandidate=parsed;
  console.info('[NARA][GEMINI_CANDIDATE]',{stage:'PRIMARY',model:primary,rows:Array.isArray(parsed?.lines)?parsed.lines.length:0,validation:parsed?.__validation?.suspicious?'SUSPICIOUS':parsed?'VALID':'UNAVAILABLE',reasons:parsed?.__validation?.reasons||[]});
  // The free lightweight model can extract all rows correctly while totals
  // still need human review. Keep that useful result instead of escalating
  // to a less-available model and turning a successful extraction into 503.
  if(usable(parsed)){console.log('[NARA][INVOICE_TIMING] primary='+primary+' total='+(Date.now()-totalStarted)+'ms reviewRequired='+(parsed.__validation.suspicious?'true':'false'));return parsed}
  console.log('[NARA][INVOICE_TIMING] escalation primary='+primary+' model='+escalation+' reason='+(fastError?.status===429?'HTTP_429':fastError?.code||(!parsed?'PRIMARY_FAILED':parsed?.__validation?.suspicious?'VALIDATION_SUSPICIOUS':'INVALID_OR_INCOMPLETE_JSON')));
  try{parsed=parseResponse(await requestWithKeys(escalation,body,keys,Date.now,deadline));}catch(error){throw Object.assign(new Error('AI invoice reading is temporarily unavailable. Your invoice data has not been changed. Please try again shortly.'),{code:'GEMINI_UNAVAILABLE',cause:error,detail:error&&(error.code||(error.status?'HTTP '+error.status:''))||'',candidate:primaryCandidate&&(primaryCandidate.invoiceNumber||(primaryCandidate.lines||[]).length)?primaryCandidate:null})}
  const fallbackRows=Array.isArray(parsed?.lines)?parsed.lines.length:0,primaryRows=Array.isArray(primaryCandidate?.lines)?primaryCandidate.lines.length:0;
  const drasticDrop=primaryRows>=8&&fallbackRows<primaryRows&&fallbackRows/primaryRows<0.75;
  const fallbackUnsafe=!usable(parsed)||(parsed.__validation?.suspicious&&!isContinuation(parsed))||drasticDrop;
  console.info('[NARA][GEMINI_CANDIDATE]',{stage:'FALLBACK',model:escalation,rows:fallbackRows,validation:parsed?.__validation?.suspicious?'SUSPICIOUS':usable(parsed)?'VALID':'INVALID',drasticDrop,reasons:[...(parsed?.__validation?.reasons||[]),...(drasticDrop?['LINE_COUNT_DROPPED_SHARPLY']:[])]});
  if(fallbackUnsafe){const error=Object.assign(new Error('Die Rechnung konnte nicht sicher geprüft werden.'),{code:'INVOICE_REVIEW_REQUIRED',reviewRequired:true,diagnostics:{primary:{model:primary,rows:primaryRows,validation:primaryCandidate?.__validation||null},fallback:{model:escalation,rows:fallbackRows,validation:parsed?.__validation||null},reason:drasticDrop?'LINE_COUNT_DROPPED_SHARPLY':'FALLBACK_VALIDATION_FAILED'}});
    // Gelesenes nicht wegwerfen: bestes Ergebnis mitgeben (mehr Positionen, sonst eins mit Rechnungsnummer) → Inhaber prüft es
    const pick=[parsed,primaryCandidate].filter(x=>x&&typeof x==='object'&&(String(x.invoiceNumber||'').trim()||(x.lines||[]).length)).sort((a,b)=>(b.lines||[]).length-(a.lines||[]).length)[0];if(pick)error.candidate=pick;console.info('[NARA][FINAL_SELECTION]',{selection:'REVIEW_REQUIRED',reason:error.diagnostics.reason});throw error}
  console.log('[NARA][FINAL_SELECTION]',{selection:'FALLBACK',model:escalation});
  console.log('[NARA][INVOICE_TIMING] total='+(Date.now()-totalStarted)+'ms');return parsed;
}
// Claude (Anthropic) als Rechnungsleser: PDF/Bild direkt, strukturierte Antwort über ein erzwungenes Tool.
// Aktiv, wenn ANTHROPIC_API_KEY gesetzt ist (NARA_INVOICE_PROVIDER=gemini schaltet zurück). Fällt bei Fehler auf Gemini zurück.
const toClaudeSchema=node=>{if(!node||typeof node!=='object')return node;if(Array.isArray(node))return node.map(toClaudeSchema);const out={};for(const [k,v] of Object.entries(node)){if(k==='nullable')continue;out[k]=toClaudeSchema(v)}if(node.nullable&&typeof node.type==='string')out.type=[node.type,'null'];return out};
const CLAUDE_PROMPT='Lies diese Eingangsrechnung eines Restaurants. Extrahiere ausschließlich sichtbare Daten, erfinde niemals Werte, fehlende Werte = null. Bewahre Artikelcodes und Originalbeschreibungen. Jede Rechnungsposition als eigene Zeile (auch Pfand, Rabatt, Fracht). suggestedInventoryName: kurzer eindeutiger Inventarname aus 2 bis 5 Wörtern ohne Marke, Werbewörter, Halal-/Tiefkühlhinweise und ohne Packungsgröße. Zahlen als JSON-Zahlen (deutsches Komma -> Punkt). Datumsangaben als YYYY-MM-DD. vatRate als Prozentzahl (7, 19, 0). Wenn die Rechnung keine USt ausweist (z.B. Kleinunternehmer), vatAmount=0. '+DOC_KIND_HINT+' Rufe das Tool save_invoice genau einmal auf.';
async function extractClaude({files=[],mimeTypes=[]},fetchImpl=fetch){
  const key=String(process.env.ANTHROPIC_API_KEY||'').trim();
  if(!key)throw Object.assign(new Error('Claude API ist noch nicht konfiguriert.'),{code:'CLAUDE_MISSING_KEY'});
  const started=Date.now(),model=process.env.NARA_INVOICE_MODEL||'claude-sonnet-5-5';
  const content=[...files.map((data,i)=>mimeTypes[i]==='application/pdf'?{type:'document',source:{type:'base64',media_type:'application/pdf',data}}:{type:'image',source:{type:'base64',media_type:mimeTypes[i]||'image/jpeg',data}}),{type:'text',text:CLAUDE_PROMPT}];
  const body={model,max_tokens:8000,tools:[{name:'save_invoice',description:'Speichert die gelesenen Rechnungsdaten.',input_schema:toClaudeSchema(schema)}],tool_choice:{type:'tool',name:'save_invoice'},messages:[{role:'user',content}]};
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),90000);
  try{
    const call=b=>fetchImpl(String(process.env.ANTHROPIC_BASE_URL||'https://api.anthropic.com').replace(/\/+$/,'')+'/v1/messages',{method:'POST',headers:{'Content-Type':'application/json','x-api-key':key,'anthropic-version':'2023-06-01'},body:JSON.stringify(b),signal:controller.signal});
    let r=await call(body);
    let payload=null;try{payload=await r.json()}catch{}
    if(r.status===400&&/tool_choice/.test(String(payload?.error?.message||''))){r=await call({...body,tool_choice:{type:'auto'}});payload=null;try{payload=await r.json()}catch{}}
    console.log('[NARA][CLAUDE_INVOICE] status='+r.status+' model='+model+' pages='+files.length+' ms='+(Date.now()-started));
    if(!r.ok)throw Object.assign(new Error('Claude HTTP '+r.status+(payload?.error?.message?': '+String(payload.error.message).slice(0,200):'')),{status:r.status,code:'CLAUDE_PROVIDER_ERROR',retryAfter:Number(r.headers&&r.headers.get&&r.headers.get('retry-after'))||0});
    const block=(payload?.content||[]).find(b=>b.type==='tool_use'&&b.name==='save_invoice');
    if(!block||!block.input||typeof block.input!=='object')throw Object.assign(new Error('Claude lieferte keine Rechnungsdaten.'),{code:'CLAUDE_EMPTY'});
    const parsed=block.input;if(!Array.isArray(parsed.lines))parsed.lines=[];
    Object.defineProperty(parsed,'__validation',{value:validateExtraction(parsed),enumerable:false});
    Object.defineProperty(parsed,'__provider',{value:'claude:'+model,enumerable:false});
    return parsed;
  }catch(error){if(error.name==='AbortError')error=Object.assign(new Error('Claude Timeout'),{code:'CLAUDE_TIMEOUT'});throw error}
  finally{clearTimeout(timer)}
}
async function extractDeepSeek({files=[],mimeTypes=[]}){
  const started=Date.now(),key=process.env.DEEPSEEK_API_KEY;
  if(!key)throw Object.assign(new Error('DeepSeek API ist noch nicht konfiguriert.'),{code:'DEEPSEEK_MISSING_KEY'});
  if(mimeTypes.some(type=>type==='application/pdf'))throw Object.assign(new Error('DeepSeek Vision unterstützt in diesem Experiment nur Bildseiten.'),{code:'DEEPSEEK_UNSUPPORTED_MEDIA'});
  const prompt='Extrahiere ausschließlich sichtbare Rechnungsdaten. Erfinde niemals Werte. Fehlende Werte null. Bewahre Artikelcodes und Originalbeschreibungen. Deutsche Dezimalzahlen als JSON-Zahlen. Konvertiere kg zu g und L zu ml. Antworte ausschließlich als JSON-Objekt mit diesen Feldern: supplierName, customerNumber, invoiceNumber, invoiceDate, deliveryDate, netAmount, vatAmount, grossAmount, currency, lines. Jede line enthält supplierArticleCode, originalDescription, quantity, packageUnit, packageContent, packageContentUnit, unitPrice, lineTotal, vatRate.';
  const content=[{type:'text',text:prompt},...files.map((data,i)=>({type:'image_url',image_url:{url:'data:'+(mimeTypes[i]||'image/jpeg')+';base64,'+data,detail:'original'}}))];
  const body={model:process.env.DEEPSEEK_MODEL||'deepseek-flash',messages:[{role:'user',content}],response_format:{type:'json_object'},stream:false};
  console.log('[NARA][DEEPSEEK_TIMING] start model='+body.model+' pages='+files.length+' bodyBytes='+Buffer.byteLength(JSON.stringify(body)));
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
  try{
    const r=await fetch('https://api.deepseek.com/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+key},body:JSON.stringify(body),signal:controller.signal});
    let payload=null;try{payload=await r.json()}catch{}
    const ms=Date.now()-started;console.log('[NARA][DEEPSEEK_TIMING] end status='+r.status+' ms='+ms);
    if(!r.ok){const providerError=payload?.error||{};console.error('[NARA][DEEPSEEK_PROVIDER_STATUS]',{status:r.status,type:providerError.type||null,code:providerError.code||null,message:typeof providerError.message==='string'?providerError.message.slice(0,240):null});const e=Object.assign(new Error('DeepSeek HTTP '+r.status),{status:r.status,code:'DEEPSEEK_PROVIDER_ERROR'});throw e}
    const text=payload?.choices?.[0]?.message?.content||'';const parsed=JSON.parse(String(text).replace(/^```json\s*|\s*```$/g,''));Object.defineProperty(parsed,'__validation',{value:validateExtraction(parsed),enumerable:false});Object.defineProperty(parsed,'__usage',{value:payload?.usage||null,enumerable:false});
    console.log('[NARA][DEEPSEEK_RESULT]',{items:Array.isArray(parsed.lines)?parsed.lines.length:0,validation:parsed.__validation.suspicious?'SUSPICIOUS':'OK',promptTokens:payload?.usage?.prompt_tokens??null,completionTokens:payload?.usage?.completion_tokens??null,totalTokens:payload?.usage?.total_tokens??null,ms});
    return parsed;
  }catch(error){if(error.name==='AbortError')error=Object.assign(new Error('DeepSeek Timeout'),{code:'DEEPSEEK_TIMEOUT'});console.error('[NARA][DEEPSEEK_ERROR]',{code:error.code||null,status:error.status||null,message:error.message||null});throw error}
  finally{clearTimeout(timer)}
}
// Allgemeine Gemini-JSON-Anfrage mit derselben Schlüssel-Reihenfolge (gratis 1–3, dann bezahlt _4 …) — z. B. für die Belegart-Erkennung
async function geminiJson({model,prompt,files=[],mimeTypes=[],schema:responseSchema,budgetMs=0}){
  const keys=geminiKeys();if(!keys.length)throw Object.assign(new Error('Gemini API ist noch nicht konfiguriert.'),{code:'MISSING_KEY'});
  const parts=[{text:prompt}];files.forEach((data,i)=>parts.push({inline_data:{mime_type:mimeTypes[i],data}}));
  const body={contents:[{role:'user',parts}],generationConfig:{responseMimeType:'application/json',...(responseSchema?{responseSchema}:{})}};
  const payload=await requestWithKeys(model||process.env.GEMINI_FAST_MODEL||'gemini-flash-lite-latest',body,keys,Date.now,Date.now()+(Number(budgetMs)>0?Number(budgetMs):JSON_BUDGET_MS()));
  const txt=payload?.candidates?.[0]?.content?.parts?.map(x=>x.text||'').join('')||'';
  try{return JSON.parse(txt)}catch{return jsonFromText(txt)}
}
// Mehrere Kassenbons auf EINER gescannten Seite (z. B. Kaufland + Erciyes + Tankstelle nebeneinander): ein Aufruf liefert
// jeden Bon für sich (eigener Laden, Datum, Beträge). Kleines Schema → schneller als der volle Rechnungsleser.
const RECEIPT_LINE={type:'object',properties:{originalDescription:{type:'string',nullable:true},quantity:{type:'number',nullable:true},unitPrice:{type:'number',nullable:true},lineTotal:{type:'number',nullable:true},vatRate:{type:'number',nullable:true}}};
const RECEIPTS_SCHEMA={type:'object',properties:{receipts:{type:'array',items:{type:'object',properties:{supplierName:{type:'string',nullable:true},receiptKind:{type:'string',enum:['GOODS','FUEL','OTHER']},isPaymentSlip:{type:'boolean',nullable:true},supplierCountry:{type:'string',nullable:true},invoiceNumber:{type:'string',nullable:true},invoiceDate:{type:'string',nullable:true},netAmount:{type:'number',nullable:true},vatAmount:{type:'number',nullable:true},grossAmount:{type:'number',nullable:true},tenderedAmount:{type:'number',nullable:true},lines:{type:'array',items:RECEIPT_LINE}},required:['supplierName','receiptKind','grossAmount']}}},required:['receipts']};
const RECEIPTS_PROMPT='Auf diesem Scan liegen ein oder mehrere Kassenbons/Belege (oft mehrere kleine Kassenzettel nebeneinander auf einer Seite). Gib JEDEN Bon als eigenes Element in receipts zurück, in Lesereihenfolge (links nach rechts, oben nach unten). Jeder Zettel mit eigenem Kopf und eigener Summe ist ein eigener Bon — auch zwei Bons desselben Geschäfts. '
  +'Nur sichtbare Daten, nichts erfinden, Fehlendes = null. supplierName = Name des Geschäfts. receiptKind: FUEL = Tankstelle/Kraftstoff (nur Kraftstoff-Bons), GOODS = Lebensmittel/Getränke/Verpackung/Reinigung/Haushalt (auch Metzgerei/Supermarkt im Ausland), OTHER = sonst (z. B. Baumarkt-Werkzeug). isPaymentSlip = true, wenn der Zettel nur ein Kartenzahlungsbeleg («Kundenbeleg», EC/girocard/Kreditkarte, Terminal-ID) ohne Artikel ist. invoiceNumber = Bon-/Belegnummer falls lesbar. invoiceDate als YYYY-MM-DD. '
  +'grossAmount = zu zahlender Gesamtbetrag des Bons (SUMME/Gesamt/Total/Totaal/Zu zahlen), NIEMALS «Gegeben», «Bar», «Rückgeld» oder ein Zwischenwert. tenderedAmount = «Gegeben/Bar»-Betrag falls aufgedruckt, sonst null. netAmount/vatAmount aus dem MwSt-/BTW-Block des Bons (bei mehreren Sätzen die Summen). supplierCountry = ISO-Land des Geschäfts (DE, NL …; «BTW»/«Totaal»/NL-Adresse = NL). lines = gekaufte Artikel mit Betrag (auch Pfand/Leergut, negativ wenn abgezogen); vatRate als Prozentzahl (7, 19, 9, 21). Deutsche Dezimalzahlen als JSON-Zahlen. Antworte nur JSON gemäß Schema.';
async function extractReceipts({files=[],mimeTypes=[]},{request=requestWithKeys,keys=geminiKeys()}={}){
  if(!keys.length)throw Object.assign(new Error('Gemini API ist noch nicht konfiguriert.'),{code:'MISSING_KEY'});
  const parts=[{text:RECEIPTS_PROMPT}];files.forEach((data,i)=>parts.push({inline_data:{mime_type:mimeTypes[i],data}}));
  const body={contents:[{role:'user',parts}],generationConfig:{responseMimeType:'application/json',responseSchema:RECEIPTS_SCHEMA}};
  const model=process.env.GEMINI_RECEIPTS_MODEL||'gemini-flash-latest',started=Date.now();
  const payload=await request(model,body,keys,Date.now,started+INVOICE_BUDGET_MS());
  const txt=payload?.candidates?.[0]?.content?.parts?.map(x=>x.text||'').join('')||'';
  let parsed=null;try{parsed=JSON.parse(txt)}catch{parsed=jsonFromText(txt)}
  const list=(parsed&&Array.isArray(parsed.receipts)?parsed.receipts:[]).filter(r=>r&&typeof r==='object'&&(String(r.supplierName||'').trim()||Number(r.grossAmount)>0));
  console.log('[NARA][RECEIPTS] model='+model+' receipts='+list.length+' ms='+(Date.now()-started));
  return list.map(r=>{const ex={supplierName:r.supplierName??null,customerNumber:null,invoiceNumber:r.invoiceNumber??null,invoiceDate:r.invoiceDate??null,deliveryDate:null,netAmount:r.netAmount??null,vatAmount:r.vatAmount??null,grossAmount:r.grossAmount??null,tenderedAmount:r.tenderedAmount??null,supplierCountry:r.supplierCountry??null,currency:'EUR',documentKind:r.isPaymentSlip===true?'PAYMENT_SLIP':'INVOICE',receiptKind:['GOODS','FUEL','OTHER'].includes(r.receiptKind)?r.receiptKind:'GOODS',
    lines:(Array.isArray(r.lines)?r.lines:[]).filter(l=>l&&typeof l==='object').map(l=>({supplierArticleCode:null,originalDescription:l.originalDescription??null,suggestedInventoryName:null,quantity:l.quantity??null,packageUnit:null,packageContent:null,packageContentUnit:null,unitPrice:l.unitPrice??null,lineTotal:l.lineTotal??null,vatRate:l.vatRate??null}))};
    Object.defineProperty(ex,'__validation',{value:validateExtraction(ex),enumerable:false});return ex});
}
module.exports={extract,extractReceipts,requestWithKeys,geminiJson,extractGlm,jsonFromText,isContinuation,extractClaude,extractDeepSeek,validateExtraction,toClaudeSchema,geminiKeys,_keyCooldown:keyCooldown,_retry:RETRY};
