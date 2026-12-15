const txt=value=>String(value??'').trim();
const lineId=line=>txt(line.id||line.lineId);
const key=line=>JSON.stringify([txt(line.itemId),txt(line.offerId),txt(line.sku),txt(line.barcode)]);
const qty=value=>Number.isSafeInteger(value)&&value>0&&value<=100000;

// Rules live here; persistence must apply the plan in one transaction.
export function planOrderDisposition({stage,order,followUp=null,entries,stockItems=[],line,details,paymentStash,mode}){
  if(stage==='adjust-follow-up')return adjustFollowUp(order,followUp,entries,Array.isArray(details)?details:[],mode);
  if(stage==='undo'&&['paid','received'].includes(order?.status))return removeLinkedLineAfterPayment(order,followUp,line,details);
  if(stage==='restore-after-payment')return restoreDeferredAfterPayment(order,paymentStash);
  if(stage!=='receipt')throw Error('Неизвестный этап заказа.');
  if(order?.status!=='paid'||!txt(order.orderId)||!txt(order.supplier)||!txt(order.financeOperationId))
    throw Error('Заказ изменился. Откройте его заново.');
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
    if(replacementId&&(replacementId===line.itemId||!stock.has(replacementId)))throw Error('Укажите фактически полученный товар.');
    missing.set(id,{packages,replacementId});
  }
  const next=(followUp?.lines||[]).map(line=>({...line}));
  const rowByKey=new Map(next.map(line=>[key(line),line]));
  const remaining=[],actual=[],claims=[],differences=[];
  for(const [id,line] of originals){
    const absent=missing.get(id), left=Number(line.packages)-(absent?.packages??0);
    if(left>0)actual.push({...line,id,packages:left});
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
    const amount=!replacement?Math.round(Number(line.packPrice)*absent.packages*100)/100:0;
    differences.push({lineId:id,itemId:line.itemId,name:line.name,packages:absent.packages,
      kind:'shortage',amount,
      ...(replacement?{replacementItemId:replacement.itemId,replacementName:replacement.name}:{})});
    if(replacement)actual.push({id:'replacement:'+id,itemId:replacement.itemId,name:replacement.name,
      unit:replacement.unit,packages:absent.packages,packPrice:Number(line.packPrice),packageSize:replacement.packageQuantity||0,
      sku:replacement.sku||'',barcode:replacement.barcode||'',expectedLineId:id});
    else claims.push({lineId:id,itemId:line.itemId,packages:absent.packages,packPrice:Number(line.packPrice),amount,reason:'Недовоз'});
  }
  if(next.length>500)throw Error('В допзаказе слишком много строк.');
  return {remaining,actual,claims,differences,followUp:{
    parentOrderId:order.orderId,supplier:order.supplier,orderId:followUp?.orderId||null,
    lines:next,
  }};
}

function removeLinkedLineAfterPayment(order,followUp,childLineId,details=[]) {
  if(!['paid','received'].includes(order?.status)||followUp?.status!=='formed'||order.orderId!==followUp.parentOrderId||
    !txt(order.supplier)||order.supplier!==followUp.supplier)throw Error('Позиции можно убрать только из неоплаченного допзаказа.');
  const selected=followUp.lines.find(row=>lineId(row)===txt(childLineId));
  if(!selected)throw Error('Позиция изменилась. Откройте допзаказ заново.');
  const followUpLines=followUp.lines.filter(row=>lineId(row)!==txt(childLineId));
  const remainingDetails=details.filter(row=>row.undoSource?key(row.undoSource)!==key(selected):
      row.itemId!==selected.itemId||followUpLines.some(line=>line.itemId===selected.itemId));
  const remembered=details.find(row=>row.kind==='unavailable'&&row.undoSource&&key(row.undoSource)===key(selected))?.undoSource;
  return {restoreOriginal:false,remaining:order.lines,followUpLines,deferredDetails:remainingDetails,
      removedForPayment:order.status==='paid'?{...selected,...remembered,packages:selected.packages}:null};
}

function adjustFollowUp(order,followUp,entries,details,mode) {
  if(!['formed','paid','received'].includes(order?.status)||followUp?.status!=='formed'||
    order.orderId!==followUp.parentOrderId||!txt(order.supplier)||order.supplier!==followUp.supplier)
    throw Error('Изменять можно только неоплаченный допзаказ.');
  if(!Array.isArray(entries)||!entries.length||entries.length>500||!['remove','restore'].includes(mode))
    throw Error('Выберите позиции в допзаказе.');
  const ids=new Set(entries.map(entry=>txt(entry?.lineId)));
  const selected=followUp.lines.filter(row=>ids.has(lineId(row)));
  if(ids.size!==entries.length||selected.length!==ids.size)throw Error('Позиции изменились. Откройте допзаказ заново.');
  const followUpLines=followUp.lines.filter(row=>!ids.has(lineId(row)));
  const selectedKeys=new Set(selected.map(key));
  const detachedItems=new Set(selected.map(row=>row.itemId).filter(id=>!followUpLines.some(row=>row.itemId===id)));
  const deferredDetails=details.filter(row=>row.undoSource?!selectedKeys.has(key(row.undoSource)):!detachedItems.has(row.itemId));
  if(mode==='remove')return {restoreOriginal:false,remaining:order.lines,followUpLines,deferredDetails};
  // Recovery only: reunite an already saved, linked pair. The regular
  // pre-payment list does not create another purchase order.
  if(order.status!=='formed'||order.financeOperationId||followUp.financeOperationId)
    throw Error('Исходный заказ уже оплачен. Позиции не изменены.');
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

function restoreDeferredAfterPayment(order,stash) {
  if(order?.status!=='paid'||order.financeOperationId!==stash?.financeOperationId||
    !Array.isArray(stash.rows)||!stash.rows.length)throw Error('Нет сохранённых позиций для отмены оплаты.');
  const remaining=order.lines.map(row=>({...row}));
  for(const row of stash.rows){
    const count=Number(row?.packages);
    if(!row||!qty(count)||!txt(row.itemId))throw Error('Состав заказа не подтверждён.');
    const present=remaining.find(other=>key(other)===key(row));
    if(present){
      const combined=Number(present.packages)+count;
      if(!qty(combined))throw Error('Проверьте количество в исходном заказе.');
      present.packages=combined;
    }else{
      const index=Number.isInteger(row.position)?Math.min(Math.max(0,row.position),remaining.length):remaining.length;
      remaining.splice(index,0,{...row,packages:count});
    }
  }
  return {remaining};
}

// Repair only a previously recorded, same-price, one-line substitution.
// No stock or payment instructions are produced: those operations already exist.
export function planHistoricalReceiptReplacement({order,before,reason,stockItems,receivedItemIds}){
  const bad=()=>{throw Error('История не подтверждает одну замену. Приёмка не изменена.');};
  if(order?.status!=='received'||!txt(order.financeOperationId)||order.parentOrderId||
    order.supplier!==before?.supplier||!Array.isArray(before.lines)||!Array.isArray(order.lines)||
    !order.lines.length||order.lines.length!==before.lines.length||!Array.isArray(stockItems)||
    !Array.isArray(receivedItemIds))return bad();
  const actualIds=[...new Set(order.lines.map(x=>txt(x.itemId)))].sort();
  if(actualIds.includes('')||JSON.stringify(actualIds)!==JSON.stringify([...new Set(receivedItemIds.map(txt))].sort()))return bad();
  const n=order.lines.map((line,i)=>key(line)===key(before.lines[i])?-1:i).filter(i=>i>=0);
  if(n.length!==1)return bad();
  for(let i=0;i<order.lines.length;i++){
    const a=order.lines[i],b=before.lines[i];
    if(!qty(a.packages)||a.packages!==b.packages||!Number.isFinite(a.packPrice)||a.packPrice!==b.packPrice)return bad();
  }
  const i=n[0],arrived=order.lines[i],missing=before.lines[i];
  const old=stockItems.find(x=>x.itemId===missing.itemId),replacement=stockItems.find(x=>x.itemId===arrived.itemId);
  if(!old||!replacement||!txt(old.unit)||!txt(missing.name)||!txt(arrived.id)||
    old.itemId===replacement.itemId|| order.lines.some((x,j)=>j!==i&&(x.itemId===old.itemId||x.itemId===replacement.itemId))||
    ![replacement.shortName,replacement.name,arrived.name].filter(Boolean).some(name=>reason==='Вместо '+missing.name+' получен '+name))
    return bad();
  const original={...missing,id:arrived.id,manufacturer:old.manufacturer||'',unit:old.unit};
  const source=order.lines.map((line,j)=>j===i?original:line);
  // Keep the historical SKU, package size and price of what was actually posted.
  const plan=planOrderDisposition({stage:'receipt',order:{...order,status:'paid',lines:source},
    entries:[{lineId:original.id,packages:original.packages,replacementItemId:arrived.itemId}],
    stockItems:[replacement]});
  const actual=order.lines.map((line,j)=>j===i?{...line,id:'replacement:'+original.id,expectedLineId:original.id}:line);
  return {original,actual,differences:plan.differences,followUp:plan.followUp};
}
