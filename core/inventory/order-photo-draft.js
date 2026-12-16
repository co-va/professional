import {openNotice} from '../../ui/ui.js';
import {getAuthToken} from '../auth.js';
import {readInvoicePhoto} from './photo-ocr-client.js';

const loading=new WeakMap();

// The upload owns only processing status. Its result goes to Orders, never
// to a second position editor.
export async function openOrderPhotoDraft(root,file,{onReady}={}){
  loading.get(root)?.abort();
  const ctrl=new AbortController(),token=getAuthToken();
  loading.set(root,ctrl);
  const marker=document.createElement('p');
  marker.setAttribute('role','status');
  marker.setAttribute('data-photo-order-loading','');
  marker.textContent='Распознаём фото…';
  root.querySelector('[data-photo-order-loading]')?.remove();
  const list=root.querySelector('[data-inventory-orders-list]');
  if(list)list.before(marker);else root.prepend(marker);
  try{
    const draft=await readInvoicePhoto(file,ctrl.signal);
    if(!marker.isConnected||ctrl.signal.aborted||token!==getAuthToken())return;
    if(!draft.number&&!draft.supplier&&!draft.rows.length)
      return openNotice({title:'Чек с фото',message:'Не удалось разобрать реквизиты или позиции. Выбери более чёткое фото.'});
    marker.textContent='Сверяем позиции с каталогом…';
    await onReady?.(draft,{signal:ctrl.signal});
  }catch(error){
    if(marker.isConnected&&error?.name!=='AbortError')
      openNotice({title:'Чек с фото',message:error?.message||'Не удалось прочитать фото.'});
  }finally{
    marker.remove();
    if(loading.get(root)===ctrl)loading.delete(root);
  }
}
