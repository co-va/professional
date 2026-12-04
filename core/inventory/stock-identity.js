// Read-only projection of the Core-owned stock identity. A pair is selected
// as one record; the independent labels never become independent state.
export function stockIdentifierPairs(item={}) {
  const clean=value=>String(value??'').trim();
  const values=[{sku:item.sku,barcode:item.barcode},...(Array.isArray(item.identifierPairs)?item.identifierPairs:[])];
  const pairs=[];
  for(const entry of values){
    const pair={sku:clean(entry?.sku),barcode:clean(entry?.barcode)};
    if((pair.sku||pair.barcode)&&!pairs.some(value=>value.sku===pair.sku&&value.barcode===pair.barcode))pairs.push(pair);
  }
  return pairs;
}
export function stockIdentitySearchValues(item={}) {
  return [item.code,item.sku,item.barcode,...stockIdentifierPairs(item).flatMap(pair=>[pair.sku,pair.barcode])];
}
export function stockIdentityLabel(item={}) {
  return [item.code,item.name,item.manufacturer,item.sku,item.barcode].filter(Boolean).join(' · ');
}
