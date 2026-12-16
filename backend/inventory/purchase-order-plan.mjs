import { planOrderDisposition } from './order-disposition.mjs';
import { offerPrice } from '../../core/inventory/supplier-offer-pricing.js';
export { offerPrice } from '../../core/inventory/supplier-offer-pricing.js';
import { canonicalInventoryUnit } from './stock-movement-quantity.mjs';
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
export function planPurchaseOrderItems({lines:input,items,offers,supplier,currentLines=[]}){
  const rows=Array.isArray(input)?input.map(obj):[];
  if(!rows.length||rows.length>500)throw Error('Выберите позиции заказа');
  if(rows.some(row=>!txt(row.itemId)))throw Error('В заказе не может быть пустых позиций');
  const byId=new Map(items.map(item=>[item.itemId,item])),byItem=new Map(),count=new Map(),seen=new Map();
  const originals=new Map(currentLines.map(row=>[txt(row.id),row]));
  const existingIds=new Set();
  const identityClass=row=>JSON.stringify([txt(row.itemId),row.invoicePriceExplicitZero===true&&row.packPrice===0]);
  for(const row of rows)count.set(identityClass(row),(count.get(identityClass(row))??0)+1);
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
    const offerId=offer?.offerId??'',identity=JSON.stringify([identityClass(row),offerId]);
    const lineId=txt(row.lineId),original=lineId?originals.get(lineId):null;
    if(lineId&&(!original||existingIds.has(lineId)))throw Error('Позиция не принадлежит выбранному списку.');
    if(lineId)existingIds.add(lineId);
    const sameArticle=Boolean(original&&original.itemId===item.itemId&&txt(original.offerId)===offerId&&
      txt(original.sku)===txt(row.sku??original.sku)&&txt(original.barcode)===txt(row.barcode??original.barcode));
    const previous=seen.get(identity);
    const retainedDuplicate=sameArticle&&(previous===undefined||previous===true);
    if((previous!==undefined||(!offer&&(count.get(identityClass(row))??0)>1))&&!retainedDuplicate)
      throw Error('В заказе повторяется одно предложение: '+txt(item.name));
    seen.set(identity,retainedDuplicate);
    const offered=offer?offerPrice(offer):null,conversion=price(offer?.unitsPerOffer);
    const perStock=offered!=null&&conversion>0?packPrecision(offered/conversion):null;
    const suggested=offer?perStock!=null&&packageSize>0?perStock*packageSize:offered??0
      :eligible.length||(supplier&&(all.length||item.primaryOfferId||(item.supplier&&norm(item.supplier)!==norm(supplier))))
        ?0:item.referencePrice==null?0:decimal(item.referencePrice);
    const priceUnentered=row.packPrice==null||row.packPrice===''||Number(row.packPrice)===0;
    const amount=priceUnentered?(row.invoicePriceExplicitZero||row.invoicePriceLocked?0:sameArticle?decimal(original.packPrice):suggested):Number(String(row.packPrice).replace(',','.'));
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

export function planPurchaseOrderReceipt({order,items,command,followUp=null}){
  if(!command?.receivedAt)throw Error('Укажите дату получения заказа');
  const receivedAt=new Date(String(command.receivedAt));
  if(!Number.isFinite(receivedAt.getTime()))throw Error('Некорректная дата поступления');
  if(order?.status==='received')return {noop:true};
  if(order?.status!=='paid'||!order.financeOperationId)throw Error('Получить можно только оплаченный заказ');
  if(!order.lines?.length)throw Error('Пустой заказ нельзя принять');
  if(Array.isArray(command.discrepancies)&&command.discrepancies.length){
    if(command.rejections?.length)throw Error('Недовоз и возврат оформляются отдельно.');
    const locationId=txt(command.storageLocationId);
    if(!locationId)throw Error('Укажите склад приёмки.');
    const decision=planOrderDisposition({stage:'receipt',order,followUp,entries:command.discrepancies,stockItems:items});
    // Reuse the established package-to-stock conversion, but only for the goods
    // actually received. No receipt movement is created if nothing arrived.
    const physical=decision.actual.length?planPurchaseOrderReceipt({
      order:{...order,lines:decision.actual},items,command:{receivedAt:command.receivedAt,
        allocations:decision.actual.map(line=>({lineId:line.id,itemId:line.itemId,storageLocationId:locationId,packages:line.packages}))},
    }):{noop:false,receivedAt:receivedAt.toISOString(),lines:[]};
    return {...physical,claims:decision.claims,actual:decision.actual,differences:decision.differences,followUp:decision.followUp};
  }
  const byId=new Map(items.map(item=>[item.itemId,item]));
  if(order.lines.some(line=>!byId.has(line.itemId)||txt(byId.get(line.itemId).unit)!==line.unit))
    throw Error('Карточка материала изменилась или удалена. Проверьте заказ перед приходом');
  const allocations=Array.isArray(command.allocations)?command.allocations.map(obj):null;
  const rejected=Array.isArray(command.rejections)?command.rejections.map(obj):[];
  const byLine=new Map(order.lines.map(line=>[txt(line.id)||line.itemId,line]));
  function match(row){
    if(row.lineId){
      const line=byLine.get(txt(row.lineId));
      return line&&(!row.itemId||line.itemId===txt(row.itemId))?line:null;
    }
    const matches=order.lines.filter(line=>line.itemId===txt(row.itemId));
    return matches.length===1?matches[0]:null;
  }
  const counted=new Map(),parts=[],claims=[];
  function add(row,rejection){
    const line=match(row), locationId=txt(row.storageLocationId),packages=Number(row.packages),reason=txt(row.reason);
    if(!line||(!rejection&&!locationId))throw Error(rejection?'Уточните предложение возврата.':'Уточните предложение или склад приёмки.');
    if(!Number.isSafeInteger(packages)||packages<=0||rejection&&!reason)
      throw Error(rejection?'Укажите число возвращённых упаковок и причину.':'Приёмка ведётся целыми упаковками.');
    const lineId=txt(line.id)||line.itemId;
    counted.set(lineId,(counted.get(lineId)??0)+packages);
    if(rejection)claims.push({lineId,itemId:line.itemId,packages,packPrice:decimal(line.packPrice),
      amount:Math.round(packages*decimal(line.packPrice)*100)/100,reason});
    else parts.push({line,locationId,packages});
  }
  if(allocations){
    if(allocations.length>500||rejected.length>500)throw Error('Слишком много строк приёмки.');
    allocations.forEach(row=>add(row,false));rejected.forEach(row=>add(row,true));
    for(const line of order.lines){
      if((counted.get(txt(line.id)||line.itemId)??0)!==line.packages)
        throw Error('Приёмка и возвраты должны точно совпадать с количеством в заказе: '+line.name);
    }
  }else{
    if(rejected.length)throw Error('Для возврата при получении укажите распределение по складам.');
    for(const line of order.lines)parts.push({line,locationId:'primary',packages:line.packages});
  }
  const lines=parts.map(({line,locationId,packages})=>{
    const item=byId.get(line.itemId),weighted=['г','гр','гр.','грамм','граммы'].includes(String(line.unit).toLocaleLowerCase('ru-RU'));
    const gross=item.grossWeight==null?0:decimal(item.grossWeight),tare=item.tareWeight==null?null:decimal(item.tareWeight);
    const current=decimal(item.packageQuantity),saved=decimal(line.packageSize);
    if(gross>0&&tare!==null&&tare>gross)throw Error('Масса тары превышает вес полной упаковки: '+txt(line.name));
    const size=weighted&&gross>0?gross-(tare??0):current>0?current:saved>0?saved:0;
    if(!weighted&&size<=0)throw Error('Проверьте количество в упаковке: '+txt(line.name));
    return {itemId:line.itemId,quantity:packages*size,unitCost:size>0?decimal(line.packPrice)/size:null,
      containerDelta:weighted?packages:null,storageLocationId:locationId,supplier:order.supplier,offerId:'',
      note:[line.sku?'Артикул: '+line.sku:'',line.barcode?'Штрихкод: '+line.barcode:'',
        weighted&&size===0?'Тюбики получены; вес содержимого пока не определён':''].filter(Boolean).join(' · ')};
  });
  return {noop:false,receivedAt:receivedAt.toISOString(),lines,claims};
}

export function planSupplierReturn({order,items,claims,balances,command,clock}){
  const returnId=txt(command?.returnId),location=txt(command?.storageLocationId);
  if(!returnId||returnId.length>128)throw Error('Не указан идентификатор возврата.');
  if(!location)throw Error('Выберите склад возврата.');
  const requested=Array.isArray(command.lines)?command.lines.map(obj):[];
  if(!requested.length||requested.length>100)throw Error('Выберите возвращаемые товары.');
  const occurredAt=new Date(String(command.occurredAt||clock));
  if(!Number.isFinite(occurredAt.getTime()))throw Error('Дата возврата: неверная дата.');
  if(order?.status!=='received')throw Error('Возврат возможен только после получения заказа.');
  const ordered=order.lines,byItem=new Map(items.map(item=>[item.itemId,item])),byBalance=new Map();
  for(const row of balances){
    const summary=byBalance.get(row.itemId)??{stock:0,containers:0};
    summary.stock+=(row.direction==='OUT'?-1:1)*decimal(row.quantity);
    summary.containers+=decimal(row.containerDelta);
    byBalance.set(row.itemId,summary);
  }
  const lines=[],claimParts=[],seen=new Set(),planned=new Map();
  for(const requestedLine of requested){
    const matches=ordered.filter(line=>requestedLine.lineId?txt(line.id)===txt(requestedLine.lineId)&&
      (!requestedLine.itemId||line.itemId===txt(requestedLine.itemId)):line.itemId===txt(requestedLine.itemId));
    if(matches.length!==1)throw Error('Уточните предложение возврата.');
    const line=matches[0],item=byItem.get(line.itemId),key=txt(line.id)||line.itemId;
    if(seen.has(key))throw Error('Повторяющиеся позиции возврата.');
    seen.add(key);
    if(!item)throw Error('Складская единица больше не доступна.');
    const packages=Number(requestedLine.packages),reason=txt(requestedLine.reason);
    if(!Number.isSafeInteger(packages)||packages<=0||!reason)throw Error('Укажите целые упаковки и причину возврата.');
    const previous=claims.filter(c=>c.orderLineId?c.orderLineId===line.id:
      c.itemId===line.itemId&&ordered.filter(v=>v.itemId===line.itemId).length===1).reduce((sum,c)=>sum+c.packages,0);
    if(packages+previous>line.packages)throw Error('Возврат превышает количество оплаченных и полученных товаров.');
    const unit=canonicalInventoryUnit(item.unit),weighted=unit==='г'||unit==='мл';
    const gross=decimal(item.grossWeight),tare=item.tareWeight==null?null:decimal(item.tareWeight);
    if(gross>0&&tare!==null&&tare>gross)throw Error('Масса тары превышает брутто.');
    const size=unit==='г'&&gross>0?gross-(tare??0):
      decimal(item.packageQuantity)>0?decimal(item.packageQuantity):decimal(line.packageSize);
    if(!weighted&&size<=0)throw Error('Не указан размер упаковки.');
    const stock=packages*size,used=planned.get(line.itemId)??{stock:0,containers:0};
    const available=byBalance.get(line.itemId)??{stock:0,containers:0};
    if(weighted&&available.containers<used.containers+packages)throw Error('Недостаточно банок на выбранном складе.');
    if(stock+used.stock>available.stock+0.000001)throw Error('Недостаточный остаток на складе возврата.');
    planned.set(line.itemId,{stock:used.stock+stock,containers:used.containers+(weighted?packages:0)});
    lines.push({itemId:line.itemId,quantity:stock,direction:'OUT',storageLocationId:location,
      ...(weighted?{containerDelta:-packages}:{}),note:reason});
    claimParts.push({itemId:line.itemId,orderLineId:line.id||null,packages,packPrice:decimal(line.packPrice),
      amount:Math.round(packages*decimal(line.packPrice)*100)/100,reason});
  }
  return {occurredAt:occurredAt.toISOString(),lines,claims:claimParts,note:txt(command.note)||'Возврат товара поставщику'};
}

function warehouseDate(raw,clock,title){
  const timestamp=new Date(String(raw==null||raw===''?clock:raw));
  if(!Number.isFinite(timestamp.getTime()))throw Error(title);
  return timestamp.toISOString();
}
export function planPurchaseOrderPayment({order,command,clock}){
  const walletId=txt(command?.walletId),walletName=txt(command?.walletName);
  if(!walletId)throw Error('Выберите кошелёк');
  const paidAt=warehouseDate(command.paidAt,clock,'Проверьте дату оплаты');
  if(['paid','received'].includes(order?.status))return {noop:true};
  if(order?.status!=='formed')throw Error('Нельзя оплатить заказ в текущем состоянии');
  if(!order.lines?.length)throw Error('В заказе нет товаров');
  return {noop:false,paidAt,walletId,walletName,
    lines:order.lines.map(line=>({name:line.name,packages:line.packages,packPrice:decimal(line.packPrice)}))};
}
export function planSupplierClaimSettlement({claim,previous,claimId,command,clock}){
  const id=txt(command?.settlementId),walletId=txt(command?.walletId),walletName=txt(command?.walletName);
  const amount=Number(String(command?.amount??'').replace(',','.'));
  if(!id||id.length>128)throw Error('Не указан идентификатор погашения.');
  if(!walletId||!walletName)throw Error('Выберите кошелёк поступления.');
  if(!Number.isFinite(amount)||amount<=0||Math.round(amount*100)/100!==amount)throw Error('Проверьте сумму возврата.');
  const occurredAt=warehouseDate(command.occurredAt,clock,'Дата возврата денег: неверная дата.');
  if(previous){
    if(previous.claimId===claimId&&decimal(previous.amount)===amount)return {noop:true};
    throw Error('Идентификатор погашения уже использован.');
  }
  if(!claim)throw Error('Задолженность поставщика не найдена.');
  if(amount>decimal(claim.amount)-decimal(claim.settledAmount)+0.001)throw Error('Сумма превышает задолженность поставщика.');
  return {noop:false,settlementId:id,walletId,walletName,amount,occurredAt,
    nextAmount:Math.round((decimal(claim.settledAmount)+amount)*100)/100};
}
