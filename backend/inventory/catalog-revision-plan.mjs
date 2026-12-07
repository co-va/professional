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
