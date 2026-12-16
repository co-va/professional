import { button, modal, mountModal } from '../../ui/ui.js';
import { apiRequest } from '../auth.js';

async function orderExportFile(orderId, orderNumber, format, stage) {
  const response = await apiRequest(
    '/inventory/orders/' + encodeURIComponent(orderId) + '/export/' + format + (stage===undefined?'':'?stage='+encodeURIComponent(stage)),
    { timeoutMs: 60000 },
  );
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(Array.isArray(error.message)
      ? error.message.join(', ')
      : error.message || 'Не удалось выгрузить заказ.');
  }
  const blob = await response.blob();
  if (!blob.size) throw new Error('Получен пустой файл заказа.');
  return new File([blob], 'zakaz_' + String(orderNumber || 'order') + '.' + format, {
    type: format === 'pdf' ? 'application/pdf'
      : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

function saveOrderExportFile(file) {
  if (!file) return;
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Order documents go to a recipient, not to the catalog import/export menu.
export const ORDER_SHARE_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3m-4 4 4-4 4 4M7 10H5v11h14V10h-2"/></svg>';

export function openInventoryOrderExportMenu(anchor, orderId, orderNumber, stage) {
  const panel=mountModal(anchor,modal('<div class="people-action-menu">'+
    button('PDF',{variant:'secondary',data:'data-order-export-format="pdf"'})+
    button('Excel',{variant:'secondary',data:'data-order-export-format="xlsx"'})+
    '<p role="status" data-order-export-error hidden></p></div>',
    {variant:'x',xRole:'action',title:'Поделиться',surface:'app',className:'people-action-popup'}));
  if(!panel)return null;
  const controls=[...panel.querySelectorAll('[data-order-export-format]')];
  const status=panel.querySelector('[data-order-export-error]');
  const files=new Map(),pending=new Map();
  const nativeShare=typeof navigator.share==='function'&&typeof navigator.canShare==='function';
  let busy=false;
  const getFile=format=>{
    if(files.has(format))return Promise.resolve(files.get(format));
    if(!pending.has(format))pending.set(format,orderExportFile(orderId,orderNumber,format,stage)
      .then(file=>{files.set(format,file);return file;}).finally(()=>pending.delete(format)));
    return pending.get(format);
  };
  const showError=message=>{status.textContent=message;status.hidden=!message;};
  for(const control of controls){
    const format=control.dataset.orderExportFormat;
    if(nativeShare){
      // Safari requires a tap on a ready file to open the native share sheet.
      control.disabled=true;
      void getFile(format).catch(()=>{}).finally(()=>{if(panel.isConnected&&!busy)control.disabled=false;});
    }
    control.addEventListener('click',async()=>{
      if(busy)return;
      busy=true;showError('');
      controls.forEach(button=>button.disabled=true);
      try{
        const ready=files.get(format);
        if(ready&&nativeShare&&navigator.canShare({files:[ready]})){
          await navigator.share({title:'Заказ № '+orderNumber,files:[ready]});
        }else{
          const file=ready||await getFile(format);
          if(!panel.isConnected)return;
          if(!ready&&nativeShare&&navigator.canShare({files:[file]})){
            showError('Файл готов. Нажмите на формат ещё раз.');
            return;
          }
          saveOrderExportFile(file);
        }
        panel.v2Close?.();
      }catch(error){
        if(panel.isConnected&&error?.name!=='AbortError')showError(String(error?.message||'Не удалось открыть файл.'));
      }finally{
        busy=false;
        for(const button of controls)button.disabled=pending.has(button.dataset.orderExportFormat);
      }
    });
  }
  return panel;
}

// Native iOS sharing requires a fresh user click AFTER the authenticated
// document has been downloaded. Never call navigator.share from a fetch
// completion callback (the browser may have lost transient activation).
export function openInventoryOrderExport(root, orderId, orderNumber) {
  const markup = '<div class="form-grid" data-inventory-order-export>' +
    button('PDF', { variant: 'outline', data: 'data-inventory-order-export-format="pdf"' }) +
    button('Excel', { variant: 'outline', data: 'data-inventory-order-export-format="xlsx"' }) +
    '<p data-inventory-order-export-status role="status"></p>' +
    '<div data-inventory-order-export-ready hidden>' +
      button('Поделиться', { variant: 'outline', data: 'data-inventory-order-export-share' }) +
      button('Сохранить файл', { variant: 'outline', data: 'data-inventory-order-export-save' }) +
    '</div>' +
  '</div>';
  const layer = mountModal(root, modal(markup, { variant: 'q', title: 'Выгрузить заказ' }));
  if (!layer) return null;

  const status = layer.querySelector('[data-inventory-order-export-status]');
  const ready = layer.querySelector('[data-inventory-order-export-ready]');
  const share = layer.querySelector('[data-inventory-order-export-share]');
  const save = layer.querySelector('[data-inventory-order-export-save]');
  const formats = [...layer.querySelectorAll('[data-inventory-order-export-format]')];
  let file = null;
  let busy = false;



  const shareSupported = data => typeof navigator !== 'undefined'
    && typeof navigator.share === 'function'
    && typeof navigator.canShare === 'function'
    && navigator.canShare({ files: [data] });

  const updateReady = () => {
    ready.hidden = !file;
    share.hidden = !file || !shareSupported(file);
    save.hidden = !file;
  };
  formats.forEach(control => control.addEventListener('click', async () => {
    if (busy) return;
    const format = control.dataset.inventoryOrderExportFormat;
    if (format !== 'pdf' && format !== 'xlsx') return;
    busy = true;
    file = null;
    updateReady();
    formats.forEach(item => { item.disabled = true; });
    status.textContent = 'Подготавливается ' + (format === 'pdf' ? 'PDF' : 'Excel') + '…';
    try {
      file = await orderExportFile(orderId, orderNumber, format);
      status.textContent = (format === 'pdf' ? 'PDF' : 'Excel') + ' готов.';
      updateReady();
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Не удалось подготовить файл.';
    } finally {
      busy = false;
      formats.forEach(item => { item.disabled = false; });
    }
  }));

  share.addEventListener('click', async () => {
    if (!file || !shareSupported(file)) return;
    try {
      await navigator.share({ title: 'Заказ № ' + orderNumber, files: [file] });
    } catch (error) {
      // "Отмена" in the native share sheet is not an application error.
      if (error?.name !== 'AbortError') {
        status.textContent = 'Не удалось открыть «Поделиться». Используйте «Сохранить файл».';
      }
    }
  });
  save.addEventListener('click', () => saveOrderExportFile(file));
  updateReady();
  return layer;
}
