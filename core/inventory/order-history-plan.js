const key=value=>String(value??'').trim().normalize('NFC').replace(/\s+/g,' ').toLocaleLowerCase('ru-RU');
const by=(list,get)=>list.reduce((map,value)=>{
  const k=key(get(value));
  if(k)map.set(k,[...(map.get(k)||[]),value]);
  return map;
},new Map());

export function planHistoricalOrderRows(orders, {companies,items,wallets,existing}) {
  const suppliers=by(companies,x=>x.name);
  const codes=by(items,x=>x.code);
  const names=by(items,x=>x.name);
  const stockArticles=by(items,x=>x.sku);
  const walletNames=by(wallets,x=>x.name);
  const usedNumbers=new Map(existing.map(x=>[x.displayNumber,x]));
  const matches=new Map();
  for(const item of items){
    for(const offer of item.supplierOffers||[]){
      if(offer.isActive===false||!key(offer.supplierSku)||!key(offer.supplier))continue;
      const k=key(offer.supplier)+'\u0000'+key(offer.supplierSku);
      const values=matches.get(k)||[];
      values.push({item,offer}); matches.set(k,values);
    }
  }
  const plan=[], issues=[]; let existingCount=0;
  for(const order of orders){
    const fail=reason=>issues.push({group:order.group,reason});
    const company=suppliers.get(key(order.supplier));
    if(company?.length!==1){fail('Проверьте название поставщика в «Контрагентах».');continue;}
    const stored=order.number?usedNumbers.get(order.number):null;
    if(stored&&key(stored.supplier)===key(order.supplier)&&
      String(stored.supplierInvoiceNumber||'')===order.invoice){existingCount++;continue;}
    // An Excel row without a confirmed receipt and warehouse must not alter stock.
    if(order.received){fail('Поступление внесите отдельно в заказе. Уберите дату поступления из файла.');continue;}
    const wallet=order.paid?walletNames.get(key(order.wallet)):null;
    if(order.paid&&(!order.invoice||wallet?.length!==1)){
      fail('Для проведённой оплаты укажите номер счёта и один существующий кошелёк.');continue;
    }
    if(order.paid&&order.lines.some(line=>line.price===null||line.price<=0)){
      fail('Для записи оплаты нужны подтверждённые цены по счёту.');continue;
    }
    const lines=[];
    for(const line of order.lines){
      const sku=line.article?matches.get(key(order.supplier)+'\u0000'+key(line.article))||[]:[];
      const code=line.code?codes.get(key(line.code))||[]:[];
      const byTitle=!line.article&&line.name?names.get(key(line.name))||[]:[];
      const byStockArticle=line.article&&!sku.length?stockArticles.get(key(line.article))||[]:[];
      const candidates=line.code?code:sku.length?[...new Map(sku.map(v=>[v.item.itemId,v.item])).values()]:
        line.article?byStockArticle:byTitle;
      const item=candidates.length===1?candidates[0]:null;
      if(!item||sku.length&&!(sku.some(v=>v.item.itemId===item.itemId))){
        fail('Проверьте связь товара: '+(line.code||line.article||line.name)+'.');continue;
      }
      const offers=sku.filter(v=>v.item.itemId===item.itemId);
      if(offers.length>1){fail('Несколько предложений с артикулом '+line.article+'.');continue;}
      lines.push({itemId:item.itemId,sku:line.article,offerId:offers[0]?.offer.offerId,packages:line.packages,packPrice:line.price});
    }
    if(lines.length!==order.lines.length)continue;
    plan.push({supplierId:company[0].id,date:order.date,invoice:order.invoice,paid:order.paid,note:order.note,lines,
      walletId:wallet?.[0]?.id||'',walletName:wallet?.[0]?.name||''});
  }
  return {plan,issues,existingCount};
}
