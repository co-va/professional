// Desktop stock table: current catalog replacement cost is distinct from
// historical FIFO costs. Use the existing receipt/content conversion facts.
import {stockPackPieces,stockConsumptionAmount,stockCardCurrentExpense} from './stock-item-editor.js';
import {INVENTORY_TOTAL_SCOPE,inventoryDisplayBalance} from './stock-targets.js';
import {isWeighedInventoryItem} from './completeness.js';

const number=value=>value==null||value===''||!Number.isFinite(Number(value))?null:Number(value);
const positive=value=>number(value)>0?Number(value):null;
const moneyRound=value=>Math.round((value+Number.EPSILON)*100)/100;
export const stockTablePrimaryOffer=item=>(item.supplierOffers||[]).find(offer=>item.primaryOfferId&&String(offer.offerId)===String(item.primaryOfferId))||null;
// Legacy receipt default, identical to the card; no write on display.
export function stockTableReceiptUnit(item){
  if(['шт.','уп.'].includes(item.receiptUnit))return item.receiptUnit;
  if(item.unit==='уп.')return 'уп.';
  return ['г','гр','гр.','грамм','граммы','мл','шт.'].includes(item.unit)?'шт.':'';
}
export function stockTableExpenseUnit(item){
  if(item.receiptUnit==='уп.')return 'шт.';
  return ['г','мл','шт.'].find(unit=>unit===item.consumeUnit)
    ||['г','мл','шт.'].find(unit=>unit===item.nominalUnit)
    ||(item.grossWeight!=null?'г':'')
    ||(['г','мл','шт.'].includes(item.unit)?item.unit:'');
}
export function stockTableContent(item){
  const unit=stockTableExpenseUnit(item);
  if(item.receiptUnit==='уп.'){
    const count=positive(stockPackPieces(item));
    return {unit:'шт.',gross:count,net:count,tare:null};
  }
  if(unit==='г'){
    const gross=number(item.grossWeight),tare=number(item.tareWeight);
    const calculated=gross!=null&&tare!=null&&gross>tare?Math.round((gross-tare)*1000)/1000:null;
    const nominal=item.nominalUnit==='г'?positive(item.nominalQuantity):null;
    const net=calculated??nominal??positive(item.netPackageWeight);
    return {unit,gross,net,tare};
  }
  const nominal=item.nominalUnit===unit?positive(item.nominalQuantity):null;
  const amount=nominal??(unit==='шт.'&&item.receiptUnit==='шт.'?1:null);
  return {unit,gross:amount,net:amount,tare:null};
}
export function stockTableReceiptStockQuantity(item){
  if(item.unit==='шт.')return item.receiptUnit==='уп.'?positive(stockPackPieces(item)):item.receiptUnit==='шт.'?1:null;
  if(item.unit===stockTableExpenseUnit(item))return positive(stockTableContent(item).net)
    ??(isWeighedInventoryItem(item)?positive(item.packageQuantity):null);
  return positive(item.packageQuantity);
}
// Pricing reads the same documented receipt contents as the open card.
// Keep this fallback separate from physical stocktake/count calculations.
function stockTablePricingContent(item){
  const content=stockTableContent(item);
  if(content.net>0)return content;
  // The card's netContents uses the entered mass when no tare was specified.
  if(content.unit==='г'&&content.gross>0&&content.tare==null)return {...content,net:content.gross};
  return content;
}
export function stockTableCostReceiptQuantity(item){
  const p=stockTableCanonicalItem(item);
  p.receiptUnit=stockTableReceiptUnit(p);
  const known=stockTableReceiptStockQuantity(p);
  if(known>0)return known;
  const content=stockTablePricingContent(p);
  return content.unit===p.unit?positive(content.net):null;
}
function stockTablePurchaseEvidence(item){
  const valid=value=>{const n=number(value);return n!=null&&n>=0?n:null;};
  const reference=valid(item.referencePrice);
  const offer=stockTablePrimaryOffer(item);
  const list=valid(offer?.listPrice);
  const actual=valid(offer?.effectivePrice)??valid(offer?.actualPrice)
    ??(list==null?null:list*(1-Math.max(0,Math.min(100,number(offer?.discountPercent)??0))/100));
  // basePrice is the exact read-only purchase value shown by supplierPurchase
  // on the card. A missing list price must not suppress a confirmed quote.
  const cardPrice=item.basePriceSource==='primary-offer'?valid(item.basePrice):null;
  if(item.primaryOfferId&&(actual!=null||cardPrice!=null))
    return {full:list,purchase:actual??cardPrice,units:positive(offer?.unitsPerOffer),offer};
  if(item.primaryOfferId&&item.basePriceSource!=='reference')return {full:null,purchase:null,units:null,offer:null};
  return {full:reference,purchase:reference,units:null,offer:null};
}
// Same current confirmed purchase quote used for the cost calculation.
// A historical lot price is not the current purchase quote.
export function stockTableCurrentPurchasePrice(item){
  return stockTablePurchaseEvidence(item).purchase;
}
export function stockTableCatalogQuote(item){
  const {full,purchase,units,offer}=stockTablePurchaseEvidence(item);
  const linked=Boolean(offer||item.primaryOfferId&&item.basePriceSource==='primary-offer');
  const receiptSize=stockTableCostReceiptQuantity(item);
  const scale=units!=null?(receiptSize!=null?receiptSize/units:null):1;
  return {full:full==null||scale==null?null:moneyRound(full*scale),
    discounted:!linked||purchase==null||scale==null?null:moneyRound(purchase*scale),offer};
}
// One stock-unit rate for the stock table, Service norms and Journal estimates.
// A server unit quote is already normalized. Otherwise divide actual purchase
// price by documented supplier units or the contents of the card receipt.
export function stockTableStockUnitCost(item){
  const server=number(item.baseUnitPrice);
  if(server!=null&&server>=0)return server;
  const {purchase,units}=stockTablePurchaseEvidence(item);
  return stockConsumptionAmount(purchase,1,units??stockTableCostReceiptQuantity(item));
}
export function stockTablePricingUnitFactor(item,unit){
  const known=stockTableUnitFactor(item,unit);
  if(known!=null)return known;
  const p=stockTableCanonicalItem(item),usage=stockTableCanonicalUnit(unit);
  const content=stockTablePricingContent(p);
  if(stockTableReceiptUnit(p)!=='шт.'||!(content.net>0))return null;
  if(p.unit==='шт.'&&['г','мл'].includes(usage)&&usage===content.unit)return 1/content.net;
  if(['г','мл'].includes(p.unit)&&usage==='шт.'&&p.unit===content.unit)return content.net;
  return null;
}
// The stock read-only card and table display the current card projection.
// Never replace it with a ledger rate or a historical expense rate.
export function stockTableReplacementUnitCost(item){
  const {value,unit}=stockCardCurrentExpense(item);
  return value==null?null:{value,unit};
}
// Detect only the exact known pack-price-as-stock-unit conflict. This is
// evidence of an unreliable historical rate, not permission to rewrite it.
export function stockTablePackPriceConflict(item={},line={}){
  const size=stockTableCostReceiptQuantity(item);
  if(!(size>1)||stockTableCanonicalUnit(item.unit)!==stockTableCanonicalUnit(line.unit))return false;
  const current=stockTableStockUnitCost(item);
  if(current==null)return false;
  const quote=stockTableCatalogQuote(item);
  const prices=[quote.discounted,quote.full,item.basePrice,
    ...(item.supplierOffers||[]).flatMap(offer=>[offer.effectivePrice,offer.actualPrice,offer.listPrice])];
  const qty=number(line.quantity),amount=number(line.amount);
  const saved=number(line.unitCost)??(qty>0&&amount!=null?amount/qty:null);
  return saved!=null&&saved>current+0.0001&&prices.some(value=>number(value)!=null&&Math.abs(number(value)-saved)<=0.00011);
}
// Read-only canonicalization of legacy units, never a migration of stored data.
export function stockTableCanonicalUnit(value){
  const key=String(value??'').trim().toLocaleLowerCase('ru-RU').replace(/\.$/,'');
  if(['г','гр','грамм','граммы','граммов'].includes(key))return 'г';
  if(['шт','штук','штуки','штука'].includes(key))return 'шт.';
  if(['уп','упаковка','упаковки','упаковок'].includes(key))return 'уп.';
  if(['мл','миллилитр','миллилитры','миллилитров'].includes(key))return 'мл';
  return key;
}
function stockTableCanonicalItem(item){
  return {...item,unit:stockTableCanonicalUnit(item.unit),
    receiptUnit:stockTableCanonicalUnit(item.receiptUnit),
    consumeUnit:stockTableCanonicalUnit(item.consumeUnit),
    nominalUnit:stockTableCanonicalUnit(item.nominalUnit),
    conversionRules:(item.conversionRules||[]).map(row=>({...row,unit:stockTableCanonicalUnit(row.unit)}))};
}
// Factor from a measured unit into the unchanged ledger unit. The same factor
// is used in reverse for read-only balances and forward for stocktake writes.
// Only saved conversion rules or configured per-unit contents can supply it.
export function stockTableUnitFactor(item,from){
  const p=stockTableCanonicalItem(item),source=stockTableCanonicalUnit(from),stored=p.unit;
  if(!source||!stored)return null;
  if(source===stored)return 1;
  const rule=p.conversionRules.find(row=>row.unit===source&&positive(row.stockPerUnit));
  if(rule)return Number(rule.stockPerUnit);
  const receipt=stockTableReceiptUnit(p),content=stockTableContent(p);
  if(stored==='шт.'&&receipt==='уп.'&&source==='уп.')return positive(stockPackPieces(p));
  if(stored==='шт.'&&receipt==='шт.'&&['г','мл'].includes(source)&&content.unit===source&&positive(content.net))return 1/content.net;
  if(['г','мл'].includes(stored)&&source==='шт.'&&receipt==='шт.')return (content.unit===stored?positive(content.net):null)??positive(p.packageQuantity);
  return null;
}

export function stockTableBalanceValues(item,scope=INVENTORY_TOTAL_SCOPE){
  const balance=inventoryDisplayBalance(item,scope),p=stockTableCanonicalItem(item),stockUnit=p.unit;
  if(!Number.isFinite(balance))return {quantity:null,unit:stockUnit,count:null,countUnit:'шт.'};
  const content=stockTableContent(p);
  let quantity=balance,unit=stockUnit,count=null,countUnit='шт.',estimated=false;
  const expenseFactor=stockTableUnitFactor(p,content.unit);
  if(content.unit&&content.unit!==stockUnit&&expenseFactor){quantity=balance/expenseFactor;unit=content.unit;}
  if(['г','мл'].includes(unit)){
    const physical=scope===INVENTORY_TOTAL_SCOPE?number(item.containerCount)
      :number((item.locationContainerCounts||[]).find(row=>String(row.locationId)===String(scope))?.containers);
    const pieceFactor=stockTableUnitFactor(p,'шт.');
    // Minimum number of containers required for the remaining contents.
    // An opened partial unit still occupies one container. Actual measured
    // containers remain separate for tare subtraction and stocktake audit.
    if(balance<=0)count=0;
    else if(pieceFactor)count=Math.max(1,Math.ceil(balance/pieceFactor-1e-9));
    else if(physical!=null&&physical>=0&&(physical>0||balance===0)){count=physical;estimated=true;}
  }else if(p.receiptUnit==='уп.'&&unit==='шт.'&&content.net>0){
    count=Math.ceil(Math.max(0,quantity)/content.net-1e-9);countUnit='уп.';estimated=quantity%content.net!==0;
  }
  return {quantity,unit,count,countUnit,estimated};
}
export function stockTableMatch(item){
  const offer=stockTablePrimaryOffer(item);
  if(!offer)return '';
  const norm=value=>String(value??'').trim().toLocaleUpperCase('ru-RU');
  const sku=norm(item.sku),barcode=norm(item.barcode);
  const supplierSku=norm(offer.supplierSku),supplierBarcode=norm(offer.barcode??offer.supplierBarcode);
  if(barcode&&supplierBarcode&&barcode===supplierBarcode)return 'Штрихкод совпадает';
  if(sku&&supplierSku&&sku===supplierSku)return 'Артикул совпадает';
  return '';
}
