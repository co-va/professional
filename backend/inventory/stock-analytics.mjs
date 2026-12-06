// Warehouse analytics projects persisted facts. It is not a second price engine.
const decimal = value => value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
const day = value => String(value || '').slice(0,10);
const validDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value+'T00:00:00Z'));
export function projectStockAnalytics(payload, today = new Date().toISOString().slice(0,10)) {
  const item=payload?.item;
  if(!item||typeof item.itemId!=='string'||typeof item.unit!=='string'||!item.unit||
      !Array.isArray(payload.periods)||!Array.isArray(payload.catalogs)||!validDay(today))throw Error('Invalid warehouse facts');
  const sources=new Map(payload.catalogs.map(row=>[row.id,row]));
  const known=payload.periods.filter(row=>row.unitCost!=null).map(row=>{
    const unitCost=decimal(row.unitCost),effectiveFrom=day(row.effectiveFrom);
    if(unitCost==null||unitCost<0||!validDay(effectiveFrom))throw Error('Invalid stored period');
    const source=sources.get(row.catalogId);
    return {effectiveFrom,unitCost,catalogId:row.catalogId??null,
      counterpartyName:source?.counterparty?.name??null,catalogFilename:source?.filename??null};
  }).sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom));
  if(new Set(known.map(row=>row.effectiveFrom)).size!==known.length)throw Error('Duplicate stored periods');
  const periods=known.map((row,i)=>({...row,effectiveTo:known[i+1]?.effectiveFrom??null}));
  const current=[...periods].reverse().find(row=>row.effectiveFrom<=today)||periods[0]||null;
  const gross=decimal(item.grossWeight),tare=decimal(item.tareWeight);
  // Net weight is a diagnostic of the card's explicit measurements, not a
  // substitute for a missing conversion or a calculated historical price.
  const net=gross!=null&&gross>=0&&tare!=null&&tare>=0&&gross>=tare?Math.round((gross-tare)*1000)/1000:null;
  return {itemId:item.itemId,today,unit:item.unit,net,unitCost:current?.unitCost??null,
    periods,status:current?'known':'missing-period',purchaseSource:payload.primaryOffer?.supplier??null,
    facts:{receiptUnit:item.receiptUnit??null,consumeUnit:item.consumeUnit??null,saleUnit:item.saleUnit??null,
      canSell:item.canSell===true,nominalUnit:item.nominalUnit??null,nominalQuantity:decimal(item.nominalQuantity),
      packageQuantity:decimal(item.packageQuantity),grossWeight:gross,tareWeight:tare,
      conversionRules:Array.isArray(item.conversionRules)?item.conversionRules:[],
      referencePrice:decimal(item.referencePrice),baseUnitPrice:decimal(item.baseUnitPrice)},
  };
}
const json=(res,status,value)=>{res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','private, no-store');res.writeHead(status).end(JSON.stringify(value));};
export function createStockAnalyticsHandler({coreOrigin=process.env.PROFESSIONAL_CORE_ORIGIN||'https://api.va-tools.ru',fetchImpl=fetch}={}) {
  const origin=new URL(coreOrigin);
  if(origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||
      (origin.protocol!=='https:'&&!(origin.protocol==='http:'&&['localhost','127.0.0.1'].includes(origin.hostname))))throw Error('Invalid Core origin');
  return async function stockAnalytics(req,res) {
    const match=/^\/inventory\/items\/([^/?#]+)\/cost-history$/.exec(req.url||'');
    if(!match)return false;
    if(req.method!=='GET'){res.setHeader('Allow','GET');json(res,405,{message:'Метод не поддерживается.'});return true;}
    const authorization=req.headers.authorization;
    if(typeof authorization!=='string'||!/^Bearer [^\s]+$/.test(authorization)){json(res,401,{message:'Требуется авторизация.'});return true;}
    let id;
    try{id=decodeURIComponent(match[1]);}catch{id='';}
    if(!id||id.length>200||/[\x00-\x1f/\\]/.test(id)){json(res,400,{message:'Некорректная складская позиция.'});return true;}
    try{
      const response=await fetchImpl(new URL('/inventory/items/'+encodeURIComponent(id)+'/stock-facts',origin),{
        headers:{authorization,accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000),cache:'no-store'});
      if(!response.ok){
        if(response.body)await response.body.cancel().catch(()=>{});
        const denied=[401,403,404].includes(response.status);
        json(res,denied?response.status:502,{message:denied?'Складская позиция недоступна.':'Не удалось получить факты складской позиции.'});return true;
      }
      const payload=await response.json();
      if(payload?.item?.itemId!==id)throw Error('Wrong item');
      json(res,200,projectStockAnalytics(payload));
    }catch(error){json(res,error?.name==='TimeoutError'?504:502,{message:'Не удалось получить историю себестоимости.'});}
    return true;
  };
}
