// Professional owns the read projection. Core supplies original catalog and
// physical facts. The rational domain arithmetic is moved from the existing
// warehouse candidate, not reconstructed from Core's saved cost rates.
const ZERO = 0n;
const ONE = { n: 1n, d: 1n };

function rational(n, d = 1n) {
  if (d === ZERO) throw new RangeError('Деление на ноль.');
  if (d < ZERO) { n = -n; d = -d; }
  let a = n < ZERO ? -n : n, b = d;
  while (b) { const t = a % b; a = b; b = t; }
  const gcd = a || 1n;
  return { n: n / gcd, d: d / gcd };
}
function decimal(value) {
  if (value == null || value === '' || typeof value === 'boolean') return null;
  const s = String(value).trim().replace(',', '.');
  const m = /^([+-]?)(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(s);
  if (!m || s.length > 80) return null;
  const exp = Number(m[4] || 0), frac = m[3] || '';
  if (!Number.isSafeInteger(exp) || Math.abs(exp) > 24) return null;
  let n = BigInt(m[2] + frac) * (m[1] === '-' ? -1n : 1n);
  const scale = frac.length - exp;
  return scale < 0 ? rational(n * 10n ** BigInt(-scale)) : rational(n, 10n ** BigInt(scale));
}
const add = (a,b) => rational(a.n*b.d+b.n*a.d,a.d*b.d);
const subtract = (a,b) => rational(a.n*b.d-b.n*a.d,a.d*b.d);
const multiply = (a,b) => rational(a.n*b.n,a.d*b.d);
const divide = (a,b) => rational(a.n*b.d,a.d*b.n);
const equal = (a,b) => a.n*b.d===b.n*a.d;
const positive = value => { const r=decimal(value); return r && r.n>ZERO?r:null; };
const nonnegative = value => { const r=decimal(value); return r && r.n>=ZERO?r:null; };
const isWhole = r => r.n%r.d===ZERO;

function quantized(r, digits) {
  const scale=10n**BigInt(digits), signed=r.n<ZERO?-1n:1n;
  const n=(r.n<ZERO?-r.n:r.n)*scale;
  const q=(n*2n+r.d)/(2n*r.d);
  const value=q*signed;
  if (value>BigInt(Number.MAX_SAFE_INTEGER)||value<-BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError('Значение вне допустимого диапазона.');
  return Number(value)/Number(scale);
}
const quantity = r => quantized(r,3);
const money = r => quantized(r,4);
const number = r => Number(r.n)/Number(r.d);

// Exactly one physical accounting unit. No independent expense, sale,
// nominal or threshold unit; no editable conversion coefficients.
const ALIASES=new Map([
  ['г',['г','г.','гр','гр.','грамм','граммы','граммов','g','gr']],
  ['мл',['мл','миллилитр','миллилитры','миллилитров']],
  ['шт.',['шт','шт.','штука','штуки','штук']],
  ['уп.',['уп','уп.','упаковка','упаковки','упаковок']],
].flatMap(([unit,aliases])=>aliases.map(a=>[a,unit])));
function normalizeStockUnit(value){
  return ALIASES.get(String(value??'').trim().toLocaleLowerCase('ru-RU'))??null;
}
const isCount=u=>u==='шт.'||u==='уп.';
const known=v=>v!=null&&v!=='';
const stockUnit=item=>normalizeStockUnit(item?.accountingUnit);
const receiptUnit=item=>normalizeStockUnit(item?.receiptUnit);
function pieceContents(item,requested=stockUnit(item)){
  const u=stockUnit(item);
  if(!u||requested!==u)return null;
  if(u==='шт.')return ONE;
  if(u!=='г'&&u!=='мл')return null;
  const amount=positive(item.measuredAmount);
  if(!amount)return null;
  const tare=known(item.tareWeight)?nonnegative(item.tareWeight):rational(ZERO);
  if(!tare||u==='мл'&&tare.n!==ZERO)return null;
  const net=subtract(amount,tare);
  return net.n>ZERO?net:null;
}
function factor(item,fromValue){
  const u=stockUnit(item),from=normalizeStockUnit(fromValue);
  if(!['шт.','г','мл'].includes(u)||!from)return null;
  if(from===u)return ONE;
  const piece=pieceContents(item,u);
  if(!piece)return null;
  if(from==='шт.')return piece;
  if(from==='уп.'&&receiptUnit(item)==='уп.'){
    const count=positive(item.piecesPerPackage);
    return count&&isWhole(count)?multiply(count,piece):null;
  }
  return null;
}
function stockReceiptContents(item){
  const u=stockUnit(item),receipt=receiptUnit(item),piece=pieceContents(item,u);
  const total=factor(item,receipt);
  return {accountingUnit:u,receiptUnit:receipt,
    contentsPerPiece:piece?quantity(piece):null,contentsPerReceipt:total?quantity(total):null};
}
function stockUnitFactor(item,from){
  const r=factor(item,from);return r?number(r):null;
}
function convertStockQuantity(item,value,from,to=stockUnit(item),{wholeReceipt=false}={}){
  const q=nonnegative(value),source=normalizeStockUnit(from),target=normalizeStockUnit(to);
  if(!q||!source||!target)throw Error('Некорректное количество или единица.');
  if(wholeReceipt&&isCount(source)&&!isWhole(q))throw Error('Количество штук и упаковок должно быть целым.');
  const a=factor(item,source),b=factor(item,target);
  if(!a||!b)throw Error('Не указано содержимое складской единицы.');
  const result=divide(multiply(q,a),b);
  if(target==='шт.'&&stockUnit(item)==='шт.'&&!isWhole(result))throw Error('Штучный товар нельзя расходовать частично.');
  return quantity(result);
}
// A purchase fact is the only monetary input. The card contains no price.
function exactStockRate(item,purchase){
  const amount=nonnegative(purchase?.purchasePrice),f=factor(item,purchase?.receiptUnit);
  return amount&&f?divide(amount,f):null;
}
function calculateStockPrice(item,purchase){
  const rate=exactStockRate(item,purchase);
  return {accountingUnit:stockUnit(item),unitCost:rate?money(rate):null};
}
function quotePurchase(item,purchase,value,requested){
  const q=nonnegative(value),unit=normalizeStockUnit(requested)||stockUnit(item);
  if(!q||!unit)return {unit,quantity:value,stockQuantity:null,unitCost:null,amount:null};
  const source=factor(item,unit),rate=exactStockRate(item,purchase);
  if(!source||!rate)return {unit,quantity:quantity(q),stockQuantity:null,unitCost:null,amount:null};
  const stockQuantity=multiply(q,source);
  const requestedRate=multiply(source,rate);
  return {unit,quantity:quantity(q),stockQuantity:quantity(stockQuantity),unitCost:money(requestedRate),amount:money(multiply(q,requestedRate))};
}

const finite=v=>v==null||v===''||typeof v==='boolean'||!Number.isFinite(Number(v))?null:Number(v);
const pos=v=>finite(v)>0?Number(v):null;
const nonneg=v=>finite(v)!=null&&Number(v)>=0?Number(v):null;
const day=v=>{const s=String(v??'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s?s:null;};
export const warehouseToday=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
const ident=v=>String(v??'').trim().toUpperCase();
// Prices for one purchased pack. A live agreement takes the list price
// with its own discount; dated receipts and archived catalog rows retain
// their explicit purchase price. Reuse this rule in the card and the Journal.
export function supplierPurchasePrice(offer,{archived=false}={}){
  if(!offer)return null;
  const parse=value=>value==null||value===''||typeof value==='boolean'?null:
    nonneg(Number(String(value).replace(',','.')));
  // Older payloads with no raw price fields contain only the confirmed quote.
  if(!['listPrice','actualPrice','discountPercent'].some(key=>Object.hasOwn(offer,key)))
    return parse(offer.effectivePrice);
  const list=parse(offer.listPrice),actual=parse(offer.actualPrice);
  const calculated=list==null?null:list*(1-Math.min(parse(offer.discountPercent)??0,100)/100);
  const selected=!archived&&offer.agreementPriced===true&&list!=null?calculated:actual??calculated;
  return selected==null?null:Math.round((selected+Number.EPSILON)*10000)/10000;
}
export const primaryPurchaseOffer=item=>(item?.supplierOffers||[]).find(o=>item.primaryOfferId&&o.offerId===item.primaryOfferId)||null;
// The existing stock table and card already display a default for legacy
// records without a receipt unit. Use that same documented default for cost.
export function warehouseReceiptUnit(item){
  const supplied=String(item?.receiptUnit??'').trim();
  if(supplied)return normalizeStockUnit(supplied);
  const stored=normalizeStockUnit(item?.unit);
  return stored==='уп.'?'уп.':['г','мл','шт.'].includes(stored)?'шт.':null;
}
export function physicalPricingItem(item){
  const receipt=warehouseReceiptUnit(item);
  if(!['шт.','уп.'].includes(receipt))return null;
  let unit=receipt==='уп.'?'шт.':normalizeStockUnit(item.consumeUnit)||normalizeStockUnit(item.nominalUnit)||normalizeStockUnit(item.unit);
  if(!['г','мл','шт.'].includes(unit))return null;
  let measuredAmount=null,tareWeight=null,piecesPerPackage=null;
  if(unit==='г'){
    if(item.grossWeight!=null&&item.grossWeight!==''){
      measuredAmount=pos(item.grossWeight);
      tareWeight=item.tareWeight==null||item.tareWeight===''?null:nonneg(item.tareWeight);
      if(item.tareWeight!=null&&item.tareWeight!==''&&tareWeight==null)return null;
    }else if(normalizeStockUnit(item.nominalUnit)==='г')measuredAmount=pos(item.nominalQuantity);
  }else if(unit==='мл'&&normalizeStockUnit(item.nominalUnit)==='мл')measuredAmount=pos(item.nominalQuantity);
  // Older cards can explicitly document the contents of one receipt unit in
  // stock grams/ml. A legacy default of 1 is not documented contents.
  if(receipt==='шт.'&&['г','мл'].includes(unit)&&normalizeStockUnit(item.unit)===unit&&
    measuredAmount==null&&(unit!=='г'||item.grossWeight==null||item.grossWeight==='')&&pos(item.packageQuantity)>1)
    measuredAmount=pos(item.packageQuantity);
  if(receipt==='уп.'){
    const stock=normalizeStockUnit(item.unit);
    const pack=pos(item.packageQuantity);
    const rule=(item.conversionRules||[]).find(x=>normalizeStockUnit(x.unit)==='шт.');
    const perPiece=stock==='шт.'?1:pos(rule?.stockPerUnit);
    const count=pack!=null&&perPiece!=null?pack/perPiece:null;
    piecesPerPackage=Number.isSafeInteger(count)&&count>0?count:null;
  }
  return {itemId:String(item.itemId||''),receiptUnit:receipt,accountingUnit:unit,measuredAmount,tareWeight,piecesPerPackage};
}
// Current active offer is a confirmed quote, not an inferred historic period.
// Legacy manual entry is read only as the current raw user-entered fact;
// it must not be assigned a fabricated historical date.
export function currentPurchaseFact(item){
  const receiptUnit=warehouseReceiptUnit(item);
  if(!['шт.','уп.'].includes(receiptUnit))return null;
  const offer=primaryPurchaseOffer(item);
  const purchasePrice=item.primaryOfferId?supplierPurchasePrice(offer):nonneg(item.referencePrice);
  if(purchasePrice==null)return null;
  return {purchasePrice,receiptUnit,supplier:offer?.supplier||null,counterpartyId:offer?.counterpartyId||null,
    effectiveFrom:null,sourceId:offer?.catalogItemId||offer?.offerId||null};
}
export function quoteWarehousePurchase(item,purchase,quantity=1,unit=''){
  const physical=physicalPricingItem(item);
  const requested=normalizeStockUnit(unit)||physical?.accountingUnit||'';
  if(!physical||!purchase)return {unit:requested,unitCost:null,amount:null};
  if(unit&&!normalizeStockUnit(unit))return {unit,unitCost:null,amount:null};
  return quotePurchase(physical,purchase,quantity,requested);
}
export function currentWarehouseQuote(item,quantity=1,unit=''){
  return quoteWarehousePurchase(item,Object.hasOwn(item,'warehousePurchase')?item.warehousePurchase:currentPurchaseFact(item),quantity,unit);
}
// Include only archived catalogs that were already linked to this card.
// Professional chooses which editions match today's supplier and which old
// catalog facts are relevant; no current supplier is inferred from history.
export function purchaseCatalogSources(item,companies){
  const offer=primaryPurchaseOffer(item);
  const known=new Set(Array.isArray(item?.purchaseCatalogIds)?item.purchaseCatalogIds:[]);
  const sources=[];
  for(const company of companies){
    const primary=Boolean(offer?.catalogItemId&&company.id===offer.counterpartyId);
    for(const list of company.priceLists||[]){
      if(list.parserStatus!=='READY'||!day(list.effectiveFrom)||!primary&&!known.has(list.id))continue;
      sources.push({offer:primary?offer:{},company,list,primary});
    }
  }
  return sources;
}
export function catalogPurchaseFact(item,offer,company,list,rows){
  const date=day(list?.effectiveFrom);
  const receiptUnit=warehouseReceiptUnit(item);
  if(!date||!['шт.','уп.'].includes(receiptUnit))return null;
  const pairs=[{sku:offer.supplierSku,barcode:offer.barcode},...(item.identifierPairs||[]),{sku:item.sku,barcode:item.barcode}];
  const matches=rows.filter(row=>pairs.some(pair=> {
    const sku=ident(pair.sku),bar=ident(pair.barcode),rowSku=ident(row.supplierSku),rowBar=ident(row.barcode);
    return (sku&&rowSku===sku||bar&&rowBar===bar)&&!(sku&&rowSku&&sku!==rowSku)&&!(bar&&rowBar&&bar!==rowBar);
  }));
  const exact=rows.find(row=>offer.catalogItemId&&String(row.id)===String(offer.catalogItemId));
  const match=exact||(matches.length===1?matches[0]:null);
  const price=supplierPurchasePrice(match,{archived:true});
  if(!match||price==null)return null;
  return {effectiveFrom:date,purchasePrice:price,receiptUnit,supplier:company.name||offer.supplier||null,
    counterpartyId:company.id,catalogFilename:list.filename||null,sourceId:match.id,recordedAt:list.createdAt||'',revision:Number(list.revision)||0};
}
export function purchasePeriods(facts){
  const ordered=facts.filter(x=>day(x.effectiveFrom)).sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom)||Number(Boolean(a.primary))-Number(Boolean(b.primary))||a.revision-b.revision);
  const perDay=new Map();for(const fact of ordered)perDay.set(fact.effectiveFrom,fact);
  const result=[];
  for(const fact of perDay.values()){
    const last=result.at(-1);
    if(last&&last.purchasePrice===fact.purchasePrice&&last.receiptUnit===fact.receiptUnit)continue;
    result.push(fact);
  }
  return result.map((fact,i)=>({...fact,effectiveTo:result[i+1]?.effectiveFrom||null}));
}
export const purchaseAt=(history,date)=>history.filter(row=>row.effectiveFrom<=date).at(-1)||null;
