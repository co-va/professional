import {getProfile} from '../profile/data.js';
import {getAuthToken} from '../auth.js';
import {invoiceBarcode} from './photo-ocr-plan.js?v=2';

const barcodeKey=value=>{const code=invoiceBarcode(value);return code?code.padStart(14,'0'):'';};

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
// The text printed by the vendor is evidence, never the canonical product title.
const supplierIdentity=value=>keyText(value)
  .replace(/^(?:ао|пао|оао|зао|ооо|ип)\s+/u,'').replace(/[«»"“”„']/g,'').trim();
function sameSupplierWithOneOcrLetter(a,b){
  if(a.length<18||b.length<18||/\d/.test(a+b)||Math.abs(a.length-b.length)>1)return false;
  const x=a.split(' '),y=b.split(' ');
  if(x.length<3||x.length!==y.length||x[0]!==y[0]||x.at(-1)!==y.at(-1))return false;
  const [short,long]=a.length<=b.length?[a,b]:[b,a];
  for(let i=0;i<short.length;i++)if(short[i]!==long[i])
    return short.slice(i+(short.length===long.length?1:0))===long.slice(i+1);
  return true;
}
export function resolveInvoiceProduct(stock,supplier,article,barcode){
  if(!supplier)return null;
  const supplierNames=[...new Set(stock.flatMap(item=>[
    item.supplier,...(item.supplierOffers||[]).filter(offer=>offer.isActive!==false).map(offer=>offer.supplier),
  ].filter(Boolean)))];
  const exact=supplierNames.find(name=>keyText(name)===keyText(supplier));
  const canonical=supplierNames.filter(name=>supplierIdentity(name)===supplierIdentity(supplier));
  const approximate=canonical.length?[]:supplierNames.filter(name=>sameSupplierWithOneOcrLetter(supplierIdentity(name),supplierIdentity(supplier)));
  const company=exact||(canonical.length===1?canonical[0]:approximate.length===1?approximate[0]:'');
  if(!company)return null;
  const sku=keyText(article),ean=barcodeKey(barcode);
  if(!sku&&!ean)return null;
  const matches=[];
  for(const item of stock){
    const offers=(item.supplierOffers||[]).filter(offer=>offer.isActive!==false&&keyText(offer.supplier)===keyText(company));
    const links=offers.filter(offer=>sku&&keyText(offer.supplierSku)===sku||ean&&barcodeKey(offer.supplierBarcode||offer.barcode)===ean);
    if(links.length>1)return null;
    if(links.length===1)matches.push({item,offer:links[0],company});
    else if(!offers.length&&keyText(item.supplier)===keyText(company)&&
      (sku&&keyText(item.sku)===sku||ean&&barcodeKey(item.barcode)===ean))matches.push({item,offer:null,company});
  }
  return matches.length===1?matches[0]:null;
}
export function invoiceLineTitle(row,article){
  const words=String(row.name||'').trim().split(/\s+/);
  if(article&&keyText(words[0])===keyText(article)||/^(?=[A-Z0-9?./-]*\d)[A-Z][A-Z0-9?./-]{3,}$/i.test(words[0]||''))words.shift();
  const title=words.join(' ').slice(0,160);
  const letters=(title.match(/\p{L}/gu)||[]).length;
  return letters>=8&&Number(row.nameConfidence)>=48?title:
    letters>=4&&article&&Number(row.nameConfidence)>=80?title:'';
}
export function buildPhotoOrder(source,stock,{onReview,onIncomplete}={}){
  const supplier=String(source.supplier||'').trim(),invoice=String(source.number||'').trim();
  const day=/^\d{4}-\d{2}-\d{2}$/.test(source.date||'')?source.date:'';
  const existing=invoice&&supplier&&getPhotoOrders().find(order=>(supplierIdentity(order.supplier)===supplierIdentity(supplier)||
    sameSupplierWithOneOcrLetter(supplierIdentity(order.supplier),supplierIdentity(supplier)))&&
    order.supplierInvoiceNumber===invoice&&String(order.createdAt||'').slice(0,10)===day);
  const protectedDraft=existing&&(existing.photoEdited||existing.note||!existing.lines.every((line,i)=>line.lineId==='scan-'+i)||
    !existing.lines.some(line=>!(num(line.packages)>0)||num(line.packPrice)===null));
  const linkedSuppliers=new Set();
  const lines=source.rows.slice(0,60).map((row,i)=>{
    const seenArticle=String(row.article||'').trim(), candidateArticle=keyText(seenArticle);
    const prefix=String(row.name||'').match(/^([A-ZА-Я0-9][A-ZА-Я0-9-]{2,})\s/i)?.[1]||'';
    const conflict=Boolean(seenArticle&&prefix&&/\d/.test(prefix)&&keyText(prefix)!==candidateArticle);
    const exactBarcode=invoiceBarcode(row.barcode);
    const sku=seenArticle;
    const good=!exactBarcode&&conflict&&!row.articleConfirmed?null:resolveInvoiceProduct(stock,supplier,sku,exactBarcode);
    if(good?.company)linkedSuppliers.add(good.company);
    const packages=num(row.packages),packPrice=num(row.price);
    const invoiceTitle=invoiceLineTitle(row,seenArticle);
    return {sku:good?.offer?.supplierSku||seenArticle,barcode:exactBarcode,
      lineId:'scan-'+i,itemId:good?.item?.itemId||'',name:good?.item?.shortName||good?.item?.name||invoiceTitle||'Позиция '+(i+1),
      offerId:good?.offer?.offerId||'',packages,packPrice,invoicePriceExplicitZero:packPrice===0,ocrSource:!good,
      ocrConflict:!good&&conflict,ocrName:String(row.name||'').slice(0,180)};
  });
  const expected=Number.isSafeInteger(source.expectedRows)&&source.expectedRows>0&&source.expectedRows<=60?source.expectedRows:null;
  if(expected)while(lines.length<expected)lines.push({
    itemId:'',name:'Позиция '+(lines.length+1),lineId:'scan-'+lines.length,sku:'',packages:null,packPrice:null,ocrSource:true,
  });
  if(!lines.length)lines.push({itemId:'',name:'Позиция 1',lineId:'scan-0',packages:null,packPrice:null,ocrSource:true});
  const total=photoOrderTotals(lines);
  const balanced=source.rows.length===lines.length&&source.expectedRows===lines.length&&total!==null&&source.total===Math.round(total*100);
  if(existing&&!balanced){
    onIncomplete?.(existing);
    return existing;
  }
  // Old drafts can predate the manual-edit flag. Do not silently replace
  // a value or a product the user may already have set in such a draft.
  const conflicts=existing&&(existing.lines.length!==lines.length||existing.lines.some((old,i)=>{
    const fresh=lines[i],quantity=num(old.packages),price=num(old.packPrice);
    return quantity!==null&&quantity!==fresh.packages||price!==null&&price!==fresh.packPrice||
      Boolean(old.itemId)&&(old.itemId!==fresh.itemId||Boolean(old.offerId)&&old.offerId!==fresh.offerId);
  }));
  const proposal={orderId:existing?.orderId||'photo-'+crypto.randomUUID(),status:'formed',photoDraft:true,supplier:linkedSuppliers.size===1?[...linkedSuppliers][0]:supplier,
    supplierInvoiceNumber:invoice,createdAt:day?day+'T12:00:00':'',receivedAt:null,paidAt:null,updatedAt:new Date().toISOString(),
    note:existing?.note||'',expectedRows:expected,invoiceAmount:Number.isSafeInteger(source.total)?source.total/100:null,lines,total};
  if(protectedDraft||conflicts){
    onReview?.({proposal,expectedUpdatedAt:existing.updatedAt});
    return existing;
  }
  return storePhotoOrder(proposal);
}
