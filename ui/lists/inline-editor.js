import { button,BULK_ICON } from '../buttons/index.js';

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
// One fixed slot and one focusable button. The hidden text reserves space
// for both action labels so neighboring icons never move when mode changes.
export function inlineEditorActionMarkup(data){
  return '<span class="ui-inline-editor-action-slot">'+
    '<span class="ui-button ui-button--content-width ui-inline-editor-action-measure" aria-hidden="true">Применить</span>'+
    '<span class="ui-button ui-button--content-width ui-inline-editor-action-measure" aria-hidden="true">Сохранить</span>'+
    button(BULK_ICON,{variant:'secondary',data:data+' data-inline-editor-mode="edit" aria-pressed="false"',aria:'Редактор'})+'</span>';
}

export function syncInlineEditorAction(control,{active=false,selected=false,dirty=false,busy=false,available=true,saveAvailable=available,actionAttribute=''}={}){
  if(!control)return '';
  const mode=dirty?'save':selected?'apply':'edit';
  const label=mode==='save'?'Сохранить':mode==='apply'?'Применить':'Редактор';
  if(control.dataset.inlineEditorMode!==mode){
    control.dataset.inlineEditorMode=mode;
    control.innerHTML=mode==='edit'?BULK_ICON:label;
  }
  control.classList.toggle('ui-button--icon',mode==='edit');
  control.classList.toggle('ui-button--secondary',mode==='edit');
  control.classList.toggle('ui-button--content-width',mode!=='edit');
  control.disabled=busy||!(mode==='save'?saveAvailable:available);
  control.setAttribute('aria-label',label);
  control.title=mode==='edit'&&active?'Выйти из редактора без сохранения':label;
  if(mode==='edit')control.setAttribute('aria-pressed',String(active));else control.removeAttribute('aria-pressed');
  if(mode==='apply')control.setAttribute('aria-haspopup','true');else control.removeAttribute('aria-haspopup');
  if(actionAttribute)control.toggleAttribute(actionAttribute,mode!=='edit');
  return mode;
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
  return '<div class="modal-actions" data-inline-editor-menu-footer>'+button('Редактировать',{disabled,data:'data-inline-editor-enter'})+'</div>';
}
export function prepareInlineEditorAnchor(anchor){if(anchor)anchor.dataset.v2AnchorWidth='420';}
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
export function mountInlineSave(host,{onBulk,bulkLabel='Присвоить значение',bulkVariant='secondary',deleteButton=null}={}){
  if(!host)return null;
  const previous=saveOwners.get(host);
  const save=host.querySelector('[data-inline-editor-save]');
  if(previous&&previous!==save)previous.remove();
  actionOwners.get(host)?.remove();actionOwners.delete(host);
  if(!save){saveOwners.delete(host);return null;}
  const actions=host.ownerDocument.createElement('div');
  actions.setAttribute('data-inline-editor-actions','');
  if(onBulk){
    actions.innerHTML=button(bulkLabel,{variant:bulkVariant,data:'data-inline-editor-bulk hidden'});
    actions.querySelector('[data-inline-editor-bulk]')?.addEventListener('click',event=>onBulk(event.currentTarget));
  }
  if(deleteButton){actions.setAttribute('data-inline-editor-selection-actions','');actions.prepend(deleteButton);}
  actions.append(save);
  host.after(actions);
  saveOwners.set(host,save);actionOwners.set(host,actions);
  return save;
}

// Existing native DataTable remains the owner of all rows. This shared
// adapter adds only the compact mobile identity/overflow presentation.
export function mobileInlineTableMarkup(table,{showMore=true}={}){
  return '<div class="stock-mobile-table-frame">'+table.replace('<div ', '<div data-stock-mobile-table-scroll data-v2-layer-gesture-ignore ')+
    (showMore?'<span class="stock-mobile-table-more" aria-hidden="true" hidden>›</span>':'')+
    '<div class="stock-mobile-table-progress" aria-hidden="true" hidden><span></span></div></div>';
}
export function syncMobileInlineTableScroll(host,previousLeft=0,previousTop=0,{columnWidths={}}={}){
  const rail=host?.querySelector('[data-stock-mobile-table-scroll]');
  if(!rail)return;
  const frame=rail.parentElement,more=frame.querySelector('.stock-mobile-table-more'),progress=frame.querySelector('.stock-mobile-table-progress'),thumb=progress.firstElementChild;
  const table=rail.querySelector('table'),columns=[...(table?.querySelectorAll('colgroup>col')||[])];
  const headers=[...(table?.querySelectorAll('thead th')||[])];
  let lastAvailable=0;
  const layout=()=>{
    if(!rail.isConnected||!table||!columns.length||rail.clientWidth<=0)return;
    const available=rail.clientWidth;
    // Keyboard changes height, not column geometry. Avoid rewriting the
    // same widths on height-only ResizeObserver events during native focus.
    if(available===lastAvailable)return;
    lastAvailable=available;
    const configuredWidths=typeof columnWidths==='function'?columnWidths(available):columnWidths;
    const preferredIdentity=configuredWidths.identity;
    const identity=Number.isFinite(preferredIdentity)&&preferredIdentity>0?preferredIdentity:Math.max(100,Math.round(available/3));
    const field=Math.max(136,available-36-identity);
    rail.style.setProperty('--mobile-editor-viewport',available+'px');
    rail.style.setProperty('--mobile-editor-identity',identity+'px');
    const widths=columns.map((col,i)=>{
      const key=col.dataset.tableColumn||headers[i]?.dataset.tableColumn;
      const configured=configuredWidths[key];
      const width=key==='select'?36:key==='identity'?identity:Number.isFinite(configured)&&configured>0?configured:field;
      col.style.width=width+'px';
      return width;
    });
    table.style.width=widths.reduce((sum,w)=>sum+w,0)+'px';
  };
  const sync=()=>{
    if(!rail.isConnected)return;
    const max=Math.max(0,rail.scrollWidth-rail.clientWidth);
    const left=Math.max(0,Math.min(max,rail.scrollLeft));
    const overflow=max>1;if(more)more.hidden=!overflow||left>=max-1;progress.hidden=!overflow;
    thumb.style.width=(100*rail.clientWidth/Math.max(1,rail.scrollWidth))+'%';
    thumb.style.left=(100*left/Math.max(1,rail.scrollWidth))+'%';
  };
  layout();rail.scrollLeft=previousLeft;rail.scrollTop=previousTop;rail.addEventListener('scroll',sync,{passive:true});sync();requestAnimationFrame(()=>{layout();sync();});
  if(typeof ResizeObserver==='function'){const observer=new ResizeObserver(()=>{if(!rail.isConnected){observer.disconnect();return;}layout();sync();});observer.observe(rail);}
}

// Desktop table navigation only: the domain's existing input/change handlers
// own drafts, validation and saving. Enter must never submit a form.
const enterOwners=new WeakMap();
const enterField='input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="file"]):not([type="range"]):not([type="color"])';
function enterAvailable(input){
  return input.matches(enterField)&&!input.disabled&&!input.readOnly
    &&!input.closest('[hidden],[inert],[aria-hidden="true"]')
    &&input.getClientRects().length>0
    &&input.ownerDocument.defaultView.getComputedStyle(input).visibility==='visible';
}
export function bindDesktopTableEnter(host,{fieldKey,enabled=()=>true,rowSelector='tr'}={}){
  if(!host||typeof fieldKey!=='function')return ()=>{};
  enterOwners.get(host)?.();
  const onKey=event=>{
    if(event.key!=='Enter'||event.defaultPrevented||event.isComposing||event.keyCode===229
      ||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||!enabled())return;
    const input=event.target;
    if(!input?.matches?.(enterField)||!enterAvailable(input))return;
    const key=fieldKey(input),row=input.closest(rowSelector);
    if(key==null||!row||!host.contains(row))return;
    event.preventDefault();
    event.stopPropagation();
    const rows=[...host.querySelectorAll(rowSelector)];
    for(const nextRow of rows.slice(rows.indexOf(row)+1)){
      const next=[...nextRow.querySelectorAll(enterField)].find(candidate=>
        candidate.closest(rowSelector)===nextRow&&fieldKey(candidate)===key&&enterAvailable(candidate));
      if(!next)continue;
      next.focus();
      // Text is selected so the next typed code replaces rather than appends.
      next.select?.();
      return;
    }
  };
  host.addEventListener('keydown',onKey);
  const dispose=()=>{host.removeEventListener('keydown',onKey);if(enterOwners.get(host)===dispose)enterOwners.delete(host);};
  enterOwners.set(host,dispose);
  return dispose;
}
