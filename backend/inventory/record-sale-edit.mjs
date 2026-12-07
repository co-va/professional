import { recordSettlementItems, repriceSettlement } from '../../core/finance/rules.js';
import { planRecordSales } from './record-sale.mjs';

export function planUnpaidRecordSale(facts,products,now=new Date()){
  // A paid, cancelled or loyalty-priced record has a different repricing
  // protocol. Don't silently change its existing settlement from this path.
  const rec=facts.record;
  if(facts.payments.length||rec.loyaltyProgram||rec.historicalAction||
    facts.events.some(e=>['cancelled','completed'].includes(e?.type))||
    Number(facts.saleSettlement?.pricePercent??0)!==0||
    (facts.saleSettlement?.items??[]).some(i=>Number(i.pricePercent??0)!==0))
    throw Error('Для этой записи используется прежний порядок изменения продажи.');
  for(const row of products){
    if(!row||typeof row.id!=='string'||!row.id.trim()||typeof row.name!=='string'||!row.name.trim()||
      !Number.isFinite(row.quantity)||row.quantity<=0||typeof row.cost!=='number'||!Number.isFinite(row.cost)||row.cost<0)
      throw Error('Некорректная позиция продажи.');
  }
  const settlement=repriceSettlement(recordSettlementItems({...rec,products}),facts.saleSettlement);
  return {recordId:rec.id,stockVersion:facts.stockVersion,recipe:null,movements:[],
    saleEdit:{products,settlement},...planRecordSales(facts,products,now)};
}
