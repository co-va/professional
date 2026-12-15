import { planCriteriaRecovery } from './criteria-recovery-plan.mjs';
import { planSupplierCatalogImport, projectSupplierCatalogPrices } from './supplier-catalog-import-plan.mjs';
import { planWarehouseImport } from './warehouse-import-plan.mjs';
import { planInventoryCriteria } from './inventory-criteria-plan.mjs';
import { planConsumptionGroup, projectConsumptionGroups } from './consumption-group-plan.mjs';
import { planSupplierCatalogDate, projectSupplierCatalogLinks } from './supplier-catalog-date-plan.mjs';
import { planSupplierCatalogEdit } from './supplier-catalog-edit-plan.mjs';
import { planOrderDisposition, planHistoricalReceiptReplacement } from './order-disposition.mjs';
import { planExistingOrderRecovery } from './existing-order-recovery.mjs';
import { planPurchaseOrderChange } from './purchase-order-change-plan.mjs';
import { planStockSupplierOffer } from './stock-supplier-offer-plan.mjs';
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

const planners = Object.freeze({
  'lines': planPurchaseOrderItems,
  'supplier': planOrderSupplier,
  'receipt': planPurchaseOrderReceipt,
  'return': planSupplierReturn,
  'pay': planPurchaseOrderPayment,
  'claim-settlement': planSupplierClaimSettlement,
  'transfer': planStockTransfer,
  'counterparty-card': planCounterpartyCard,
  'counterparty-price-list': planCounterpartyActivePriceList,
  'counterparty-discounts': planCounterpartyDiscounts,
  'catalog-period': planCatalogPeriod,
  'catalog-revision': planCatalogRevision,
  'catalog-relinks': planCatalogRelinks,
  'stock-card': planStockCard,
  'warehouse-timeline': planWarehouseTimeline,
  'warehouse-rate': lookupWarehouseRate,
  'stock-targets': planStockTargets,
  'resource-use': planResourceUse,
  'storage-location': planStorageLocation,
  'lot-append': planAppendLots,
  'lot-rebuild': planRebuildLots,
  'movement-inbound-cost': planInboundMovementCosts,
  'movement-correction': planMovementCorrection,
  'catalog-link': planCatalogLink,
  'catalog-detach': planDetachCatalogLink,
  'record-sale-stock': planRecordSaleStock,
  'archive-stock-items': planArchiveStockItems,
  'classification-group': planClassificationGroup,
  'stock-ranks': planStockRanks,
  'stock-supplier-offer': planStockSupplierOffer,
  'purchase-order-change': planPurchaseOrderChange,
  'purchase-order-deferral': planOrderDisposition,
  'purchase-order-recover-replacement': planHistoricalReceiptReplacement,
  'supplier-catalog-edit': planSupplierCatalogEdit,
  'supplier-catalog-date': planSupplierCatalogDate,
  'supplier-catalog-links-read': projectSupplierCatalogLinks,
  'consumption-group-edit': planConsumptionGroup,
  'consumption-group-read': projectConsumptionGroups,
  'inventory-criteria': planInventoryCriteria,
  'warehouse-import': planWarehouseImport,
  'supplier-catalog-import': planSupplierCatalogImport,
  'supplier-catalog-prices-read': projectSupplierCatalogPrices,
  'criteria-recovery': planCriteriaRecovery,
  'physical-movement': planPhysicalMovement,
});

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
      if(!/^[a-f0-9]{64}$/.test(revision??'')||!facts||typeof intent!=='string'||!Object.hasOwn(planners,intent))throw Error('Некорректный запрос заказа.');
      const recoverPreviewOrder=intent==='purchase-order-deferral'&&facts.stage==='adjust-follow-up'&&facts.mode==='restore'&&
        req.headers['x-professional-order-plan-vhost']==='professional-volokovykh.msk1.amvera.tech';
      return send(200,{revision,plan:recoverPreviewOrder?planExistingOrderRecovery(facts):planners[intent](facts)});
    }catch(error){return send(400,{message:error instanceof Error?error.message:'Некорректный запрос заказа.'});}
  };
}
