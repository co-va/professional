// Professional owns the unit rules. The storage API receives an explicit
// write-set and version; it has no pricing or unit logic.
import {
  normalizeStockUnit,stockUnitFacts,stockReceiptContents,purchasePrice,calculateStockPrice,
  normalizePriceHistory,priceAt,planPriceChange,quoteStockConsumption,
} from './warehouse-engine.mjs';
const DAY=()=>new Date().toISOString().slice(0,10);
const UNIT_FIELDS=new Set(['unit','receiptUnit','consumeUnit','saleUnit','nominalUnit','thresholdUnit']);
const QUANTITY_FIELDS=new Set(['nominalQuantity','packageQuantity','grossWeight','tareWeight','consumeQuantity','saleQuantity','referencePrice']);
const BOOL_FIELDS=new Set(['canConsume','canSell']);
const FIELDS=new Set([...UNIT_FIELDS,...QUANTITY_FIELDS,...BOOL_FIELDS,'conversionRules']);
const own=(o,k)=>Object.hasOwn(o,k);
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o);
function cleanNumber(v,k) {
  if(v==null||v==='')return null;
  if(typeof v!=='number'&&typeof v!=='string')throw Error('Некорректное значение: '+k);
  const x=Number(String(v).trim().replace(',','.'));
  if(!Number.isFinite(x)||x<0||x>9999999999)throw Error('Некорректное значение: '+k);
  return x;
}
function cleanUnit(v,key) {
  if(v==null||v==='') {
    if(key==='unit')throw Error('Единица учёта обязательна.');
    return null;
  }
  const normalized=normalizeStockUnit(v);
  if(!normalized)throw Error('Неизвестная единица: '+key);
  return normalized;
}
export function normalizeUnitPatch(raw) {
  if(!plain(raw))throw Error('Некорректные данные карточки.');
  const result={};
  for(const [key,value] of Object.entries(raw)){
    if(!FIELDS.has(key))throw Error('Поле не принадлежит правилам единиц: '+key);
    if(UNIT_FIELDS.has(key))result[key]=cleanUnit(value,key);
    else if(QUANTITY_FIELDS.has(key))result[key]=cleanNumber(value,key);
    else if(BOOL_FIELDS.has(key)){
      if(typeof value!=='boolean')throw Error('Некорректный переключатель: '+key);
      result[key]=value;
    }else{
      if(value===null){result[key]=null;continue;}
      if(!Array.isArray(value)||value.length>20)throw Error('Некорректные правила пересчёта.');
      const seen=new Set();
      result[key]=value.map(r=>{
        if(!plain(r)||Object.keys(r).some(k=>!['unit','stockPerUnit'].includes(k)))throw Error('Некорректное правило пересчёта.');
        const u=cleanUnit(r.unit,'unit'),f=cleanNumber(r.stockPerUnit,'stockPerUnit');
        if(!(f>0)||seen.has(u))throw Error('Неверный или повторный коэффициент пересчёта.');
        seen.add(u);return {unit:u,stockPerUnit:f};
      });
    }
  }
  return result;
}
export function stockCardView(state, today=DAY()) {
  const {item:rawItem,offers=[],periods=[]}=state;
  const item={...rawItem};
  for(const key of UNIT_FIELDS)if(item[key]!=null)item[key]=normalizeStockUnit(item[key])||item[key];
  if(Array.isArray(item.conversionRules))item.conversionRules=item.conversionRules.map(r=>({...r,unit:normalizeStockUnit(r.unit)||r.unit}));
  const price=purchasePrice(item,offers);
  const expected=calculateStockPrice(item,price.value);
  const current=priceAt(periods,today);
  const expense=quoteStockConsumption(item,periods,{date:today,quantity:1,unit:item.consumeUnit||item.unit});
  return {item,today,version:state.version,units:stockUnitFacts(item),purchase:price,expected,
    unitCost:current?.unitCost??null,consumeUnitPrice:expense.unitCost,periods:normalizePriceHistory(periods),
    pricePeriod:current,rateMatchesSource:current?.unitCost!=null&&expected.stockUnitCost===current.unitCost};
}
export function planStockCardEdit(state,input,today=DAY()) {
  const patch=normalizeUnitPatch(input.patch);
  const measurementKeys=['receiptUnit','unit','consumeUnit','nominalUnit','nominalQuantity','grossWeight','tareWeight','packageQuantity'];
  if(measurementKeys.some(key=>own(patch,key))){
    const next={...state.item,...patch};
    // An explicit nominal edit supersedes an obsolete no-tare gross input.
    if(own(patch,'nominalQuantity')&&!own(patch,'grossWeight')&&
        !(Number(next.tareWeight)>0))next.grossWeight=null;
    const m=stockReceiptContents(next);
    if(m.mode==='pack'){
      Object.assign(patch,{packageQuantity:m.quantity,nominalQuantity:null,nominalUnit:null,grossWeight:null,tareWeight:null});
    }else{
      Object.assign(patch,{packageQuantity:null,nominalQuantity:m.quantity,nominalUnit:m.unit,
        grossWeight:m.grossWeight,tareWeight:m.tareWeight});
    }
  }
  const item={...state.item,...patch};
  if(own(patch,'unit')&&normalizeStockUnit(patch.unit)!==normalizeStockUnit(state.item.unit)&&
      (state.movementCount>0||state.periods.length>0))
    throw Error('Нельзя заменить учётную единицу существующей истории. Требуется отдельная операция пересчёта.');
  // A card can be saved incomplete. Unknown is explicitly persisted as NULL,
  // never as zero; the earlier history stays intact.
  const price=purchasePrice(item,state.offers);
  const calculated=calculateStockPrice(item,price.value);
  const effectiveFrom=input.effectiveFrom??today;
  const previous=normalizePriceHistory(state.periods);
  // Only edits of source price or unit facts can change the rate. A checkbox
  // or unrelated sale preference must never create a new purchase period.
  const relevant=['unit','receiptUnit','nominalUnit','nominalQuantity','packageQuantity','grossWeight','tareWeight','referencePrice','conversionRules'];
  const reprice=relevant.some(key=>own(patch,key)&&JSON.stringify(patch[key])!==JSON.stringify(state.item[key]));
  let periods=previous, current=priceAt(previous,today)?.unitCost??null;
  if(reprice){
    const sameDay=previous.find(p=>p.effectiveFrom===effectiveFrom);
    if(effectiveFrom<today&&!input.correct)throw Error('Изменение исторической даты требует подтверждения корректировки.');
    const plan=planPriceChange(item,previous,{effectiveFrom,receiptPrice:price.value,
      catalogId:price.offerId?state.offers.find(o=>o.offerId===price.offerId)?.catalogItemId?state.linkedCatalogId??null:null:null,
      today,correct:input.correct===true||effectiveFrom===today&&!!sameDay});
    periods=plan.periods;current=plan.currentUnitCost;
  }
  return {expectedVersion:state.version,patch,periods:periods.map(({effectiveFrom,unitCost,catalogId})=>({effectiveFrom,unitCost,catalogId})),
    baseUnitPrice:current,calculated};
}

export function createStockCardHandler({coreOrigin=process.env.PROFESSIONAL_CORE_ORIGIN||'https://api.va-tools.ru',
  serviceKey=process.env.WAREHOUSE_STORAGE_KEY,fetchImpl=fetch}={}) {
  const origin=new URL(coreOrigin);
  if(origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||
      (origin.protocol!=='https:'&&!(origin.protocol==='http:'&&['127.0.0.1','localhost'].includes(origin.hostname))))throw Error('Invalid Core origin');
  const reply=(res,status,value)=>{res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','private, no-store');res.writeHead(status).end(JSON.stringify(value));};
  async function storage(id,auth,method='GET',body) {
    const response=await fetchImpl(new URL('/warehouse-storage/items/'+encodeURIComponent(id),origin),{
      method,headers:{authorization:auth,'X-VA-Warehouse-Service-Key':serviceKey,accept:'application/json','content-type':'application/json'},
      ...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(18000)});
    const result=await response.json().catch(()=>({}));
    if(!response.ok){const e=Error(typeof result.message==='string'?result.message:'Хранилище недоступно.');e.status=response.status;throw e;}
    if(result?.item?.itemId!==id||typeof result.version!=='string'||!Array.isArray(result.periods)||!Array.isArray(result.offers))
      throw Error('Хранилище вернуло неполные данные.');
    return result;
  }
  return async function handle(req,res) {
    const m=/^\/inventory\/items\/([^/?#]+)\/unit-rules$/.exec(req.url||'');
    if(!m)return false;
    // Candidate route stays closed until explicitly configured. It is not a
    // fallback used by the existing UI or legacy price engine.
    if(!serviceKey){reply(res,503,{message:'Новый складской контур не подключён.'});return true;}
    if(!['GET','PUT'].includes(req.method)){res.setHeader('Allow','GET, PUT');reply(res,405,{message:'Метод не поддерживается.'});return true;}
    const auth=req.headers.authorization;
    if(typeof auth!=='string'||!/^Bearer [^\s]+$/.test(auth)){reply(res,401,{message:'Требуется авторизация.'});return true;}
    let id;
    try{id=decodeURIComponent(m[1]);}catch{id='';}
    if(!id||id.length>200||/[\x00-\x1f/\\]/.test(id)){reply(res,400,{message:'Некорректная позиция.'});return true;}
    try{
      const state=await storage(id,auth);
      if(req.method==='GET'){reply(res,200,stockCardView(state));return true;}
      let raw='',size=0;
      for await(const part of req){size+=part.length;if(size>65536){reply(res,413,{message:'Слишком большой запрос.'});return true;}raw+=part.toString();}
      let input,plan;
      try{
        input=JSON.parse(raw);
        if(!plain(input)||typeof input.expectedVersion!=='string')throw Error('Нет версии карточки.');
        if(input.expectedVersion!==state.version){reply(res,409,{message:'Карточка изменилась. Обновите данные.'});return true;}
        plan=planStockCardEdit(state,input);
      }catch(e){reply(res,400,{message:e.message});return true;}
      const saved=await storage(id,auth,'PUT',{expectedVersion:plan.expectedVersion,patch:plan.patch,periods:plan.periods,baseUnitPrice:plan.baseUnitPrice});
      reply(res,200,stockCardView(saved));
    }catch(e){
      reply(res,[400,401,403,404,409,503].includes(e.status)?e.status:502,{message:e.status&&[400,401,403,404,409,503].includes(e.status)?e.message:'Не удалось получить или сохранить складскую карточку.'});
    }
    return true;
  };
}
