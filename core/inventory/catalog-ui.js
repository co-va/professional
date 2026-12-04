import { escapeHtml } from '../../ui/utils/escape-html.js';
import { stockColorStyle, stockGroupTree, sortedStockChildren, stockCriterionLevel, stockCriterionColor } from './grouping.js';
import { compactCheck } from '../../ui/selection/check-list.js';

// Shared classification disclosure for Supplier and Stock. Use the existing
// compact selection checkbox outside native <details>, so toggling selection
// cannot open or close the group.
export function catalogDisclosure(title, content, nested = false, count = null, check = '', reorderId = '', level = '', color = '') {
  const countMarkup = Number.isSafeInteger(count) && count >= 0
    ? '<span class="ui-list__secondary">' + count + ' поз.</span>' : '';
  const selection = check ? '<div class="inventory-editor-heading__selection">' + check + '</div>' : '';
  // Count and reordering share one controls slot, so they never overlap.
  const reorderMarkup = reorderId
    ? '<span class="list-entry__reorder-handle" data-reorder-handle role="button" tabindex="0" ' +
      'aria-label="Переместить группу ' + escapeHtml(title) + '">' +
      '<span aria-hidden="true">⋮⋮</span></span>' : '';
  const controls = countMarkup || reorderMarkup
    ? '<div class="inventory-editor-heading__controls">' + countMarkup + reorderMarkup + '</div>' : '';
  return '<section class="inventory-editor-panel' + (nested ? ' inventory-editor-panel--nested' : '') +
    (check ? ' inventory-editor-panel--catalog-choice' : '') +
    (reorderId ? ' inventory-stock-category' : '') + '"' +
    (reorderId ? ' data-stock-category data-reorder-id="' + escapeHtml(reorderId) + '"' : '') +
    (level ? ' data-table-group-level="' + escapeHtml(level) + '"' : '') +
    (stockColorStyle(color) ? ' style="'+stockColorStyle(color)+'"' : '') + '>' +
    '<details><summary class="inventory-editor-summary">' + escapeHtml(title) + '</summary>' +
    '<div class="inventory-editor-panel__body">' + content + '</div></details>' +
    selection + controls + '</section>';
}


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


// Compact mobile operation table: shared shell and row, with domain-owned cells.
// No column header or horizontal editor rail outside the explicit edit mode.
export function mobileCatalogTable(rows,attribute,renderRow){
  return '<div class="list-entries inventory-stock-category-sequence" '+attribute+'><div class="list-entries" data-stock-mobile-position-list>'+rows.map(renderRow).join('')+'</div></div>';
}
export function mobileCatalogRow({attribute,check,identity,cells}){
  return '<div class="inventory-counterparty-product-row" '+attribute+'>'+check+identity+cells+'</div>';
}
