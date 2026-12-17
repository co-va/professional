const plain = value => {
  if (value == null) return '';
  if (typeof value === 'object') {
    if (value.result != null) return plain(value.result);
    if (value.text != null) return plain(value.text);
    if (Array.isArray(value.richText)) return value.richText.map(plain).join('');
    return '';
  }
  return String(value).trim();
};
const numeric = value => value == null ? null : Number(value);
const money = number => Math.round((number + Number.EPSILON) * 100) / 100;
function price(value) {
  if (value == null || String(value).trim() === '') return null;
  const n = Number(String(value).replace(',','.'));
  if (!Number.isFinite(n) || n < 0 || n > 1e9) throw Error('Цена должна быть неотрицательной.');
  return money(n);
}
function discount(value) {
  if (value == null || String(value).trim() === '') return null;
  const n = Number(String(value).replace(',','.'));
  if (!Number.isFinite(n) || n < 0 || n > 100) throw Error('Скидка должна быть от 0 до 100%.');
  return Math.round(n * 10000) / 10000;
}
const textFields={name:300,shortName:300,manufacturer:160,brand:160,category:200,
  supplierNote:2000,supplierSku:160,barcode:160,unit:24};
const weightFields=['grossWeight','tareWeight','netWeight'];
const fields=new Set([...Object.keys(textFields),'supplierAvailable','listPrice','retailPrice','discountPercent','packageQuantity',...weightFields]);
function rowChanges(input) {
  const data = {};
  for (const [field, max] of Object.entries(textFields))
    if (Object.hasOwn(input,field)) data[field] = plain(input[field]).slice(0,max);
  if ('name' in data && !data.name) throw Error('Наименование поставщика не может быть пустым.');
  if (Object.hasOwn(input,'supplierAvailable')) {
    if (input.supplierAvailable !== null && typeof input.supplierAvailable !== 'boolean')
      throw Error('Наличие должно быть логическим значением.');
    data.supplierAvailable = input.supplierAvailable;
  }
  for(const field of ['listPrice','retailPrice']) if(Object.hasOwn(input,field)) data[field]=price(input[field]);
  if(Object.hasOwn(input,'discountPercent')) data.discountPercent=discount(input.discountPercent);
  if(Object.hasOwn(input,'packageQuantity')) {
    const raw=input.packageQuantity, amount=raw==null||raw===''?null:Number(String(raw).replace(',','.'));
    if(amount!==null&&(!Number.isFinite(amount)||amount<=0||amount>1e9)) throw Error('Неверный номинал поставщика.');
    data.packageQuantity=amount;
  }
  // Supplier weights are independent gram facts; blank means unknown.
  for(const field of weightFields)if(Object.hasOwn(input,field)){
    const raw=input[field];
    const value=raw==null||String(raw).trim()===''?null:Number(String(raw).replace(',','.'));
    if(value!==null&&(!Number.isFinite(value)||value<0||value>1e9))
      throw Error('Проверьте массу поставщика.');
    data[field]=value===null?null:Math.round((value+Number.EPSILON)*1000)/1000;
  }
  if (!Object.keys(data).length) throw Error('Нет изменений.');
  return data;
}
const offerPatch=(row,agreement)=>({listPrice:numeric(row.listPrice),supplierSku:row.supplierSku,
  discountPercent:numeric(row.discountPercent??agreement??null),agreementPriced:true});
export function planSupplierCatalogEdit({operation,input={},rows=[],agreement,stock,existing}) {
  if(operation==='manual-offer'){
    const supplierSku=Object.hasOwn(input,'supplierSku')?plain(input.supplierSku).slice(0,160):stock.sku;
    const listPrice=price(input.listPrice),discountPercent=discount(input.discountPercent);
    if(existing) {
      if(!existing.catalogItemId&&existing.supplierSku===supplierSku&&
          numeric(existing.listPrice)===listPrice&&numeric(existing.discountPercent)===discountPercent&&existing.actualPrice==null)
        return { reuse:true };
      throw Error('Контрагент уже связан с позицией. Откройте его мини-карту.');
    }
    return { offer:{supplierSku,listPrice,discountPercent,actualPrice:null,unitsPerOffer:numeric(stock.packageQuantity)} };
  }
  if(operation==='prices') {
    if(input.mode!=='percent'&&input.mode!=='amount') throw Error('Выберите изменение в процентах или рублях.');
    const value=Number(input.value);
    if(!Number.isFinite(value)||input.mode==='percent'&&(value<-100||value>1000)||input.mode==='amount'&&Math.abs(value)>1e9)
      throw Error('Проверьте размер изменения цены.');
    return { writes: rows.map(row=>{
      if(row.listPrice==null) throw Error('У позиции «'+row.name+'» не указана цена.');
      const old=Number(row.listPrice), next=input.mode==='percent'?old*(1+value/100):old+value;
      if(!Number.isFinite(next)||next<0||next>1e9) throw Error('Некорректная новая цена: '+row.name);
      const listPrice=money(next);
      return {id:row.id,patch:{listPrice},offer:offerPatch({...row,listPrice},agreement)};
    })};
  }
  if(operation==='batch'&&!fields.has(input.field)) throw Error('Выберите характеристику прайса.');
  if(!['edit','batch'].includes(operation)) throw Error('Некорректная правка прайса.');
  const patch=rowChanges(operation==='batch'?{[input.field]:input.value}:input);
  const refresh=['listPrice','discountPercent','supplierSku'].some(field=>Object.hasOwn(patch,field));
  return {patch,writes:rows.map(row=>({id:row.id,offer:refresh?offerPatch({...row,...patch},agreement):null}))};
}
