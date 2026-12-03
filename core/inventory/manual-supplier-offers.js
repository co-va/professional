import { getInventoryItems, getInventoryItem } from './data.js';
import { updateInventorySupplierOffer } from './service.js';
import { button, field, textareaField, modal, mountModal, actionBlock, list } from '../../ui/ui.js';
import { escapeHtml } from '../../ui/utils/escape-html.js';
import { getAuthToken } from '../auth.js';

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
    secondary: [offer.supplierSku || item.sku, offer.supplierBarcode ?? item.barcode].filter(Boolean).join(' · '),
    right: money(offer.effectivePrice),
    interactive:true,
    data:'data-manual-supplier-item="'+escapeHtml(String(item.itemId))+'" data-manual-supplier-offer="'+escapeHtml(String(offer.offerId))+'"',
    aria:'Открыть '+(item.name || 'товар'),
  }))}) : '';
}

// Manual and existing offers share the same X editor. Physical product data
// belongs to the warehouse item and is never editable on this surface.
export function manualOfferDefaults(item, offer = {}) {
  const clean = value => value == null ? '' : String(value);
  return {
    supplierSku: { value: clean(offer.supplierSku), fallback: clean(item.sku) },
    supplierBarcode: { value: clean(offer.supplierBarcode), fallback: offer.supplierBarcode == null ? clean(item.barcode) : '' },
    listPrice: { value: clean(offer.listPrice), fallback: offer.listPrice == null ? clean(item.referencePrice ?? item.basePrice) : '' },
    retailPrice: { value: clean(offer.retailPrice), fallback: offer.retailPrice == null ? clean(item.salePrice) : '' },
    discountPercent: { value: clean(offer.discountPercent), fallback: '' },
  };
}

export function manualOfferCost(price, discount) {
  if (price == null || price === '') return null;
  const p = Number(price), d = discount == null || discount === '' ? 0 : Number(discount);
  if (!Number.isFinite(p) || p < 0 || !Number.isFinite(d) || d < 0 || d > 100) return null;
  return Math.round((p * (1-d/100) + Number.EPSILON)*10000)/10000;
}

function productIdentity(item) {
  const receipt = item.receiptUnit;
  const pieces = receipt === 'уп.' && item.unit === 'шт.' && Number(item.packageQuantity) > 0
    ? ' · '+item.packageQuantity+' шт.' : '';
  const nominal = item.nominalQuantity != null && item.nominalUnit
    && item.nominalUnit !== 'шт.' ? ' · '+item.nominalQuantity+' '+item.nominalUnit : '';
  return [item.manufacturer, item.name, [receipt, pieces, nominal].join('')].filter(Boolean).join(' · ');
}

export function openManualSupplierOffer(itemId, offerId, onSaved = () => {}, creation = null) {
  const item = getInventoryItem(itemId);
  const offer = creation ? {} : item?.supplierOffers?.find(row=>String(row.offerId)===String(offerId));
  if(!item || !offer || offer.catalogItemId) return null;
  const companyId = String(creation?.company?.id ?? offer.counterpartyId ?? '');
  const token = getAuthToken();
  const defaults = manualOfferDefaults(item, offer);
  const fields = [
    {label:'Артикул',name:'supplierSku',maxlength:160},
    {label:'Штрихкод',name:'supplierBarcode',maxlength:160},
    {label:'Цена, ₽',name:'listPrice',type:'number',min:'0',step:'0.01'},
    {label:'Скидка, %',name:'discountPercent',type:'number',min:'0',max:'100',step:'0.0001'},
    {label:'Цена продажи, ₽',name:'retailPrice',type:'number',min:'0',step:'0.01'},
  ].map(def=>({...def,value:defaults[def.name].value,placeholder:defaults[def.name].fallback}));
  const layer=mountModal(document.body,modal('<form class="form-grid" data-manual-offer-form>'+
    '<strong>'+escapeHtml(item.name || 'Товар')+'</strong>'+
    '<p class="ui-list__secondary">'+escapeHtml(productIdentity(item))+'</p>'+
    fields.map(def=>field(def)).join('')+
    field({label:'Стоимость, ₽',name:'calculatedCost',readonly:true})+
    textareaField({label:'Примечание',name:'note',value:offer.note || '',rows:2,maxlength:2000})+
    '<p class="form-error" role="alert" data-manual-offer-error></p>'+
    actionBlock(button('Сохранить',{type:'submit',data:'data-manual-offer-save'}))+'</form>',
    {title:creation?.company?.name || offer.supplier || 'Контрагент',variant:'x',xRole:'editor',surface:'app'}));
  const form=layer?.querySelector('[data-manual-offer-form]');
  const save=form?.querySelector('[data-manual-offer-save]');
  if(!form||!save)return layer;
  const controls = Object.fromEntries(fields.map(def=>[def.name,form.elements.namedItem(def.name)]));
  const cost=form.elements.namedItem('calculatedCost');
  const read=()=>{
    const input={note:String(form.elements.namedItem('note').value || '').trim()};
    for(const [key,control] of Object.entries(controls)){
      const raw=String(control.value).trim() || defaults[key].fallback;
      input[key]=['listPrice','discountPercent','retailPrice'].includes(key)
        ? (raw === '' ? null : Number(raw.replace(',','.'))) : raw;
    }
    return input;
  };
  const initial=JSON.stringify(read());
  const needsConfirmation=Boolean(creation)||offer.supplierBarcode==null||!offer.supplierSku
    ||(offer.listPrice==null&&defaults.listPrice.fallback!=='')
    ||(offer.retailPrice==null&&defaults.retailPrice.fallback!=='')||offer.actualPrice!=null;
  let busy=false;
  const sync=()=>{
    const input=read();
    cost.value=manualOfferCost(input.listPrice,input.discountPercent) ?? '';
    save.hidden=!needsConfirmation&&JSON.stringify(input)===initial;
    save.disabled=busy;
  };
  form.addEventListener('input',sync);form.addEventListener('change',sync);sync();
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(busy||save.hidden||token!==getAuthToken())return;
    const input=read(),error=form.querySelector('[data-manual-offer-error]');
    for(const key of ['listPrice','discountPercent','retailPrice']){
      const value=input[key];
      if(value!==null&&(!Number.isFinite(value)||value<0||(key==='discountPercent'&&value>100))){
        error.textContent='Проверьте числовые значения.';return;
      }
    }
    busy=true;sync();error.textContent='';
    try{
      const savedId=creation ? await creation.save(input) : offerId;
      if(!creation)await updateInventorySupplierOffer(itemId,offerId,input);
      if(token!==getAuthToken())return;
      const stored=getInventoryItem(itemId)?.supplierOffers?.find(row=>String(row.offerId)===String(savedId));
      if(!stored||String(stored.counterpartyId)!==companyId||Object.entries(input).some(([key,value])=>
        typeof value==='number'?stored[key]==null||Number(stored[key])!==value:typeof value==='string'?String(stored[key]??'').trim()!==value.trim():stored[key]!=null))
        throw Error('Сервер не подтвердил данные предложения.');
      layer.v2Close?.();onSaved();
    }catch(cause){error.textContent=cause?.message||'Не удалось сохранить.';}
    finally{busy=false;if(layer.isConnected)sync();}
  });
  return layer;
}
