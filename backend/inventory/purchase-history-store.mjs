import {normalizePurchaseFact,purchaseHistory,purchasePriceAt,appendPurchaseFact} from './purchase-history.mjs';

// The caller provides the Professional PostgreSQL connection. All writes must
// receive the same transaction client as the confirmed source mutation.
// No implicit card-price seeding, current-price field, or independent writer.
const columns='h.item_id AS "itemId", h.source_kind AS kind, h.source_id AS "sourceId", h.effective_from::text AS "effectiveFrom", h.recorded_at AS "recordedAt", h.purchase_price AS "purchasePrice", h.receipt_unit AS "receiptUnit", h.supplier_id AS "supplierId", c.name AS supplier';
const relation=' FROM warehouse_purchase_history h LEFT JOIN warehouse_counterparty c ON c.tenant_id=h.tenant_id AND c.counterparty_id=h.supplier_id';
const tenant=value=>{if(typeof value!=='string'||!value.trim())throw Error('Рабочее пространство не подтверждено.');return value;};
const item=value=>{if(typeof value!=='string'||!value.trim())throw Error('Товар не подтверждён.');return value;};
const row=r=>normalizePurchaseFact({...r,recordedAt:r.recordedAt instanceof Date?r.recordedAt.toISOString():r.recordedAt});
export function createPurchaseHistoryStore(db){
  if(typeof db?.query!=='function')throw Error('Хранилище истории закупок не подключено.');
  async function history(tenantId,itemId,client=db){
    const result=await client.query('SELECT '+columns+relation+' WHERE h.tenant_id=$1 AND h.item_id=$2 ORDER BY h.effective_from, h.recorded_at, h.source_kind, h.source_id',[tenant(tenantId),item(itemId)]);
    return purchaseHistory(result.rows.map(row),itemId);
  }
  async function historyAll(tenantId,client=db){
    const result=await client.query('SELECT '+columns+relation+' WHERE h.tenant_id=$1 ORDER BY h.item_id,h.effective_from,h.recorded_at,h.source_kind,h.source_id',[tenant(tenantId)]);
    const grouped=new Map();
    for(const fact of result.rows.map(row)){
      if(!grouped.has(fact.itemId))grouped.set(fact.itemId,[]);
      grouped.get(fact.itemId).push(fact);
    }
    return grouped;
  }
  async function itemExists(tenantId,itemId,client=db){
    const result=await client.query('SELECT 1 FROM warehouse_item WHERE tenant_id=$1 AND item_id=$2',[tenant(tenantId),item(itemId)]);
    return result.rows.length===1;
  }
  async function at(tenantId,itemId,date,client=db){return purchasePriceAt(await history(tenantId,itemId,client),itemId,date);}
  async function append(tx,tenantId,input){
    if(typeof tx?.query!=='function'||tx===db)throw Error('Запись цены требует транзакцию исходной операции.');
    const f=normalizePurchaseFact({...input,recordedAt:input.recordedAt??new Date().toISOString(),supplier:null});
    const scope=tenant(tenantId);
    await tx.query('INSERT INTO warehouse_purchase_history (tenant_id,item_id,source_kind,source_id,effective_from,recorded_at,purchase_price,receipt_unit,supplier_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (tenant_id,item_id,source_kind,source_id) DO NOTHING RETURNING source_id',
      [scope,f.itemId,f.kind,f.sourceId,f.effectiveFrom,f.recordedAt,f.purchasePrice,f.receiptUnit,f.supplierId]);
    const old=await tx.query('SELECT '+columns+relation+' WHERE h.tenant_id=$1 AND h.item_id=$2 AND h.source_kind=$3 AND h.source_id=$4',[scope,f.itemId,f.kind,f.sourceId]);
    if(old.rows.length!==1)throw Error('Конфликт сохранения источника цены.');
    const existing=row(old.rows[0]);
    appendPurchaseFact([existing],f); // same source is idempotent; inconsistent replay fails
    return existing;
  }
  // The domain source operation and its price event commit together. The
  // callback returns the confirmed original fact, never a card projection.
  async function commitSource(tenantId,mutateSource){
    const scope=tenant(tenantId);
    if(typeof db.connect!=='function'||typeof mutateSource!=='function')throw Error('Транзакция исходной операции не подключена.');
    const tx=await db.connect();
    try{
      await tx.query('BEGIN');
      const fact=await mutateSource(tx);
      const saved=fact==null?null:await append(tx,scope,fact);
      await tx.query('COMMIT');
      return saved;
    }catch(error){await tx.query('ROLLBACK').catch(()=>{});throw error;}
    finally{tx.release();}
  }
  return {history,historyAll,at,append,commitSource,itemExists};
}
