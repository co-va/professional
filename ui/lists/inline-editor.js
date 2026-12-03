import { button } from '../buttons/index.js';

// Shared inline editor: each entity has one map of {original,value} entries.
// Domain adapters provide equality, original values and any domain metadata.
export function inlineDraftValue(drafts,id,field,readOriginal){
  return drafts.get(id)?.get(field)?.value??readOriginal();
}
export function setInlineDraft(drafts,id,field,value,{readOriginal,equal,retain=false,metadata=()=>({})}){
  let fields=drafts.get(id);
  const old=fields?.get(field),original=old?old.original:readOriginal();
  if(equal(value,original)&&!retain){
    fields?.delete(field);if(!fields?.size)drafts.delete(id);
  }else{
    if(!fields){fields=new Map();drafts.set(id,fields);}
    fields.set(field,{...metadata(old),original,value});
  }
}
export function syncInlineDirtyCells(host,drafts,{selector,identity,dirtyAttribute,special}){
  host?.querySelectorAll(selector).forEach(cell=>{
    const {id,field}=identity(cell),fields=drafts.get(id);
    if(special?.(cell,fields))return;
    cell.toggleAttribute(dirtyAttribute,Boolean(fields?.has(field)));
  });
}
export function syncInlineEditor({host,save,toggle,active,busy,dirty,selected,pressed=selected,available=true,saveAvailable=available,selectedTitle,editingAttribute,dirtyAttribute}){
  if(save){save.hidden=!active||!dirty;save.disabled=busy||!saveAvailable;}
  if(toggle){
    toggle.hidden=false;toggle.disabled=busy||!available;
    toggle.setAttribute('aria-pressed',String(Boolean(pressed)));
    toggle.title=selected?selectedTitle:active?'Выйти из редактора без сохранения':'Редактор';
    toggle.setAttribute('aria-label',toggle.title);
  }
  host?.toggleAttribute(editingAttribute,active);
  host?.toggleAttribute(dirtyAttribute,active&&dirty);
}
export function inlineSaveMarkup(data){
  return button('Сохранить',{data:data+' data-inline-editor-save hidden'});
}
export function syncInlineSelection(all,total,selected,{disableEmpty=false}={}){
  if(!all)return;
  if(disableEmpty)all.disabled=!total;
  all.checked=total>0&&selected===total;
  all.indeterminate=selected>0&&!all.checked;
}

const saveOwners=new WeakMap();
const actionOwners=new WeakMap();

// One anchored menu footer for table editors; domain owners keep their own field rules.
export function inlineEditorMenuFooter({disabled=false}={}){
  return '<div class="modal-actions">'+button('Редактировать',{disabled,data:'data-inline-editor-enter'})+'</div>';
}
export function bindInlineEditorEnter(popup,onEnter){
  popup?.querySelector('[data-inline-editor-enter]')?.addEventListener('click',()=>onEnter(popup));
}
export function getInlineBulk(host){return actionOwners.get(host)?.querySelector('[data-inline-editor-bulk]')||null;}
export function syncInlineBulk(host,{visible,busy=false}={}){
  const bulk=getInlineBulk(host);
  if(bulk){bulk.hidden=!visible;bulk.disabled=busy;}
}
export function getInlineSave(host){
  return host?(saveOwners.get(host)||host.querySelector('[data-inline-editor-save]')):null;
}
export function removeInlineSave(host){
  if(!host)return;
  getInlineSave(host)?.remove();
  actionOwners.get(host)?.remove();actionOwners.delete(host);
  saveOwners.delete(host);
}
export function mountInlineSave(host,{onBulk,bulkLabel='Присвоить значение'}={}){
  if(!host)return null;
  const previous=saveOwners.get(host);
  const save=host.querySelector('[data-inline-editor-save]');
  if(previous&&previous!==save)previous.remove();
  actionOwners.get(host)?.remove();actionOwners.delete(host);
  if(!save){saveOwners.delete(host);return null;}
  const actions=host.ownerDocument.createElement('div');
  actions.setAttribute('data-inline-editor-actions','');
  if(onBulk){
    actions.innerHTML=button(bulkLabel,{variant:'secondary',data:'data-inline-editor-bulk hidden'});
    actions.querySelector('[data-inline-editor-bulk]')?.addEventListener('click',event=>onBulk(event.currentTarget));
  }
  actions.append(save);
  host.after(actions);
  saveOwners.set(host,save);actionOwners.set(host,actions);
  return save;
}

// Existing native DataTable remains the owner of all rows. This shared
// adapter adds only the compact mobile identity/overflow presentation.
export function mobileInlineTableMarkup(table){
  return '<div class="stock-mobile-table-frame">'+table.replace('<div ', '<div data-stock-mobile-table-scroll data-v2-layer-gesture-ignore ')+'<span class="stock-mobile-table-more" aria-hidden="true" hidden>›</span><div class="stock-mobile-table-progress" aria-hidden="true" hidden><span></span></div></div>';
}
export function syncMobileInlineTableScroll(host,previousLeft=0){
  const rail=host?.querySelector('[data-stock-mobile-table-scroll]');
  if(!rail)return;
  const frame=rail.parentElement,more=frame.querySelector('.stock-mobile-table-more'),progress=frame.querySelector('.stock-mobile-table-progress'),thumb=progress.firstElementChild;
  const sync=()=>{
    if(!rail.isConnected)return;
    const max=Math.max(0,rail.scrollWidth-rail.clientWidth);
    const overflow=max>1;more.hidden=!overflow||rail.scrollLeft>=max-1;progress.hidden=!overflow;
    thumb.style.width=(100*rail.clientWidth/Math.max(1,rail.scrollWidth))+'%';
    thumb.style.left=(100*rail.scrollLeft/Math.max(1,rail.scrollWidth))+'%';
  };
  rail.scrollLeft=previousLeft;rail.addEventListener('scroll',sync,{passive:true});sync();requestAnimationFrame(sync);
}
