import {offerPrice} from './purchase-order-plan.mjs';
const key=v=>String(v??'').trim().toLocaleUpperCase('ru-RU');
const day=v=>String(v??'').slice(0,10);
export function planCatalogPeriod({lists,effectiveFrom,status}){
  const current=[...lists].filter(l=>l.parserStatus==='READY').sort((a,b)=>
    day(b.effectiveFrom).localeCompare(day(a.effectiveFrom))||b.revision-a.revision);
  const historicalOnly=Boolean(current[0]&&day(effectiveFrom)<day(current[0].effectiveFrom));
  const previous=status!=='READY'?null:historicalOnly?current.find(l=>day(l.effectiveFrom)<=day(effectiveFrom)):current[0];
  return {currentId:current[0]?.id??null,previousId:previous?.id??null,historicalOnly};
}
function articleIndex(rows){
  const sku=new Map(),barcode=new Map();
  for(const row of rows)for(const [value,index] of [[key(row.supplierSku),sku],[key(row.barcode),barcode]]){
    if(!value)continue;
    const items=index.get(value)??[];items.push(row);index.set(value,items);
  }
  function matches(row){
    const s=key(row.supplierSku),b=key(row.barcode);
    return [...new Set([...(sku.get(s)??[]),...(barcode.get(b)??[])])].filter(candidate=>{
      const os=key(candidate.supplierSku),ob=key(candidate.barcode);
      return !(s&&os&&s!==os)&&!(b&&ob&&b!==ob)&&Boolean(s&&s===os||b&&b===ob);
    });
  }
  return {sku,barcode,matches};
}
const numeric=v=>v==null?null:Number(v);
export function planCatalogRevision({prior,incoming}){
  const previous=articleIndex(prior),next=articleIndex(incoming);
  let changed=false,position=prior.reduce((max,row)=>Math.max(max,Number(row.position)||0),0);
  const matches=incoming.map(row=>{
    const candidates=previous.matches(row);
    if(candidates.length>1||candidates.length===1&&next.matches(candidates[0]).length!==1)
      throw Error('Невозможно однозначно сопоставить товар «'+row.name+'» с предыдущим каталогом.');
    const old=candidates[0];const sku=key(row.supplierSku),barcode=key(row.barcode),unique=new Set();
    if(sku&&previous.sku.get(sku)?.length===1&&next.sku.get(sku)?.length===1)unique.add(previous.sku.get(sku)[0]);
    if(barcode&&previous.barcode.get(barcode)?.length===1&&next.barcode.get(barcode)?.length===1)unique.add(previous.barcode.get(barcode)[0]);
    const historic=unique.size===1?[...unique][0]:null;
    const exclusion=historic&&!(sku&&key(historic.supplierSku)===sku&&barcode&&historic.barcode&&key(historic.barcode)!==barcode)
      ?historic.excludedAt??null:null;
    if(old&&(numeric(old.listPrice)!==numeric(row.listPrice)||numeric(old.discountPercent)!==numeric(row.discountPercent)||
      row.actualPrice!=null&&numeric(old.actualPrice)!==numeric(row.actualPrice)))changed=true;
    return {previousId:old?.id??null,excludedAt:exclusion,position:old?null:++position};
  });
  return {matches,changed};
}

export function planCatalogRelinks({catalogRows,offers,previousRows,items,agreement,promotedHistorical}){
  const before=new Map(previousRows.map(row=>[row.id,row]));
  const index=articleIndex(catalogRows),targets=new Map(),archive=[],relinks=[],created=[],refreshed=new Set();
  for(const offer of offers){
    const previous=before.get(offer.catalogItemId);
    if(!previous)continue;
    const matches=index.matches(previous);
    if(matches.length!==1)continue;
    const row=matches[0],linked=targets.get(row.id)??[];
    linked.push({offer,row});targets.set(row.id,linked);
  }
  for(const pairs of targets.values()){
    if(pairs.length!==1)continue;
    const {offer,row}=pairs[0];
    if(offer.catalogItemId!==row.id){
      const previousPrice=offerPrice(offer);
      if(before.has(offer.catalogItemId)&&previousPrice!=null)archive.push({id:offer.catalogItemId,actualPrice:previousPrice});
      const historicalPrice=offerPrice({...row,agreementPriced:false});
      const applied=Number(row.discountPercent??agreement??0);
      relinks.push({id:offer.id,fields:{
        catalogItemId:row.id,supplierSku:row.supplierSku,listPrice:row.listPrice,
        ...(promotedHistorical?{agreementPriced:false,actualPrice:historicalPrice,discountPercent:row.discountPercent}:
          offer.agreementPriced?{discountPercent:applied}:
          {actualPrice:row.actualPrice,agreementPriced:row.listPrice!=null,discountPercent:applied}),
      }});
    }
    refreshed.add(row.id);
  }
  const stockBarcode=new Map(),stockSku=new Map();
  for(const item of items)for(const pair of [{sku:item.sku,barcode:item.barcode},...(Array.isArray(item.identifierPairs)?item.identifierPairs:[])]){
    for(const [value,index] of [[key(pair?.barcode),stockBarcode],[key(pair?.sku),stockSku]]){
      if(!value)continue;
      const matched=index.get(value)??new Set();matched.add(item.id);index.set(value,matched);
    }
  }
  for(const row of catalogRows){
    const code=key(row.barcode),sku=key(row.supplierSku);
    if(!code||refreshed.has(row.id)||targets.has(row.id)||index.barcode.get(code)?.length!==1)continue;
    const matches=stockBarcode.get(code);
    if(matches?.size!==1)continue;
    const itemId=[...matches][0],skuMatches=stockSku.get(sku);
    if(skuMatches&&[...skuMatches].some(candidate=>candidate!==itemId))continue;
    created.push({catalogId:row.id,itemId});
  }
  return {archive,relinks,created};
}
