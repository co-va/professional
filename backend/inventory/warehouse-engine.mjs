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

const ALIASES = new Map([
  ['г',['г','г.','гр','гр.','грамм','граммы','граммов','gr','g']],
  ['мл',['мл','миллилитр','миллилитры','миллилитров']],
  ['шт.',['шт','шт.','штука','штуки','штук']],
  ['уп.',['уп','уп.','упаковка','упаковки','упаковок','пачка','пачки']],
  ['кг',['кг','килограмм','килограммы']],
  ['л',['л','литр','литры']],
  ['м',['м','метр','метры']],
  ['см',['см','сантиметр','сантиметры']],
  ['м²',['м²','кв.м','кв. м']],
  ['пара',['пара','пары','пар']],
  ['компл.',['компл.','комплект','комплекты']],
].flatMap(([unit,aliases])=>aliases.map(alias=>[alias,unit])));
export function normalizeStockUnit(value) {
  return ALIASES.get(String(value??'').trim().toLocaleLowerCase('ru-RU'))??null;
}
const isCount = u => u==='шт.'||u==='уп.'||u==='пара'||u==='компл.';
const known = value => value!=null&&value!=='';
const stockUnit = item => normalizeStockUnit(item?.unit);
const receiptUnit = item => normalizeStockUnit(item?.receiptUnit)??(stockUnit(item)==='уп.'?'уп.':'шт.');
const nominalUnit = item => normalizeStockUnit(item?.nominalUnit);
const INTRINSIC = {
  'кг>г':1000,'г>кг':0.001,'л>мл':1000,'мл>л':0.001,'м>см':100,'см>м':0.01,
};
// One authoritative amount per receipt, selected by measurement mode.
// gross/tare are physical inputs only when tare is present; nominal is the
// amount without tare. The legacy fields are storage adapters, not independent
// quantities to reconcile or additional required inputs.
function receiptMeasurement(item) {
  const receipt=receiptUnit(item);
  if(receipt==='уп.'){
    const count=positive(item.packageQuantity);
    return {mode:'pack',unit:'шт.',amount:count&&isWhole(count)?count:null,gross:null,tare:null};
  }
  const unit=normalizeStockUnit(item.consumeUnit)||nominalUnit(item)||
    (known(item.grossWeight)?'г':stockUnit(item))||'шт.';
  if(unit==='г'){
    const tare=known(item.tareWeight)?nonnegative(item.tareWeight):rational(ZERO);
    const gross=positive(item.grossWeight);
    if(!tare)return {mode:'mass',unit,amount:null,gross:null,tare:null};
    if(tare.n>ZERO){
      const net=gross?subtract(gross,tare):null;
      return {mode:'mass',unit,amount:net&&net.n>ZERO?net:null,gross,tare};
    }
    const amount=gross||(nominalUnit(item)==='г'?positive(item.nominalQuantity):null);
    return {mode:'nominal',unit,amount,gross:null,tare:null};
  }
  // No mass, tare or inferred density for ml or other non-mass units.
  const amount=unit==='шт.'?ONE:nominalUnit(item)===unit?positive(item.nominalQuantity):null;
  return {mode:'nominal',unit,amount,gross:null,tare:null};
}
export function stockReceiptContents(item) {
  const m=receiptMeasurement(item);
  return {mode:m.mode,unit:m.unit,quantity:m.amount?quantity(m.amount):null,
    grossWeight:m.gross?quantity(m.gross):null,tareWeight:m.tare?quantity(m.tare):null,
    netWeight:m.mode==='mass'&&m.amount?quantity(m.amount):null};
}
function pieceContents(item, measured) {
  const m=receiptMeasurement(item);
  return m.mode!=='pack'&&m.unit===measured?m.amount:null;
}
function explicitFactor(item, from) {
  const values=(Array.isArray(item.conversionRules)?item.conversionRules:[])
    .filter(rule=>normalizeStockUnit(rule?.unit)===from);
  if(!values.length)return null;
  const factors=values.map(rule=>positive(rule.stockPerUnit));
  if(factors.some(x=>!x)||factors.some(x=>!equal(x,factors[0])))
    throw new Error('Противоречивое правило пересчёта складской единицы.');
  return factors[0];
}
// Factor means the quantity of the ledger unit contained in ONE entered unit.
// ONLY the stock card can define it. Supplier offers cannot override it.
function factor(item, fromValue) {
  const stored=stockUnit(item),from=normalizeStockUnit(fromValue);
  if(!stored||!from)throw new Error('Не указана единица учёта или измерения.');
  if(from===stored)return ONE;
  const intrinsic=INTRINSIC[from+'>'+stored];
  if(intrinsic)return decimal(intrinsic);
  const receipt=receiptUnit(item), measured=stored==='шт.'?from:stored;
  if(receipt==='шт.'&&['г','мл'].includes(measured)&&(stored==='шт.'||from==='шт.')){
    const contents=pieceContents(item,measured);
    // A configured but invalid gross/tare is not permission to use a stale factor.
    if(!contents)return null;
    return stored==='шт.'?divide(ONE,contents):contents;
  }
  if(receipt==='уп.'&&from==='уп.') {
    const pack=positive(item.packageQuantity);
    if(pack) {
      if(isCount(stored)&&!isWhole(pack))return null;
      return pack;
    }
  }
  if(receipt==='шт.'&&['г','мл'].includes(stored)&&['г','мл'].includes(from))return null;
  const saved=explicitFactor(item,from);
  if(saved)return saved;
  return null;
}
export function stockUnitFactor(item,from) {
  const r=factor(item,from);
  return r?number(r):null;
}
export function convertStockQuantity(item,value,from,to=stockUnit(item),{wholeReceipt=false}={}) {
  const amount=nonnegative(value);
  if(!amount)throw new Error('Укажите неотрицательное количество.');
  const source=normalizeStockUnit(from),target=normalizeStockUnit(to);
  if(!source||!target)throw new Error('Неизвестная единица.');
  if(wholeReceipt&&isCount(source)&&!isWhole(amount))throw new Error('Количество штук и упаковок должно быть целым.');
  const a=factor(item,source),b=factor(item,target);
  if(!a||!b)throw new Error('Не задано правило пересчёта складской единицы.');
  return quantity(divide(multiply(amount,a),b));
}
export function stockUnitFacts(item) {
  const stored=stockUnit(item),receipt=receiptUnit(item),expense=normalizeStockUnit(item.consumeUnit)||stored;
  const rf=factor(item,receipt),ef=factor(item,expense),contents=stockReceiptContents(item);
  return {stockUnit:stored,receiptUnit:receipt,expenseUnit:expense,saleUnit:normalizeStockUnit(item.saleUnit)||stored,
    contents,grossWeight:contents.grossWeight,tareWeight:contents.tareWeight,
    netWeight:contents.netWeight,stockPerReceipt:rf?number(rf):null,stockPerExpense:ef?number(ef):null,
    contentsPerReceipt:rf&&ef?number(divide(rf,ef)):null};
}
export function purchasePrice(item, offers=[]) {
  const primary=offers.find(o=>o&&o.isActive!==false&&o.offerId&&o.offerId===item.primaryOfferId);
  let price=null;
  if(primary) {
    const list=nonnegative(primary.listPrice), actual=nonnegative(primary.actualPrice);
    const discount=nonnegative(primary.discountPercent)??rational(ZERO);
    const capped=discount.n>100n*discount.d?rational(100n):discount;
    const discounted=list?multiply(list,divide(subtract(rational(100n),capped),rational(100n))):null;
    price=primary.agreementPriced&&list?discounted:actual??discounted;
  }
  if(price)return {value:money(price),source:'primary-offer',offerId:primary.offerId};
  const reference=nonnegative(item.referencePrice);
  return {value:reference?money(reference):null,source:reference?'reference':'unset',offerId:null};
}
export function calculateStockPrice(item,receiptPrice) {
  const price=nonnegative(receiptPrice), rf=factor(item,receiptUnit(item));
  const expense=normalizeStockUnit(item.consumeUnit)||stockUnit(item), ef=factor(item,expense);
  const stockRate=price&&rf?money(divide(price,rf)):null;
  const expenseRate=stockRate!=null&&ef?money(multiply(decimal(stockRate),ef)):null;
  return {receiptPrice:price?money(price):null,stockUnit:stockUnit(item),expenseUnit:expense,
    stockUnitCost:stockRate,expenseUnitCost:expenseRate,status:price===null?'missing-price':!rf||!ef?'missing-conversion':'known'};
}
function validDate(value) {
  const day=String(value??'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw new Error('Укажите дату действия цены.');
  const t=new Date(day+'T00:00:00Z');
  if(!Number.isFinite(t.valueOf())||t.toISOString().slice(0,10)!==day)throw new Error('Некорректная дата действия цены.');
  return day;
}
export function normalizePriceHistory(rows=[]) {
  const byDay=new Map();
  for(const row of rows) {
    const effectiveFrom=validDate(String(row.effectiveFrom??'').slice(0,10));
    // Uncalculated is unknown, never zero.
    const value=nonnegative(row.unitCost);
    if(row.unitCost!=null&&!value)throw new Error('Некорректная сохранённая себестоимость.');
    if(byDay.has(effectiveFrom))throw new Error('Повтор даты себестоимости.');
    byDay.set(effectiveFrom,{effectiveFrom,unitCost:value?money(value):null,catalogId:row.catalogId??null});
  }
  const sorted=[...byDay.values()].sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom));
  return sorted.map((p,i)=>({...p,effectiveTo:sorted[i+1]?.effectiveFrom??null}));
}
export function priceAt(rows,day) {
  day=validDate(day);
  const periods=normalizePriceHistory(rows);
  return [...periods].reverse().find(p=>p.effectiveFrom<=day)??periods[0]??null;
}
// Explicit new effective date, no retroactive revaluation of stored periods.
// Date correction is allowed only as an explicit action; existing facts are immutable
// unless an exact date correction is requested by the caller.
export function planPriceChange(item,history,{effectiveFrom,receiptPrice,catalogId=null,correct=false,today}) {
  const day=validDate(effectiveFrom), currentDay=validDate(today);
  const old=normalizePriceHistory(history);
  const value=calculateStockPrice(item,receiptPrice).stockUnitCost;
  const existing=old.find(p=>p.effectiveFrom===day);
  if(existing&&existing.unitCost!==value&&!correct)throw new Error('На эту дату уже есть ставка. Требуется явная корректировка.');
  if(existing&&existing.unitCost===value)return {periods:old,currentUnitCost:priceAt(old,currentDay)?.unitCost??null,changed:false};
  const prior=[...old].reverse().find(p=>p.effectiveFrom<day);
  let changed=old.filter(p=>p.effectiveFrom!==day);
  if(!prior||prior.unitCost!==value)changed.push({effectiveFrom:day,unitCost:value,catalogId});
  // Compress only a consecutive equal rate; preserve all differing historical values.
  const sorted=normalizePriceHistory(changed),compressed=[];
  for(const p of sorted)if(!compressed.length||compressed.at(-1).unitCost!==p.unitCost)compressed.push(p);
  const periods=normalizePriceHistory(compressed);
  return {periods,currentUnitCost:priceAt(periods,currentDay)?.unitCost??null,
    changed:JSON.stringify(periods)!==JSON.stringify(old)};
}
export function quoteStockConsumption(item,history,{date,quantity:value,unit:requested}) {
  const period=priceAt(history,date), q=nonnegative(value),unit=normalizeStockUnit(requested)||stockUnit(item);
  if(!q||!unit)throw new Error('Некорректное количество расхода.');
  const f=factor(item,unit);
  if(!f)return {unit,quantity:quantity(q),stockQuantity:null,unitCost:null,amount:null,pricePeriod:period};
  const unitCost=period?.unitCost!=null?money(multiply(decimal(period.unitCost),f)):null;
  return {unit,quantity:quantity(q),stockQuantity:quantity(multiply(q,f)),unitCost,
    amount:unitCost==null?null:money(multiply(q,decimal(unitCost))),pricePeriod:period};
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
    const gross=nonnegative(grossWeight),count=nonnegative(containers),tare=nonnegative(item.tareWeight);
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
  const quote=quoteStockConsumption(item,history,{date,quantity:value,unit});
  if(quote.stockQuantity==null||quote.stockQuantity<=0)throw new Error('Укажите положительное количество в известной единице.');
  const n=toMilli(quote.stockQuantity);
  if(n>available(balances,itemId,site))throw new Error('Недостаточно учтённого остатка.');
  return {kind,lines:[{itemId,storageLocationId:site,direction:'OUT',quantity:quote.stockQuantity,
    costKnown:quote.amount!=null,unitCost:quote.pricePeriod?.unitCost??null,amount:quote.amount}],quote};
}
