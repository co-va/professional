function plain(value){
  if(value==null)return '';
  if(typeof value==='object'){
    if(value.result!=null)return plain(value.result);
    if(value.text!=null)return plain(value.text);
    if(Array.isArray(value.richText))return value.richText.map(plain).join('');
    return '';
  }
  return String(value).trim();
}
const fields=['name','kind','contactName','phone','email','website','note'];
const kinds=['SUPPLIER','MANUFACTURER','DISTRIBUTOR','MARKETPLACE','STORE','OTHER'];
function normalizeDiscount(value){
  if(value==null||String(value).trim()==='')return null;
  const n=Number(String(value).replace(',','.'));
  if(!Number.isFinite(n)||n<0||n>100)throw Error('Скидка должна быть от 0 до 100%.');
  return Math.round(n*10000)/10000;
}
export function planCounterpartyCard({input,mode}){
  if(!['create','update'].includes(mode))throw Error('Некорректное действие контрагента.');
  const out={};
  if(mode==='create'){
    const length={name:160,contactName:160,phone:100,email:254,website:500,note:2000};
    for(const [key,max] of Object.entries(length))out[key]=plain(input?.[key]).slice(0,max);
    if(!out.name)throw Error('Укажите название контрагента');
    out.kind=plain(input?.kind).toUpperCase()||'SUPPLIER';
    if(!kinds.includes(out.kind))throw Error('Неизвестный тип контрагента');
    out.discountPercent=normalizeDiscount(input?.discountPercent);
  }else{
    for(const key of fields)if(Object.hasOwn(input??{},key))
      out[key]=plain(input[key]).slice(0,key==='note'?2000:key==='website'?500:254);
    if(Object.hasOwn(out,'name')&&!out.name)throw Error('Название не может быть пустым');
    if(Object.hasOwn(out,'kind')){
      out.kind=out.kind.toUpperCase();
      if(!kinds.includes(out.kind))throw Error('Неизвестный тип');
    }
    if(Object.hasOwn(input??{},'discountPercent'))out.discountPercent=normalizeDiscount(input.discountPercent);
  }
  return out;
}
export function planCounterpartyActivePriceList({lists}){
  const dated=[...lists].filter(l=>l.parserStatus==='READY').sort((a,b)=>
    String(b.effectiveFrom).localeCompare(String(a.effectiveFrom))||b.revision-a.revision);
  return {id:dated[0]?.id??null};
}
export function planCounterpartyDiscounts({rows,agreement}){
  const grouped=new Map();
  for(const row of rows){
    const percent=Number(row.discountPercent??agreement??0),ids=grouped.get(percent)??[];
    ids.push(row.id);grouped.set(percent,ids);
  }
  return [...grouped].map(([discountPercent,ids])=>({discountPercent,ids}));
}
