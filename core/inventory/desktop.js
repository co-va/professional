import {createTableGroupDisclosure,syncTableGroupVisibility} from '../../ui/page/page.js';
// Inventory Desktop presentation only; existing shared UI owns geometry.
import {button,compactButton,dataTable,escapeHtml,initDatePickers,modal,mountModal,setV2ZHeaderRows} from '../../ui/ui.js';
import {isV2DesktopWorkspace} from '../../ui/v2/geometry.js';
import {compactCheck,sortGroupingSection} from '../../ui/selection/check-list.js';
import {stockGroupTree,sortedStockChildren,stockCriterionLevel,stockCriterionColor,stockColorStyle} from './grouping.js';
import {getInventoryCriteria} from './data.js';
export const inventoryDesktop=root=>isV2DesktopWorkspace(root?.closest('[data-v2-app]'));
export function inventoryDesktopHeader(root,title,left='',actions=[],{context='',leading='',listToolbar=false}={}){
 if(!inventoryDesktop(root))return null;
 const query=actions.filter(a=>['filter','sort'].includes(a.kind));
 const useListToolbar=listToolbar||query.length>0;
 const actionMarkup=a=>a.markup||(a.kind?compactButton({kind:a.kind,className:a.className||'',data:a.data+' title="'+escapeHtml(a.aria||'')+'"'+(a.popup===false?'':' aria-haspopup="dialog"')+' aria-pressed="false"',aria:a.aria}):button(a.label,{variant:a.variant||'secondary',className:a.className||'',data:a.data+' title="'+escapeHtml(a.aria||'')+'"',aria:a.aria||''}));
 const right=actions.filter(a=>!query.includes(a)).map(a=>useListToolbar&&!a.kind?actionMarkup({...a,className:a.className?.includes('v2-desktop-tool-primary')?'people-desktop-icon people-desktop-add':a.className?.includes('v2-desktop-tool-icon')?'people-desktop-icon':a.className}):actionMarkup(a)).join('');
 const search=left.startsWith('<div class="ui-search-field">')?left.slice('<div class="ui-search-field">'.length,-6):left;
 const html=useListToolbar
  ?'<section data-people-desktop-toolbar><div class="people-desktop-tools">'+(leading?'<div class="people-desktop-actions people-desktop-query-tools">'+leading+'</div>':'')+search+
    (query.length?'<div class="people-desktop-actions people-desktop-query-tools">'+query.map(actionMarkup).join('')+'</div>':'')+
    '<div class="people-desktop-actions people-desktop-actions--right">'+(context?'<div class="v2-desktop-tool-context">'+context+'</div>':'')+right+'</div></div></section>'
  :'<div class="v2-desktop-tool-row"><div class="v2-desktop-tool-context">'+left+'</div><div class="v2-desktop-tool-actions">'+right+'</div></div>';
 const [row]=setV2ZHeaderRows(root,[html],{desktopTitle:title});
 return row||null;
}
export function inventoryDesktopSort(anchor,options,value,onChange,grouping=null){
 const popup=mountModal(anchor,modal('<div class="people-action-menu">'+(grouping?sortGroupingSection(grouping.items):'')+options.map(o=>button(escapeHtml(o.label),{variant:'secondary',data:'data-inventory-sort-choice="'+escapeHtml(o.value)+'" aria-pressed="'+(value===o.value)+'"'})).join('')+'</div>',{variant:'x',title:'Сортировка',surface:'app',xRole:'action',className:'people-action-popup people-sort-popup'}));
 if(grouping)popup?.querySelectorAll('.sort-grouping-options input[type="checkbox"]').forEach((control,index)=>control.addEventListener('change',()=>grouping.onChange(index,control.checked)));
 popup?.querySelectorAll('[data-inventory-sort-choice]').forEach(control=>control.addEventListener('click',()=>{onChange(control.dataset.inventorySortChoice);popup.v2Close?.();}));
}
export function inventoryDesktopFilter(anchor,values,fields,onChange){
 const initial=Object.fromEntries(Object.keys(values).map(k=>[k,'']));
 let state={...values};
 const markup='<div data-inventory-filter-fields>'+fields(state)+'</div><p class="form-error" data-inventory-filter-error hidden></p><div class="ui-header-actions" data-inventory-filter-reset'+(Object.values(state).some(Boolean)?'':' hidden')+'>'+button('Сбросить',{variant:'secondary',className:'ui-button--content-width',data:'data-inventory-filter-clear'})+'</div>';
 const popup=mountModal(anchor,modal(markup,{variant:'x',title:'Фильтр',surface:'app',className:'people-action-popup people-filter-popup'}));
 if(!popup)return;
 const reset=popup.querySelector('[data-inventory-filter-reset]');
 const host=popup.querySelector('[data-inventory-filter-fields]');
 initDatePickers(host);
 const error=popup.querySelector('[data-inventory-filter-error]');
 const sync=()=>{reset.hidden=!Object.values(state).some(Boolean);const invalidDate=Boolean(state.from&&state.to&&state.from>state.to);const invalidRange=[['priceMin','priceMax'],['amountMin','amountMax'],['min','max']].some(([lo,hi])=>state[lo]!=null&&state[lo]!==''&&state[hi]!=null&&state[hi]!==''&&Number(state[lo])>Number(state[hi]));const invalid=invalidDate||invalidRange;error.hidden=!invalid;error.textContent=invalidDate?'Начальная дата позже конечной.':invalidRange?'Минимальное значение больше максимального.':'';if(invalid)return;anchor.setAttribute('aria-pressed',String(!reset.hidden));onChange({...state});};
 popup.addEventListener('change',event=>{
  const key=event.target?.name;
  if(!Object.prototype.hasOwnProperty.call(state,key))return;
  state[key]=String(event.target.value||'');sync();
 });
 popup.querySelector('[data-inventory-filter-clear]')?.addEventListener('click',()=>{
  state={...initial};host.innerHTML=fields(state);initDatePickers(host);sync();
 });
}
export function inventoryTable(rows,columns,caption,{columnLayout=false,headerless=false}={}){
 return dataTable({compact:true,caption,rows,columnLayout,headerless,columns:columns.map(c=>({...c,sortable:false}))})
  .replace('<div class="ui-data-table','<div data-inventory-table class="ui-data-table');
}
export function inventoryRowButton(label,attribute,id){
 return '<button type="button" '+attribute+'="'+escapeHtml(id)+'" aria-label="'+escapeHtml(label)+'">'+escapeHtml(label)+'</button>';
}
export function bindInventoryTableRows(host,selector,open){
 host?.querySelectorAll(selector).forEach(button=>{
  const tr=button.closest('tr');
  (tr||button).addEventListener('click',event=>{
   if(event.target.closest('[data-stock-item-check],[data-reorder-handle],[data-table-column="select"]'))return;
   open(button);
  });
 });
}

// Shared native table hierarchy, originally owned by the stock table.
export function applyInventoryTableHierarchy(host,items,levels,expanded,selected,{rowSelector='[data-stock-item-check]',rowId=control=>control.dataset.stockItemCheck,groupAttribute='data-stock-group-check',openAll=false,countColumns=1,fullWidthGroup=false,selectGroups=true,levelFor=criterion=>stockCriterionLevel(criterion,levels)}={}){
  const body=host?.querySelector('tbody');
  const membership=new Map();
  if(!body)return membership;
  const byId=new Map([...body.querySelectorAll(rowSelector)].map(control=>[String(rowId(control)),control.closest('tr')]));
  const criteria=levels,tree=stockGroupTree(items.filter(item=>byId.has(String(item.itemId))),criteria);
  const width=host.querySelector('thead tr')?.cells.length||host.querySelectorAll('colgroup col').length;
  const hasDrag=Boolean(host.querySelector('thead [data-table-column="drag"]'));
  const reserveEdit=Boolean(host.querySelector('.stock-table-fixed thead [data-table-column="edit"]'))&&width>3+Number(hasDrag);
  const doc=body.ownerDocument,fragment=doc.createDocumentFragment(),disclosures=[];
  const mobile=!selectGroups||Boolean(body.closest('[data-stock-mobile-table-scroll]'));
  if(!mobile)body.classList.add('list-entries');
  const append=(node,ancestors=[])=>{
    const children=sortedStockChildren(node,criteria);
    const sole=children.length===1&&node.direct.length===0;
    for(const child of children){
      const tr=doc.createElement('tr');
      const level=levelFor(child.group,ancestors.length);
      tr.dataset.tableGroupLevel=level;
      // Supplier catalogs use synthetic legacy criteria; read their saved
      // color from the same Core catalog as the stock classification editor.
      const configured=getInventoryCriteria()?.find(group=>(group.legacyField||group.id)===(child.group.legacyField||child.group.id));
      const color=child.group.color??configured?.color;
      // Preserve the established system header palette in Orders/Catalog.
      // Stock's neutral manufacturer palette still applies to stock rows.
      tr.style.cssText=color==null&&level==='system'?'':stockColorStyle(stockCriterionColor({...child.group,color}));
      const ids=child.items.map(item=>String(item.itemId));
      membership.set(child.key,ids);
      const selection=doc.createElement('td');selection.dataset.tableColumn='select';
      selection.innerHTML=compactCheck({checked:ids.every(id=>selected.has(id)),aria:'Выбрать все позиции группы '+child.value,data:groupAttribute+'="'+escapeHtml(child.key)+'"'});
      const groupCountColumns=reserveEdit?2:Math.max(1,Math.min(countColumns,width-2-Number(hasDrag)));
      const heading=doc.createElement('td');heading.colSpan=Math.max(1,width-1-Number(hasDrag)-groupCountColumns);
      const {details,summary}=createTableGroupDisclosure(doc,{label:child.value,open:expanded.has(child.key)?expanded.get(child.key):openAll||sole,indent:12+Math.min(ancestors.length,8)*20});
      heading.append(details);
      const count=doc.createElement('td');count.dataset.stockGroupCount='';
      count.textContent=ids.length+' поз.';
      if(groupCountColumns>1)count.colSpan=groupCountColumns;
      if(hasDrag){const blank=doc.createElement('td');blank.dataset.tableColumn='drag';tr.append(blank);}
      if(!selectGroups){
        heading.colSpan=width-Number(hasDrag);
        heading.dataset.stockDocumentGroup='';
        const band=doc.createElement('div');band.className='stock-document-group-band';
        const number=doc.createElement('span');number.dataset.stockGroupCount='';
        number.dataset.stockOrderGroupKey=child.key;
        number.textContent=ids.length+' / 0';
        band.append(details,number);heading.append(band);tr.append(heading);
      }else if(mobile){
        heading.colSpan=width-1;
        heading.dataset.mobileGroupBand='';
        const band=doc.createElement('div');band.className='mobile-editor-group-band';
        summary.style.paddingLeft='8px';
        const number=doc.createElement('span');number.className='mobile-editor-group-count';number.textContent=count.textContent;
        band.append(details,number);heading.append(band);tr.append(selection,heading);
      }else if(fullWidthGroup&&width>2+Number(hasDrag)){
        heading.colSpan=width-1-Number(hasDrag);
        heading.dataset.stockDocumentGroup='';
        const band=doc.createElement('div');band.className='stock-document-group-band';
        const number=doc.createElement('span');number.dataset.stockGroupCount='';number.textContent=count.textContent;
        band.append(details,number);heading.append(band);tr.append(selection,heading);
      }else{
        tr.append(selection,heading);
        if(width>2+Number(hasDrag))tr.append(count);else summary.textContent=child.value+' · '+ids.length+' поз.';
      }
      fragment.append(tr);
      const entry={tr,details,ancestors,leaves:[]};disclosures.push(entry);
      append(child,[...ancestors,entry]);
      details.addEventListener('toggle',()=>{if(!tr.isConnected)return;expanded.set(child.key,details.open);sync();});
    }
    for(const item of node.direct){
      const row=byId.get(String(item.itemId));
      if(!row)continue;
      if(ancestors.length)ancestors[ancestors.length-1].leaves.push(row);
      fragment.append(row);
    }
  };
  const sync=()=>syncTableGroupVisibility(disclosures);
  append(tree);body.append(fragment);sync();
  return membership;
}
