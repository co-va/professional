// Desktop stock table: current catalog replacement cost is distinct from
// historical FIFO costs. Use the existing receipt/content conversion facts.
import {stockPackPieces} from './stock-item-editor.js';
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
export function stockTableCatalogQuote(item){
  if(!item.primaryOfferId){
    const value=number(item.referencePrice);
    return {full:value,discounted:null,offer:null};
  }
  const offer=stockTablePrimaryOffer(item);
  if(!offer)return {full:null,discounted:null,offer:null};
  const source=number(offer.listPrice);
  const rawDiscount=number(offer.effectivePrice??offer.actualPrice)
    ??(source==null?null:source*(1-(number(offer.discountPercent)??0)/100));
  const size=positive(offer.unitsPerOffer),receiptSize=stockTableReceiptStockQuantity(item);
  // Same normalization as the existing order supplier quote. A known offered
  // size with unknown receipt size is not a comparable receipt price.
  const scale=size!=null?(receiptSize!=null?receiptSize/size:null):1;
  return {full:source==null||scale==null?null:moneyRound(source*scale),
    discounted:rawDiscount==null||scale==null?null:moneyRound(rawDiscount*scale),offer};
}
export function stockTableReplacementUnitCost(item){
  const {full}=stockTableCatalogQuote(item),content=stockTableContent(item);
  if(full==null||full<0||!(content.net>0)||!content.unit)return null;
  return {value:full/content.net,unit:content.unit};
}
export function stockTableBalanceValues(item,scope=INVENTORY_TOTAL_SCOPE){
  const balance=inventoryDisplayBalance(item,scope),stockUnit=item.unit;
  if(!Number.isFinite(balance))return {quantity:null,unit:stockUnit,count:null,countUnit:'шт.'};
  const content=stockTableContent(item);
  let quantity=balance,unit=stockUnit,count=null,countUnit='шт.',estimated=false;
  const rule=(item.conversionRules||[]).find(row=>row.unit===content.unit&&positive(row.stockPerUnit));
  if(content.unit&&content.unit!==stockUnit&&rule){quantity=balance/Number(rule.stockPerUnit);unit=content.unit;}
  if(['г','мл'].includes(unit)){
    const physical=scope===INVENTORY_TOTAL_SCOPE?number(item.containerCount)
      :number((item.locationContainerCounts||[]).find(row=>String(row.locationId)===String(scope))?.containers);
    if(physical!=null&&physical>=0&&(physical>0||balance===0))count=physical;
    else if(stockUnit==='шт.'){count=Math.ceil(Math.max(0,balance)-1e-9);estimated=balance>0;}
    else if(content.net>0||isWeighedInventoryItem(item)&&positive(item.packageQuantity)){
      count=Math.ceil(Math.max(0,quantity)/(content.net||Number(item.packageQuantity))-1e-9);estimated=balance>0;
    }else if(balance===0)count=0;
  }else if(item.receiptUnit==='уп.'&&unit==='шт.'&&content.net>0){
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
