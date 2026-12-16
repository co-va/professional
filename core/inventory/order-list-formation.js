const maxStage = 2147483647;
export const supportsDraftList = order => order?.status === 'formed' && order.draftListSupported === true &&
  !order.parentOrderId && !order.followUpOrderId;
export const orderListStage = value => value === 'deferred' ? 1 :
  /^deferred:[1-9]\d{0,9}$/.test(value) ? Number(value.slice(9)) : 0;
export const orderListAvailability = stage => stage === 0 ? 'active' : stage === 1 ? 'deferred' : 'deferred:' + stage;
export const orderListStages = (lines, current = 0) => [...new Set([0, current, ...lines.map(line => orderListStage(line.availability))])].sort((a,b)=>a-b);
export const orderListRows = (order, lines, view = 0) => (lines || []).map((line,index)=>({line,index}))
  .filter(({line}) => !supportsDraftList(order) || orderListStage(line.availability) === view);
export function orderListChanges(order, indexes, view, step = 1) {
  const target = view + step;
  if (!supportsDraftList(order) || !Number.isInteger(view) || ![-1,1].includes(step) ||
      view < 0 || target < 0 || target > maxStage || !order.updatedAt ||
      !indexes.length || new Set(indexes).size !== indexes.length) throw Error('Список изменился. Откройте заказ заново.');
  const changes = indexes.map(index=>{
    const line=order.lines[index];
    if(!line?.lineId || orderListStage(line.availability)!==view) throw Error('Список изменился. Откройте заказ заново.');
    return {lineId:line.lineId,availability:orderListAvailability(target)};
  });
  return {expectedUpdatedAt:order.updatedAt,changes};
}

export function orderListNumber(number,stage) {
  return String(number)+(stage?'-'+String(stage).padStart(2,'0'):'');
}

export function orderListEntries(order,number) {
  const {orderId,status,supplier,createdAt,note}=order;
  const base={orderId,status,supplier,createdAt,note};
  const lines=order.lines||[];
  if(!supportsDraftList(order))return [{...base,stage:0,number,count:lines.length,total:order.total}];
  const grouped=new Map([[0,{count:0,total:0}]]);
  for(const line of lines){
    const stage=orderListStage(line.availability);
    const group=grouped.get(stage)||{count:0,total:0};
    group.count++;
    group.total+=Number(line.packages||0)*Number(line.packPrice||0);
    grouped.set(stage,group);
  }
  return [...grouped].sort(([a],[b])=>a-b).map(([stage,group])=>({...base,stage,number:orderListDisplayNumber(order,number,stage),status:orderListState(order,stage)?.status||base.status,...group}));
}

export function matchesOrderListStatus(row,filter) {
  return !filter || row.status===(filter==='unpaid'?'formed':filter);
}

export const supportsOrderListLifecycle=order=>supportsDraftList(order)&&order.stageLifecycleSupported===true;
export const orderListState=(order,stage)=>order?.stageLifecycle?.find(row=>row.stage===stage);
export const orderListDisplayNumber=(order,number,stage)=>orderListNumber(number,stage)+
  (order?.stageLifecycle?.some(row=>row.status==='received'&&row.receiptTargetStage===stage)?'-01':'');

export function orderListDocument(order,stage) {
  if(!supportsOrderListLifecycle(order))return order;
  const lines=orderListRows(order,order.lines,stage).map(row=>row.line);
  const lifecycle=orderListState(order,stage);
  return {...order,...lifecycle,stage,lines,stageLifecycleScoped:true,
    total:Math.round(lines.reduce((sum,row)=>sum+Math.round(Number(row.packages)*Number(row.packPrice||0)*100),0))/100,
    draftListSupported:!lifecycle||lifecycle.status==='formed',
  };
}
