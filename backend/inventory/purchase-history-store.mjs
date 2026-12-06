import {normalizePurchaseFact,purchaseHistory,purchasePriceAt,appendPurchaseFact} from './purchase-history.mjs';

// The caller provides the Professional PostgreSQL connection. All writes must
// receive the same transaction client as the confirmed source mutation.
// No implicit card-price seeding, current-price field, or independent writer.
const columns='item_id AS "itemId", event_type AS kind, source_id AS "sourceId", effective_from::text AS "effectiveFrom", recorded_at AS "recordedAt", purchase_price AS "purchasePrice", receipt_unit AS "receiptUnit", supplier_id AS "supplierId", supplier_name AS supplier';
const tenant=value=>{if(typeof value!=='string'||!value.trim())throw Error('Рабочее пространство не подтверждено.');return value;};
const item=value=>{if(typeof value!=='string'||!value.trim())throw Error('Товар не подтверждён.');return value;};
const row=r=>normalizePurchaseFact({...r,recordedAt:r.recordedAt instanceof Date?r.recordedAt.toISOString():r.recordedAt});
export function createPurchaseHistoryStore(db){
  if(typeof db?.query!=='function')throw Error('Хранилище истории закупок не подключено.');
  async function history(tenantId,itemId,client=db){
    const result=await client.query('SELECT '+columns+' FROM professional_warehouse.purchase_price_history WHERE tenant_id=$1 AND item_id=$2 ORDER BY effective_from, recorded_at, event_type, source_id',[tenant(tenantId),item(itemId)]);
    return purchaseHistory(result.rows.map(row),itemId);
  }
  async function at(tenantId,itemId,date,client=db){return purchasePriceAt(await history(tenantId,itemId,client),itemId,date);}
  async function append(tx,tenantId,input){
    if(typeof tx?.query!=='function'||tx===db)throw Error('Запись цены требует транзакцию исходной операции.');
    const f=normalizePurchaseFact({...input,recordedAt:input.recordedAt??new Date().toISOString()});
    const scope=tenant(tenantId);
    const inserted=await tx.query('INSERT INTO professional_warehouse.purchase_price_history (tenant_id,item_id,event_type,source_id,effective_from,recorded_at,purchase_price,receipt_unit,supplier_id,supplier_name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (tenant_id,item_id,event_type,source_id) DO NOTHING RETURNING '+columns,
      [scope,f.itemId,f.kind,f.sourceId,f.effectiveFrom,f.recordedAt,f.purchasePrice,f.receiptUnit,f.supplierId,f.supplier]);
    if(inserted.rows.length===1)return row(inserted.rows[0]);
    const old=await tx.query('SELECT '+columns+' FROM professional_warehouse.purchase_price_history WHERE tenant_id=$1 AND item_id=$2 AND event_type=$3 AND source_id=$4',[scope,f.itemId,f.kind,f.sourceId]);
    if(old.rows.length!==1)throw Error('Конфликт сохранения источника цены.');
    const existing=row(old.rows[0]);
    appendPurchaseFact([existing],f); // same source is idempotent; inconsistent replay fails
    return existing;
  }
  return {history,at,append};
}
