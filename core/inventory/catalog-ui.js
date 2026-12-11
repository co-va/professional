import { escapeHtml } from '../../ui/utils/escape-html.js';
import { stockColorStyle, stockGroupTree, sortedStockChildren, stockCriterionLevel, stockCriterionColor } from './grouping.js';
import { compactCheck } from '../../ui/selection/check-list.js';
import { compactButton } from '../../ui/buttons/index.js';
import { field } from '../../ui/inputs/index.js';

// Stock adapter owns classification color only; the UI module owns presentation.
import { tableGroupSection, compactTableList, compactTableListRow } from '../../ui/page/page.js';
export function catalogDisclosure(title, content, nested = false, count = null, check = '', reorderId = '', level = '', color = '') {
  return tableGroupSection(title, content, nested, count, check, reorderId, level, stockColorStyle(color));
}
export { compactTableList as mobileCatalogTable, compactTableListRow as mobileCatalogRow };

// Shared compact operation list: Order and Inventory use the same disclosure tree.
export function groupMobileCatalogRows(container,ordered,levels,{nodes,selected,expanded,criteria,visibleIds,groupAttribute}){
    if(!container)return new Map();
    const fragment=container.ownerDocument.createDocumentFragment();
    for(const node of nodes.values())fragment.append(node);
    container.replaceChildren();
    const membership=new Map();
    const makeRows=(parent,items)=>{
      if(!items.length)return;
      const block=container.ownerDocument.createElement('div');
      block.className='list-entries';block.setAttribute('data-stock-mobile-position-list','');
      for(const item of items){const node=nodes.get(item.itemId);if(node){node.hidden=false;block.append(node);}}
      parent.append(block);
    };
    const render=(parent,node,depth=0)=>{
      for(const child of sortedStockChildren(node,levels)){
        const ids=child.items.map(item=>item.itemId);
        membership.set(child.key,ids);
        const template=container.ownerDocument.createElement('template');
        const configured=criteria.find(group=>(group.legacyField||group.id)===(child.group.legacyField||child.group.id));
        template.innerHTML=catalogDisclosure(child.value,'',depth>0,ids.length,compactCheck({checked:ids.every(id=>selected.has(id)),aria:'Выбрать все позиции группы '+child.value,data:groupAttribute+'="'+escapeHtml(child.key)+'"'}),'',stockCriterionLevel(child.group,levels),stockCriterionColor({...child.group,color:child.group.color??configured?.color}));
        const section=template.content.firstElementChild,details=section.querySelector('details');
        details.open=expanded.has(child.key)?expanded.get(child.key):true;
        details.addEventListener('toggle',()=>{if(section.isConnected)expanded.set(child.key,details.open);});
        render(section.querySelector('.inventory-editor-panel__body'),child,depth+1);
        parent.append(section);
      }
      makeRows(parent,node.direct);
    };
    render(container,stockGroupTree(ordered.filter(item=>visibleIds.has(item.itemId)),levels));
    // Preserve filtered-out quantities and prices without showing their rows.
    const hidden=container.ownerDocument.createElement('div');hidden.hidden=true;
    for(const node of [...fragment.children])hidden.append(node);
    container.append(hidden);
    return membership;
}



export function mountStockDocumentQuery(layer,{desktop,name='inventorySearch',searchData='',filterData,sortData}){
  const header=layer.querySelector('[data-v2-q-header-content]');
  const row=layer.ownerDocument.createElement('div');
  row.className='ui-header-query';
  if(desktop)row.setAttribute('data-desktop-q-secondary-tools','');
  row.setAttribute('data-v2-layer-gesture-ignore','');
  row.setAttribute('data-stock-document-query','');
  row.innerHTML='<div class="ui-search-field">'+field({name,type:'search',autocomplete:'off',
    placeholder:'Название, значение, артикул…',aria:'Поиск',data:searchData})+'</div>'+
    compactButton({kind:'filter',data:filterData+' aria-pressed="false"',aria:'Фильтр'})+
    compactButton({kind:'sort',data:sortData,aria:'Сортировка'});
  header?.append(row);
  return row;
}

export function stockDocumentMeasureHeading(){
  return '<span data-stock-measure-heading><span>Масса</span><span>Объём</span></span>';
}
