import { actionBlock, button, compactButton, escapeHtml, field, modal, mountModal, openNotice, initV2ListReorder } from '../../ui/ui.js';
import { inventoryTable } from '../inventory/desktop.js';
import { applyNestedTableHierarchy, nestedTableRows, setSharedActionVisible } from '../../ui/page/page.js';
import { isV2DesktopWorkspace } from '../../ui/v2/geometry.js';
import { moveDesktopQTool } from '../../ui/v2/z-layout.js';
import { HISTORY_ICON } from '../../ui/buttons/index.js';
import { apiRequest } from '../auth.js';
import { getInventoryItems } from '../inventory/data.js';
import { loadInventoryConsumptionCatalog, loadInventoryConsumptionPricing, quoteInventoryConsumption } from '../inventory/service.js';
import { getRecords } from '../record/index.js';
import { procedureConsumableUnit } from '../service/procedures/consumables.js';
import { selectionTrigger } from '../../ui/selectors/index.js';

const PENCIL_ICON='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 20 4.5-1 11-11a2.1 2.1 0 0 0-3-3l-11 11L4 20Zm10-13 3 3"/></svg>';
const expenseEyeIcon = visible => '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(visible?'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>':'<path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.3 5.3A11.5 11.5 0 0 1 12 5c6 0 10 7 10 7a19 19 0 0 1-3 3.7M6.5 6.5C3.6 8.5 2 12 2 12s4 7 10 7a10 10 0 0 0 4.5-1.1"/>')+'</svg>';
const clone = value => JSON.parse(JSON.stringify(value));
const text = value => String(value ?? '').trim();
// Match shade codes independently of dash/space typography, without changing stored names.
const expenseSearchKey = value => text(value).normalize('NFKC').toLocaleLowerCase('ru').replaceAll('ё','е').replace(/[^\p{L}\p{N}]+/gu,'');
const noQuantity = row => row?.quantity == null || text(row.quantity) === '';
const actualItems = group => (group.items || []).filter(row => text(row?.itemId));
const dateText = value => text(value).slice(0,10).split('-').reverse().join('.');
const money = value => Number(value).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽';
const personKeys = record => [record?.person?.key, record?.person?.id].map(text).filter(Boolean);
const samePerson = (left, right) => {
  const ids = new Set(personKeys(left));
  return ids.size > 0 && personKeys(right).some(id => ids.has(id));
};
const visitMoment = record => text(record?.date).slice(0,10) + 'T' + (text(record?.from) || '00:00');
function savedExpensesForClient(record, records, procedureIds, linkedKeys = null) {
  const allowed=Array.isArray(linkedKeys)?new Set(linkedKeys.map(text).filter(Boolean)):null;
  // A visit's date never limits the history; compare stable service IDs.
  return records.filter(other =>
    text(other.id) !== text(record.id) && (allowed?personKeys(other).some(id=>allowed.has(id)):samePerson(other, record))
  ).sort((left,right)=>visitMoment(right).localeCompare(visitMoment(left))).map(previous=>{
    const expenses=(Array.isArray(previous.consumableTemplates)?previous.consumableTemplates:[])
      .filter(template=>procedureIds.has(text(template?.procedureId))&&Array.isArray(template.groups)&&template.groups.some(group=>actualItems(group).length))
      .map(template=>({procedureId:text(template.procedureId),groups:template.groups}));
    return {recordId:text(previous.id),date:previous.date,from:previous.from,expenses};
  }).filter(visit=>visit.expenses.length);
}

function actualGroups(record, procedureId) {
  const template = (Array.isArray(record?.consumableTemplates) ? record.consumableTemplates : [])
    .find(row => text(row.procedureId) === procedureId);
  return Array.isArray(template?.groups) ? clone(template.groups) : [];
}

// Every expense uses the Professional domain and original price on the record date.
const finiteAmount=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))?Number(value):null;
export function recordExpenseViewCosts(entries,quotes){
  return new Map(entries.map((entry,index)=>[entry.k,quotes[index]?.itemId===entry.itemId?finiteAmount(quotes[index].amount):null]));
}

function expenseQuantityTotals(rows){
  const totals=new Map();
  for(const row of rows){
    if(row.quantity==null||row.quantity==='')continue;
    let unit=text(row.unit).toLowerCase(),qty=Number(row.quantity);
    if(!Number.isFinite(qty)||qty<=0||!unit)continue;
    if(['г','гр','гр.','грамм','граммы'].includes(unit))unit='г';
    if(['кг','килограмм','килограммы'].includes(unit)){unit='г';qty*=1000;}
    if(['л','литр','литры'].includes(unit)){unit='мл';qty*=1000;}
    if(['миллилитр','миллилитры'].includes(unit))unit='мл';
    if(['шт','штука','штуки'].includes(unit))unit='шт.';
    totals.set(unit,(totals.get(unit)||0)+qty);
  }
  return [...totals].sort(([a],[b])=>a==='г'?-1:b==='г'?1:a==='мл'?-1:b==='мл'?1:0);
}
const expenseNumber=value=>Number(value).toLocaleString('ru-RU',{maximumFractionDigits:3});
const expenseQuantityMarkup=(quantity,unit)=>'<span class="record-expense-quantity"><span>'+escapeHtml(quantity)+'</span> <small>'+escapeHtml(unit)+'</small></span>';
function expenseTotalsMarkup(rows){
  const values=expenseQuantityTotals(rows);
  if(!values.length)return '—';
  const full=values.map(([unit,qty])=>expenseNumber(qty)+' '+unit).join(' · ');
  return '<span class="record-expense-group-quantity" title="'+escapeHtml(full)+'">'+values.slice(0,2).map(([unit,qty])=>expenseQuantityMarkup(expenseNumber(qty),unit)).join('')+(values.length>2?'<small aria-label="'+escapeHtml(full)+'">…</small>':'')+'</span>';
}
function expenseCostMarkup(costs){
  const known=costs.filter(value=>value!=null&&Number.isFinite(value));
  if(!known.length)return '<span class="record-expense-cost" title="Себестоимость не рассчитана">—</span>';
  // Sum the displayed monetary line amounts in integer kopecks, not hidden fractions.
  const total=known.reduce((sum,value)=>sum+Math.round((value+Number.EPSILON)*100),0)/100,partial=known.length!==costs.length;
  return '<span class="record-expense-cost" title="'+(partial?'Неполная себестоимость':'Себестоимость')+'">'+escapeHtml(money(total))+(partial?'*':'')+'</span>';
}

export function openRecordConsumptionEditor(record, services = [], { onSaved = () => {}, planDraft = null } = {}) {
  const planMode=Boolean(planDraft && typeof planDraft.onApply==='function');
  const keptItems=group=>planMode?(group.items||[]).filter(row=>text(row?.itemId)||text(row?.itemName)):actualItems(group);
  const data = services.map(service => ({
    ...service, rows:planMode?[]:service.rows, groups: actualGroups(record, service.id), expanded: false, templateChoice: '',
  }));
  const hasActual = () => data.some(service => service.groups.some(group => keptItems(group).length));
  let expenseNote = typeof record.consumablesNote === 'string' ? record.consumablesNote : '';
  let estimatedGroups=!planMode&&Array.isArray(record.consumptionGroupExpenses)?clone(record.consumptionGroupExpenses):[];
  let saved = hasActual() || Boolean(expenseNote) || estimatedGroups.length>0;
  let editing = planMode||!saved;
  let costVisible = !planMode;
  let historySelected = false;
  const ensureNewRecipe = () => {
    if(planMode&&!planDraft.extra)return;
    for (const service of data) if (!service.groups.length) {
      service.groups.push({name:planMode&&planDraft.extra?'Дополнительно':'',items:[]});
      service.expanded = true;
    }
  };
  if (editing) ensureNewRecipe();
  const expandedRead = new Map();
  let disposeReorders = [];
  let posted = record.consumablesPosted === true;
  const signature = () => JSON.stringify({note:expenseNote,templates:data.map(({ id, groups }) => ({
    procedureId: id,
    groups: groups.filter(group => keptItems(group).length).map(group => ({
      name: text(group.name), items: keptItems(group).map(row => ({
        itemId: text(row.itemId), quantity: row.quantity == null || row.quantity === '' ? null : Number(String(row.quantity).replace(',', '.')), unit: text(row.unit),
      })),
    })),
  }))});
  let initial = signature();
  // New expenses start empty. Other visits are copied only after explicit selection.
  const historyExpenses = planMode&&planDraft.noHistory?[]:savedExpensesForClient(record,planMode&&Array.isArray(planDraft.historyRecords)?planDraft.historyRecords:getRecords(),new Set(data.map(service=>text(service.id))),planMode?planDraft.personKeys:null);
  let planHistoryId=null;
  const panel = (planMode?'':'<label class="field record-expense-note"><textarea rows="1" placeholder="Примечание" aria-label="Примечание" data-record-expense-note></textarea></label>') +
    '<p class="ui-list__secondary" data-record-expense-copied-draft role="status" hidden></p>' +
    '<div class="ui-table-totals" data-table-totals-align="end"><output data-record-consumption-count aria-label="Количество позиций">0</output></div><div data-record-consumption-services></div><div data-record-consumption-costs></div>' +
    '<div class="form-error" role="alert" data-record-consumption-error></div>' +
    button(expenseEyeIcon(true), { variant:'secondary', aria:'Скрыть себестоимость', data:'data-record-expense-visibility aria-pressed="true"' }) +
    button(HISTORY_ICON, { variant: 'secondary', aria:'История расхода', data:'data-record-consumption-history data-v2-anchor-width="260" aria-haspopup="dialog"' }) +
    button(PENCIL_ICON, { variant:'primary', className:'desktop-q-h-action', aria:'Редактировать', data:'data-record-consumption-action' });
  const layer = mountModal(document.body, modal(panel, { title: 'Расходники', variant: 'q', surface: 'app', className: 'record-consumption-q service-consumables-q' }));
  if (!layer) return null;
  const host = layer.querySelector('[data-record-consumption-services]');
  const scrollBody=host.closest('[data-v2-q-body]');
  scrollBody?.setAttribute('data-q-stationary-focus','');
  const desktop = isV2DesktopWorkspace(layer.closest('[data-v2-app]'));
  const count = layer.querySelector('[data-record-consumption-count]');
  const action = layer.querySelector('[data-record-consumption-action]');
  const error = layer.querySelector('[data-record-consumption-error]');
  const copiedDraftNotice=layer.querySelector('[data-record-expense-copied-draft]');
  const noteField = layer.querySelector('[data-record-expense-note]');
  if(noteField)noteField.value=expenseNote;
  const fitNote=()=>{
    if(planMode)return;
    noteField.style.height='auto';
    const style=getComputedStyle(noteField);
    const border=parseFloat(style.borderTopWidth)+parseFloat(style.borderBottomWidth);
    noteField.style.height=Math.ceil(noteField.scrollHeight+border)+'px';
  };
  let noteWidth=0;
  const noteResize=typeof ResizeObserver==='function'?new ResizeObserver(([entry])=>{
    const width=entry.contentRect.width;
    if(width>0&&width!==noteWidth){noteWidth=width;fitNote();}
  }):null;
  if(noteField)noteResize?.observe(noteField.parentElement);
  fitNote();
  const historyAction = layer.querySelector('[data-record-consumption-history]');
  const visibilityAction=layer.querySelector('[data-record-expense-visibility]');
  moveDesktopQTool(visibilityAction,{compactHeader:true,titleBelow:true});
  moveDesktopQTool(historyAction,{compactHeader:true,titleBelow:true});
  moveDesktopQTool(action,{compactHeader:true,titleBelow:true});
  let busy = false;
  let loaded = false;
  let catalogItems = getInventoryItems(), inventoryLoad = null, catalogError = '';
  const ensureInventory = () => {
    if (loaded) return Promise.resolve(catalogItems);
    if (inventoryLoad) return inventoryLoad;
    inventoryLoad = loadInventoryConsumptionCatalog().then(items => {
      catalogItems = items;
      loaded = true;
      if (layer.isConnected && error.textContent === catalogError) error.textContent = '';
      if (layer.isConnected && !pendingChooser && !host.contains(document.activeElement) && !host.querySelector('.is-reordering')) render();
      return items;
    }).catch(cause => {
      catalogError = text(cause?.message) || 'Не удалось загрузить каталог расходников.';
      if (layer.isConnected) error.textContent = catalogError;
      throw cause;
    }).finally(() => { inventoryLoad = null; });
    return inventoryLoad;
  };
  let priceSources=new Map(),costMap=new Map(),costSignature='',costRevision=0,costStatus='idle',pricingRequest=null;
  const stock = () => new Map(catalogItems.map(item => [text(item.itemId), item]));
  const draft = () => data.map(({ id, groups }) => ({ procedureId: id,
    groups: groups.map(group => ({ ...group, items: keptItems(group) })),
  }));
  const sync = () => {
    const changed = signature() !== initial;
    count.textContent = String(data.reduce((sum,service)=>sum+service.groups.reduce((n,group)=>n+group.items.length,0),0));
    setSharedActionVisible(action, planMode||saved || changed || historySelected);
    const applying = editing || changed || historySelected;
    const actionLabel=applying?'Применить':'Редактировать';
    if(action.getAttribute('aria-label')!==actionLabel){
      action.innerHTML=applying?'Применить':PENCIL_ICON;
      action.setAttribute('aria-label',actionLabel);
    }
    action.classList.toggle('ui-button--icon',!applying);
    action.disabled = busy;
    setSharedActionVisible(historyAction,editing&&(!planMode||historyExpenses.length>0));
    historyAction.disabled = busy || !historyExpenses.length || !data.length;
    setSharedActionVisible(visibilityAction,!planMode&&!editing);
    visibilityAction.setAttribute('aria-pressed',String(costVisible));
    visibilityAction.setAttribute('aria-label',costVisible?'Скрыть себестоимость':'Показать себестоимость');
    visibilityAction.innerHTML=expenseEyeIcon(costVisible);
    if(noteField)noteField.readOnly = busy || !editing;
    copiedDraftNotice.hidden=!(historySelected&&editing);
    const notice=copiedDraftNotice.hidden?'':'Из истории. Проверьте граммы перед применением.';
    if(copiedDraftNotice.textContent!==notice)copiedDraftNotice.textContent=notice;
    updateCostLabels();
    requestCosts();
  };
  function costEntries(){
    const entries=[];
    data.forEach((service,si)=>{
      service.rows.filter(row=>row?.itemId).forEach((row,ri)=>entries.push({k:si+':-1:'+ri,procedureId:service.id,itemId:text(row.itemId),unit:text(row.unit),quantity:row.quantity??null,norm:true}));
      service.groups.forEach((group,gi)=>group.items.forEach((row,ri)=>{
        if(text(row.itemId)&&!noQuantity(row))entries.push({k:si+':'+gi+':'+ri,procedureId:service.id,itemId:text(row.itemId),unit:text(row.unit),quantity:row.quantity??null,norm:false});
      }));
    });
    return entries;
  }
  function updateCostLabels(){
    layer.querySelectorAll('[data-record-draft-cost]').forEach(node=>{
      node.innerHTML=expenseCostMarkup([costMap.get(node.dataset.recordDraftCost)]);
    });
    layer.querySelectorAll('[data-record-consumption-cost]').forEach(node=>{
      const si=Number(node.dataset.recordConsumptionCost),service=data[si];
      if(!service)return;
      const entries=costEntries().filter(entry=>!entry.norm&&entry.procedureId===service.id);
      const values=entries.map(entry=>costMap.get(entry.k));
      const known=values.filter(value=>value!=null);
      node.textContent=known.length?service.name+' · Себестоимость: '+money(known.reduce((sum,value)=>sum+Math.round(value*100),0)/100)+(known.length!==values.length?' · неполная':''):'';
    });
  }
  function requestCosts(){
    if(planMode)return;
    const entries=costEntries(),date=text(record.date).slice(0,10);
    const key=JSON.stringify([date,entries]);
    if(key===costSignature)return;
    costSignature=key;const revision=++costRevision;
    costMap=new Map();priceSources=new Map();costStatus=entries.length?'loading':'idle';
    updateCostLabels();
    if(!entries.length)return;
    const rows=entries.map(({itemId,unit,quantity})=>({itemId,unit,quantity:quantity===''?null:quantity}));
    const ids=[...new Set(rows.map(row=>row.itemId))].sort(),pricingKey=JSON.stringify(ids);
    if(pricingRequest?.key!==pricingKey){
      const request={key:pricingKey,promise:loadInventoryConsumptionPricing(ids)};
      pricingRequest=request;
      void request.promise.catch(()=>{if(pricingRequest===request)pricingRequest=null;});
    }
    void pricingRequest.promise.then(pricing=>quoteInventoryConsumption(date,rows,pricing)).then(quotes=>{
      if(!layer.isConnected||revision!==costRevision)return;
      costMap=recordExpenseViewCosts(entries,quotes);
      priceSources=new Map(entries.map((entry,i)=>[entry.k,quotes[i]?.itemId===entry.itemId?quotes[i]:null]));
      costStatus='ready';
      if(editing)updateCostLabels();else render();
    }).catch(()=>{
      if(!layer.isConnected||revision!==costRevision)return;
      costStatus='error';
      if(editing)updateCostLabels();else render();
    });
  }
  const addGroup = (service, name = '') => {
    const group = { name, items: [] };
    service.groups.push(group);
    if (service.templateChoice === 'standard') service.templateChoice = '';
    service.expanded = true;
    return group;
  };
  let chooser = null;
  let chooserRequest = 0;
  let pendingChooser = null;
  const closeChooser = (focus = false) => {
    chooserRequest++;
    pendingChooser=null;
    const active = chooser;
    chooser = null;
    if (!active) return;
    active.events.abort();
    active.anchor.setAttribute('aria-expanded','false');
    active.panel.remove();
    if (focus && active.anchor.isConnected) active.anchor.focus({preventScroll:true});
  };
  const pick = async (anchor, si, gi, ri) => {
    const service = data[si], group = service?.groups[gi], row = group?.items[ri];
    if (!row || busy || !editing) return;
    if (chooser?.anchor === anchor) { closeChooser(true); return; }
    closeChooser();
    const ticket = chooserRequest;
    pendingChooser=anchor;
    try { await ensureInventory(); }
    catch (e) { if (layer.isConnected && ticket === chooserRequest) error.textContent = text(e?.message) || 'Склад недоступен.'; return; }
    finally { if(ticket === chooserRequest) pendingChooser=null; }
    if (!anchor.isConnected || ticket !== chooserRequest || !editing || busy) return;
    const excluded = new Set(actualItems(group).filter(other => other !== row).map(other => text(other.itemId)));
    const options = [...stock().values()].filter(item => text(item.itemId));
    const doc = layer.ownerDocument, panel = doc.createElement('div'), events = new AbortController();
    const listener = { signal: events.signal };
    const nativePopover = typeof panel.showPopover === 'function';
    panel.className = 'record-consumption-chooser';
    panel.setAttribute('data-record-consumption-chooser','');
    panel.setAttribute('role','region');
    panel.setAttribute('aria-label','Выбор продукта');
    if (nativePopover) panel.setAttribute('popover','manual');
    panel.innerHTML = '<div class="ui-search-field">'+field({name:'recordExpenseSearch',type:'search',autocomplete:'off',placeholder:'Поиск продукта',
      aria:'Поиск продукта',data:'data-record-consumption-search'})+'</div><div class="record-consumption-options" data-record-consumption-options></div>';
    (host.closest('.record-consumption-q') || layer).append(panel);
    chooser = { anchor, panel, events };
    const search = panel.querySelector('[data-record-consumption-search]');
    const results = panel.querySelector('[data-record-consumption-options]');
    const repaint = () => {
      const term = expenseSearchKey(search.value);
      results.innerHTML = options.filter(item => (term || !excluded.has(text(item.itemId))) &&
        (!term || [item.name,item.shortName,item.sku,item.barcode,item.manufacturer,item.code,item.itemCode]
          .some(value => expenseSearchKey(value).includes(term)))).map(item => {
          const label = item.name || item.shortName || 'Позиция', meta = [item.manufacturer,item.sku].filter(Boolean).join(' · ');
          const unavailable=excluded.has(text(item.itemId));
          return '<button type="button" class="ui-selector__option'+(text(row.itemId)===text(item.itemId)?' is-current':'')+
            '" '+(unavailable?'disabled':'data-record-consumption-choice="'+escapeHtml(item.itemId)+'"')+'><span class="ui-selector__option-main">'+
            '<span class="ui-selector__option-label">'+escapeHtml(label)+'</span>'+(meta?'<small>'+escapeHtml(meta)+'</small>':'')+
            (unavailable?'<small>Уже выбран в этой группе</small>':'')+'</span></button>';
        }).join('') || '<p class="record-consumption-no-results">Продукты не найдены</p>';
    };
    const position = () => {
      if (!anchor.isConnected || !layer.isConnected) { closeChooser(); return; }
      const rect=anchor.getBoundingClientRect(), vv=window.visualViewport;
      const left=vv?.offsetLeft||0, top=vv?.offsetTop||0, width=vv?.width||window.innerWidth, height=vv?.height||window.innerHeight;
      // On iPhone the list stays inside the visible viewport, independent of the scrolling row.
      if (!desktop) {
        const stationary=document.documentElement.classList.contains('keyboard-open')&&Math.abs(Number(vv?.scale||1)-1)<.02;
        const visibleTop=stationary?0:top, visibleLeft=stationary?0:left;
        const panelWidth=Math.min(width-16,340);
        // Keep the existing Q Back/title/actions usable, even while the
        // search owns the keyboard. Only the menu inside the body scrolls.
        const bodyTop=host.closest('[data-v2-q-body]')?.getBoundingClientRect().top??panel.parentElement.getBoundingClientRect().top;
        const y=Math.max(visibleTop+8,bodyTop+4);
        panel.style.width=panelWidth+'px';
        panel.style.left=(visibleLeft+(width-panelWidth)/2)+'px';
        panel.style.top=y+'px';
        panel.style.maxHeight=Math.min(300,Math.max(0,visibleTop+height-y-12))+'px';
        return;
      }
      const x=Math.min(Math.max(rect.left,left+8),left+width-Math.min(width-16,310)-8);
      const above=Math.max(0,rect.top-top-12), below=Math.max(0,top+height-rect.bottom-12);
      const upward=below<190&&above>below;
      panel.style.width=Math.max(0,Math.min(width-16,310))+'px';
      panel.style.maxHeight=Math.min(300,Math.max(100,upward?above:below))+'px';
      panel.style.left=x+'px';
      panel.style.top=(upward?Math.max(top+8,rect.top-panel.offsetHeight-4):Math.min(rect.bottom+4,top+height-panel.offsetHeight-8))+'px';
    };
    const choose = id => {
      if (chooser?.panel !== panel || !editing || busy || !service.groups.includes(group)) return;
      const product=options.find(item => text(item.itemId)===id), index=group.items.indexOf(row);
      if (!product || index<0 || group.items.some(other => other!==row && text(other.itemId)===id)) return;
      const unit=procedureConsumableUnit(product);
      group.items[index]={ itemId:id, unit, quantity:text(row.unit)===text(unit)?row.quantity:null };
      error.textContent='';
      render();
      const input=host.querySelector('[data-record-consumption-quantity="'+si+':'+gi+':'+index+'"]');
      if (desktop) input?.focus({preventScroll:true});
    };
    panel.addEventListener('click', event => {
      const option=event.target.closest('[data-record-consumption-choice]');
      if (option) choose(option.dataset.recordConsumptionChoice);
    },listener);
    panel.addEventListener('mousedown',event=>{if(event.target.closest('button'))event.preventDefault();},listener);
    doc.addEventListener(desktop?'pointerdown':'click', event => {
      if (!panel.contains(event.target) && !anchor.contains(event.target)) closeChooser();
    },{...listener,capture:true});
    layer.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeChooser(true); }
      else if (event.key === 'ArrowDown' && event.target===search) { event.preventDefault(); results.querySelector('button')?.focus(); }
    },{...listener,capture:true});
    search.addEventListener('input',()=>{repaint();if(desktop)position();},listener);
    window.addEventListener('resize',position,listener);
    if(desktop)window.addEventListener('scroll',event=>{if(!event.target?.nodeType||!panel.contains(event.target))position();},{...listener,capture:true});
    window.visualViewport?.addEventListener('resize',position,listener);
    window.visualViewport?.addEventListener('scroll',position,listener);
    repaint();
    if (nativePopover) panel.showPopover();
    anchor.setAttribute('aria-expanded','true');
    position();
    if (desktop) search.focus({preventScroll:true});
  };

  // Movement and Record consume the same native table and disclosure rows.
  // Norms remain a separate reference, never treated as actual expense.
  function render() {
    // Adding or replacing a product rebuilds the native table. Keep the
    // existing inner Q scroll position, never the outer sheet or document.
    const scrollPosition=scrollBody?.scrollTop||0;
    closeChooser();
    disposeReorders.forEach(dispose=>dispose());disposeReorders=[];
    const items=stock();
    const viewCost=costMap;
    const makeRow=(row,si,gi,ri,norm=false)=>{
      const item=items.get(text(row.itemId));
      return {row,si,gi,ri,norm,k:si+':'+gi+':'+ri,
        title:!text(row.itemId)?(planMode&&text(row.itemName)||'Выбрать продукт'):item?.name||(planMode&&text(row.itemName)||(loaded?'Товар недоступен':'…')),
        unit:row.unit||(item?procedureConsumableUnit(item):''),cost:viewCost?.get(si+':'+gi+':'+ri)??null};
    };
    const groups=data.map((service,si)=>{
      const estimated=service.groups.some(g=>actualItems(g).length)?[]:estimatedGroups.filter(row=>text(row.procedureId)===text(service.id));
      return ({
      key:service,kind:'service',level:'group',name:service.name,si,rows:[],
      children:[
        ...(estimated.length?[{key:'group-estimate:'+si,kind:'group-estimate',level:'value',name:'По норме',si,
          rows:estimated.map((row,ri)=>({...makeRow(row,si,-2,ri,true),estimated:true,title:row.name,unit:row.unit,cost:finiteAmount(row.amount)}))}]:[]),
        ...(service.rows.some(row=>row?.itemId)?[{key:'norm:'+si,kind:'norm',level:'value',name:'Расчётный расход',si,rows:service.rows.filter(row=>row?.itemId).map((row,ri)=>makeRow(row,si,-1,ri,true))}]:[]),
        ...service.groups.map((group,gi)=>({key:group,kind:'recipe',level:'value',name:text(group.name)||'Без группы',si,gi,rows:group.items.map((row,ri)=>makeRow(row,si,gi,ri))})),
      ],
    });});
    const editable=row=>editing&&!row.norm;
    const quantity=row=>field({name:'recordConsumptionQuantity'+row.k,type:'number',min:'0.000001',step:'any',inputmode:'decimal',placeholder:'—',value:row.row.quantity??'',data:'data-record-consumption-quantity="'+row.k+'" aria-label="'+escapeHtml('Количество (необязательно): '+row.title)+'"'});
    const usage=row=>editable(row)?!text(row.row.itemId)?'<span aria-hidden="true">—</span>':'<div class="inventory-editor-number service-consumable-inline-quantity">'+(desktop?quantity(row):'<div class="desktop-inline-capacity">'+quantity(row)+'</div>')+'<span class="inventory-editor-number__suffix">'+escapeHtml(row.unit)+'</span></div>'
      : !row.norm&&row.row.used===true&&noQuantity(row.row)?'<span data-record-consumption-used>Использован</span>':
        expenseQuantityMarkup(noQuantity(row.row)?'—':expenseNumber(row.row.quantity),row.unit);
    const drag={key:'drag',label:'',narrow:true,render:row=>editable(row)?'<span class="list-entry__reorder-handle" data-reorder-handle data-record-consumption-position-drag role="button" tabindex="0" aria-label="'+escapeHtml('Переместить '+row.title)+'"><span aria-hidden="true">⋮⋮</span></span>':''};
    const columns=[
      ...(editing?[drag]:[]),
      {key:'name',label:'Наименование',render:row=>editable(row)?selectionTrigger({value:row.title,
        aria:text(row.row.itemId)?'Заменить '+row.title:'Выбрать продукт',className:'record-consumption-cell-selector',
        data:'data-record-consumption-replace="'+row.k+'" aria-expanded="false"',
      }).replace('aria-haspopup="dialog"',''):escapeHtml(row.title)},
      {key:'usage',label:'Расход',narrow:true,render:usage},
      ...(costVisible&&(!editing||desktop)?[{key:'cost',label:'Себестоимость',narrow:true,render:row=>editing?
        '<output data-record-draft-cost="'+escapeHtml(row.k)+'">'+expenseCostMarkup([row.cost])+'</output>':
        priceSources.get(row.k)?.pricePeriod?'<button type="button" class="service-consumable-replace" data-record-expense-source="'+escapeHtml(row.k)+'">'+expenseCostMarkup([row.cost])+'</button>':expenseCostMarkup([row.cost])}]:[]),
      ...(editing?[{key:'remove',label:'',narrow:true,render:row=>editable(row)?compactButton({kind:'remove',data:'data-record-consumption-remove="'+row.k+'"',aria:'Убрать '+row.title}):''}]:[]),
    ];
    host.toggleAttribute('data-record-expense-view',!editing);
    host.innerHTML=inventoryTable(groups.flatMap(nestedTableRows),columns,'Расходники',{columnLayout:true});
    const allActual=groups.flatMap(nestedTableRows).filter(row=>!row.norm&&!noQuantity(row.row));
    const costNotes=[];
    if(allActual.length&&costStatus==='error')costNotes.push('Не удалось загрузить себестоимость');
    else if(costStatus==='ready'&&allActual.some(row=>row.cost==null))costNotes.push('* Не все цены известны');
    layer.querySelector('[data-record-consumption-costs]').innerHTML=!costVisible?'':editing?data.map((service,si)=>'<p class="ui-list__secondary" data-record-consumption-cost="'+si+'"></p>').join(''):
      (costNotes.length?'<p class="record-expense-cost-note">'+costNotes.join(' · ')+'</p>':'');
    const entries=applyNestedTableHierarchy(host,groups,{
      // All groups are initially expanded, including historical/saved
      // recipes. Only an explicit user fold is retained during rerender.
      openGroup:group=>expandedRead.get(group.key)!==false,
      groupCount:group=>group.kind==='service'?data[group.si].groups.reduce((n,g)=>n+g.items.length,0):group.rows.length,
      onToggle:(group,open)=>expandedRead.set(group.key,open),
      decorateHeading:({group,tr,heading,count,details,summary})=>{
        const doc=tr.ownerDocument,si=group.si;
        if(group.kind==='service')tr.dataset.recordExpenseService='';
        if(!editing){
          const rows=nestedTableRows(group).filter(row=>group.kind==='norm'||row.estimated||!row.norm);
          heading.colSpan=1;
          const wrap=doc.createElement('div');wrap.className='record-expense-view-heading';
          heading.append(wrap);wrap.append(details);
          const counter=doc.createElement('small');counter.dataset.tableGroupCount='';counter.textContent=count.textContent;wrap.append(counter);
          count.removeAttribute('data-table-group-count');
          count.dataset.tableColumn='usage';count.innerHTML=expenseTotalsMarkup(rows.map(row=>row.row));
          if(costVisible){const cost=doc.createElement('td');cost.dataset.tableColumn='cost';cost.innerHTML=expenseCostMarkup(rows.map(row=>row.cost));tr.append(cost);}
          // Only the inline add action belongs to the service heading.
          if(group.kind==='service'&&!posted){
            wrap.insertAdjacentHTML('afterbegin',compactButton({kind:'add',data:'data-record-consumption-add="'+si+'"',aria:'Добавить группу: '+group.name}));
          }
          return;
        }
        if(group.kind==='service'&&(!posted||editing)){
          const wrap=doc.createElement('div');wrap.className='record-consumption-group-tools';
          heading.append(wrap);
          wrap.insertAdjacentHTML('beforeend',compactButton({kind:'add',data:'data-record-consumption-add="'+si+'"',aria:'Добавить группу: '+group.name}));
          wrap.append(details);
        }else if(group.kind==='recipe'&&editing){
          const gi=group.gi,k=si+':'+gi,original=data[si].groups[gi];
          tr.dataset.recordConsumptionRecipe=String(si);
          tr.dataset.reorderId=String(gi);
          summary.textContent='';summary.setAttribute('aria-label','Развернуть '+group.name);
          const wrap=doc.createElement('div');wrap.className='record-consumption-group-tools record-consumption-group-edit';
          heading.append(wrap);
          wrap.insertAdjacentHTML('beforeend','<span class="list-entry__reorder-handle" data-reorder-handle data-record-consumption-group-drag role="button" tabindex="0" aria-label="'+escapeHtml('Переместить группу '+group.name)+'"><span aria-hidden="true">⋮⋮</span></span>'+
            compactButton({kind:'add',data:'data-record-consumption-pick="'+k+'"',aria:'Добавить позицию'}));
          wrap.append(details);
          wrap.insertAdjacentHTML('beforeend','<input type="text" name="recordConsumptionName'+k+'" value="'+escapeHtml(original.name||'')+'" placeholder="Название группы" data-record-consumption-name="'+k+'" aria-label="Название группы" autocomplete="off">'+
            '<span data-table-group-count>'+escapeHtml(count.textContent)+'</span>');
          count.removeAttribute('data-table-group-count');
          count.innerHTML=compactButton({kind:'remove',data:'data-record-consumption-remove-group="'+k+'"',aria:'Удалить группу'});
          count.classList.add('record-consumption-group-remove');
        }
      },
      decorateLeaf:(tr,group,index)=>{
        if(group.kind!=='recipe')return;
        tr.dataset.recordConsumptionRow=group.si+':'+group.gi;
        tr.dataset.reorderId=String(index);
      },
    });
    if(editing){
      const body=host.querySelector('tbody');
      body.classList.add('list-entries');
      for(const [si,service] of data.entries()){
        if(service.groups.length<2)continue;
        disposeReorders.push(initV2ListReorder(body,{
          selector:':scope > tr[data-record-consumption-recipe="'+si+'"]',
          handleSelector:'[data-record-consumption-group-drag]',
          onReorder:ids=>{
            if(busy)return false;
            const original=service.groups.slice(),indices=ids.map(Number);
            if(indices.length!==original.length||new Set(indices).size!==original.length||indices.some(i=>!Number.isInteger(i)||i<0||i>=original.length))return false;
            service.groups=indices.map(i=>original[i]);error.textContent='';render();return true;
          },
          onError:e=>{error.textContent=text(e?.message)||'Не удалось переместить группу.';},
        }));
      }
      for(const entry of entries){
        const first=entry.leaves.find(node=>node.dataset.recordConsumptionRow!==undefined);
        if(!first)continue;
        const key=first.dataset.recordConsumptionRow,[si,gi]=key.split(':').map(Number),group=data[si].groups[gi];
        disposeReorders.push(initV2ListReorder(body,{
          selector:':scope > tr[data-record-consumption-row="'+key+'"]',
          handleSelector:'[data-record-consumption-position-drag]',
          onReorder:ids=>{
            if(busy)return false;
            const original=group.items.slice(),indices=ids.map(Number);
            if(indices.length!==original.length||new Set(indices).size!==original.length||indices.some(i=>!Number.isInteger(i)||i<0||i>=original.length))return false;
            group.items=indices.map(i=>original[i]);error.textContent='';render();return true;
          },
          onError:e=>{error.textContent=text(e?.message)||'Не удалось переместить товар.';},
        }));
      }
    }
    sync();
    if(scrollBody&&scrollPosition>0)scrollBody.scrollTop=scrollPosition;
  }
  host.addEventListener('click', event => {
    const n = event.target.closest('button');
    if (!n || busy) return;
    const d = n.dataset;
    if(d.recordExpenseSource!==undefined){
      const quote=priceSources.get(d.recordExpenseSource),period=quote?.pricePeriod;
      if(!period)return;
      const date=value=>value?text(value).slice(0,10).split('-').reverse().join('.'):'—';
      const source=mountModal(document.body,modal(
        '<p>'+escapeHtml(stock().get(text(quote.itemId))?.name||quote.itemId)+'</p>'+
        '<p>Ставка: '+escapeHtml(money(quote.unitCost)+' / '+text(quote.unit))+'</p>'+
        '<p>Действует с '+escapeHtml(date(period.effectiveFrom))+' до '+escapeHtml(period.effectiveTo?date(period.effectiveTo)+' (не включая)':'следующего изменения цены')+'</p>'+
        '<p>'+escapeHtml([period.counterpartyName,period.catalogFilename].filter(Boolean).join(' · ')||'Закупочная цена')+'</p>'+
        (period.counterpartyId&&period.catalogId?actionBlock(button('Открыть каталог',{data:'data-record-expense-catalog'})):''),
        {title:'Себестоимость',variant:'q',surface:'app'}));
      source?.querySelector('[data-record-expense-catalog]')?.addEventListener('click',()=>{
        source.v2Close?.();
        void import('../inventory/counterparties.js').then(({openDatedCatalog})=>openDatedCatalog(period.counterpartyId,period.catalogId,{supplierName:period.counterpartyName,onSaved:()=>{pricingRequest=null;costSignature='';requestCosts();}})).catch(cause=>openNotice({title:'Каталог',message:text(cause?.message)}));
      });
      return;
    }
    if (d.recordConsumptionAdd !== undefined) {
      const si=Number(d.recordConsumptionAdd),service=data[si];
      if(!service)return;
      editing=true;
      const group=addGroup(service);
      expandedRead.set(service,true);
      expandedRead.set(group,true);
      render();
    } else if (!editing) return;
    else if (d.recordConsumptionPick !== undefined) {
      const [si,gi]=d.recordConsumptionPick.split(':').map(Number),service=data[si],group=service?.groups[gi];
      if (!group) return;
      group.items.push({itemId:'',quantity:null,unit:''});
      expandedRead.set(service,true);
      expandedRead.set(group,true);
      error.textContent='';
      render();
      host.querySelector('[data-record-consumption-pick="'+si+':'+gi+'"]')?.focus({preventScroll:true});
    } else if (d.recordConsumptionReplace !== undefined) {
      void pick(n,...d.recordConsumptionReplace.split(':').map(Number));
    } else if (d.recordConsumptionRemove !== undefined) {
      const [si,gi,ri] = d.recordConsumptionRemove.split(':').map(Number);
      data[si]?.groups[gi]?.items.splice(ri,1);
      render();
    } else if (d.recordConsumptionRemoveGroup !== undefined) {
      const [si,gi] = d.recordConsumptionRemoveGroup.split(':').map(Number);
      data[si]?.groups.splice(gi,1);
      render();
    }
  });
  host.addEventListener('input', event => {
    if (!editing || busy) return;
    const d = event.target.dataset;
    if (d.recordConsumptionQuantity !== undefined) {
      const [si,gi,ri] = d.recordConsumptionQuantity.split(':').map(Number);
      const row = data[si]?.groups[gi]?.items[ri];
      if (text(row?.itemId)) row.quantity = event.target.value;
    } else if (d.recordConsumptionName !== undefined) {
      const [si,gi] = d.recordConsumptionName.split(':').map(Number);
      if (data[si]?.groups[gi]) data[si].groups[gi].name = event.target.value;
    } else return;
    error.textContent = ''; sync();
  });
  noteField?.addEventListener('input',()=>{
    if(busy||!editing)return;
    expenseNote=noteField.value;
    fitNote();
    error.textContent='';
    sync();
  });
  visibilityAction.addEventListener('click',()=>{
    if(busy||editing)return;
    costVisible=!costVisible;
    render();
  });
  historyAction.addEventListener('click',()=>{
    if(busy||!editing||!historyExpenses.length||!data.length)return;
    const choices=historyExpenses.map((visit,index)=>button(escapeHtml(dateText(visit.date)+(visit.from?' · '+text(visit.from):'')),{
      variant:'secondary',data:'data-record-consumption-template-choice="'+index+'"',
    })).join('');
    const popup=mountModal(historyAction,modal('<div class="people-action-menu" data-record-expense-history-menu>'+choices+'</div>',{
      title:'История расхода',variant:'x',surface:'app',xRole:'action',className:'people-action-popup',
    }));
    const menu=popup?.querySelector('[data-record-expense-history-menu]');
    if(!menu)return;
    const copyExpensesToDraft=(assignments,visit)=>{
      if(busy||!layer.isConnected||!assignments.length)return;
      for(const [expense,service] of assignments){
        service.groups=clone(expense.groups);
        service.groups.forEach(group=>expandedRead.set(group,true));
        service.expanded=true;
        expandedRead.set(service,true);
      }
      historySelected=true;
      if(planMode)planHistoryId=visit?.recordId||null;
      editing=true;
      popup.v2Close?.();
      error.textContent='';
      render();
    };
    menu.querySelectorAll('[data-record-consumption-template-choice]').forEach(control=>control.addEventListener('click',()=>{
      if(busy||!layer.isConnected)return;
      const visit=historyExpenses[Number(control.dataset.recordConsumptionTemplateChoice)];
      if(!visit)return;
      const assignments=visit.expenses.map(expense=>[expense,data.find(service=>text(service.id)===expense.procedureId)])
        .filter(([,service])=>service);
      copyExpensesToDraft(assignments,visit);
    }));
  });
  action.addEventListener('click', async () => {
    if (busy) return;
    if (!planMode && !editing && !historySelected && signature() === initial) {
      editing = true;
      for (const service of data) {
        if (!service.groups.length) addGroup(service);
        // Existing manual folds are preserved when entering edit mode.
        // Newly created groups have no saved fold and default to open.
      }
      render();
      return;
    }
    if (!planMode && signature() === initial) {
      historySelected = false;
      editing = !saved;
      for (const service of data) service.groups = service.groups.map(group=>({...group,items:actualItems(group)})).filter(group=>group.items.length);
      if(editing)ensureNewRecipe();
      error.textContent = '';
      render();
      return;
    }
    let templates;
    try {
      templates = draft().map(template => ({
        procedureId: template.procedureId,
        groups: template.groups.filter(group => group.items.length).map(group => ({
          name: text(group.name),
          items: group.items.map(row => {
            const itemId=text(row.itemId),unit=text(row.unit);
            if(noQuantity(row)){
              if(planMode&&planDraft.requireQuantity)throw new Error('Укажите количество дополнительного расходника.');
              return planMode?{itemId,itemName:text(row.itemName||stock().get(itemId)?.name),quantity:null,unit}:{itemId,quantity:null,unit,used:true};
            }
            const quantity=Number(String(row.quantity).replace(',', '.'));
            if((!unit&&!planMode)||!Number.isFinite(quantity)||quantity<=0)
              throw new Error('Введите количество больше нуля или оставьте поле пустым.');
            return planMode?{itemId,itemName:text(row.itemName||stock().get(itemId)?.name),quantity,unit}:{itemId,quantity,unit};
          }),
        })),
      })).filter(template => template.groups.length);
    } catch(e) { error.textContent = text(e.message); return; }
    busy = true; sync(); error.textContent = '';
    try {
      if(planMode){
        await planDraft.onApply(clone(templates),{recipeRecordId:planHistoryId});
        layer.v2Close?.();
        return;
      }
      // Dedicated Core contract. Never send these as product sales, write
      // local-only facts, or issue manual movements from the frontend.
      const response = await apiRequest('/business-state/records/' + encodeURIComponent(record.id) + '/consumables', {
        method: 'PUT', body: JSON.stringify({ templates, note: expenseNote }), timeoutMs: 60000,
      });
      const payload = await response.json().catch(() => ({}));
      if (response.status === 404) throw new Error('Не удалось сохранить расход.');
      if (!response.ok) throw new Error(Array.isArray(payload.message) ? payload.message.join('; ') : text(payload.message) || 'Не удалось сохранить расход.');
      if (text(payload.recordId) !== text(record.id) || !Array.isArray(payload.templates) || payload.note !== expenseNote)
        throw new Error('Не удалось подтвердить сохранение расхода.');
      // The server is the owner of the saved template. Switch immediately
      // to plain reading mode only after the acknowledgement.
      for (const service of data) {
        service.groups = actualGroups({ consumableTemplates: payload.templates }, service.id);
      }
      initial = signature();
      posted = payload.posted === true;
      estimatedGroups=Array.isArray(payload.consumptionGroupExpenses)?clone(payload.consumptionGroupExpenses):[];
      saved = hasActual() || Boolean(expenseNote) || estimatedGroups.length>0;
      historySelected = false;
      editing = !saved;
      if(editing)ensureNewRecipe();
      costSignature='';
      if (layer.isConnected) render();
      await Promise.resolve().then(onSaved).catch(() => null);
    } catch(e) {
      if (layer.isConnected) error.textContent = text(e.message) || 'Расход не сохранён.';
    } finally { busy = false; if (layer.isConnected) sync(); }
  });
  const closeLayer=layer.v2Close;
  layer.v2Close=()=>{
    noteResize?.disconnect();
    closeChooser();
    closeLayer?.();
  };
  // A past catalog can now price a saved group. Read the updated valuation
  // without changing grams, stock movements, or the user's open draft.
  if(!planMode&&estimatedGroups.length&&record.id){
    void apiRequest('/business-state/records/'+encodeURIComponent(record.id)+'/consumables')
      .then(async response=>response.ok?response.json():null).then(result=>{
        if(!layer.isConnected||editing||!Array.isArray(result?.consumptionGroupExpenses))return;
        estimatedGroups=clone(result.consumptionGroupExpenses);
        render();
      }).catch(()=>{});
  }
  void ensureInventory().catch(() => {});
  render();
  return layer;
}

