import { offerPrice } from '../../core/inventory/supplier-offer-pricing.js';
const text=value=>String(value??'').trim();
const normal=value=>text(value).toLocaleLowerCase('ru-RU').replace(/[.,:;()№*/\\-]/g,' ').replace(/\s+/g,' ').trim();
export function projectSupplierCatalogPrices({rows,agreement,historical}) {
  return {prices:rows.map(row=>{
    if(historical)return {id:row.id,effectivePrice:offerPrice({...row,agreementPriced:false})};
    const discount = Number(row.discountPercent??agreement??0);
    const discountSource = row.discountPercent!=null?'product':agreement!=null?'agreement':'none';
    const price = row.listPrice==null?null:Number(row.listPrice);
    return {id:row.id,appliedDiscountPercent:discountSource==='none'?null:discount,
      effectivePrice:price==null?null:Math.round((price*(1-discount/100)+Number.EPSILON)*100)/100,discountSource};
  })};
}
export function planSupplierCatalogImport({operation,file,parsed,options={},matches=[],companyName}) {
  if(operation==='preview-hints'){
    const filename=file.replace(/\.(xlsx|pdf)$/i,'').trim().slice(0,160);
    const hints=parsed.supplierName?[parsed.supplierName]:[filename,...new Set(parsed.sourceSheets)].filter(value=>
      value&&!/^(?:лист\s*\d+|sheet\s*\d+|прайс|catalog|каталог|supplier)$/i.test(value));
    return {hints:[...new Set(hints)].slice(0,8)};
  }
  if(operation==='preview-match'){
    const unique=[...new Map(matches.map(company=>[company.id,company])).values()];
    const only=unique.length===1?unique[0]:null;
    return {supplierName:parsed.supplierName||only?.name||'',matchedCounterpartyId:only?.id||null,ambiguousMatch:unique.length>1};
  }
  if(operation==='confirm-company'){
    if(parsed.supplierName&&normal(companyName)!==normal(parsed.supplierName))
      throw Error('В файле указан другой поставщик: '+parsed.supplierName+'. Выберите его или исправьте файл.');
    return {accept:true};
  }
  if(operation==='specific'){
    if(parsed.format==='pdf'&&parsed.status==='READY'&&!options.confirmedPdf)
      throw Error('Перед импортом PDF проверьте распознанные строки в предпросмотре');
    return {accept:true};
  }
  if(operation!=='global')throw Error('Неизвестный тип импорта прайса.');
  const selectedId=text(options.counterpartyId);
  const originalOnly=parsed.status!=='READY'||!parsed.rowCount;
  if(originalOnly&&(!selectedId||parsed.errors.some(error=>/несколько поставщиков/i.test(error))))
    throw Error(parsed.errors[0]||'Не удалось распознать прайс. Используйте шаблон Excel.');
  if(parsed.format==='pdf'&&parsed.status==='READY'&&!options.confirmedPdf)
    throw Error('Подтвердите распознанный PDF перед загрузкой.');
  const name=(text(options.name)||text(parsed.supplierName)).slice(0,160);
  if(!selectedId&&!name)throw Error('Укажите поставщика или выберите существующего.');
  return {selectedId,name};
}
