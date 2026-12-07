const unpostedActions = Object.freeze({
  edit: 'Изменять позиции можно только до оплаты заказа',
  assign: 'Контрагента можно изменить только до оплаты заказа',
  delete: 'Удалять можно только неоплаченный заказ',
});
export function planPurchaseOrderChange({action,status,received,expectedAt,updatedAt}) {
  if (Object.hasOwn(unpostedActions,action)) {
    if (status !== 'formed') throw Error(unpostedActions[action]);
    return { accept:true };
  }
  if (action !== 'correct') throw Error('Некорректное действие с заказом.');
  if (status !== 'paid' || received || !updatedAt || new Date(updatedAt).getTime() !== new Date(expectedAt).getTime())
    throw Error('Заказ изменился или уже получен. Обновите его.');
  return { accept:true };
}
