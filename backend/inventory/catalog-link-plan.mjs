import { offerPrice } from './purchase-order-plan.mjs';
const clean = (value) => String(value ?? '').trim();
const equal = (a,b) => a.toLocaleUpperCase('ru-RU') === b.toLocaleUpperCase('ru-RU');
const pair = (sku,barcode) => ({sku:clean(sku),barcode:clean(barcode)});
const same = (a,b) => equal(a.sku,b.sku) && equal(a.barcode,b.barcode);
export function stockIdentifierPairs(item) {
  const values = Array.isArray(item.identifierPairs) ? item.identifierPairs : [];
  const result = [];
  for (const raw of [pair(item.sku,item.barcode),...values.map(v=>pair(v?.sku,v?.barcode))])
    if ((raw.sku || raw.barcode) && !result.some(v=>same(v,raw))) result.push(raw);
  return result;
}
export function linkStockIdentifiers(item,sku,barcode) {
  const current = pair(item.sku,item.barcode), added = pair(sku,barcode);
  const identifierPairs = stockIdentifierPairs(item);
  if ((added.sku || added.barcode) && !identifierPairs.some(v=>same(v,added))) identifierPairs.push(added);
  const fill = (!current.sku && !current.barcode)
    || (!current.barcode && !!current.sku && equal(current.sku,added.sku) && !!added.barcode)
    || (!current.sku && !!current.barcode && equal(current.barcode,added.barcode) && !!added.sku);
  return {...(fill ? added : current),identifierPairs};
}

const asNumber = value => value == null ? null : Number(value);
export function planCatalogLink({item,row,company,linked,manual,primary,requestedUnits,preservePrimary,newOfferId}) {
  if (linked && linked.inventoryItemId !== item.id)
    throw Error('Эта позиция уже связана с другой карточкой склада.');
  const existing = linked || (manual.length === 1 ? manual[0] : null);
  const unit = value => clean(value).toLocaleLowerCase('ru-RU').replace(/\.$/, '');
  const explicit = requestedUnits == null ? null : Number(requestedUnits);
  if (explicit != null && (!Number.isFinite(explicit) || explicit <= 0 || explicit > 100000000))
    throw Error('Количество учётных единиц в предложении должно быть положительным.');
  const supplierSize = asNumber(row.packageQuantity);
  const size = explicit ?? (unit(row.unit) && unit(row.unit) === unit(item.unit) &&
    supplierSize != null && Number.isFinite(supplierSize) && supplierSize > 0 ? supplierSize : null);
  const fields = { supplier: company.name, supplierSku: row.supplierSku, listPrice: asNumber(row.listPrice),
    agreementPriced: row.listPrice != null, actualPrice: asNumber(row.actualPrice),
    discountPercent: asNumber(row.discountPercent ?? company.discountPercent),
    unitsPerOffer: size ?? asNumber(existing?.unitsPerOffer) };
  const offerId = existing?.offerId || newOfferId;
  const price = offerPrice(fields);
  return { offerId, existingId: existing?.id ?? null, fields, item: {
    ...linkStockIdentifiers(item, row.supplierSku, row.barcode),
    ...(!primary && !(preservePrimary && item.primaryOfferId) || primary?.offerId === offerId ? {
      primaryOfferId: offerId, supplier: company.name, catalogName: row.name,
      ...(price == null ? {} : { referencePrice: price }),
    } : {}),
  } };
}

export function planDetachCatalogLink({item,row,offer,otherRows}) {
  const barcode = clean(row.barcode), sku = clean(row.supplierSku);
  const pairs = stockIdentifierPairs(item);
  const removePrimary = item.primaryOfferId === offer.offerId ? { primaryOfferId: null } : {};
  if (!barcode || !pairs.some(entry => equal(entry.barcode, barcode))) return { item: removePrimary };
  if (otherRows.some(other => equal(clean(other.barcode), barcode)) ||
      pairs.some(entry => equal(entry.barcode, barcode) && !equal(entry.sku, sku)))
    throw Error('Штрихкод используется другой связью предыдущей позиции.');
  const remaining = pairs.filter(entry => !(equal(entry.barcode, barcode) && equal(entry.sku, sku)));
  const removed = equal(clean(item.barcode), barcode) && equal(clean(item.sku), sku);
  return { item: { identifierPairs: remaining,
    ...(removed ? { sku: remaining[0]?.sku ?? '', barcode: remaining[0]?.barcode ?? '' } : {}), ...removePrimary } };
}

export function selectStockIdentifiers(item,input) {
  const current = pair(item.sku,item.barcode);
  const hasSku = Object.prototype.hasOwnProperty.call(input,'sku');
  const hasBarcode = Object.prototype.hasOwnProperty.call(input,'barcode');
  const sku = hasSku ? clean(input.sku) : current.sku;
  const barcode = hasBarcode ? clean(input.barcode) : current.barcode;
  const values = stockIdentifierPairs(item);
  const exact = values.find(v=>same(v,pair(sku,barcode)));
  let selected = exact || pair(sku,barcode);
  if (!exact && hasSku !== hasBarcode) {
    const changed = hasSku ? 'sku' : 'barcode';
    const value = hasSku ? sku : barcode;
    const matches = value ? values.filter(v=>equal(v[changed],value)) : [];
    if (matches.length > 1) throw Error('Выберите точную пару артикула и штрихкода.');
    selected = matches[0] || (hasSku ? pair(sku,'') : pair('',barcode));
  } else if (!exact && hasSku && hasBarcode) {
    if (sku && barcode && values.some(v=>equal(v.sku,sku)) && values.some(v=>equal(v.barcode,barcode)))
      throw Error('Артикул и штрихкод относятся к разным парам.');
  }
  return {...selected,identifierPairs:stockIdentifierPairs({...selected,identifierPairs:values})};
}

