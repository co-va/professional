const txt=value=>String(value??'').trim();
const lineId=line=>txt(line.id||line.lineId);
const key=line=>JSON.stringify([txt(line.itemId),txt(line.offerId),txt(line.sku),txt(line.barcode)]);
const qty=value=>Number.isSafeInteger(value)&&value>0&&value<=100000;

// Rules live here; persistence must apply the plan in one transaction.
export function planOrderDisposition({stage,order,followUp=null,entries,stockItems=[]}){
  if(stage!=='before-payment'&&stage!=='receipt')throw Error('Неизвестный этап заказа.');
  const received=stage==='receipt';
  if(order?.status!==(received?'paid':'formed')||!txt(order.orderId)||!txt(order.supplier)||
    (received&&!txt(order.financeOperationId)))throw Error('Заказ изменился. Откройте его заново.');
  if(followUp&&(followUp.status!=='formed'||followUp.parentOrderId!==order.orderId||followUp.supplier!==order.supplier))
    throw Error('Связанный допзаказ уже изменён.');
  if(!Array.isArray(entries)||!entries.length||entries.length>500)throw Error('Выберите позиции для переноса.');
  const originals=new Map();
  for(const line of order.lines||[]){
    const id=lineId(line),price=Number(line.packPrice);
    if(!id||originals.has(id)||!txt(line.itemId)||!qty(Number(line.packages))||!Number.isFinite(price)||price<0||price>100000000)
      throw Error('Состав заказа не подтверждён.');
    originals.set(id,line);
  }
  const stock=new Map(stockItems.map(item=>[txt(item.itemId),item]));
  const missing=new Map();
  for(const entry of entries){
    const id=txt(entry?.lineId),line=originals.get(id),packages=Number(entry?.packages);
    const replacementId=txt(entry?.replacementItemId);
    if(!line||missing.has(id)||!qty(packages)||packages>Number(line.packages))throw Error('Проверьте количество для переноса.');
    if(replacementId&&(!received||replacementId===line.itemId||!stock.has(replacementId)))throw Error('Укажите фактически полученный товар.');
    missing.set(id,{packages,replacementId});
  }
  const next=(followUp?.lines||[]).map(line=>({...line}));
  const rowByKey=new Map(next.map(line=>[key(line),line]));
  const remaining=[],actual=[],claims=[],differences=[];
  for(const [id,line] of originals){
    const absent=missing.get(id), left=Number(line.packages)-(absent?.packages??0);
    if(left>0)(received?actual:remaining).push({...line,id,packages:left});
    if(!absent)continue;
    const k=key(line), target=rowByKey.get(k);
    if(target){
      target.packages=Number(target.packages)+absent.packages;
      if(!qty(target.packages))throw Error('Проверьте количество в допзаказе.');
    }else{
      const addition={itemId:line.itemId,name:line.name,manufacturer:line.manufacturer||'',unit:line.unit,
        packageSize:line.packageSize||0,offerId:line.offerId||'',sku:line.sku||'',barcode:line.barcode||'',
        packages:absent.packages,packPrice:0};
      next.push(addition);rowByKey.set(k,addition);
    }
    const replacement=stock.get(absent.replacementId);
    const amount=received&&!replacement?Math.round(Number(line.packPrice)*absent.packages*100)/100:0;
    differences.push({lineId:id,itemId:line.itemId,name:line.name,packages:absent.packages,
      kind:received?'shortage':'unavailable',amount,
      ...(replacement?{replacementItemId:replacement.itemId,replacementName:replacement.name}:{})});
    if(replacement)actual.push({id:'replacement:'+id,itemId:replacement.itemId,name:replacement.name,
      unit:replacement.unit,packages:absent.packages,packPrice:Number(line.packPrice),packageSize:replacement.packageQuantity||0,
      sku:replacement.sku||'',barcode:replacement.barcode||'',expectedLineId:id});
    else if(received)claims.push({lineId:id,itemId:line.itemId,packages:absent.packages,packPrice:Number(line.packPrice),amount,reason:'Недовоз'});
  }
  if(next.length>500)throw Error('В допзаказе слишком много строк.');
  return {remaining,actual,claims,differences,followUp:{
    parentOrderId:order.orderId,supplier:order.supplier,orderId:followUp?.orderId||null,
    lines:next,
  }};
}
