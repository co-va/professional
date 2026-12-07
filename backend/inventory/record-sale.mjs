import { canonicalInventoryUnit, stockQuantityForUnit } from './stock-movement-quantity.mjs';

const arr=value=>Array.isArray(value)?value:[];
const text=value=>String(value??'').trim();
const grams=value=>Math.round(value*1000)/1000;

function salePositions(facts){
  const items=new Map(arr(facts?.items).map(item=>[item.itemId,item])),amounts=new Map();
  for(const movement of arr(facts?.salesMovements))for(const line of arr(movement.lines)){
    const itemId=line?.item?.itemId,direction=line?.direction;
    const quantity=Number(line.quantity),containers=Number(line.containerDelta??0);
    if(!items.has(itemId)||!['IN','OUT'].includes(direction)||!Number.isFinite(quantity)||quantity<0||!Number.isSafeInteger(containers))
      throw Error('Некорректная складская продажа.');
    const total=amounts.get(itemId)??{quantity:0,containers:0};
    total.quantity+=(direction==='OUT'?1:-1)*quantity;
    total.containers-=containers;
    amounts.set(itemId,total);
  }
  return {items,amounts};
}

function returnedRate(item){
  const raw=item.lastPurchasePrice,unitCost=raw==null?null:Number(raw);
  if(unitCost!==null&&(!Number.isFinite(unitCost)||unitCost<0))throw Error('Некорректная закупочная цена.');
  return unitCost;
}

function document(now,lines){return lines.length?{occurredAt:now.toISOString(),lines}:null;}

/** A record deletion reverses only the outstanding sale units and physical
 * containers, even when the record's item list has since been edited. */
export function planRecordSaleReversal(facts,now=new Date()){
  const {items,amounts}=salePositions(facts),lines=[];
  for(const [itemId,total] of amounts){
    const quantity=grams(total.quantity),containerDelta=total.containers;
    if(quantity<0||containerDelta<0)throw Error('Продажа уже восстановлена сверх исходного количества.');
    if(quantity===0&&containerDelta===0)continue;
    lines.push({itemId,quantity,containerDelta,unitCost:returnedRate(items.get(itemId))});
  }
  return document(now,lines);
}

/** Build only the difference between persisted sales and the requested
 * product quantities. The caller must commit it with the versioned
 * record and its settlement; it is not an independent shop operation. */
export function planRecordSales(facts,products,now=new Date()){
  const {items,amounts}=salePositions(facts);
  const desired=new Map(),balances=new Map();
  for(const row of arr(facts?.saleStockBalances)){
    const signed=Number(row.quantity)*(row.direction==='OUT'?-1:1);
    if(!Number.isFinite(signed))throw Error('Некорректный остаток.');
    balances.set(row.itemId,(balances.get(row.itemId)??0)+signed);
  }
  for(const product of arr(products)){
    const itemId=text(product?.inventoryItemId);
    if(!itemId)continue;
    const item=items.get(itemId),count=Number(product.quantity);
    if(!item)throw Error('Товар не найден: '+itemId);
    const requested=text(product.unit)||text(item.saleUnit)||text(item.unit);
    if(item.saleUnit&&requested!==text(item.saleUnit))throw Error('Единица продажи изменилась. Откройте товар повторно.');
    const net=item.grossWeight!=null&&item.tareWeight!=null?Number(item.grossWeight)-Number(item.tareWeight):null;
    const quantity=stockQuantityForUnit({...item,netPackageWeight:net},count,requested);
    const total=desired.get(itemId)??{quantity:0,containers:0};
    total.quantity+=quantity;
    if(['шт.','уп.'].includes(requested)&&['г','мл'].includes(canonicalInventoryUnit(item.unit))){
      if(!Number.isSafeInteger(count))throw Error('Количество штук должно быть целым');
      total.containers+=count;
    }
    desired.set(itemId,total);
  }
  const returns=[],out=[];
  for(const itemId of [...new Set([...desired.keys(),...amounts.keys()])].sort()){
    const item=items.get(itemId),target=desired.get(itemId),previous=amounts.get(itemId);
    const quantity=grams((target?.quantity??0)-(previous?.quantity??0)),containers=(target?.containers??0)-(previous?.containers??0);
    if(quantity>0&&(item.archivedAt||item.canSell!==true))throw Error('Товар недоступен для продажи: '+item.name);
    if(quantity>0&&(balances.get(itemId)??0)+0.000001<quantity)throw Error('Недостаточный остаток: '+item.name);
    if(quantity<0||containers<0)returns.push({itemId,quantity:Math.max(0,-quantity),containerDelta:Math.max(0,-containers),unitCost:returnedRate(item)});
    if(quantity>0||containers>0)out.push({itemId,quantity:Math.max(0,quantity),containerDelta:-Math.max(0,containers)});
  }
  return {saleReturn:document(now,returns),saleOut:document(now,out)};
}
