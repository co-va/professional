import { offerPrice } from './purchase-order-plan.mjs';
import { canonicalInventoryUnit } from './stock-movement-quantity.mjs';
import { priceForExpenseAt, purchaseAt, warehouseReceiptUnitCost, warehouseReceiptExpense } from '../../core/inventory/warehouse-pricing.js';

const day=v=>String(v??'').slice(0,10);
const id=v=>String(v??'').trim().toLocaleUpperCase('ru-RU');
const decimal=v=>v==null||v===''||!Number.isFinite(Number(v))?null:Number(v);
const positive=v=>decimal(v)>0?Number(v):null;
const money=v=>Math.round((v+Number.EPSILON)*10000)/10000;
function unitRateFact(item,purchase,supplied){
  const moneyInput=decimal(purchase);
  if(moneyInput==null||moneyInput<0)return null;
  const stock=canonicalInventoryUnit(item.unit),receipt=canonicalInventoryUnit(item.receiptUnit)??(stock==='уп.'?'уп.':'шт.');
  const nominal=canonicalInventoryUnit(item.nominalUnit),gross=positive(item.grossWeight),tare=decimal(item.tareWeight)??0;
  let contents=stock==='г'&&gross!=null?(gross>tare?gross-tare:null):
    stock===nominal?positive(item.nominalQuantity):null;
  const pack=positive(item.packageQuantity),units=positive(supplied);
  let divisor;
  if(receipt==='шт.'&&stock==='шт.')divisor=1;
  else if(receipt==='шт.'&&['г','мл'].includes(stock))divisor=contents??(pack>1?pack:null)??(units>1?units:null);
  else if(receipt==='уп.'&&stock==='уп.')divisor=1;
  else if(receipt==='уп.')divisor=pack??units;
  else divisor=contents??units??pack;
  const unitCost=warehouseReceiptUnitCost(moneyInput,divisor);
  return unitCost==null?null:{unitCost,purchasePrice:moneyInput,contents:divisor};
}
function same(row,pair){
  const sku=id(row.supplierSku),barcode=id(row.barcode),s=id(pair.supplierSku??pair.sku),b=id(pair.barcode);
  return !(s&&sku&&s!==sku)&&!(b&&barcode&&b!==barcode)&&Boolean(s&&s===sku||b&&b===barcode);
}
function applicable(periods,on){
  let selected=null;
  for(const period of periods){if(period.effectiveFrom>on)break;selected=period;}
  return selected?.unitCost??null;
}
export function planWarehouseTimeline({item,offer,linked,versions,periods,expenseFacts,today}){
  const history=Array.isArray(periods)?periods:[],batches=Array.isArray(versions)?versions:[];
  const knownIds=new Set(history.map(row=>row.catalogId).filter(Boolean));
  const pairs=[{sku:item.sku,barcode:item.barcode},...(Array.isArray(item.identifierPairs)?item.identifierPairs:[])];
  const facts=[],matchedCatalogs=new Set();
  for(const version of batches){
    if(version.parserStatus!=='READY'||!day(version.effectiveFrom))continue;
    const previously=knownIds.has(version.id),primary=Boolean(offer&&version.counterpartyId===offer.counterpartyId);
    if(!(primary&&linked||version.id===linked?.priceListId||previously))continue;
    const candidates=version.rows.filter(row=>row.id===linked?.id||version.id!==linked?.priceListId&&
      (primary&&linked&&same(row,linked)||previously&&pairs.some(pair=>same(row,pair))));
    const row=candidates.find(r=>r.id===linked?.id)??(candidates.length===1?candidates[0]:null);
    if(!row)continue;
    const exact=row.id===linked?.id;
    const price=exact?offerPrice(offer??{})??offerPrice({...row,agreementPriced:false}):offerPrice({...row,agreementPriced:false});
    const supplied=exact?offer?.unitsPerOffer:canonicalInventoryUnit(row.unit)===canonicalInventoryUnit(item.unit)?row.packageQuantity:null;
    const rate=unitRateFact(item,price,supplied);
    if(!rate)continue;
    matchedCatalogs.add(version.id);
    facts.push({catalogId:version.id,effectiveFrom:day(version.effectiveFrom),...rate,primary,revision:Number(version.revision)||0});
  }
  // Old confirmed prices remain evidence if an archived source is no longer
  // matchable. A new quote cannot replace an unrelated older date.
  for(const row of history){
    if(row.catalogId&&matchedCatalogs.has(row.catalogId))continue;
    const rate=decimal(row.unitCost);
    if(rate!=null&&day(row.effectiveFrom))facts.push({catalogId:row.catalogId??null,effectiveFrom:day(row.effectiveFrom),unitCost:rate,primary:false,revision:0});
  }
  if(!linked||!matchedCatalogs.size){
    const manual=unitRateFact(item,offerPrice(offer??{})??item.referencePrice,offer?.unitsPerOffer);
    if(manual)facts.push({catalogId:null,effectiveFrom:today,...manual,primary:true,revision:0});
  }
  facts.sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom)||Number(a.primary)-Number(b.primary)||
    a.revision-b.revision||String(a.catalogId??'').localeCompare(String(b.catalogId??'')));
  const byDay=new Map();for(const fact of facts)byDay.set(fact.effectiveFrom,fact);
  const desired=[];
  for(const fact of byDay.values()){
    const last=desired.at(-1);
    // Keep distinct provenance even where rates coincide: a later correction
    // of an old supplier edition still needs its original association.
    if(last&&last.unitCost===fact.unitCost&&last.catalogId===fact.catalogId&&
      last.purchasePrice===fact.purchasePrice&&last.contents===fact.contents)continue;
    desired.push(fact);
  }
  const lines=expenseFacts.map(line=>{
    const recorded=day(line.recordDate);
    const effectiveOn=/^\d{4}-\d{2}-\d{2}$/.test(recorded)?recorded:day(line.occurredAt);
    const selected=priceForExpenseAt(desired,effectiveOn,()=>purchaseAt(desired,today));
    if(!selected&&line.costKnown===true)
      return {id:line.id,unitCost:decimal(line.unitCost),amount:decimal(line.amount)};
    const unitCost=selected?.unitCost??null;
    const amount=unitCost==null?null:selected.contents==null
      ?money(Number(line.quantity)*unitCost)
      :warehouseReceiptExpense(selected.purchasePrice,selected.contents,line.quantity);
    return {id:line.id,unitCost,amount};
  });
  return {periods:desired.map(({effectiveFrom,unitCost,catalogId})=>({effectiveFrom,unitCost,catalogId})),current:applicable(desired,today),lines};
}

export function lookupWarehouseRate({periods,on}){
  const valid=periods.filter(row=>decimal(row.unitCost)!=null).map(row=>({effectiveFrom:day(row.effectiveFrom),unitCost:decimal(row.unitCost)}))
    .sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom));
  return {unitCost:priceForExpenseAt(valid,day(on))?.unitCost??null};
}

