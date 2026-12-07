import { offerPrice } from './purchase-order-plan.mjs';
const text = value => String(value ?? '').trim();
const amount = (value,label,maximum=Infinity) => {
  if (value == null || String(value).trim() === '') return null;
  const number = Number(String(value).replace(',','.'));
  if (!Number.isFinite(number) || number < 0 || number > maximum) throw Error(label + ': неверное значение');
  return number;
};
export function planStockSupplierOffer({operation,input={},primaryOfferId,offerId,offer,catalogName}) {
  if (operation === 'archive')
    return { offer:{ isActive:false }, item:primaryOfferId === offerId ? { primaryOfferId:null } : {} };
  if (operation === 'primary') {
    const price = offer ? offerPrice(offer) : null;
    return { item: { primaryOfferId:offerId || null, ...(offer ? { supplier:offer.supplier } : {}),
      ...(catalogName ? { catalogName } : {}), ...(price == null ? {} : { referencePrice:price }) } };
  }
  const create = operation === 'create';
  if (!create && operation !== 'update') throw Error('Некорректное действие с предложением.');
  const fields = {};
  if (create || 'supplier' in input) {
    fields.supplier = text(input.supplier);
    if (!fields.supplier) throw Error('Укажите место покупки или поставщика');
  }
  for (const [key,label,max] of [
    ['listPrice','Цена по прайсу'],['discountPercent','Скидка',100],['actualPrice','Цена покупки'],
  ]) if (create || key in input) fields[key] = amount(input[key],label,max);
  if (create || 'unitsPerOffer' in input) {
    const raw = input.unitsPerOffer;
    const value = raw == null || raw === '' ? null : amount(raw,'Количество в предложении');
    if (raw != null && raw !== '' && (value == null || value <= 0))
      throw Error('Количество в предложении должно быть больше нуля');
    fields.unitsPerOffer = value;
  }
  for (const key of ['supplierSku','note']) if (create || key in input) fields[key]=text(input[key]);
  return { offer:fields, item:!create && primaryOfferId === offerId && 'supplier' in fields ? { supplier:fields.supplier } : {} };
}
