// The clean Professional card owns physical facts. Purchase prices are
// written to history in the same transaction as the originating operation.
import {createHash} from 'node:crypto';
import {normalizeStockUnit,stockReceiptContents,calculateStockPrice} from './warehouse-engine.mjs';
import {purchaseHistory,purchasePriceAt} from './purchase-history.mjs';
import {createPurchaseHistoryStore} from './purchase-history-store.mjs';
const DAY=()=>new Date().toISOString().slice(0,10);
const FIELDS=['name','code','receiptUnit','accountingUnit','piecesPerPackage','measuredAmount','tareWeight','canConsume','canSell'];
const own=(o,k)=>Object.hasOwn(o,k);
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o);
const statusError=(status,message)=>Object.assign(Error(message),{status});
const positive=(v,k,whole=false)=>{
  if(v==null||v==='')return null;
  if(typeof v!=='number'&&typeof v!=='string')throw Error('Некорректное значение: '+k);
  const s=String(v).replace(',','.');
  if(!/^\d{1,11}(?:\.\d{1,3})?$/.test(s)||!(Number(s)>0)||whole&&!Number.isSafeInteger(Number(s)))throw Error('Некорректное значение: '+k);
  return Number(s);
};
export function normalizeUnitPatch(raw){
  if(!plain(raw))throw Error('Некорректные данные карточки.');
  const result={};
  for(const [k,v] of Object.entries(raw)){
    if(!FIELDS.includes(k))throw Error('Недопустимое поле карточки: '+k);
    if(k==='name'||k==='code'){
      if(k==='code'&&(v==null||v==='')){result[k]=null;continue;}
      if(typeof v!=='string'||!v.trim()||v.length>300)throw Error('Некорректное поле: '+k);
      result[k]=v.trim();
    }else if(k==='receiptUnit'||k==='accountingUnit'){
      const unit=normalizeStockUnit(v);
      if(!(k==='receiptUnit'?['шт.','уп.']:['шт.','г','мл']).includes(unit))throw Error('Некорректная единица: '+k);
      result[k]=unit;
    }else if(k==='canConsume'||k==='canSell'){
      if(typeof v!=='boolean')throw Error('Некорректный переключатель: '+k);
      result[k]=v;
    }else result[k]=positive(v,k,k==='piecesPerPackage');
  }
  return result;
}
function cleanItem(previous,patch){
  const next={code:null,piecesPerPackage:null,measuredAmount:null,tareWeight:null,canConsume:false,canSell:false,...previous,...normalizeUnitPatch(patch)};
  if(!next.name||!next.receiptUnit||!next.accountingUnit)throw Error('Укажите наименование, приход и единицу учёта.');
  if(next.receiptUnit!=='уп.'){
    if(own(patch,'piecesPerPackage')&&next.piecesPerPackage!=null)throw Error('Количество штук указывается только для упаковки.');
    next.piecesPerPackage=null;
  }
  if(next.accountingUnit==='шт.'){
    if(own(patch,'measuredAmount')&&next.measuredAmount!=null)throw Error('Штучный товар не требует массы или объёма.');
    next.measuredAmount=null;
  }
  if(next.accountingUnit!=='г'){
    if(own(patch,'tareWeight')&&next.tareWeight!=null)throw Error('Тара применима только к граммам.');
    next.tareWeight=null;
  }
  if(next.tareWeight!=null&&next.measuredAmount!=null&&next.tareWeight>=next.measuredAmount)throw Error('Тара должна быть меньше массы.');
  return next;
}
export function stockCardView(state,today=DAY()){
  const item=state.item,rows=purchaseHistory(state.purchaseHistory,item.itemId),purchase=purchasePriceAt(rows,item.itemId,today);
  return {itemId:item.itemId,item,today,version:state.version,contents:stockReceiptContents(item),
    purchaseHistory:rows,currentPurchase:purchase,...calculateStockPrice(item,purchase)};
}
export function stockPriceProjection(state,today=DAY()){
  const view=stockCardView(state,today);
  return {itemId:view.itemId,currentPurchase:view.currentPurchase,
    accountingUnit:view.accountingUnit,unitCost:view.unitCost};
}
export function planStockCardEdit(state,input){
  if(input.expectedVersion!==state.version)throw statusError(409,'Карточка изменилась.');
  return cleanItem(state.item,input.patch);
}
const SELECT='item_id AS "itemId",name,code,receipt_unit AS "receiptUnit",accounting_unit AS "accountingUnit",pieces_per_package AS "piecesPerPackage",measured_amount AS "measuredAmount",tare_weight AS "tareWeight",can_consume AS "canConsume",can_sell AS "canSell"';
const DB_FIELDS=['name','code','receipt_unit','accounting_unit','pieces_per_package','measured_amount','tare_weight','can_consume','can_sell'];
const values=item=>FIELDS.map(k=>item[k]);
const fromRow=r=>({...r,measuredAmount:r.measuredAmount==null?null:Number(r.measuredAmount),tareWeight:r.tareWeight==null?null:Number(r.tareWeight)});
const version=item=>createHash('sha256').update(JSON.stringify(item)).digest('hex');
export function createWarehouseCardStore(db){
  const prices=createPurchaseHistoryStore(db);
  async function transaction(fn,readOnly=false){
    const tx=await db.connect();
    try{
      await tx.query(readOnly?'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY':'BEGIN');
      const result=await fn(tx);await tx.query('COMMIT');return result;
    }catch(error){await tx.query('ROLLBACK').catch(()=>{});throw error;}finally{tx.release();}
  }
  async function state(tx,tenantId,itemId,lock=false){
    const result=await tx.query('SELECT '+SELECT+' FROM warehouse_item WHERE tenant_id=$1 AND item_id=$2'+(lock?' FOR UPDATE':''),[tenantId,itemId]);
    if(result.rows.length!==1)throw statusError(404,'Товар не найден.');
    const item=fromRow(result.rows[0]);
    return {item,version:version(item),purchaseHistory:await prices.history(tenantId,itemId,tx)};
  }
  return {
    read:(tenantId,itemId)=>transaction(tx=>state(tx,tenantId,itemId),true),
    readPrices:(tenantId,today)=>transaction(async tx=>{
      const cards=await tx.query('SELECT '+SELECT+' FROM warehouse_item WHERE tenant_id=$1 ORDER BY item_id',[tenantId]);
      const byItem=await prices.historyAll(tenantId,tx);
      return cards.rows.map(row=>{
        const item=fromRow(row);
        return stockPriceProjection({item,purchaseHistory:byItem.get(item.itemId)||[]},today);
      });
    },true),
    edit:(tenantId,itemId,input)=>transaction(async tx=>{
      const before=await state(tx,tenantId,itemId,true),item=planStockCardEdit(before,input);
      await tx.query('UPDATE warehouse_item SET '+DB_FIELDS.map((k,i)=>k+'=$'+(i+3)).join(',')+' WHERE tenant_id=$1 AND item_id=$2',[tenantId,itemId,...values(item)]);
      return state(tx,tenantId,itemId);
    }),
    create:(tenantId,itemId,input)=>transaction(async tx=>{
      const item=cleanItem({itemId},input.patch);
      await tx.query('INSERT INTO warehouse_item (tenant_id,item_id,'+DB_FIELDS.join(',')+') VALUES ('+Array.from({length:11},(_,i)=>'$'+(i+1)).join(',')+')',[tenantId,itemId,...values(item)]);
      if(input.initialPurchase!=null){
        const p=input.initialPurchase;
        await prices.append(tx,tenantId,{itemId,kind:'created',sourceId:itemId,effectiveFrom:p.effectiveFrom,
          purchasePrice:p.purchasePrice,receiptUnit:item.receiptUnit,supplierId:null});
      }
      return state(tx,tenantId,itemId);
    }),
    // Supplier import/link/change operations use this inside their own transaction.
    recordPurchase:(tx,tenantId,fact)=>prices.append(tx,tenantId,fact),
  };
}
export function createStockCardHandler({warehouseDb,coreOrigin=process.env.PROFESSIONAL_CORE_ORIGIN||'https://api.va-tools.ru',fetchImpl=fetch,historyToday=DAY}={}){
  const origin=new URL(coreOrigin);
  if(origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||
      (origin.protocol!=='https:'&&!(origin.protocol==='http:'&&['127.0.0.1','localhost'].includes(origin.hostname))))throw Error('Invalid Core origin');
  const storage=warehouseDb?createWarehouseCardStore(warehouseDb):null;
  const reply=(res,status,value)=>{res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','private, no-store');res.writeHead(status).end(JSON.stringify(value));};
  async function actor(auth){
    async function platform(path){
      const response=await fetchImpl(new URL(path,origin),{headers:{authorization:auth,accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw statusError([401,403].includes(response.status)?response.status:502,'Рабочее пространство недоступно.');
      return response.json();
    }
    const [session,access]=await Promise.all([platform('/auth/me'),platform('/saas-access/me')]);
    const tenant=session?.tenant?.id;
    if(session?.role!=='OWNER'||typeof tenant!=='string'||!tenant||access?.tenantId!==tenant||access.status!=='ACTIVE')throw statusError(403,'Рабочее пространство недоступно.');
    return tenant;
  }
  return async function handle(req,res){
    const m=/^\/inventory\/items\/([^/?#]+)\/(unit-rules|purchase-history)$/.exec(req.url||'');
    const batch=req.url==='/inventory/unit-prices';
    if(!m&&!batch)return false;
    const methods=batch||m[2]==='purchase-history'?['GET']:['GET','POST','PUT'];
    if(!methods.includes(req.method)){res.setHeader('Allow',methods.join(', '));reply(res,405,{message:'Метод не поддерживается.'});return true;}
    const auth=req.headers.authorization;
    if(typeof auth!=='string'||!/^Bearer [^\s]+$/.test(auth)){reply(res,401,{message:'Требуется авторизация.'});return true;}
    if(!storage){reply(res,503,{message:'Хранилище склада Professional не подключено.'});return true;}
    let id='';
    if(!batch){
      try{id=decodeURIComponent(m[1]);}catch{id='';}
      if(!id||id.length>200||/[\x00-\x1f/\\]/.test(id)){reply(res,400,{message:'Некорректная позиция.'});return true;}
    }
    try{
      const tenant=await actor(auth);
      if(batch){
        const today=historyToday();
        reply(res,200,{today,items:await storage.readPrices(tenant,today)});
        return true;
      }
      if(req.method==='GET'){reply(res,200,stockCardView(await storage.read(tenant,id),historyToday()));return true;}
      let raw='',size=0;
      for await(const part of req){size+=part.length;if(size>65536){reply(res,413,{message:'Слишком большой запрос.'});return true;}raw+=part.toString();}
      let input;
      try{
        input=JSON.parse(raw);
        if(!plain(input)||!plain(input.patch))throw Error('Некорректный запрос.');
        const allowed=req.method==='POST'?['patch','initialPurchase']:['patch','expectedVersion'];
        if(Object.keys(input).some(k=>!allowed.includes(k)))throw Error('Недопустимые поля запроса.');
        if(input.initialPurchase!=null&&(!plain(input.initialPurchase)||Object.keys(input.initialPurchase).some(k=>!['effectiveFrom','purchasePrice'].includes(k))))throw Error('Некорректная исходная цена.');
        normalizeUnitPatch(input.patch);
      }catch(e){reply(res,400,{message:e.message});return true;}
      try{
        const saved=req.method==='POST'?await storage.create(tenant,id,input):await storage.edit(tenant,id,input);
        reply(res,req.method==='POST'?201:200,stockCardView(saved,historyToday()));
      }catch(e){
        if(e.status)throw e;
        if(e.code==='23505')throw statusError(409,'Позиция или код уже существует.');
        if(e.code==='23514'||e.code==='23503'||!e.code)throw statusError(400,e.code?'Некорректные данные.':e.message);
        throw e;
      }
    }catch(e){reply(res,[400,401,403,404,409].includes(e.status)?e.status:502,{message:e.status&&[400,401,403,404,409].includes(e.status)?e.message:'Не удалось получить или сохранить складскую карточку.'});}
    return true;
  };
}
