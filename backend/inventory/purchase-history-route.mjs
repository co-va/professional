import {purchasePriceAt} from './purchase-history.mjs';
const DAY=()=>new Date().toISOString().slice(0,10);
const json=(res,status,value)=>{res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','private, no-store');res.writeHead(status).end(JSON.stringify(value));};
const validId=value=>typeof value==='string'&&value.length>0&&value.length<=200&&!/[\x00-\x1f/\\]/.test(value);
export function createPurchaseHistoryHandler({purchaseHistoryStore:store,coreOrigin=process.env.PROFESSIONAL_CORE_ORIGIN||'https://api.va-tools.ru',
  fetchImpl=fetch,resolvePurchaseSupplierNames,historyToday=DAY}={}){
  const origin=new URL(coreOrigin);
  if(origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||
    (origin.protocol!=='https:'&&!(origin.protocol==='http:'&&['127.0.0.1','localhost'].includes(origin.hostname))))throw Error('Invalid Core origin');
  async function platform(path,authorization){
    const r=await fetchImpl(new URL(path,origin),{headers:{authorization,accept:'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
    if(!r.ok){const e=Error('Проверка доступа не пройдена.');e.status=[401,403].includes(r.status)?r.status:502;throw e;}
    return r.json();
  }
  return async function handle(req,res){
    const m=/^\/inventory\/items\/([^/?#]+)\/purchase-history$/.exec(req.url||'');
    if(!m)return false;
    if(req.method!=='GET'){res.setHeader('Allow','GET');json(res,405,{message:'Метод не поддерживается.'});return true;}
    const authorization=req.headers.authorization;
    if(typeof authorization!=='string'||!/^Bearer [^\s]+$/.test(authorization)){json(res,401,{message:'Требуется авторизация.'});return true;}
    let itemId;try{itemId=decodeURIComponent(m[1]);}catch{itemId='';}
    if(!validId(itemId)){json(res,400,{message:'Некорректная позиция.'});return true;}
    if(!store){json(res,503,{message:'Хранилище истории закупок ещё не подключено.'});return true;}
    try{
      const [session,access]=await Promise.all([platform('/auth/me',authorization),platform('/saas-access/me',authorization)]);
      const tenantId=session?.tenant?.id;
      if(!validId(tenantId)||session?.role!=='OWNER'||access?.tenantId!==tenantId||access.status!=='ACTIVE'){
        json(res,403,{message:'Рабочее пространство недоступно.'});return true;
      }
      if(!await store.itemExists(tenantId,itemId)){json(res,404,{message:'Складская позиция не найдена.'});return true;}
      const today=historyToday(),facts=await store.history(tenantId,itemId);
      const ids=[...new Set(facts.map(r=>r.supplierId).filter(Boolean))];
      // Supplier labels are resolved from the counterparty owner; the history
      // itself stores only a foreign identifier, never a second name field.
      const names=resolvePurchaseSupplierNames?await resolvePurchaseSupplierNames(tenantId,ids):new Map();
      const decorate=r=>r?{...r,supplier:r.supplierId?names.get(r.supplierId)??null:null}:null;
      json(res,200,{itemId,today,purchaseHistory:facts.map(decorate),currentPurchase:decorate(purchasePriceAt(facts,itemId,today))});
    }catch(error){json(res,error?.status||502,{message:error?.status===401?'Требуется авторизация.':'Не удалось получить историю закупок.'});}
    return true;
  };
}
