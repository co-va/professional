const side = line => line?.availability === 'deferred' ? 'deferred' : 'active';
export const supportsDraftList = order => order?.status === 'formed' && order.draftListSupported === true &&
  !order.parentOrderId && !order.followUpOrderId;
export const orderListRows = (order, lines, view = 'active') => (lines || []).map((line,index)=>({line,index}))
  .filter(({line}) => !supportsDraftList(order) || side(line) === view);
export function orderListChanges(order, indexes, view) {
  if (!supportsDraftList(order) || !['active','deferred'].includes(view) || !order.updatedAt ||
      !indexes.length || new Set(indexes).size !== indexes.length) throw Error('Список изменился. Откройте заказ заново.');
  const changes=indexes.map(index=>{
    const line=order.lines[index];
    if(!line?.lineId||side(line)!==view)throw Error('Список изменился. Откройте заказ заново.');
    return {lineId:line.lineId,availability:view==='active'?'deferred':'active'};
  });
  return {expectedUpdatedAt:order.updatedAt,changes};
}
