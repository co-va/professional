// A stocktake is an observed point in time, not an ordinary receipt.
// Only the derived adjustment changes when earlier business facts change.
// Quantities are evaluated in ledger precision (thousandths).
const amount=value=>{
  const n=Number(value);
  if(!Number.isFinite(n)||Math.abs(n)>=100000000000)throw Error('Некорректное количество склада');
  return Math.round(n*1000);
};
const optional=value=>value!==null&&value!==undefined&&value!==''?Number(value):null;
const count=value=>value==null?null:Number(value);
const date=value=>{const n=Date.parse(value);if(!Number.isFinite(n))throw Error('Некорректная дата движения');return n;};
export const isStocktake=row=>row.movement?.kind==='ADJUSTMENT'&&
  (row.movement.sourceType==='inventory-count'||row.actualQuantity!=null&&row.expectedQuantity!=null)&&
  (row.storageLocationId??'primary')==='primary'&&row.actualQuantity!=null;
export function chronologicalStockRows(a,b){
  return date(a.movement.occurredAt)-date(b.movement.occurredAt)||
    date(a.movement.createdAt)-date(b.movement.createdAt)||
    String(a.movement.id).localeCompare(String(b.movement.id))||
    Number(a.position??0)-Number(b.position??0)||String(a.id).localeCompare(String(b.id));
}
export function planStocktakeReconciliation({items,rows}){
  const byItem=new Map(items.map(item=>[item.id,[]]));
  for(const row of rows){
    if(!byItem.has(row.inventoryItemId))throw Error('Не найдена складская позиция');
    byItem.get(row.inventoryItemId).push(row);
  }
  const checkpoints=[],summaries=[];
  for(const item of items){
    let balance=0,net=0,surplus=0,shortage=0,last=null,containers=null,knownCount=false;
    let containerDiff=0,containerKnown=true,containerEvidence=false;
    for(const row of byItem.get(item.id).sort(chronologicalStockRows)){
      const signed=(row.direction==='OUT'?-1:1)*amount(row.quantity);
      if(!isStocktake(row)){
        balance+=signed;
        if(knownCount&&containers!==null&&row.containerDelta!=null){
          const next=containers+Number(row.containerDelta);
          containers=next>=0?next:null;
        }
        continue;
      }
      const actual=amount(row.actualQuantity);
      if(actual<0)throw Error('Фактический остаток не может быть отрицательным');
      const delta=actual-balance;
      const actualContainers=count(row.actualContainerCount);
      // Without a previous physical observation do not invent a container
      // baseline. Tracked-unit quantity is still fully reconciled.
      let expectedContainers=count(row.expectedContainerCount),deltaContainers=count(row.containerDelta);
      if(actualContainers!=null){
        if(!Number.isSafeInteger(actualContainers)||actualContainers<0)throw Error('Некорректное количество тюбиков');
        containerEvidence=true;
        expectedContainers=knownCount?containers:null;
        deltaContainers=expectedContainers==null?null:actualContainers-expectedContainers;
        if(deltaContainers==null)containerKnown=false;
        else containerDiff+=deltaContainers;
        knownCount=true;containers=actualContainers;
      }else if(knownCount&&containers!==null&&deltaContainers!=null){
        const next=containers+deltaContainers;containers=next>=0?next:null;
      }
      checkpoints.push({id:row.id,itemId:item.id,expectedQuantity:balance/1000,direction:delta<0?'OUT':'IN',quantity:Math.abs(delta)/1000,
        expectedContainerCount:expectedContainers,containerDelta:deltaContainers});
      net+=delta;
      if(delta>0)surplus+=delta;else shortage-=delta;
      balance=actual;
      last={at:row.movement.occurredAt,quantity:actual/1000};
    }
    if(last)summaries.push({itemId:item.id,balance:balance/1000,accountedQuantity:(balance-net)/1000,
      discrepancy:net/1000,surplus:surplus/1000,shortage:shortage/1000,latest:last,
      ...(knownCount?{containerCount:containers}:{}),
      ...(containerEvidence?{containerDiscrepancy:containerKnown?containerDiff:null}:{})});
  }
  return {checkpoints,summaries};
}
