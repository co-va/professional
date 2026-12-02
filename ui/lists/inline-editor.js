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
export function getInlineSave(host){
  return host?(saveOwners.get(host)||host.querySelector('[data-inline-editor-save]')):null;
}
export function removeInlineSave(host){
  if(!host)return;
  getInlineSave(host)?.remove();
  saveOwners.delete(host);
}
export function mountInlineSave(host){
  if(!host)return null;
  const previous=saveOwners.get(host);
  const save=host.querySelector('[data-inline-editor-save]');
  if(previous&&previous!==save)previous.remove();
  if(!save){saveOwners.delete(host);return null;}
  const body=host.closest('[data-v2-z-body]');
  if(body?.parentElement?.matches('[data-v2-z],[data-v2-z-layer]'))body.insertAdjacentElement('afterend',save);
  saveOwners.set(host,save);
  return save;
}
