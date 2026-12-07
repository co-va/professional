
const arr=value=>Array.isArray(value)?value:[];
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

