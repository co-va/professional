const txt=value=>String(value??'').trim();
const obj=value=>value&&typeof value==='object'&&!Array.isArray(value)?value:{};
const norm=value=>txt(value).replace(/\s+/g,' ').toLocaleUpperCase('ru-RU');
const decimal=value=>Number.isFinite(Number(value))?Number(value):0;
const price=value=>{
  if(value==null||value==='')return null;
  const n=Number(String(value).replace(',','.'));
  return Number.isFinite(n)&&n>=0?n:null;
};
const packPrecision=n=>Math.round((n+Number.EPSILON)*10000)/10000;
function offerPrice(offer){
  const list=price(offer.listPrice),actual=price(offer.actualPrice);
  if(!offer.agreementPriced||list===null){if(actual!==null)return packPrecision(actual);}
  if(list===null)return null;
  return packPrecision(list*(1-Math.min(price(offer.discountPercent)??0,100)/100));
}
export function planPurchaseOrderItems({lines:input,items,offers,supplier}){
  const rows=Array.isArray(input)?input.map(obj):[];
  if(!rows.length||rows.length>500)throw Error('Выберите позиции заказа');
  if(rows.some(row=>!txt(row.itemId)))throw Error('В заказе не может быть пустых позиций');
  const byId=new Map(items.map(item=>[item.itemId,item])),byItem=new Map(),count=new Map(),seen=new Set();
  for(const row of rows)count.set(txt(row.itemId),(count.get(txt(row.itemId))??0)+1);
  for(const offer of offers){
    const same=byItem.get(offer.itemId)??[];
    same.push(offer);byItem.set(offer.itemId,same);
  }
  return rows.map((row,position)=>{
    const item=byId.get(txt(row.itemId));
    if(!item)throw Error('Не все позиции заказа найдены в складе');
    const packages=Number(row.packages);
    if(!Number.isSafeInteger(packages)||packages<1||packages>100000)
      throw Error('Количество упаковок должно быть целым положительным числом');
    const unit=txt(item.unit)||'шт.';
    const weighted=['г','гр','гр.','грамм','граммы'].includes(unit.toLocaleLowerCase('ru-RU'));
    const size=item.packageQuantity==null?0:decimal(item.packageQuantity);
    const packageSize=size>0?size:weighted?0:1;
    const all=byItem.get(item.itemId)??[];
    const eligible=all.filter(offer=>!supplier||norm(offer.supplier)===norm(supplier));
    const requested=txt(row.offerId),sku=txt(row.sku??item.sku),barcode=txt(row.barcode??item.barcode);
    const exact=eligible.filter(offer=>(!sku||norm(offer.supplierSku)===norm(sku))&&
      (!barcode||norm(offer.catalogBarcode)===norm(barcode))&&Boolean(sku||barcode));
    const primary=eligible.find(offer=>offer.offerId===item.primaryOfferId);
    const offer=requested?eligible.find(offer=>offer.offerId===requested):
      exact.length===1?exact[0]:eligible.length===1?eligible[0]:!supplier?primary:undefined;
    if(requested&&!offer)throw Error('Поставщик не соответствует позиции: '+txt(item.name));
    const offerId=offer?.offerId??'',identity=JSON.stringify([item.itemId,offerId]);
    if(seen.has(identity)||(!offer&&(count.get(item.itemId)??0)>1))throw Error('В заказе повторяется одно предложение: '+txt(item.name));
    seen.add(identity);
    const offered=offer?offerPrice(offer):null,conversion=price(offer?.unitsPerOffer);
    const perStock=offered!=null&&conversion>0?packPrecision(offered/conversion):null;
    const suggested=offer?perStock!=null&&packageSize>0?perStock*packageSize:offered??0
      :eligible.length||(supplier&&(all.length||item.primaryOfferId||(item.supplier&&norm(item.supplier)!==norm(supplier))))
        ?0:item.referencePrice==null?0:decimal(item.referencePrice);
    const amount=row.packPrice==null||row.packPrice===''||Number(row.packPrice)===0?suggested:Number(String(row.packPrice).replace(',','.'));
    if(!Number.isFinite(amount)||amount<0||amount>100000000)throw Error('Проверьте цену упаковки: '+txt(item.name));
    const savedSku=offer?txt(offer.supplierSku)||sku:sku;
    const savedBarcode=offer?txt(offer.catalogBarcode)||(norm(savedSku)===norm(item.sku)?txt(item.barcode):''):barcode;
    return {itemId:item.itemId,name:txt(item.name),manufacturer:txt(item.manufacturer),unit,packageSize,
      packages,packPrice:Math.round(amount*100)/100,offerId,sku:savedSku,barcode:savedBarcode,position};
  });
}
export function planOrderSupplier({id,companies}){
  const company=companies.find(row=>row.id===id);
  if(!company)throw Error('Контрагент не найден');
  if(companies.filter(row=>norm(row.name)===norm(company.name)).length!==1)
    throw Error('У контрагентов одинаковые названия. Уточните название.');
  return {id,supplier:company.name};
}
