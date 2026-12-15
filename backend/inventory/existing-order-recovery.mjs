const txt=value=>String(value??'').trim();
const lineId=line=>txt(line.id||line.lineId);
const key=line=>JSON.stringify([txt(line.itemId),txt(line.offerId),txt(line.sku),txt(line.barcode)]);
const qty=value=>Number.isSafeInteger(value)&&value>0&&value<=100000;

// A recovery plan for an existing pair, never a way to split a purchase order.
// Core supplies authenticated, locked order facts and commits the plan atomically.
export function planExistingOrderRecovery({order,followUp,entries,details:rawDetails}){
  if(order?.status==='paid'||order?.status==='received'||order?.financeOperationId||followUp?.financeOperationId)
    throw Error('Исходный заказ уже оплачен. Позиции не изменены.');
  if(order?.status!=='formed'||followUp?.status!=='formed'||!txt(order.orderId)||
    order.orderId===followUp.orderId||order.orderId!==followUp.parentOrderId||
    !txt(order.supplier)||order.supplier!==followUp.supplier||!Array.isArray(order.lines)||!Array.isArray(followUp.lines))
    throw Error('Связь неоплаченных заказов не подтверждена.');
  if(!Array.isArray(entries)||!entries.length||entries.length>500)
    throw Error('Выберите позиции для возврата.');
  const ids=new Set(entries.map(entry=>txt(entry?.lineId)));
  const selected=followUp.lines.filter(row=>ids.has(lineId(row)));
  if(ids.has('')||ids.size!==entries.length||selected.length!==ids.size)
    throw Error('Позиции изменились. Откройте допзаказ заново.');
  const details=Array.isArray(rawDetails)?rawDetails:[];
  const followUpLines=followUp.lines.filter(row=>!ids.has(lineId(row)));
  const selectedKeys=new Set(selected.map(key));
  const detachedItems=new Set(selected.map(row=>row.itemId).filter(id=>!followUpLines.some(row=>row.itemId===id)));
  const deferredDetails=details.filter(row=>row.undoSource?!selectedKeys.has(key(row.undoSource)):!detachedItems.has(row.itemId));
  if(details.some(detail=>detail.kind==='shortage'&&selected.some(row=>row.itemId===detail.itemId)))
    throw Error('Эти позиции относятся к приёмке, не к формированию заказа.');
  const remaining=order.lines.map(row=>({...row}));
  const recovery=selected.map(row=>{
    const saved=details.filter(detail=>detail.kind==='unavailable'&&detail.undoSource&&key(detail.undoSource)===key(row))
      .map(detail=>detail.undoSource).sort((a,b)=>(a.position??Infinity)-(b.position??Infinity))[0];
    const price=Number(row.packPrice), sourcePrice=Number(saved?.packPrice);
    if(!qty(Number(row.packages))||!txt(row.itemId)||!Number.isFinite(price)||price<0||price>100000000)
      throw Error('Состав допзаказа не подтверждён. Позиции не изменены.');
    return {row,saved,price:price===0&&Number.isFinite(sourcePrice)&&sourcePrice>0&&sourcePrice<=100000000?sourcePrice:price};
  }).sort((a,b)=>(a.saved?.position??Infinity)-(b.saved?.position??Infinity));
  for(const {row,saved,price} of recovery){
    const packages=Number(row.packages);
    const original=remaining.find(value=>key(value)===key(row));
    if(original){
      const combined=Number(original.packages)+packages;
      if(!qty(combined))throw Error('Превышено допустимое количество. Позиции не изменены.');
      original.packages=combined;
    }else{
      const index=Number.isSafeInteger(saved?.position)?Math.min(Math.max(0,saved.position),remaining.length):remaining.length;
      remaining.splice(index,0,{...row,packages,packPrice:price});
    }
  }
  if(remaining.length>500)throw Error('В исходном заказе слишком много строк.');
  return {restoreOriginal:true,remaining,followUpLines,deferredDetails};
}
