import { netStocktakeGrams } from './completeness.js';
import { stockTableReceiptUnit, stockTableUnitFactor } from './stock-table-values.js';

// UI labels and actual measurements have the same unit owner.
// Never derive a configured expense unit from the product name.
function unit(value){
  const key=String(value??'').trim().toLocaleLowerCase('ru-RU').replace(/\.$/,'');
  return ({'штук':'шт','штуки':'шт','штука':'шт','упаковка':'уп','упаковок':'уп','упаковки':'уп','гр':'г','грамм':'г','граммы':'г','граммов':'г','миллилитр':'мл','метр':'м','метры':'м'})[key]||key;
}
export function stocktakeUnits(item){
  const stored=unit(item.unit)||'шт';
  const count=unit(item.receiptUnit)||unit(stockTableReceiptUnit(item))||'шт';
  // Only legacy non-piece stock needs a fallback to its actual ledger unit.
  const amount=unit(item.consumeUnit)||(!['шт','уп'].includes(stored)&&stored!==count?stored:'');
  return {count,amount,stored};
}
function number(raw,label,integer=false){
  if(raw==null||String(raw).trim()==='')return null;
  const n=Number(String(raw).replace(',','.'));
  if(!Number.isFinite(n)||n<0||(integer&&!Number.isSafeInteger(n)))throw new Error('Проверьте количество: '+label+'.');
  return n;
}
function factor(item,from,to){
  if(from===to)return 1;
  return stockTableUnitFactor(item,from);
}
export function stocktakeMeasure(item,draft,{nominalCount=false}={}){
  const units=stocktakeUnits(item),count=number(draft.count,units.count,true),amount=number(draft.amount,units.amount,['шт','уп'].includes(units.amount));
  // Blank is not zero. A single explicit zero with the other field blank
  // is a complete observation of an empty position, even without conversion.
  if(count===null&&amount===null)return null;
  if(amount!==null&&!units.amount)throw new Error('Единица расхода не указана.');
  if((count===0&&(amount===null||amount===0))||(amount===0&&count===null)){
    return {actual:0,...(units.amount==='г'||item.containerCount!=null?{containers:0}:{}),note:'Фактический остаток: 0'};
  }
  if(units.amount==='г'&&count===0&&amount>0)throw new Error('Ноль единиц тары и ненулевой вес несовместимы.');
  const notes=[count===null?'':count+' '+units.count,amount===null?'':amount+' '+units.amount].filter(Boolean);
  let actual,containers;
  if(units.amount==='г'){
    if(nominalCount&&count!==null&&amount===null){
      const f=factor(item,units.count,units.stored);
      if(units.count!=='шт'||!(f>0))throw new Error('Укажите номинальное содержимое одной штуки.');
      return {actual:Math.round(count*f*1000)/1000,containers:count,note:count+' шт'};
    }
    if(count===null||amount===null)throw new Error('Укажите количество и общий вес.');
    if(units.count!=='шт')throw new Error('Для взвешивания необходимо указать количество единиц тары.');
    const net=netStocktakeGrams({gross:amount,containers:count,tareWeight:item.tareWeight});
    const f=factor(item,'г',units.stored);
    if(f===null)throw new Error('Не указан перевод граммов в складскую единицу.');
    actual=net*f;
    const capacity=units.stored==='г'?Number(item.packageQuantity):Number(item.nominalQuantity);
    if(capacity>0&&net>count*capacity+0.001)throw new Error('Масса превышает вместимость указанного количества.');
    // Preserve the established physical container observation for weighed stock.
    containers=count;
    notes.push('Нетто: '+net+' г');
  }else if(amount!==null){
    if(count!==null&&units.count===units.amount&&count!==amount)throw new Error('Количество в одинаковых единицах должно совпадать.');
    const f=factor(item,units.amount,units.stored);
    if(f===null)throw new Error('Не указан перевод единицы расхода в складскую единицу.');
    // The expense quantity is a total, not a remainder to add to full packs.
    actual=amount*f;
  }else{
    const f=factor(item,units.count,units.stored);
    if(f===null&&count!==0)throw new Error('Не указан перевод единицы поступления в складскую единицу. Введите фактическое количество расхода.');
    actual=count*(f??1);
  }
  return {actual:Math.round(actual*1000)/1000,...(containers===undefined?{}:{containers}),note:notes.join('; ')};
}


// Transfer is a measurement of a moved subset, never an adjustment.
// Only this caller may interpret a count-only weight product as sealed units.
export function stockTransferMeasure(item,draft){
  const measured=stocktakeMeasure(item,draft,{nominalCount:true});
  if(!measured||!(measured.actual>0))throw new Error('Укажите положительное количество.');
  const units=stocktakeUnits(item);
  const line={itemId:item.itemId,quantity:measured.actual,unit:item.unit};
  if(units.amount==='г'){
    const count=number(draft.count,'шт',true),gross=number(draft.amount,'г');
    // Old Core must reject, not silently transfer grams without the physical count.
    delete line.quantity;
    line.expectedStockQuantity=measured.actual;
    line.measurement={count,...(gross===null?{}:{grossWeight:gross})};
  }
  return {...measured,line};
}

// The recount total is the sum of explicitly entered receipt counts, not
// selected row counts or amounts expressed in unrelated expense units.
export function stocktakeCountTotals(ids,selected,drafts){
  const totals=new Map();
  for(const id of new Set(ids.map(String))){
    if(!selected.has(id))continue;
    const draft=drafts.get(id);
    if(!draft||String(draft.count??'').trim()==='')continue;
    const value=Number(draft.count);
    if(!Number.isSafeInteger(value)||value<0)continue;
    const key=stocktakeUnits(draft.item).count;
    totals.set(key,(totals.get(key)||0)+value);
  }
  return [...totals].sort(([a],[b])=>a==='шт'?-1:b==='шт'?1:a.localeCompare(b,'ru'));
}
export function stocktakeBalanceLabel(item,balance){
  const fmt=(n,key)=>Number(n).toLocaleString('ru-RU',{maximumFractionDigits:3})+' '+unit(key);
  const fields=[];
  if(balance.count!=null&&Number.isFinite(Number(balance.count))){
    fields.push((balance.estimated?'≈':'')+fmt(balance.count,balance.countUnit));
  }
  if(balance.quantity!=null&&Number.isFinite(Number(balance.quantity))){
    const value=fmt(balance.quantity,balance.unit||item.unit);
    if(!fields.length||unit(balance.countUnit)!==unit(balance.unit||item.unit)||Number(balance.count)!==Number(balance.quantity))fields.push(value);
  }
  return fields.join(' · ');
}
