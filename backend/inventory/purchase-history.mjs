// Professional / Stock: dated purchase facts, independent of the product card.
// An event is appended only by a confirmed purchase-price source operation.
const TYPES=new Set(['created','supplier-linked','supplier-price-changed','price-list-imported','price-list-changed','purchase-confirmed']);
const day=value=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error('Некорректная дата действия цены.');
  const d=new Date(value+'T00:00:00Z');
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==value)throw Error('Некорректная дата действия цены.');
  return value;
};
const string=(v,k)=>{if(typeof v!=='string'||!v.trim())throw Error('Не указано: '+k);return v;};
const unit=v=>{if(v==='шт'||v==='шт.')return 'шт.';if(v==='уп'||v==='уп.')return 'уп.';throw Error('Приход: шт. или уп.');};
const price=v=>{
  if(typeof v!=='number'&&typeof v!=='string')throw Error('Не указана закупочная цена.');
  const s=String(v);
  if(!/^\d{1,10}(?:\.\d{1,4})?$/.test(s)||!Number.isFinite(Number(s)))throw Error('Некорректная закупочная цена.');
  return Number(s);
};
export function normalizePurchaseFact(input){
  if(!input||!TYPES.has(input.kind))throw Error('Некорректный источник закупочной цены.');
  const recordedAt=new Date(string(input.recordedAt,'дата записи'));
  if(!Number.isFinite(recordedAt.getTime()))throw Error('Некорректная дата записи.');
  return {itemId:string(input.itemId,'товар'),sourceId:string(input.sourceId,'источник'),
    kind:input.kind,effectiveFrom:day(input.effectiveFrom),recordedAt:recordedAt.toISOString(),
    purchasePrice:price(input.purchasePrice),receiptUnit:unit(input.receiptUnit),
    supplierId:input.supplierId==null?null:string(input.supplierId,'контрагент'),
    supplier:input.supplier==null?null:string(input.supplier,'название контрагента')};
}
const key=r=>JSON.stringify([r.itemId,r.kind,r.sourceId]);
const order=(a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom)||a.recordedAt.localeCompare(b.recordedAt)||key(a).localeCompare(key(b));
export function purchaseHistory(rows,itemId){
  string(itemId,'товар');
  const seen=new Set();
  return rows.map(normalizePurchaseFact).filter(r=>r.itemId===itemId).map(r=>{
    const k=key(r);if(seen.has(k))throw Error('Повтор источника цены.');seen.add(k);return r;
  }).sort(order);
}
export function appendPurchaseFact(rows,input){
  const next=normalizePurchaseFact(input);
  const old=rows.map(normalizePurchaseFact).find(r=>key(r)===key(next));
  if(old){
    // Retrying the same source operation is idempotent even if the request time differs.
    const {recordedAt:a,supplier:displayA,...previous}=old,{recordedAt:b,supplier:displayB,...incoming}=next;
    if(JSON.stringify(previous)!==JSON.stringify(incoming))throw Error('Источник уже записан с другими данными.');
    return rows;
  }
  return [...rows,next];
}
export function purchasePriceAt(rows,itemId,date){
  const d=day(date);
  return purchaseHistory(rows,itemId).filter(r=>r.effectiveFrom<=d).at(-1)??null;
}
