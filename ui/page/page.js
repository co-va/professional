import { escapeHtml } from '../utils/escape-html.js';

export function page(blocks = []) {
  return `<div class="ui-page" style="display:flex;flex-direction:column;gap:20px;min-width:0">${blocks.filter(Boolean).join('')}</div>`;
}

export function details(items = [], { variant = '' } = {}) {
  const values = (Array.isArray(items) ? items : []).filter(Boolean);
  if (!values.length) return '';
  if (variant === 'split') {
    return `<div class="entity-details entity-details--split">${values.map(({ left = '—', right = '—' }) => `<div><strong>${escapeHtml(left === '' || left == null ? '—' : left)}</strong><strong>${escapeHtml(right === '' || right == null ? '—' : right)}</strong></div>`).join('')}</div>`;
  }
  return `<div class="entity-details">${values.map(({ label = '', value = '—' }) => `<div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value === '' || value == null ? '—' : value)}</strong></div>`).join('')}</div>`;
}

export function agreementBlock(items = []) {
  return `<section class="agreements-summary">${items.map(({ label, value, checked, data = '', aria = '', interactive = false, openData = '', toggleData = '', openAria = '', toggleAria = '' }) => {
    const isChecked = typeof checked === 'boolean' ? checked : value === true || value === 'Дано';
    const status = `<strong class="agreement-status" aria-label="${isChecked ? 'Дано' : 'Не дано'}">${isChecked ? '☑' : '□'}</strong>`;
    if (openData || toggleData) {
      return `<div class="agreement-choice"><button type="button" class="agreement-choice__document"${openData ? ` ${openData}` : ''}${openAria ? ` aria-label="${escapeHtml(openAria)}"` : ''}><span>${escapeHtml(label)}</span></button><button type="button" class="agreement-choice__toggle"${toggleData ? ` ${toggleData}` : ''}${toggleAria ? ` aria-label="${escapeHtml(toggleAria)}"` : ''}>${status}</button></div>`;
    }
    const content = `<span>${escapeHtml(label)}</span>${status}`;
    if (interactive || data) return `<button type="button"${data ? ` ${data}` : ''}${aria ? ` aria-label="${escapeHtml(aria)}"` : ''}>${content}</button>`;
    return `<div>${content}</div>`;
  }).join('')}</section>`;
}

// Preserve measured action space while disabled, so keyboard focus does not change iOS scroll bounds.
export function setSharedActionVisible(node, visible = true) {
  if (!node) return;
  node.removeAttribute('hidden');
  node.toggleAttribute('data-ui-action-hidden', !visible);
  node.inert = !visible;
  node.setAttribute('aria-hidden', visible ? 'false' : 'true');
}

export function actionBlock(content = '', { className = '' } = {}) {
  return `<div class="profile-actions modal-actions${className ? ` ${escapeHtml(className)}` : ''}">${content}</div>`;
}

export function sortedTableRows(rows = [], key = '', descending = false) {
  return [...rows].sort((a, b) => String(a[key] ?? '').localeCompare(String(b[key] ?? ''), 'ru', { numeric: true }) * (descending ? -1 : 1));
}

export function dataTable({ columns = [], rows = [], sections = null, caption = '', sortKey = '', descending = false, compact = false, columnLayout = false, headerless = false } = {}) {
  const values = items => sortKey ? sortedTableRows(items, sortKey, descending) : items;
  const heading = () => `<tr>${columns.map(c => `<th scope="col" data-table-column="${escapeHtml(c.key)}"${c.narrow ? ' data-table-narrow' : ''} aria-sort="${sortKey === c.key ? descending ? 'descending' : 'ascending' : 'none'}">${typeof c.header === 'function' ? c.header() : c.sortable === false ? escapeHtml(c.label) : `<button type="button" data-table-sort="${escapeHtml(c.key)}">${escapeHtml(c.label)}${sortKey === c.key ? descending ? ' ↓' : ' ↑' : ''}</button>`}</th>`).join('')}</tr>`;
  const cells = items => values(items).map(row => `<tr>${columns.map(c => `<td data-table-column="${escapeHtml(c.key)}"${c.narrow ? ' data-table-narrow' : ''}>${typeof c.render === 'function' ? c.render(row) : escapeHtml(row[c.key] ?? '')}</td>`).join('')}</tr>`).join('');
  const grouped = Array.isArray(sections) && sections.length > 0;
  const sectionName = (section, data) => {
    const custom = typeof section.header === 'function';
    return `<tr data-table-group-level="group"><th colspan="${columns.length}" ${data}${custom?' data-table-context-heading':''}>${custom ? section.header() : escapeHtml(section.label)}</th></tr>`;
  };
  const head = grouped ? sectionName(sections[0], 'data-table-active-section') + heading() : heading();
  const body = grouped
    ? sections.map((section, index) => `<tbody data-table-section="${escapeHtml(section.label)}">${index ? sectionName(section, 'scope="rowgroup"') + heading() : ''}${cells(section.rows)}${!section.rows.length ? `<tr data-table-section-empty><td colspan="${columns.length}">${escapeHtml(section.emptyText || 'Нет данных')}</td></tr>` : ''}</tbody>`).join('')
    : `<tbody>${cells(rows)}</tbody>`;
  return `<div class="ui-data-table${compact ? ' ui-data-table--compact' : ''}"${grouped ? ' data-table-sectioned' : ''} tabindex="0" role="region" aria-label="${escapeHtml(caption)}"><table>
    <caption${compact ? ' class="sr-only"' : ''}>${escapeHtml(caption)}</caption>${columnLayout ? `<colgroup>${columns.map(c=>`<col data-table-column="${escapeHtml(c.key)}"${headerless&&Number.isFinite(c.width)&&c.width>0?` style="width:${c.width}px"`:''}>`).join('')}</colgroup>` : ''}${headerless?'':`<thead>${head}</thead>`}
    ${body}</table></div>`;
}

export function bindDataTableSections(viewport) {
  const heading = viewport?.querySelector('[data-table-active-section]');
  const head = heading?.closest('thead');
  if (!head) return;
  const sections = [...viewport.querySelectorAll('tbody[data-table-section]')];
  let pending = false;
  const sync = () => {
    pending = false;
    if (!viewport.isConnected) return;
    const edge = head.getBoundingClientRect().bottom + 1;
    let current = sections[0];
    for (const section of sections.slice(1)) {
      if (section.getBoundingClientRect().top > edge) break;
      current = section;
    }
    const label = current?.dataset.tableSection || '';
    if (heading.textContent !== label) heading.textContent = label;
  };
  viewport.addEventListener('scroll', () => {
    if (!pending) { pending = true; requestAnimationFrame(sync); }
  }, { passive: true });
  sync();
}

// The common DataTable owns its disclosure markup and nested visibility.
// Domains provide labels, indentation level, membership and expansion state.
export function createTableGroupDisclosure(doc, {label = '', open = false, indent = 12} = {}) {
  const details = doc.createElement('details');
  details.className = 'dds-table-disclosure';
  details.open = open;
  const summary = doc.createElement('summary');
  summary.className = 'inventory-editor-summary';
  summary.textContent = label;
  summary.style.paddingLeft = indent + 'px';
  details.append(summary);
  return {details, summary};
}

export function syncTableGroupVisibility(entries) {
  for (const entry of entries) {
    const hidden = entry.ancestors.some(parent => !parent.details.open);
    entry.tr.hidden = hidden;
    for (const row of entry.leaves) row.hidden = hidden || !entry.details.open;
  }
}

// Native nested-table hierarchy shared by Movement and editable Record expense.
export function nestedTableRows(group) {
  return [...(group.rows||[]),...(group.children||[]).flatMap(nestedTableRows)];
}

export function applyNestedTableHierarchy(host, groups, {
  openGroup=(_group,ancestors)=>ancestors.length===0,
  groupStyle=()=>'', countAttribute='', groupCount=group=>nestedTableRows(group).length,
  decorateHeading=()=>{}, afterHeading=()=>null, decorateLeaf=()=>{}, onToggle=()=>{},
}={}) {
  const body=host?.querySelector('tbody');
  if(!body)return [];
  const rows=[...body.rows];
  if(rows.length!==groups.flatMap(nestedTableRows).length)return [];
  const width=host.querySelector('thead tr').cells.length;
  const doc=body.ownerDocument,fragment=doc.createDocumentFragment(),entries=[];
  let offset=0;
  const append=(group,ancestors=[])=>{
    const tr=doc.createElement('tr');tr.dataset.tableGroupLevel=group.level||(ancestors.length?'value':'group');
    const style=groupStyle(group);if(style)tr.style.cssText=style;
    const heading=doc.createElement('td');heading.colSpan=width-1;
    const {details,summary}=createTableGroupDisclosure(doc,{label:group.name||'Без группы',open:openGroup(group,ancestors),indent:12+ancestors.length*20});
    heading.append(details);
    const count=doc.createElement('td');if(countAttribute)count.setAttribute(countAttribute,'');count.setAttribute('data-table-group-count','');count.textContent=String(groupCount(group));
    tr.append(heading,count);fragment.append(tr);
    const entry={tr,details,ancestors,leaves:[]};entries.push(entry);
    decorateHeading({group,tr,heading,count,details,summary,ancestors});
    const auxiliary=afterHeading({group,doc,width,details});
    if(auxiliary){fragment.append(auxiliary);entry.leaves.push(auxiliary);}
    const ownRows=rows.slice(offset,offset+(group.rows||[]).length);offset+=ownRows.length;
    ownRows.forEach((row,index)=>{decorateLeaf(row,group,index);fragment.append(row);});
    entry.leaves.push(...ownRows);
    for(const child of group.children||[])append(child,[...ancestors,entry]);
    details.addEventListener('toggle',()=>{if(!host.contains(details))return;onToggle(group,details.open);sync();});
  };
  const sync=()=>syncTableGroupVisibility(entries);
  for(const group of groups)append(group);
  body.append(fragment);sync();
  return entries;
}

// Shared list-form table rendering. Existing CSS/DOM names remain compatible.
export function tableGroupSection(title, content, nested = false, count = null, check = '', reorderId = '', level = '', colorStyle = '') {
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
    (colorStyle ? ' style="'+escapeHtml(colorStyle)+'"' : '') + '>' +
    '<details><summary class="inventory-editor-summary">' + escapeHtml(title) + '</summary>' +
    '<div class="inventory-editor-panel__body">' + content + '</div></details>' +
    selection + controls + '</section>';
}

// Compact mobile operation table: shared shell and row, with domain-owned cells.
// No column header or horizontal editor rail outside the explicit edit mode.
export function compactTableList(rows,attribute,renderRow){
  return '<div class="list-entries inventory-stock-category-sequence" '+attribute+'><div class="list-entries" data-stock-mobile-position-list>'+rows.map(renderRow).join('')+'</div></div>';
}
export function compactTableListRow({attribute,check,identity,cells}){
  return '<div class="inventory-counterparty-product-row" '+attribute+'>'+check+identity+cells+'</div>';
}

export function bindDataTable(root, onSort) {
  root.querySelectorAll('[data-table-sort]').forEach(button => button.addEventListener('click', () => onSort(button.dataset.tableSort)));
}


// The existing totals row keeps its width, sums and actions. Only the count
// text is aligned to the actual selection / numbering column of its own table.
// No screen-specific pixel widths and no dependency on the number of digits.
export function initTableTotalsAlignment(root = document.querySelector('.v2-app--workspace')) {
  if (!root) return () => {};
  const view = root.ownerDocument.defaultView;
  if (!view) return () => {};
  const rows = '.ui-table-totals,.inventory-group-table-tools,.service-consumables-table-tools,.inventory-movement-positions-tools,.inventory-order-seed-summary';
  const counters = [
    '.ui-table-totals>output:first-child',
    '.inventory-group-table-tools>output',
    '.service-consumables-table-tools>[data-procedure-consumable-count]',
    '.inventory-movement-positions-tools>.inventory-movement-count',
    '.inventory-order-seed-counts>output:first-child',
    '.stock-table-selection-count',
    '.desktop-service-groups-q [data-service-group-count]',
    '.desktop-service-groups-q [data-article-count]',
    '[data-movement-picker-count]',
    '[data-movement-detail-count]',
    '[data-inventory-movement-count]',
    '[data-inventory-audit-count]',
  ].join(',');
  const selection = '[data-table-column="select"]';
  const visible = node => {
    if (!node) return false;
    const rect = node.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const cellFor = table => {
    const headers = [...table.querySelectorAll('thead th')];
    const head = headers.find(cell => cell.matches(selection))
      || headers.find(cell => cell.textContent.trim() === '№')
      || headers.find(cell => ['number','rowNumber','index','no'].includes(cell.dataset.tableColumn));
    if (!head) return null;
    if (visible(head)) return head;
    return [...table.querySelectorAll('tbody td')].find(cell =>
      cell.dataset.tableColumn === head.dataset.tableColumn && visible(cell)) || null;
  };
  const anchorFor = host => {
    if (!host) return null;
    const tables = host.matches('table') ? [host] : [...host.querySelectorAll('table')];
    for (const table of tables) {
      if (!visible(table)) continue;
      const anchor = cellFor(table);
      if (anchor) return anchor;
    }
    // Existing mobile list representations have no native column header.
    // Use their actual selection mark, not the flexible title area.
    if (!tables.length) {
      const checks = host.querySelectorAll('[data-stock-item-check],[data-stock-group-check],[data-order-seed-check],[data-order-group-check],[data-company-product-check],[data-company-category-check],[data-inventory-audit-item],[data-inventory-movement-item]');
      for (const check of checks) {
        const mark = check.closest('.ui-compact-check')?.querySelector('.ui-compact-check__mark');
        if (visible(mark)) return mark;
      }
    }
    return null;
  };
  let frame = 0, disposed = false;
  const observed = new Set();
  const schedule = () => {
    if (!disposed && !frame) frame = view.requestAnimationFrame(sync);
  };
  const resize = typeof view.ResizeObserver === 'function' ? new view.ResizeObserver(schedule) : null;
  function setStyle(node, property, value) {
    if (node.style.getPropertyValue(property) !== value) node.style.setProperty(property, value);
  }
  function sync() {
    frame = 0;
    if (disposed || !root.isConnected) return;
    const next = new Set([root]);
    for (const count of root.querySelectorAll(counters)) {
      const row = count.closest(rows) || count;
      if(row.dataset.tableTotalsAlign==='end'||(row.dataset.tableTotalsAlign==='edges'&&row.childElementCount===1))continue;
      const host = row.nextElementSibling;
      // Do not change title counters, unrelated form summaries or a generic
      // output that is not paired with the next table/list container.
      if (!host || (!host.matches('table,.ui-data-table') && !host.querySelector('table')
        && !host.matches('[data-desktop-group-content],[data-finance-article-list],[data-procedure-consumable-table],[data-movement-document-table],[data-movement-picker-table],[data-movement-mobile-detail],[data-inventory-company-list],[data-inventory-order-seed-table],[data-stock-supplier-products],[data-inventory-movement-choices],[data-inventory-audit-list],[data-stock-audit-table]'))) continue;
      next.add(count);
      next.add(host);
      const anchor = anchorFor(host);
      if (anchor) next.add(anchor);
      if (!visible(count)) continue;
      const countRect = count.getBoundingClientRect();
      const anchorRect = anchor?.getBoundingClientRect();
      const scale = count.offsetWidth > 0 ? countRect.width / count.offsetWidth : 1;
      const range = count.ownerDocument.createRange();
      range.selectNodeContents(count);
      const textWidth = range.getBoundingClientRect().width / scale;
      const anchorWidth = anchorRect ? anchorRect.width / scale : 0;
      const width = anchorRect ? Math.max(anchorWidth,textWidth) : 0;
      const offset = anchorRect ? Math.max(0, (anchorRect.left + anchorRect.width/2 - countRect.left) / scale - width/2) : 0;
      count.setAttribute('data-ui-table-count-anchor', '');
      setStyle(count, '--ui-table-count-display', 'grid');
      setStyle(count, '--ui-table-count-offset', offset.toFixed(2) + 'px');
      setStyle(count, '--ui-table-count-track', (width > 0 ? width.toFixed(2) + 'px' : 'max-content') + ' minmax(0,1fr)');
    }
    if (resize) {
      for (const node of observed) if (!next.has(node)) { resize.unobserve(node); observed.delete(node); }
      for (const node of next) if (!observed.has(node)) { resize.observe(node, { box: 'border-box' }); observed.add(node); }
    }
  }
  const mutation = new view.MutationObserver(records => {
    if (records.some(record => record.type === 'attributes'
      || [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1 || node.nodeType === 3))) schedule();
  });
  mutation.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden','open'] });
  const scroll = event => {
    const node = event.target;
    if (node?.nodeType === 1 && node.scrollWidth > node.clientWidth) schedule();
  };
  root.addEventListener('scroll', scroll, true);
  view.addEventListener('resize', schedule);
  schedule();
  return () => {
    disposed = true;
    mutation.disconnect();
    resize?.disconnect();
    root.removeEventListener('scroll', scroll, true);
    view.removeEventListener('resize', schedule);
    if (frame) view.cancelAnimationFrame(frame);
  };
}
