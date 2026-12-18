import { desktopExcelActionLabel } from '../../ui/buttons/index.js';
import { button, modal, mountModal, select, segmentControl, initSegmentControls, selectFile } from '../../ui/ui.js';
import { isV2DesktopWorkspace } from '../../ui/v2/geometry.js';

export function openTransferMenu(root, {actions, anchor=null, desktop=false, prefix, onError}) {
  const markup='<div class="'+(desktop?'people-action-menu':'modal-actions')+'">'+actions.map(action=>
    button(desktop?desktopExcelActionLabel(action.id,action.label):action.label,{
      type:'button',variant:'secondary',data:prefix+action.id,
    })).join('')+'</div>';
  const layer=mountModal(anchor||root,modal(markup,{
    title:'Excel',variant:'x',surface:'app',xRole:'action',className:desktop?'people-action-popup':'',
  }));
  if(!layer)return null;
  for(const action of actions)layer.querySelector('['+prefix+action.id+']')?.addEventListener('click',()=>{
    layer.v2Close?.();
    // Start the file picker in the original click, not after an await.
    try{Promise.resolve(action.run()).catch(onError);}
    catch(error){onError(error);}
  });
  return layer;
}

export function openTransferExport(root,{formDataAttribute,exportFile,onError,description=''}) {
  const desktop=isV2DesktopWorkspace(root.closest('[data-v2-app]'));
  const formats=[{value:'xlsx',label:'Excel'},{value:'csv',label:'CSV'}];
  const options={name:'format',value:'xlsx',aria:'Формат выгрузки'};
  const content='<form class="form-grid" '+formDataAttribute+'>'
    +(desktop?select({...options,options:formats}):segmentControl(formats,options))
    +description+button('Выгрузить',{type:'submit'})+'</form>';
  const layer=mountModal(root,modal(content,{title:'Выгрузка',variant:'x',surface:'app',xRole:'action'}));
  if(!layer)return null;
  if(!desktop)initSegmentControls(layer);
  const form=layer.querySelector('['+formDataAttribute+']');
  let busy=false;
  form?.addEventListener('submit',async event=>{
    event.preventDefault();
    if(busy)return;
    const submit=form.querySelector('button[type="submit"]');
    busy=true;if(submit)submit.disabled=true;
    try{
      await exportFile(String(new FormData(form).get('format')||'xlsx'));
      layer.v2Close?.();
    }catch(error){onError(error);}
    finally{busy=false;if(submit)submit.disabled=false;}
  });
  return layer;
}

export function confirmTransferTemplate(root,{downloadFile,onError}) {
  const layer=mountModal(root,modal('<div class="modal-title"><h2>Скачать шаблон?</h2></div>'
    +'<div class="modal-actions">'
    +button('Скачать',{data:'data-template-download'})
    +button('Отмена',{variant:'secondary',data:'data-template-cancel'})
    +'</div>',{title:'Скачать шаблон',variant:'x',surface:'app'}));
  if(!layer)return null;
  const download=layer.querySelector('[data-template-download]');
  const cancel=layer.querySelector('[data-template-cancel]');
  let busy=false;
  cancel?.addEventListener('click',()=>{if(!busy)layer.v2Close?.();});
  download?.addEventListener('click',async()=>{
    if(busy)return;
    busy=true;download.disabled=true;if(cancel)cancel.disabled=true;
    try{await downloadFile();layer.v2Close?.();}
    catch(error){onError(error);}
    finally{busy=false;if(download.isConnected)download.disabled=false;if(cancel?.isConnected)cancel.disabled=false;}
  });
  return layer;
}

export async function chooseTransferFile() {
  const file=await selectFile({accept:'.xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv'});
  if(!file)return null;
  if(!/\.(xlsx|csv)$/i.test(String(file.name||''))||Number(file.size)>25*1024*1024)
    throw new Error('Выберите Excel или CSV размером до 25 МБ');
  return file;
}
