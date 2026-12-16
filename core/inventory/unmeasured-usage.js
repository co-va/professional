const id=value=>String(value??'').trim();
const list=value=>Array.isArray(value)?value:[];
const day=value=>id(value).slice(0,10);
const manualWriteOff=movement=>movement?.kind==='WRITE_OFF'&&
  !/supplier.return|purchase.order/i.test(id(movement.sourceType));
const time=movement=>id(movement.occurredAt);
const movementKey=movement=>id(movement.movementId);

// Count one use per visit + service + product, regardless of recipe groups.
export function unmeasuredUsageCounts(records,movements,{untilDay,throughMovementId}={}){
  const end=day(untilDay),previous=new Map(),counts=new Map();
  if(!end)return counts;
  const ordered=list(movements).filter(manualWriteOff).sort((a,b)=>
    time(a).localeCompare(time(b))||id(a.createdAt).localeCompare(id(b.createdAt))||movementKey(a).localeCompare(movementKey(b)));
  for(const movement of ordered){
    const date=day(movement.occurredAt);
    if(movementKey(movement)===throughMovementId||!date||date>end)break;
    for(const line of list(movement.lines)){
      const itemId=id(line?.itemId);
      if(itemId&&line.direction!=='IN'&&(Number(line.quantity)>0||Number(line.containerDelta)<0))previous.set(itemId,date);
    }
  }
  for(const record of list(records)){
    const date=day(record?.date);
    if(!date||date>end||record?.status==='cancelled'||record?.attendance==='no-show')continue;
    const seen=new Set();
    for(const template of list(record.consumableTemplates)){
      const serviceId=id(template?.procedureId);
      if(!serviceId)continue;
      for(const group of list(template.groups))for(const row of list(group?.items)){
        const itemId=id(row?.itemId),key=JSON.stringify([serviceId,itemId]);
        if(!itemId||row.used!==true||row.quantity!==null||date<=(previous.get(itemId)||'')||seen.has(key))continue;
        seen.add(key);
        counts.set(itemId,(counts.get(itemId)||0)+1);
      }
    }
  }
  return counts;
}
