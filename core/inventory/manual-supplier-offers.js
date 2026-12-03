import { getInventoryItems, getInventoryItem } from './data.js';
import { updateInventorySupplierOffer } from './service.js';
import { button, field, textareaField, modal, mountModal, actionBlock, list } from '../../ui/ui.js';
import { escapeHtml } from '../../ui/utils/escape-html.js';
import { moveDesktopQTool } from '../../ui/v2/z-layout.js';

// A manual supplier offer is already a persisted relationship to one stock item.
// Never create catalog IDs or clone the warehouse product to display it.
export function manualSupplierProducts(items, companyId) {
  const id = String(companyId || '');
  if (!id) return [];
  return (Array.isArray(items) ? items : []).flatMap(item =>
    (item.supplierOffers || []).filter(offer =>
      offer.isActive !== false && String(offer.counterpartyId || '') === id && !offer.catalogItemId)
      .map(offer => ({ item, offer }))
  );
}

const money = value => value == null ? '—' : Number(value).toLocaleString('ru-RU', {maximumFractionDigits:2})+' ₽';
export function manualSupplierList(companyId) {
  const rows = manualSupplierProducts(getInventoryItems(), companyId);
  return rows.length ? list({className:'ui-list--dense',items:rows.map(({item,offer})=>({
    title: item.name || 'Товар',
    secondary: [offer.supplierSku || item.sku, item.barcode].filter(Boolean).join(' · '),
    right: money(offer.effectivePrice),
    interactive:true,
    data:'data-manual-supplier-item="'+escapeHtml(String(item.itemId))+'" data-manual-supplier-offer="'+escapeHtml(String(offer.offerId))+'"',
    aria:'Открыть '+(item.name || 'товар'),
  }))}) : '';
}

let formSequence = 0;
export function openManualSupplierOffer(itemId, offerId, onSaved = () => {}) {
  const item = getInventoryItem(itemId);
  const offer = item?.supplierOffers?.find(row=>String(row.offerId)===String(offerId));
  if(!offer || offer.catalogItemId) return null;
  const fields = [
    {label:'Артикул контрагента',name:'supplierSku',value:offer.supplierSku || '',placeholder:item.sku || ''},
    {label:'Цена, ₽',name:'listPrice',value:offer.listPrice ?? '',type:'number',min:'0',step:'0.01'},
    {label:'Скидка, %',name:'discountPercent',value:offer.discountPercent ?? '',type:'number',min:'0',max:'100',step:'0.0001'},
    {label:'Цена покупки, ₽',name:'actualPrice',value:offer.actualPrice ?? '',type:'number',min:'0',step:'0.01'},
    {label:'Количество учётных единиц',name:'unitsPerOffer',value:offer.unitsPerOffer ?? '',type:'number',min:'0',step:'any'},
  ];
  const layer=mountModal(document.body,modal('<form class="form-grid" data-manual-offer-form>'+
    '<strong>'+escapeHtml(item.name || 'Товар')+'</strong>'+
    fields.map(def=>field(def)).join('')+
    textareaField({label:'Примечание',name:'note',value:offer.note || '',rows:2})+
    '<p class="form-error" role="alert" data-manual-offer-error></p>'+
    actionBlock(button('Сохранить',{type:'submit',data:'data-manual-offer-save hidden'}))+'</form>',
    {title:offer.supplier || 'Контрагент',variant:'q',surface:'app'}));
  const form=layer?.querySelector('[data-manual-offer-form]');
  const save=form?.querySelector('[data-manual-offer-save]');
  if(!form||!save)return layer;
  do {form.id='manual-supplier-offer-'+(++formSequence);} while(form.ownerDocument.getElementById(form.id)!==form);
  save.setAttribute('form',form.id);
  moveDesktopQTool(save,{compactHeader:true});
  const read=()=>Object.fromEntries(new FormData(form).entries());
  const initial=JSON.stringify(read());
  let busy=false;
  const sync=()=>{save.hidden=JSON.stringify(read())===initial;save.disabled=busy;};
  form.addEventListener('input',sync);form.addEventListener('change',sync);sync();
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(busy||save.hidden)return;
    const input=read(),error=form.querySelector('[data-manual-offer-error]');
    for(const key of ['listPrice','discountPercent','actualPrice','unitsPerOffer']){
      const raw=String(input[key]??'').trim();
      input[key]=raw===''?null:Number(raw.replace(',','.'));
      if(input[key]!==null&&(!Number.isFinite(input[key])||input[key]<0||(key==='discountPercent'&&input[key]>100)||(key==='unitsPerOffer'&&input[key]<=0))){
        error.textContent='Проверьте числовые значения.';return;
      }
    }
    busy=true;sync();error.textContent='';
    try{
      await updateInventorySupplierOffer(itemId,offerId,input);
      const stored=getInventoryItem(itemId)?.supplierOffers?.find(row=>String(row.offerId)===String(offerId));
      if(!stored||String(stored.counterpartyId)!==String(offer.counterpartyId)||Object.entries(input).some(([key,value])=>
        typeof value==='number'?Number(stored[key])!==value:typeof value==='string'?String(stored[key]??'').trim()!==value.trim():stored[key]!=null))
        throw Error('Сервер не подтвердил данные предложения.');
      layer.v2Close?.();onSaved();
    }catch(cause){error.textContent=cause?.message||'Не удалось сохранить.';}
    finally{busy=false;if(layer.isConnected)sync();}
  });
  return layer;
}
