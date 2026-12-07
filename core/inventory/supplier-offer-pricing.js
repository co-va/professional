const price=value=>{
  if(value==null||value==='')return null;
  const n=Number(String(value).replace(',','.'));
  return Number.isFinite(n)&&n>=0?n:null;
};
const packPrecision=n=>Math.round((n+Number.EPSILON)*10000)/10000;
export function offerPrice(offer){
  const list=price(offer.listPrice),actual=price(offer.actualPrice);
  if(!offer.agreementPriced||list===null){if(actual!==null)return packPrecision(actual);}
  if(list===null)return null;
  return packPrecision(list*(1-Math.min(price(offer.discountPercent)??0,100)/100));
}

export function offerUnitPrice(offer) {
  const total = offerPrice(offer);
  const units = price(offer.unitsPerOffer);
  return total == null || units == null || units <= 0 ? null : packPrecision(total / units);
}
