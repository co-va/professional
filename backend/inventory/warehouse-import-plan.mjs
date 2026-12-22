import { lookupWarehouseRate } from './warehouse-timeline-plan.mjs';
const text=value=>String(value??'').trim();
export function planWarehouseImport({operation,item,input={},targetId,draftId,rows=[],candidates=[],current,periods=[],inbound=[]}) {
  if(operation==='match'){
    const matches=rows.filter(row=>(!item.manufacturer||row.manufacturer===text(item.manufacturer))&&(!item.unit||row.unit===text(item.unit)));
    if(matches.length!==1)throw Error('Не удалось однозначно определить позицию склада');
    return {id:matches[0].id};
  }
  if(operation==='offer'){
    const supplier=text(input.supplier);
    if(!supplier)throw Error('Не указан поставщик');
    if(!targetId&&candidates.length>1)throw Error('Не удалось однозначно определить предложение поставщика');
    return {id:targetId||candidates[0]?.offerId||draftId,patch:{supplier,
      ...(input.listPrice!==undefined?{listPrice:input.listPrice}:{}),
      ...(input.actualPrice!==undefined?{actualPrice:input.actualPrice}:{}),
      ...(input.supplierDiscount!==undefined?{discountPercent:input.supplierDiscount}:{}),
      ...(input.supplierSku!==undefined?{supplierSku:text(input.supplierSku)}:{}),note:text(input.note)}};
  }
  if(operation==='item'){
    if(!text(item.name)||!text(item.unit))throw Error('Не указано наименование или единица склада');
    if(candidates.length>1)throw Error('Не удалось однозначно определить позицию склада');
    return {id:targetId||text(item.itemId)||candidates[0]?.itemId||draftId};
  }
  if(operation!=='movement')throw Error('Некорректный складской импорт.');
  const quantity=Number(input.quantity);
  if(!Number.isFinite(quantity)||quantity<=0)throw Error('Количество имеет неверный формат');
  if(!input.occurredAt)throw Error('Не указана дата складского движения');
  const date=new Date(input.occurredAt);
  if(!Number.isFinite(date.getTime()))throw Error('Некорректная дата складского движения');
  const occurredAt=date.toISOString();
  const oldLine=current?.lines?.length===1?current.lines[0]:null;
  if(current&&(!oldLine||oldLine.inventoryItemId!==item.id||current.kind!==input.kind))
    throw Error('Позиция или тип движения не совпадает с ID переноса');
  const sameDay=current&&new Date(current.occurredAt).toISOString().slice(0,10)===occurredAt.slice(0,10);
  const knownRate=input.unitCost!=null?Number(input.unitCost)
    :input.kind==='CONSUMPTION'&&text(input.direction).toUpperCase()!=='IN'
      ?oldLine&&sameDay?oldLine.costKnown===false?null:Number(oldLine.unitCost)
        :lookupWarehouseRate({periods,on:occurredAt.slice(0,10)}).unitCost
      :null;
  if(knownRate!=null&&(!Number.isFinite(knownRate)||knownRate<0))throw Error('Некорректная себестоимость складского импорта.');
  const unitCost=knownRate??0, costKnown=knownRate!==null;
  // A metadata-only repeat must preserve the already materialized expense.
  // Its saved amount may have been calculated from an exact purchase ratio,
  // whereas the stored unit rate has already been rounded to four decimals.
  const savedAmount=oldLine?.amount==null||String(oldLine.amount).trim()===''?NaN:Number(oldLine.amount);
  const sameExpense=input.unitCost==null&&input.kind==='CONSUMPTION'&&text(input.direction).toUpperCase()!=='IN'
    &&oldLine&&sameDay&&text(oldLine.direction).toUpperCase()!=='IN'&&Number(oldLine.quantity)===quantity
    &&costKnown&&oldLine.costKnown!==false&&Number(oldLine.unitCost)===unitCost;
  const amount=sameExpense&&Number.isFinite(savedAmount)&&savedAmount>=0?savedAmount:quantity*unitCost;
  return {occurredAt,quantity,unitCost,costKnown,amount,lots:inbound.map(row=>({allocationId:row.id,lotId:row.inventoryLotId,
    quantityRemaining:Math.max(0,Number(row.lot.quantityRemaining)+quantity-Number(oldLine.quantity))}))};
}
