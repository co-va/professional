import {purchasePriceAt} from './purchase-history.mjs';
// Candidate owner: Professional / Склад / Остатки.
// Pure domain code, deliberately independent of Core, browser, Prisma and supplier-owned units.
// No route or persistence switch until the entire warehouse transaction boundary is ready.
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
export function normalizeStockUnit(value){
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
export function stockReceiptContents(item){
  const u=stockUnit(item),receipt=receiptUnit(item),piece=pieceContents(item,u);
  const total=factor(item,receipt);
  return {accountingUnit:u,receiptUnit:receipt,
    contentsPerPiece:piece?quantity(piece):null,contentsPerReceipt:total?quantity(total):null};
}
export function stockUnitFactor(item,from){
  const r=factor(item,from);return r?number(r):null;
}
export function convertStockQuantity(item,value,from,to=stockUnit(item),{wholeReceipt=false}={}){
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
export function calculateStockPrice(item,purchase){
  const rate=exactStockRate(item,purchase);
  return {accountingUnit:stockUnit(item),unitCost:rate?money(rate):null};
}
export function quoteStockConsumption(item,history,{date,quantity:value,unit:requested}){
  const q=nonnegative(value),unit=normalizeStockUnit(requested)||stockUnit(item);
  if(!q||!unit)throw Error('Некорректное количество расхода.');
  const f=factor(item,unit),purchaseFact=purchasePriceAt(history,item.itemId,date);
  if(!f)return {unit,quantity:quantity(q),stockQuantity:null,unitCost:null,amount:null,purchaseFact};
  const stockQuantity=multiply(q,f);
  if(stockUnit(item)==='шт.'&&!isWhole(stockQuantity))throw Error('Штучный товар нельзя расходовать частично.');
  const rate=exactStockRate(item,purchaseFact);
  return {unit,quantity:quantity(q),stockQuantity:quantity(stockQuantity),unitCost:rate?money(rate):null,
    amount:rate?money(multiply(stockQuantity,rate)):null,purchaseFact};
}
// Ledger facts, not catalog availability. Only completed movements contribute.
// All arithmetic is integer thousandths of the ledger unit.
const toMilli = value => {
  const r=nonnegative(value);
  if(!r)throw new Error('Некорректное количество склада.');
  const n=quantity(r);
  return BigInt(Math.round(n*1000));
};
const fromMilli = n => {
  if(n>BigInt(Number.MAX_SAFE_INTEGER)||n<-BigInt(Number.MAX_SAFE_INTEGER))throw new RangeError('Недопустимый остаток.');
  return Number(n)/1000;
};
const locationKey = value => String(value||'primary');
const itemKey = value => { const id=String(value??'').trim();if(!id)throw new Error('Не указана складская позиция.');return id; };
export function stockBalances(movements=[]) {
  const map=new Map();
  for(const movement of movements) {
    if(movement.status!=='completed')continue;
    for(const line of movement.lines||[]) {
      const itemId=itemKey(line.itemId),locationId=locationKey(line.storageLocationId);
      if(!['IN','OUT'].includes(line.direction))throw new Error('Некорректное направление движения.');
      const key=JSON.stringify([itemId,locationId]);
      const old=map.get(key)||0n,n=toMilli(line.quantity);
      map.set(key,old+(line.direction==='IN'?n:-n));
    }
  }
  const totals=new Map(), locations=[];
  for(const [key,n] of map) {
    if(n<ZERO)throw new Error('Отрицательный учтённый остаток: '+key);
    const [itemId,locationId]=JSON.parse(key);
    totals.set(itemId,(totals.get(itemId)||0n)+n);
    if(n>ZERO)locations.push({itemId,locationId,balance:fromMilli(n)});
  }
  return {items:[...totals].filter(([,n])=>n>ZERO).map(([itemId,n])=>({itemId,balance:fromMilli(n)})),locations};
}
const insufficient='Недостаточно учтённого остатка. Сначала проведите инвентаризацию, затем повторите перемещение.';
function available(balances,itemId,locationId) {
  const row=balances.locations.find(x=>x.itemId===itemId&&x.locationId===locationId);
  return toMilli(row?.balance??0);
}
export function planStockTransfer({item,balances,from,to,value,unit}) {
  const itemId=itemKey(item.itemId),a=locationKey(from),b=locationKey(to);
  if(a===b)throw new Error('Выберите другой склад.');
  const converted=convertStockQuantity(item,value,unit,stockUnit(item),{wholeReceipt:true});
  const n=toMilli(converted);
  if(n<=ZERO)throw new Error('Укажите положительное количество.');
  if(n>available(balances,itemId,a))throw new Error(insufficient);
  return {kind:'TRANSFER',lines:[
    {itemId,storageLocationId:a,direction:'OUT',quantity:fromMilli(n)},
    {itemId,storageLocationId:b,direction:'IN',quantity:fromMilli(n)},
  ]};
}
// Blank means no observation. Explicit zero means the stock was counted empty.
// Gross is the total weight of counted containers, not a second quantity to add.
export function planStocktake({item,balances,location,actual,unit,grossWeight,containers}) {
  const itemId=itemKey(item.itemId),site=locationKey(location);
  const before=available(balances,itemId,site);
  let observed;
  if(known(grossWeight)) {
    const gross=nonnegative(grossWeight),count=nonnegative(containers),tare=known(item.tareWeight)?nonnegative(item.tareWeight):rational(ZERO);
    if(!gross||!count||!isWhole(count)||!tare)throw new Error('Укажите вес, число ёмкостей и массу тары.');
    const net=subtract(gross,multiply(count,tare));
    if(net.n<ZERO||(count.n===ZERO&&net.n>ZERO))throw new Error('Некорректный вес.');
    const capacity=pieceContents(item,'г');
    if(capacity&&net.n*count.d*capacity.d>count.n*capacity.n*net.d)throw new Error('Масса превышает вместимость указанного количества.');
    observed=convertStockQuantity(item,number(net),'г');
  } else {
    if(!known(actual))return null;
    observed=convertStockQuantity(item,actual,unit??stockUnit(item),stockUnit(item),{wholeReceipt:true});
  }
  const after=toMilli(observed),delta=after-before;
  return {kind:'STOCKTAKE',expectedQuantity:fromMilli(before),actualQuantity:fromMilli(after),
    lines:delta===ZERO?[]:[{itemId,storageLocationId:site,direction:delta>ZERO?'IN':'OUT',
      quantity:fromMilli(delta>ZERO?delta:-delta),expectedQuantity:fromMilli(before),actualQuantity:fromMilli(after)}]};
}
export function planStockOut({item,balances,location,value,unit,kind,history,date}) {
  if(!['CONSUMPTION','SALE','WRITE_OFF'].includes(kind))throw new Error('Некорректная операция расхода.');
  const itemId=itemKey(item.itemId),site=locationKey(location);
  const requested=normalizeStockUnit(unit)||stockUnit(item);
  if(kind==='CONSUMPTION'&&requested!==stockUnit(item))throw Error('Расход в работу ведётся в единице учёта.');
  const requestedCount=nonnegative(value);
  if(kind==='SALE'&&(!isCount(requested)||!requestedCount||!isWhole(requestedCount)))throw Error('Продажа только целыми штуками или упаковками.');
  const quote=quoteStockConsumption(item,history,{date,quantity:value,unit:requested});
  if(quote.stockQuantity==null||quote.stockQuantity<=0)throw new Error('Укажите положительное количество в известной единице.');
  const n=toMilli(quote.stockQuantity);
  if(n>available(balances,itemId,site))throw new Error('Недостаточно учтённого остатка.');
  return {kind,lines:[{itemId,storageLocationId:site,direction:'OUT',quantity:quote.stockQuantity,
    costKnown:quote.amount!=null,unitCost:quote.unitCost,amount:quote.amount}],quote};
}
