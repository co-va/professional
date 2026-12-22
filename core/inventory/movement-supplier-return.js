// E «Движения» owns all physical supplier-return actions. A purchase order
// only opens this canonical Q; it does not carry its own mutation editor.
import { actionBlock, button, field, modal, mountModal, openNotice, select } from '../../ui/ui.js';
import { inventoryDesktop, inventoryTable } from './desktop.js';
import { moveDesktopQTool } from '../../ui/v2/z-layout.js';
import { escapeHtml } from '../../ui/utils/escape-html.js';
import { getInventoryStorageLocations, getInventorySupplierClaims } from './data.js';
import { returnInventoryPurchaseOrderToSupplier, refundInventorySupplierClaim, inventorySubmission, inventorySupplierReturnConfirmed, inventorySupplierRefundConfirmed, loadInventory } from './service.js';
import { loadWalletCatalog } from '../runtime/auxiliary-state.js';

const supplierDialogs=new Map();
if(typeof window!=='undefined')window.addEventListener('professional:auth-logout',()=>supplierDialogs.clear());
function beginSupplierDialog(key){
  const old=supplierDialogs.get(key);if(old?.opening||old?.popup?.isConnected)return null;
  const item={opening:true,popup:null};supplierDialogs.set(key,item);
  const release=()=>{if(supplierDialogs.get(key)===item)supplierDialogs.delete(key);};
  return {isCurrent:()=>supplierDialogs.get(key)===item,attach(popup){item.opening=false;item.popup=popup;if(!popup){release();return;}const close=popup.v2Close;if(typeof close==='function')popup.v2Close=(...args)=>{try{return close.apply(popup,args);}finally{release();}};},release};
}
export const availableWarehouses = () => getInventoryStorageLocations().filter(place => !place.archivedAt);

export async function openReturnToSupplierQ({ current, orderId, layer, onSaved }) {
    const guard=beginSupplierDialog('return:'+orderId+':'+(current()?.stageLifecycleScoped?current().stage:'root'));if(!guard)return;
    let mounted=false;
    try {
    let snapshot;
    try{snapshot=await loadInventory({force:true});}catch(error){return openNotice({title:'Возврат поставщику',message:String(error?.message||'Не удалось проверить заказ.')});}
    if(!guard.isCurrent()||!layer?.isConnected)return;
    const saved = current();
    if (!saved || saved.status !== 'received') return;
    const handle=inventorySubmission('return:'+orderId+':'+(saved.stageLifecycleScoped?saved.stage:'root'));
    handle.reconcile(snapshot,(p,c)=>inventorySupplierReturnConfirmed(p,orderId,c));
    const pending=handle.pending();const returnId=pending?.returnId||globalThis.crypto?.randomUUID?.();
    const places = availableWarehouses();
    const actual=Array.isArray(saved.receiptDetails?.actual)
      ?saved.receiptDetails.actual.map(line=>({...line,lineId:line.id}))
      :null;
    const claims = getInventorySupplierClaims(orderId).filter(claim=>!actual||claim.sourceKind!=='receipt-shortage');
    const mobile = !inventoryDesktop(layer);
    const rows = (actual||saved.lines).map((line, index) => {
      const claimed = claims.filter(claim => claim.orderLineId?claim.orderLineId===line.lineId:claim.itemId===line.itemId)
        .reduce((sum, claim) => sum + Number(claim.packages || 0), 0);
      const prior=pending?.lines?.find(x=>x.itemId===line.itemId&&(!x.lineId||x.lineId===line.lineId));
      return {line,index,max:Math.max(0,line.packages-claimed),prior};
    });
    const input=(options)=>'<div class="inventory-order-mobile-quantity stock-inline-cell">'+field({label:'',...options})+'</div>';
    const columns=[
      {key:'identity',label:'Наименование',render:({line,max})=>{
        const name=String(line.name||'Позиция');
        return '<div class="combined-order-name"><span data-order-editor-name title="'+escapeHtml(name)+'">'+escapeHtml(name)+'</span>'+
          '<small class="ui-list__secondary" data-order-row-balance>Доступно: '+escapeHtml(String(max))+' шт.</small></div>';
      }},
      {key:'order-quantity',label:'Вернуть, шт.',width:76,render:({line,index,max,prior})=>input({
        name:'returnPackages-'+index,type:'number',placeholder:'Шт.',min:'0',max:String(Math.max(max,prior?.packages||0)),step:'1',inputmode:'numeric',value:prior?.packages??'',disabled:!max&&!prior,
        data:'aria-label="'+escapeHtml('Вернуть, шт.: '+line.name)+'"',
      })},
      {key:'order-reason',label:'Причина',width:mobile?110:undefined,render:({line,index,max,prior})=>input({
        name:'returnReason-'+index,placeholder:'Причина',value:prior?.reason||'',disabled:!max&&!prior,
        data:'aria-label="'+escapeHtml('Причина: '+line.name)+'"',
      })},
    ];
    const table=inventoryTable(rows,columns,'Возврат поставщику',{columnLayout:mobile,headerless:mobile})
      .replace('<div ','<div data-order-mobile-list ');
    const popup = mountModal(layer, modal('<form data-supplier-return-form class="form-grid" data-order-return-table>' +
      select({label:'С какого склада', name:'returnLocation', value:pending?.storageLocationId||'',
        options:[{value:'',label:'Выберите склад'},...places.map(place=>({
          value:place.locationId,label:place.isPrimary?'Не распределено':place.name,
        }))]}) +
      table +
      '<p class="form-error" role="status" data-supplier-return-error></p>' +
      actionBlock(button('Вернуть',{type:'button',className:mobile?'ui-button--content-width':'',data:'data-supplier-return-save'})) +
      '</form>',{title:'Возврат поставщику',variant:'q'}));
    if (!popup) return;
    guard.attach(popup);mounted=true;
    const form=popup.querySelector('[data-supplier-return-form]');
    const error=popup.querySelector('[data-supplier-return-error]');
    const save=popup.querySelector('[data-supplier-return-save]');
    moveDesktopQTool(save,{compactHeader:mobile,titleBelow:mobile});
    save.addEventListener('click',()=>form.requestSubmit());
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(save.disabled)return;
      const location=form.querySelector('[name="returnLocation"]')?.value||'';
      if(!places.some(place=>place.locationId===location)) {
        error.textContent='Выберите склад возврата.';return;
      }
      const lines=[];
      for(const {line,index,max,prior} of rows){
        const count=Number(form.elements.namedItem('returnPackages-'+index)?.value||0);
        const reason=form.elements.namedItem('returnReason-'+index)?.value.trim()||'';
        if(!Number.isSafeInteger(count)||count<0||(count>max&&count!==prior?.packages)||
          count>0&&!reason){error.textContent='Проверьте количество и причину: '+line.name;return;}
        if(count>0)lines.push({itemId:line.itemId,lineId:line.lineId,packages:count,reason});
      }
      if(!lines.length||!returnId){error.textContent='Выберите позиции возврата.';return;}
      save.disabled=true;
      let submitted=false;
      try{
        const command={
          returnId,storageLocationId:location,lines,
          ...(saved.stageLifecycleScoped?{stage:saved.stage,receiptMovementId:saved.receiptMovementId}:{}),
        };
        const accepted=handle.capture(command,{...command,returnId:''});submitted=true;
        await returnInventoryPurchaseOrderToSupplier(orderId,accepted);
        handle.confirm();popup.v2Close?.();if(layer?.isConnected)onSaved();
      }catch(cause){
        try{handle.reject(cause);const fresh=await loadInventory({force:true});if(handle.reconcile(fresh,(p,c)=>inventorySupplierReturnConfirmed(p,orderId,c))){popup.v2Close?.();if(layer?.isConnected)onSaved();if(!submitted)openNotice({title:'Возврат подтверждён',message:'Сохранена первоначальная операция. Изменённые данные не отправлялись.'});return;}}catch{}
        error.textContent=String(cause?.message||'Не удалось сохранить возврат.');
        if(save.isConnected)save.disabled=false;
      }
    });
    }finally{if(!mounted)guard.release();}
  };

export async function openSupplierRefundQ({ current, orderId, layer, onSaved, rubles }) {
    const guard=beginSupplierDialog('refund:'+orderId);if(!guard)return;
    let mounted=false;
    try{
    let snapshot;
    try{snapshot=await loadInventory({force:true});}catch(error){return openNotice({title:'Расчёты',message:String(error?.message||'Не удалось проверить заказ.')});}
    if(!guard.isCurrent()||!layer?.isConnected)return;
    const handle=inventorySubmission('refund:'+orderId);
    handle.reconcile(snapshot,(p,c)=>inventorySupplierRefundConfirmed(p,c.claimId,c));
    const pending=handle.pending(),settlementId=pending?.settlementId||globalThis.crypto?.randomUUID?.();
    const claims=getInventorySupplierClaims(orderId)
      .filter(claim=>Number(claim.outstanding)>0.009||claim.claimId===pending?.claimId);
    if(!claims.length)return openNotice({title:'Расчёты',message:'Непогашенной задолженности нет.'});
    let wallets=[];
    try{wallets=await loadWalletCatalog();}
    catch(e){return openNotice({title:'Расчёты',message:String(e?.message||'Кошельки недоступны')});}
    if(!guard.isCurrent()||!layer?.isConnected)return;
    if(!wallets.length)return openNotice({title:'Расчёты',message:'Нет кошельков.'});
    const popup=mountModal(layer,modal('<form data-supplier-refund-form class="form-grid">'+
      select({label:'Задолженность',name:'claimId',value:pending?.claimId||'',
        options:[{value:'',label:'Выберите позицию'},...claims.map(claim=>({
          value:claim.claimId,
          label:((current()?.receiptDetails?.actual||[]).find(line=>claim.orderLineId?line.id===claim.orderLineId:line.itemId===claim.itemId)?.name||
            current()?.lines.find(line=>claim.orderLineId?line.lineId===claim.orderLineId:line.itemId===claim.itemId)?.name||'Товар')+
            ' · '+rubles(claim.outstanding),
        }))]})+
      select({label:'Кошелёк',name:'walletId',value:pending?.walletId||'',
        options:[{value:'',label:'Выберите кошелёк'},...wallets.map(w=>({value:w.id,label:w.name}))]})+
      field({label:'Получено, ₽',name:'refundAmount',type:'number',min:'0.01',step:'0.01',value:pending?.amount??''})+
      '<p class="form-error" data-supplier-refund-error></p>'+
      actionBlock(button('Поступление денег',{type:'submit',data:'data-supplier-refund-save'}))+
      '</form>',{title:'Возврат денег поставщиком',variant:'q'}));
    if(!popup)return;
    guard.attach(popup);mounted=true;
    const form=popup.querySelector('[data-supplier-refund-form]');
    const error=popup.querySelector('[data-supplier-refund-error]');
    const submit=popup.querySelector('[data-supplier-refund-save]');
    form.querySelector('[name="claimId"]')?.addEventListener('change',event=>{
      const claim=claims.find(row=>row.claimId===event.target.value);
      form.querySelector('[name="refundAmount"]').value=claim?String(claim.outstanding):'';
    });
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(submit.disabled)return;
      const claim=claims.find(row=>row.claimId===form.querySelector('[name="claimId"]')?.value);
      const wallet=wallets.find(w=>w.id===form.querySelector('[name="walletId"]')?.value);
      const value=Number(form.querySelector('[name="refundAmount"]')?.value);
      if(!claim||!wallet||!(value>0)||(value>Number(claim.outstanding)+0.001&&!(claim.claimId===pending?.claimId&&wallet.id===pending?.walletId&&value===pending?.amount))||!settlementId){
        error.textContent='Выберите задолженность, кошелёк и сумму не выше остатка долга.';return;
      }
      submit.disabled=true;
      let submitted=false;
      try{
        const command={claimId:claim.claimId,settlementId,walletId:wallet.id,walletName:wallet.name,amount:value,occurredAt:new Date().toISOString()};
        const accepted=handle.capture(command,{...command,settlementId:'',occurredAt:''});submitted=true;
        const {claimId,...body}=accepted;
        await refundInventorySupplierClaim(claimId,body);
        handle.confirm();popup.v2Close?.();if(layer?.isConnected)onSaved();
      }catch(cause){
        try{handle.reject(cause);const fresh=await loadInventory({force:true});if(handle.reconcile(fresh,(p,c)=>inventorySupplierRefundConfirmed(p,c.claimId,c))){popup.v2Close?.();if(layer?.isConnected)onSaved();if(!submitted)openNotice({title:'Возврат подтверждён',message:'Сохранена первоначальная операция. Изменённые данные не отправлялись.'});return;}}catch{}
        error.textContent=String(cause?.message||'Не удалось провести возврат денег.');
        if(submit.isConnected)submit.disabled=false;
      }
    });
    }finally{if(!mounted)guard.release();}
  };

