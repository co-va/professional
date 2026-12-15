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
