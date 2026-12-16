import {getProfile} from '../profile/data.js';
import {getAuthToken} from '../auth.js';

const keyFor=()=>{const p=getProfile();const owner=String(p.platformAccountId||p.id||'');
  return owner&&getAuthToken()?'professional.inventory.invoice-drafts.v1:'+encodeURIComponent(owner):'';};
const cache=new Map();
const keyText=value=>String(value??'').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');
const num=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))?Number(value):null;
export function getPhotoOrders() {
  const key=keyFor();
  if(!key)return [];
  try{
    const vals=cache.has(key)?cache.get(key):JSON.parse(localStorage.getItem(key)||'[]');
    return Array.isArray(vals)?vals.filter(order=>String(order?.orderId||'').startsWith('photo-')&&Array.isArray(order.lines)):[];
  }catch{return [];}
}
export const getPhotoOrder=id=>getPhotoOrders().find(row=>row.orderId===id);
export function storePhotoOrder(value){
  const key=keyFor();if(!key)return null;
  const previous=getPhotoOrders();
  const next=[value,...previous.filter(order=>order.orderId!==value.orderId)].slice(0,30);
  try{localStorage.setItem(key,JSON.stringify(next));cache.delete(key);}
  catch{cache.set(key,next);}
  return value;
}
export function removePhotoOrder(id){
  const key=keyFor();if(!key)return false;
  const next=getPhotoOrders().filter(order=>order.orderId!==id);
  try{localStorage.setItem(key,JSON.stringify(next));cache.delete(key);}
  catch{cache.set(key,next);}
  return true;
}
export function photoOrderTotals(lines){
  const allPriced=lines.length>0&&lines.every(line=>num(line.packPrice)!==null&&num(line.packages)>0);
  return allPriced?lines.reduce((sum,line)=>sum+Math.round(Number(line.packages)*Number(line.packPrice)*100),0)/100:null;
}
export function buildPhotoOrder(source,stock){
  const supplier=String(source.supplier||'').trim(),invoice=String(source.number||'').trim();
  const day=/^\d{4}-\d{2}-\d{2}$/.test(source.date||'')?source.date:'';
  const existing=invoice&&supplier&&getPhotoOrders().find(order=>keyText(order.supplier)===keyText(supplier)&&
    order.supplierInvoiceNumber===invoice&&String(order.createdAt||'').slice(0,10)===day);
  if(existing)return existing;
  const lines=source.rows.slice(0,60).map((row,i)=>{
    const seenArticle=String(row.article||'').trim(), candidateArticle=keyText(seenArticle);
    const prefix=String(row.name||'').match(/^([A-ZА-Я0-9][A-ZА-Я0-9-]{2,})\s/i)?.[1]||'';
    const conflict=Boolean(seenArticle&&prefix&&/\d/.test(prefix)&&keyText(prefix)!==candidateArticle);
    const exactBarcode=/^\d{13}$/.test(row.barcode||'')?String(row.barcode):'';
    const found=stock.flatMap(item=>{
      const offers=(item.supplierOffers||[]).filter(offer=>offer.isActive!==false);
      const offer=offers.find(offer=>candidateArticle&&keyText(offer.supplierSku)===candidateArticle);
      return (!conflict&&(offer||candidateArticle&&keyText(item.sku)===candidateArticle||!candidateArticle&&prefix&&keyText(item.sku)===keyText(prefix))||exactBarcode&&String(item.barcode)===exactBarcode)
        ?[{item,offer}]:[];
    });
    const good=found.length===1?found[0]:null;
    const packages=num(row.packages),packPrice=num(row.price);
    return {sku:good?.offer?.supplierSku||seenArticle,barcode:exactBarcode,
      lineId:'scan-'+i,itemId:good?.item?.itemId||'',name:good?.item?.shortName||good?.item?.name||seenArticle||'Позиция '+(i+1),
      offerId:good?.offer?.offerId||'',packages,packPrice,invoicePriceExplicitZero:packPrice===0,ocrSource:!good,
      ocrConflict:conflict,ocrName:String(row.name||'').slice(0,180)};
  });
  const expected=Number.isSafeInteger(source.expectedRows)&&source.expectedRows>0&&source.expectedRows<=60?source.expectedRows:null;
  if(expected)while(lines.length<expected)lines.push({
    itemId:'',name:'Позиция '+(lines.length+1),lineId:'scan-'+lines.length,sku:'',packages:null,packPrice:null,ocrSource:true,
  });
  if(!lines.length)lines.push({itemId:'',name:'Позиция 1',lineId:'scan-0',packages:null,packPrice:null,ocrSource:true});
  return storePhotoOrder({orderId:'photo-'+crypto.randomUUID(),status:'formed',photoDraft:true,supplier,
    supplierInvoiceNumber:invoice,createdAt:day?day+'T12:00:00':'',receivedAt:null,paidAt:null,updatedAt:new Date().toISOString(),
    note:'',expectedRows:expected,invoiceAmount:Number.isSafeInteger(source.total)?source.total/100:null,lines,total:photoOrderTotals(lines)});
}
