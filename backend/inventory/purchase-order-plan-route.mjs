import { planStockRanks } from './stock-ranks-plan.mjs';
import { planClassificationGroup } from './classification-group-plan.mjs';
import { planArchiveStockItems } from './archive-stock-items-plan.mjs';
import { planRecordSaleStock } from './record-sale-stock-plan.mjs';
import { planCatalogLink, planDetachCatalogLink } from './catalog-link-plan.mjs';
import { planMovementCorrection } from './movement-correction-plan.mjs';
import { planInboundMovementCosts } from './movement-cost-plan.mjs';
import { planAppendLots, planRebuildLots } from './lot-plan.mjs';
import { planPhysicalMovement, planStockTargets, planResourceUse, planStorageLocation } from './physical-movement-plan.mjs';
import { planWarehouseTimeline, lookupWarehouseRate } from './warehouse-timeline-plan.mjs';
import { planStockCard } from './stock-card-plan.mjs';
import { planCatalogPeriod, planCatalogRevision, planCatalogRelinks } from './catalog-revision-plan.mjs';
import { planCounterpartyCard, planCounterpartyActivePriceList, planCounterpartyDiscounts } from './counterparty-plan.mjs';
import { planStockTransfer } from './stock-transfer-plan.mjs';
import {planPurchaseOrderItems,planOrderSupplier,planPurchaseOrderReceipt,planSupplierReturn,planPurchaseOrderPayment,planSupplierClaimSettlement} from './purchase-order-plan.mjs';

// Pure calculation, called by Core over the existing Professional HTTPS
// service. No storage access or payments are accepted on this route.
export function createPurchaseOrderPlanHandler(){
  return async(req,res)=>{
    if(req.url!=='/inventory/purchase-order-plan')return false;
    const send=(status,value)=>{
      res.setHeader('Cache-Control','private, no-store');
      res.writeHead(status,{'content-type':'application/json; charset=utf-8'}).end(JSON.stringify(value));
      return true;
    };
    if(req.method!=='POST'){res.setHeader('Allow','POST');return send(405,{message:'Метод не поддерживается.'});}
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??''))return send(400,{message:'Некорректный запрос заказа.'});
    try{
      const data=[];let size=0;
      for await(const part of req){
        if((size+=part.length)>22_000_000)throw Error('Складской документ слишком большой.');
        data.push(part);
      }
      const {intent,revision,facts}=JSON.parse(Buffer.concat(data).toString('utf8'));
      if(!/^[a-f0-9]{64}$/.test(revision??'')||!facts||!['lines','supplier','receipt','return','pay','claim-settlement','transfer','counterparty-card','counterparty-price-list','counterparty-discounts','catalog-period','catalog-revision','catalog-relinks','stock-card','warehouse-timeline','warehouse-rate','physical-movement','stock-targets','resource-use','storage-location','lot-append','lot-rebuild','movement-inbound-cost','movement-correction','catalog-link','catalog-detach','record-sale-stock','archive-stock-items','classification-group','stock-ranks'].includes(intent))throw Error('Некорректный запрос заказа.');
      return send(200,{revision,plan:intent==='lines'?planPurchaseOrderItems(facts):intent==='supplier'?planOrderSupplier(facts):intent==='receipt'?planPurchaseOrderReceipt(facts):intent==='return'?planSupplierReturn(facts):intent==='pay'?planPurchaseOrderPayment(facts):intent==='claim-settlement'?planSupplierClaimSettlement(facts):intent==='transfer'?planStockTransfer(facts):intent==='counterparty-card'?planCounterpartyCard(facts):intent==='counterparty-price-list'?planCounterpartyActivePriceList(facts):intent==='counterparty-discounts'?planCounterpartyDiscounts(facts):intent==='catalog-period'?planCatalogPeriod(facts):intent==='catalog-revision'?planCatalogRevision(facts):intent==='catalog-relinks'?planCatalogRelinks(facts):intent==='stock-card'?planStockCard(facts):intent==='warehouse-timeline'?planWarehouseTimeline(facts):intent==='warehouse-rate'?lookupWarehouseRate(facts):intent==='stock-targets'?planStockTargets(facts):intent==='resource-use'?planResourceUse(facts):intent==='storage-location'?planStorageLocation(facts):intent==='lot-append'?planAppendLots(facts):intent==='lot-rebuild'?planRebuildLots(facts):intent==='movement-inbound-cost'?planInboundMovementCosts(facts):intent==='movement-correction'?planMovementCorrection(facts):intent==='catalog-link'?planCatalogLink(facts):intent==='catalog-detach'?planDetachCatalogLink(facts):intent==='record-sale-stock'?planRecordSaleStock(facts):intent==='archive-stock-items'?planArchiveStockItems(facts):intent==='classification-group'?planClassificationGroup(facts):intent==='stock-ranks'?planStockRanks(facts):planPhysicalMovement(facts)});
    }catch(error){return send(400,{message:error instanceof Error?error.message:'Некорректный запрос заказа.'});}
  };
}
