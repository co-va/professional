import { getInventoryItems, getInventoryItem } from './data.js';
import { inventoryPurchaseStockLabels } from './completeness.js';
import { updateInventorySupplierOffer, loadInventory, invalidateInventoryNavigationCache } from './service.js';
import { apiRequest, getAuthToken } from '../auth.js';
import { button, field, modal, mountModal, actionBlock, list } from '../../ui/ui.js';
import { escapeHtml } from '../../ui/utils/escape-html.js';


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
    title: item.name || 'Складская единица',
    secondary: [offer.supplierSku || item.sku, item.barcode].filter(Boolean).join(' · '),
    right: [money(offer.effectivePrice),'Остаток '+inventoryPurchaseStockLabels(item).balance,'Крит. / Жел. '+inventoryPurchaseStockLabels(item).minimum+' / '+inventoryPurchaseStockLabels(item).target],
    interactive:true,
    data:'data-manual-supplier-item="'+escapeHtml(String(item.itemId))+'" data-manual-supplier-offer="'+escapeHtml(String(offer.offerId))+'"',
    aria:'Открыть '+(item.name || 'позицию'),
  }))}) : '';
}

// One identity, individual commercial conditions. Physical data is always
// read from the selected warehouse item, never from an editable supplier form.
export function supplierOfferDraft(item, offer = null) {
  const clean = v => v == null ? '' : String(v);
  const primary = (item.supplierOffers || []).find(row => row.offerId === item.primaryOfferId);
  return {
    supplierSku: {value: clean(offer?.supplierSku), fallback: clean(item.sku)},
    listPrice: {value: clean(offer?.listPrice),
      fallback: offer?.listPrice == null ? clean(primary?.listPrice ?? item.referencePrice ?? item.basePrice) : ''},
    discountPercent: {value: clean(offer?.discountPercent), fallback: ''},
  };
}
export function supplierConditionsCost(price, discount) {
  if (price == null || price === '') return null;
  const p = Number(price), d = discount == null || discount === '' ? 0 : Number(discount);
  if (!Number.isFinite(p) || p < 0 || !Number.isFinite(d) || d < 0 || d > 100) return null;
  return Math.round((p*(1-d/100)+Number.EPSILON)*10000)/10000;
}
function identityRows(item, offer = {}) {
  const rows = [
    ['Короткое наименование', item.name], ['Наименование контрагента', offer.catalogName],
    ['Производитель', item.manufacturer], ['Артикул', offer.supplierSku || item.sku],
    ['Штрихкод', item.barcode], ['Единица', item.receiptUnit],
    ...(item.receiptUnit === 'уп.' && item.unit === 'шт.' && item.packageQuantity != null
      ? [['Шт. в упаковке', item.packageQuantity]] : []),
    ...(item.nominalQuantity != null && item.nominalUnit
      ? [['Номинал', item.nominalQuantity+' '+item.nominalUnit]] : []),
  ];
  return rows.filter(([,v])=>v!=null&&v!=='');
}
export function openSupplierOfferCheck(itemId, offerId) {
  const item=getInventoryItem(itemId);
  const offer=item?.supplierOffers?.find(row=>String(row.offerId)===String(offerId));
  if(!offer)return null;
  const rows=[...identityRows(item,offer),
    ['Цена',money(offer.listPrice)],
    ['Скидка',offer.discountPercent==null?'—':offer.discountPercent+'%'],
    ['Стоимость',money(offer.effectivePrice ?? supplierConditionsCost(offer.listPrice,offer.discountPercent))],
    ...(offer.catalogRetailPrice==null?[]:[['РРЦ',money(offer.catalogRetailPrice)]])];
  return mountModal(document.body,modal(list({className:'ui-list--dense',
    items:rows.map(([title,value])=>({title,right:[String(value)]}))}),
    {title:offer.supplier||'Контрагент',variant:'s',surface:'app'}));
}
async function counterpartyRequest(path,method,body) {
  const response=await apiRequest('/inventory/counterparties/'+path,{method,body:JSON.stringify(body)});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(Array.isArray(result.message)?result.message.join('; '):result.message||'Не удалось сохранить условия контрагента.');
  return result;
}
const part = v => encodeURIComponent(String(v));
export function openManualSupplierOffer(itemId, offerId, onSaved = () => {}, creation = null) {
  const item=getInventoryItem(itemId);
  const offer=creation?null:item?.supplierOffers?.find(row=>String(row.offerId)===String(offerId));
  if(!item||(!creation&&!offer))return null;
  const companyId=String(creation?.company?.id ?? offer?.counterpartyId ?? '');
  const token=getAuthToken();
  const defaults=supplierOfferDraft(item,offer);
  const fields=[
    {label:'Артикул',name:'supplierSku',maxlength:160},
    {label:'Цена, ₽',name:'listPrice',type:'number',min:'0',step:'0.01'},
    {label:'Скидка, %',name:'discountPercent',type:'number',min:'0',max:'100',step:'0.0001'},
  ].map(def=>({...def,value:defaults[def.name].value,placeholder:defaults[def.name].fallback}));
  const identity=identityRows(item,offer||{}).filter(([title])=>title!=='Артикул');
  const layer=mountModal(document.body,modal('<form class="form-grid" data-manual-offer-form>'+
    list({className:'ui-list--dense',items:identity.map(([title,value])=>({title,right:[String(value)]}))})+
    fields.map(def=>field(def)).join('')+
    field({label:'Стоимость, ₽',name:'calculatedCost',readonly:true})+
    '<p class="form-error" role="alert" data-manual-offer-error></p>'+
    actionBlock(button('Сохранить',{type:'submit',data:'data-manual-offer-save'}))+'</form>',
    {title:creation?.company?.name||offer?.supplier||'Контрагент',variant:'x',xRole:'editor',surface:'app'}));
  const form=layer?.querySelector('[data-manual-offer-form]');
  const save=form?.querySelector('[data-manual-offer-save]');
  if(!form||!save)return layer;
  const controls=Object.fromEntries(fields.map(def=>[def.name,form.elements.namedItem(def.name)]));
  const read=()=>{
    const values={};
    for(const [key,control] of Object.entries(controls)){
      const raw=String(control.value).trim()||defaults[key].fallback;
      values[key]=key==='supplierSku'?raw:raw===''?null:Number(raw.replace(',','.'));
    }
    return values;
  };
  const initial=read();
  const inherited=Boolean(!offer?.supplierSku&&defaults.supplierSku.fallback||offer?.listPrice==null&&defaults.listPrice.fallback||offer&&!offer.catalogItemId&&offer.actualPrice!=null);
  let busy=false;
  const sync=()=>{
    const values=read();
    form.elements.namedItem('calculatedCost').value=supplierConditionsCost(values.listPrice,values.discountPercent)??'';
    save.hidden=!creation&&!inherited&&JSON.stringify(values)===JSON.stringify(initial);
    save.disabled=busy;
  };
  form.addEventListener('input',sync);form.addEventListener('change',sync);sync();
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(busy||save.hidden||token!==getAuthToken())return;
    const input=read(),error=form.querySelector('[data-manual-offer-error]');
    if(Object.entries(input).some(([key,value])=>key!=='supplierSku'&&value!==null&&
      (!Number.isFinite(value)||value<0||(key==='discountPercent'&&value>100)))){
      error.textContent='Проверьте цену и скидку.';return;
    }
    busy=true;sync();error.textContent='';
    try{
      let savedId=offerId;
      if(creation){
        const result=await counterpartyRequest(part(companyId)+'/manual-offer','POST',{itemId,...input});
        if(String(result.itemId)!==String(itemId)||!result.offerId)throw Error('Сервер не подтвердил связь.');
        savedId=result.offerId;
      }else if(offer.catalogItemId){
        const changes=Object.fromEntries(Object.entries(input).filter(([key,value])=>value!==initial[key]));
        if(inherited){if(!offer.supplierSku&&input.supplierSku)changes.supplierSku=input.supplierSku;if(offer.listPrice==null&&input.listPrice!=null)changes.listPrice=input.listPrice;}
        if(changes.discountPercent===null)changes.discountPercent=0;
        if(Object.keys(changes).length)await counterpartyRequest(part(companyId)+'/catalog/'+part(offer.catalogItemId),'PUT',changes);
        if(changes.discountPercent===0)input.discountPercent=0;
      }else{
        await updateInventorySupplierOffer(itemId,offerId,{...input,actualPrice:null,
          ...(Number(item.packageQuantity)>0?{unitsPerOffer:Number(item.packageQuantity)}:{})});
      }
      invalidateInventoryNavigationCache();
      await loadInventory();
      if(token!==getAuthToken())return;
      const stored=getInventoryItem(itemId)?.supplierOffers?.find(row=>String(row.offerId)===String(savedId));
      if(!stored||String(stored.counterpartyId??'')!==companyId||Object.entries(input).some(([key,value])=>
        typeof value==='number'?stored[key]==null||Number(stored[key])!==value:typeof value==='string'?String(stored[key]??'').trim()!==value.trim():stored[key]!=null))
        throw Error('Сервер не подтвердил данные контрагента.');
      layer.v2Close?.();onSaved();
    }catch(cause){error.textContent=cause?.message||'Не удалось сохранить.';}
    finally{busy=false;if(layer.isConnected)sync();}
  });
  return layer;
}
