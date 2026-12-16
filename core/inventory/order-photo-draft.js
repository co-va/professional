import {button, columnLayout, escapeHtml, field, modal, mountModal} from '../../ui/ui.js';
import {getAuthToken} from '../auth.js';
import {getInventoryItems} from './data.js';

const rowLimit=60;
const amount=value=>String(value??'').trim().replace(/\s/g,'').replace(',','.');
const dateLabel=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')?value.split('-').reverse().join('.'):'';
function strictDay(value){
  const s=String(value||'').trim();
  const match=s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  const day=match?match[3]+'-'+match[2]+'-'+match[1]:s;
  return /^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day?day:'';
}
async function inspect(file,token,signal){
  if(Number(file.size)>4*1024*1024||typeof file.dataUrl!=='string'||
    !/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(file.dataUrl))
    throw Error('Выберите фото JPG или PNG до 4 МБ.');
  const result=await fetch('/api/professional/inventory/invoice-photo',{
    method:'POST',credentials:'omit',cache:'no-store',signal,
    headers:{authorization:'Bearer '+token,'content-type':'application/json'},
    body:JSON.stringify({photo:file.dataUrl}),
  });
  const body=await result.json().catch(()=>({}));
  if(result.status===404||result.status===405)throw Error('Распознавание фото пока не подключено в этой версии.');
  if(!result.ok)throw Error(typeof body.message==='string'?body.message:'Не удалось распознать фото.');
  if(!Array.isArray(body.draft?.rows))throw Error('Не удалось получить черновик.');
  return body.draft;
}
export async function openOrderPhotoDraft(root,file,{verify}={}){
  const layer=mountModal(root,modal('<div data-order-photo-content aria-live="polite">Читаем счёт…</div>',
    {title:'Счёт с фото',variant:'q',surface:'app'}));
  if(!layer)return;
  const host=layer.querySelector('[data-order-photo-content]'),token=getAuthToken();
  const ctrl=new AbortController(),close=layer.v2Close;
  layer.v2Close=()=>{ctrl.abort();close?.();};
  let draft;
  try{draft=await inspect(file,token,ctrl.signal);}
  catch(error){if(host.isConnected&&error?.name!=='AbortError')host.textContent=error.message||'Не удалось прочитать фото.';return;}
  if(!host.isConnected||token!==getAuthToken())return;
  const cell=(label,name,value,mode)=>field({label,name,value:value??'',...(mode?{inputmode:mode}:{})});
  const row=({article='',name='',packages=null,price=null,articleSuggestions=[]}={},idx=0)=>'<div data-order-photo-row>'
    +'<div class="ui-header-actions">'+escapeHtml('Позиция '+(idx+1))+button('Удалить',{data:'data-photo-remove',variant:'secondary'})+'</div>'
    +columnLayout([cell('Артикул','article',article),cell('Наименование','name',name)])
    +(!article&&articleSuggestions.length?'<p>'+escapeHtml('Возможный артикул: '+articleSuggestions.slice(0,2).join(' / '))+'</p>':'')
    +columnLayout([cell('Количество','packages',packages,'numeric'),cell('Цена по счёту, ₽','price',price,'decimal')])+'</div>';
  const stock=getInventoryItems();
  const normalized=value=>String(value??'').trim().toUpperCase();
  const list=draft.rows.slice(0,rowLimit).map(line=>{
    const article=normalized(line.article)||normalized(line.name).match(/^[A-Z]{2,}[A-Z0-9/-]*\d[A-Z0-9/-]*(?=\s|$)/)?.[0]||'';
    const candidates=[...new Set([article,...(line.articleSuggestions||[]).map(normalized)].filter(Boolean))];
    const matched=stock.filter(item=>item.sku&&candidates.includes(normalized(item.sku))||
      (item.supplierOffers||[]).some(offer=>offer.supplierSku&&candidates.includes(normalized(offer.supplierSku))));
    if(matched.length!==1)return line;
    const match=matched[0], exact=[match.sku,...(match.supplierOffers||[]).map(offer=>offer.supplierSku)].map(normalized);
    const exactCandidates=candidates.filter(x=>exact.includes(x));
    return exactCandidates.length===1?{...line,article:exactCandidates[0],name:match.name}:line;
  });
  host.innerHTML='<p>Сверьте реквизиты и позиции с фото. Цена уже со скидкой. Оплата и остатки не меняются.</p>'
    +'<details><summary>Открыть исходное фото</summary><img alt="Фото счёта" width="100%" src="'+escapeHtml(file.dataUrl)+'"></details>'
    +'<form data-order-photo-form class="form-grid">'
    +cell('Поставщик','supplier',draft.supplier)+columnLayout([cell('Дата счёта','date',dateLabel(draft.date)),cell('Номер счёта','number',draft.number)])
    +columnLayout([cell('Позиций в счёте','expected',draft.expectedRows,'numeric'),cell('Сумма в счёте, ₽','total',draft.total==null?'':draft.total/100,'decimal')])
    +'<div data-order-photo-rows>'+((list.length?list:[{}]).map(row).join(''))+'</div>'
    +button('+ Позиция',{data:'data-photo-add',variant:'secondary',className:'ui-button--content-width'})
    +button('Проверить заказ',{type:'submit',className:'ui-button--content-width'})
    +'<p data-order-photo-error aria-live="polite"></p></form><div data-order-photo-result></div>';
  const form=host.querySelector('form'), rows=host.querySelector('[data-order-photo-rows]');
  const info=host.querySelector('[data-order-photo-error]'), result=host.querySelector('[data-order-photo-result]');
  const clear=()=>{info.textContent='';result.replaceChildren();};
  form.addEventListener('input',clear);
  form.addEventListener('click',e=>{
    if(e.target.closest('[data-photo-remove]')){e.target.closest('[data-order-photo-row]')?.remove();clear();}
    if(e.target.closest('[data-photo-add]')&&rows.children.length<rowLimit){rows.insertAdjacentHTML('beforeend',row({},rows.children.length));clear();}
  });
  form.addEventListener('submit',async e=>{
    e.preventDefault();clear();if(token!==getAuthToken())return;
    const x=new FormData(form), supplier=String(x.get('supplier')||'').trim(),date=strictDay(x.get('date')), invoice=String(x.get('number')||'').trim();
    if(!date||!supplier){info.textContent='Укажите поставщика и дату счёта.';return;}
    const lines=[...rows.querySelectorAll('[data-order-photo-row]')].map(node=>{
      const val=n=>node.querySelector('[name="'+n+'"]')?.value?.trim()||'';
      return {code:'',article:val('article'),name:val('name'),packages:Number(amount(val('packages'))),price:val('price')?Number(amount(val('price'))):null};
    });
    if(!lines.length||lines.some(r=>!r.article&&!r.name||!Number.isSafeInteger(r.packages)||r.packages<1||
      r.price!=null&&(!Number.isFinite(r.price)||r.price<0))){
      info.textContent='Для каждой позиции проверьте артикул или название и количество.';return;
    }
    const count=String(x.get('expected')||'').trim();
    if((draft.expectedRows!=null&&!count)||(count&&Number(count)!==lines.length)){info.textContent='Количество строк не совпадает со счётом.';return;}
    const total=amount(x.get('total'));
    if(draft.total!=null&&!total){info.textContent='Укажите итог со счёта для сверки.';return;}
    if(total&&(!Number.isFinite(Number(total))||lines.some(r=>r.price===null)||
      lines.reduce((sum,r)=>sum+Math.round(r.price*100)*r.packages,0)!==Math.round(Number(total)*100))){
      info.textContent='Сумма строк не совпадает со счётом. Проверьте цены и количество.';return;
    }
    const order={group:'1',date,supplier,invoice,paid:'',wallet:'',received:'',note:'',lines};
    const checkpoint=document.createElement('div');
    checkpoint.textContent='Черновик проверен. Оплата и поступление не записаны.';
    result.replaceChildren(checkpoint);
    try{await verify?.(order,checkpoint,layer);}
    catch(error){if(checkpoint.isConnected)checkpoint.textContent=error.message||'Не удалось проверить сохранение заказа.';}
  });
}
