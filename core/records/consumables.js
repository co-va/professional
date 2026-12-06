import { actionBlock, button, compactButton, escapeHtml, field, modal, mountModal, openNotice, initV2ListReorder } from '../../ui/ui.js';
import { inventoryTable } from '../inventory/desktop.js';
import { applyNestedTableHierarchy, nestedTableRows, setSharedActionVisible } from '../../ui/page/page.js';
import { isV2DesktopWorkspace } from '../../ui/v2/geometry.js';
import { apiRequest } from '../auth.js';
import { getInventoryItems, getInventoryMovements } from '../inventory/data.js';
import { loadInventory, previewInventoryHistoricalCosts, applyInventoryHistoricalCosts } from '../inventory/service.js';
import { getRecords } from '../record/index.js';
import { openConsumablePicker, procedureConsumableSummary, procedureConsumableUnit, procedureConsumableFactor, procedureConsumablePackPriceConflict } from '../service/procedures/consumables.js';

const clone = value => JSON.parse(JSON.stringify(value));
const text = value => String(value ?? '').trim();
const dateText = value => text(value).slice(0,10).split('-').reverse().join(' ');
const money = value => Number(value).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽';
const personKeys = record => [record?.person?.key, record?.person?.id].map(text).filter(Boolean);
const samePerson = (left, right) => {
  const ids = new Set(personKeys(left));
  return ids.size > 0 && personKeys(right).some(id => ids.has(id));
};
const visitMoment = record => text(record?.date).slice(0,10) + 'T' + (text(record?.from) || '00:00');
function previousTemplates(record, procedureId, records) {
  return records.filter(previous =>
    text(previous.id) !== text(record.id) && samePerson(previous, record) &&
    visitMoment(previous) < visitMoment(record) &&
    previous.status !== 'cancelled' && previous.attendance !== 'no-show' &&
    actualGroups(previous, procedureId).some(group => group.items?.length)
  ).sort((left, right) => visitMoment(right).localeCompare(visitMoment(left)));
}

function actualGroups(record, procedureId) {
  const template = (Array.isArray(record?.consumableTemplates) ? record.consumableTemplates : [])
    .find(row => text(row.procedureId) === procedureId);
  return Array.isArray(template?.groups) ? clone(template.groups) : [];
}

// Posted expenses use the net historical movement cost for the same
// procedure/item. Core aggregates identical items across recipes, so the
// per-recipe allocation is proportional to the quantity actually consumed.
export function recordExpenseViewCosts(recordId, posted, services, items, movements, repairPlan=null) {
  const byId=new Map(items.map(item=>[text(item.itemId),item]));
  const key=(serviceId,itemId)=>JSON.stringify([text(serviceId),text(itemId)]);
  const ledger=new Map(), required=new Map();
  // When the server reports unreliable historical pricing, use a single
  // explicitly labelled current-price estimate for the entire visit. Never
  // mix corrupted historical sums with correct-looking current row values.
  let estimated=posted&&Boolean(repairPlan?.changes?.length || repairPlan?.unresolved?.some(row=>[
    'allocated-pack-price','ambiguous-pack-conversion','ambiguous-historical-source',
    'inconsistent-saved-cost','allocation-evidence','record-reversal',
  ].includes(row.reason)));

  if(posted) {
    for(const movement of movements) {
      if(movement.sourceType!=='record-consumption'||text(movement.sourceId||movement.recordId)!==text(recordId))continue;
      for(const line of movement.lines||[]){
        if(procedureConsumablePackPriceConflict(byId.get(text(line.itemId)),line))estimated=true;
        const k=key(movement.procedureKey,line.itemId);
        const entry=ledger.get(k)||{quantity:0,amount:0,known:true,unit:line.unit};
        const sign=line.direction==='OUT'?1:line.direction==='IN'?-1:0;
        const qty=Number(line.quantity);
        if(!sign||!Number.isFinite(qty)||qty<0||entry.unit!==line.unit){entry.known=false;ledger.set(k,entry);continue;}
        entry.quantity+=sign*qty;
        if(line.amount==null||line.amount===''||!Number.isFinite(Number(line.amount)))entry.known=false;
        else entry.amount+=sign*Number(line.amount);
        ledger.set(k,entry);
      }
    }
    for(const service of services)for(const group of service.groups)for(const row of group.items){
      const k=key(service.id,row.itemId), entry=required.get(k)||{quantity:0,known:true};
      const historical=ledger.get(k), item=byId.get(text(row.itemId));
      const factor=historical?procedureConsumableFactor({...item,unit:historical.unit},row.unit):null;
      const qty=Number(row.quantity);
      if(factor==null||!Number.isFinite(qty)||qty<=0)entry.known=false;
      else entry.quantity+=qty*factor;
      required.set(k,entry);
    }
  }
  const cost=(service,row,norm=false)=>{
    if(!posted||norm||estimated){
      const result=procedureConsumableSummary([row],items);
      return result.calculated?result.total:null;
    }
    const k=key(service.id,row.itemId),entry=ledger.get(k),need=required.get(k);
    if(!entry?.known||!need?.known||entry.quantity<=0||entry.amount<0||Math.abs(entry.quantity-need.quantity)>0.001)return null;
    const factor=procedureConsumableFactor({...byId.get(text(row.itemId)),unit:entry.unit},row.unit);
    return factor==null?null:entry.amount/entry.quantity*Number(row.quantity)*factor;
  };
  cost.estimated=estimated;
  return cost;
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

export function openRecordConsumptionEditor(record, services = [], { onSaved = () => {} } = {}) {
  const data = services.map(service => ({
    ...service, groups: actualGroups(record, service.id), expanded: false, templateChoice: '',
  }));
  let editing = false;
  const expandedRead = new Map();
  let disposeReorders = [];
  let posted = record.consumablesPosted === true;
  const signature = () => JSON.stringify(data.map(({ id, groups }) => ({
    procedureId: id,
    groups: groups.filter(group => group.items?.length).map(group => ({
      name: text(group.name), items: group.items.map(row => ({
        itemId: text(row.itemId), quantity: row.quantity == null || row.quantity === '' ? null : Number(String(row.quantity).replace(',', '.')), unit: text(row.unit),
      })),
    })),
  })));
  let initial = signature();
  // A stored empty array is an explicit saved choice, not an invitation to
  // restore a previous individual expense. Only new/unset records get a copy.
  const history = getRecords();
  const datesFor = service => previousTemplates(record, service.id, history);
  if (!posted && !Array.isArray(record.consumableTemplates)) {
    for (const service of data) {
      const latest = datesFor(service)[0];
      if (service.groups.length || !latest) continue;
      service.groups = actualGroups(latest, service.id);
      service.templateChoice = 'record:' + text(latest.id);
      service.expanded = true;
    }
  }
  const panel = '<div class="ui-table-totals" data-table-totals-align="end"><output data-record-consumption-count aria-label="Количество позиций">0</output></div><div data-record-consumption-services></div><div data-record-consumption-costs></div>' +
    '<div data-record-cost-repair hidden></div><div class="form-error" role="alert" data-record-consumption-error></div>' +
    actionBlock(button('Редактировать', { variant: 'outline', data: 'data-record-consumption-action' }));
  const layer = mountModal(document.body, modal(panel, { title: 'Расходники', variant: 'q', surface: 'app', className: 'record-consumption-q service-consumables-q' }));
  if (!layer) return null;
  const host = layer.querySelector('[data-record-consumption-services]');
  const desktop = isV2DesktopWorkspace(layer.closest('[data-v2-app]'));
  const count = layer.querySelector('[data-record-consumption-count]');
  const action = layer.querySelector('[data-record-consumption-action]');
  const error = layer.querySelector('[data-record-consumption-error]');
  const actions = action?.closest('.modal-actions');
  let busy = false;
  let loaded = false;
  let repairPlan=null,repairBusy=false;
  const repairHost=layer.querySelector('[data-record-cost-repair]');
  const stock = () => new Map(getInventoryItems().map(item => [text(item.itemId), item]));
  const draft = () => data.map(({ id, groups }) => ({ procedureId: id, groups }));
  const sync = () => {
    const changed = signature() !== initial;
    count.textContent = String(data.reduce((sum,service)=>sum+service.groups.reduce((n,group)=>n+group.items.length,0),0));
    const hasOpen = posted || data.some(service => service.expanded || service.groups.length);
    setSharedActionVisible(actions, hasOpen || editing || changed);
    const applying = editing || changed;
    action.textContent = applying ? 'Применить' : 'Редактировать';
    action.classList.toggle('ui-button--outline', !applying);
    action.disabled = busy;
    syncRepairAction();
    layer.querySelectorAll('[data-record-consumption-cost]').forEach(node => {
      const service = data[Number(node.dataset.recordConsumptionCost)];
      if (!service) return;
      const rows = service.groups.flatMap(group => group.items || []);
      const result = procedureConsumableSummary(rows, getInventoryItems());
      node.textContent = result.calculated ? service.name + ' · Себестоимость: ' + money(result.total) +
        (result.complete ? '' : ' · неполная') : '';
    });
  };
  // A temporary recovery action is visible only for a posted record whose
  // Core preview has candidates or unresolved evidence. No write on opening Q.
  function syncRepairAction(){
    const available=posted&&!editing&&signature()===initial&&
      repairPlan?.changes?.length;
    repairHost.hidden=!available;
    repairHost.innerHTML=available?button('Проверить себестоимость',{
      variant:'outline',data:'data-record-cost-repair-open',disabled:busy||repairBusy,
    }):'';
  }
  async function checkRecordCosts(){
    if(!posted||!layer.isConnected)return;
    try{
      const plan=await previewInventoryHistoricalCosts(text(record.id));
      if(!layer.isConnected)return;
      repairPlan=plan;if(!editing)render();else syncRepairAction();
    }catch{
      // Older Core or temporary read failure must not block normal Record.
      repairPlan=null;syncRepairAction();
    }
  }
  const repairReason={
    'allocated-pack-price':'Цена партии совпадает с ценой упаковки',
    'ambiguous-pack-conversion':'Не подтверждено содержимое упаковки',
    'ambiguous-historical-source':'Неоднозначная историческая цена',
    'inconsistent-saved-cost':'Не согласуются сохранённые сумма и цена',
    'allocation-evidence':'Не согласуются распределения партии',
    'unknown-cost':'Нет сохранённой цены',
    'record-reversal':'Есть обратная корректировка расхода',
  };
  repairHost.addEventListener('click',async event=>{
    if(!event.target.closest('[data-record-cost-repair-open]')||busy||repairBusy||editing)return;
    repairBusy=true;syncRepairAction();
    try{
      // One review can recover the matching historical expense lines for
      // the entire current tenant; no need to reopen each record individually.
      const plan=await previewInventoryHistoricalCosts('');
      if(!layer.isConnected)return;
      if(!plan)throw new Error('Сервер ещё не поддерживает восстановление себестоимости.');
      const groups=new Map();
      for(const row of plan.changes){
        const key=JSON.stringify([row.itemId,row.unit,row.historicalPackPrice,row.correctedFallbackRate,row.evidence]);
        const group=groups.get(key)||{...row,lines:0,before:0,after:0};
        group.lines++;group.before+=row.beforeAmount;group.after+=row.afterAmount;groups.set(key,group);
      }
      const rows=[...groups.values()];
      const table=rows.length?inventoryTable(rows,[
        {key:'name',label:'Наименование',render:row=>escapeHtml(row.name)+'<small class="ui-list__secondary">'+
          escapeHtml(row.evidence.map(q=>money(q.packPrice)+' / '+expenseNumber(q.unitsPerOffer)+' '+row.unit).join('; '))+
          ' · '+escapeHtml(String(row.lines))+' поз.</small>'},
        {key:'before',label:'Было',narrow:true,render:row=>escapeHtml(money(row.before))},
        {key:'after',label:'Станет',narrow:true,render:row=>escapeHtml(money(row.after))},
      ],'Восстановление себестоимости'):'<p>Нет строк, для которых подтверждается ошибка резервной цены упаковки.</p>';
      const unresolved=plan.unresolved.length?'<p class="ui-list__secondary">Требуют отдельной сверки: '+escapeHtml(String(plan.unresolved.length))+'</p>'+
        '<div class="form-grid">'+plan.unresolved.map(row=>'<p class="ui-list__secondary">'+escapeHtml(row.name+' · '+(repairReason[row.reason]||row.reason))+
          (row.amount==null?'':' · '+escapeHtml(money(row.amount)))+'</p>').join('')+'</div>':'';
      const markup='<div class="form-grid"><p>Сохранённые расходы по всему Журналу. Изменяются только суммы себестоимости; количество, партии, остатки и платежи не изменяются.</p>'+
        '<p><strong>'+escapeHtml(String(plan.changes.length))+' поз.</strong> · '+escapeHtml(money(plan.beforeAmount))+' → '+escapeHtml(money(plan.afterAmount))+'</p>'+
        table+unresolved+'<p class="form-error" role="alert" data-cost-repair-error></p>'+
        (plan.changes.length?actionBlock(button('Применить',{data:'data-cost-repair-apply'})):'')+'</div>';
      const popup=mountModal(layer,modal(markup,{title:'Восстановление себестоимости',variant:'q',surface:'app'}));
      if(!popup)throw new Error('Не удалось открыть проверку себестоимости.');
      const apply=popup.querySelector('[data-cost-repair-apply]');
      apply?.addEventListener('click',async()=>{
        if(apply.disabled||busy||!layer.isConnected)return;
        apply.disabled=true;busy=true;sync();
        let confirmed=false;
        try{
          const result=await applyInventoryHistoricalCosts(plan);
          confirmed=true;
          await loadInventory();
          if(layer.isConnected){
            repairPlan=null;render();
            await checkRecordCosts();
          }
          popup.v2Close?.();
          if(result.unresolved?.length)openNotice({title:'Себестоимость',message:'Исправлено: '+result.updatedCount+'. Требуют сверки: '+result.unresolved.length+'.'});
        }catch(e){
          if(popup.isConnected)popup.querySelector('[data-cost-repair-error]').textContent=confirmed?
            'Суммы исправлены. Не удалось обновить склад: '+text(e.message):text(e.message)||'Не удалось восстановить себестоимость.';
          if(!confirmed)apply.disabled=false;
        }finally{busy=false;if(layer.isConnected)sync();}
      });
    }catch(e){if(layer.isConnected)openNotice({title:'Себестоимость',message:text(e.message)||'Не удалось проверить себестоимость.'});}
    finally{repairBusy=false;if(layer.isConnected)syncRepairAction();}
  });
  const addGroup = (service, name = '') => {
    const group = { name, items: [] };
    service.groups.push(group);
    if (service.templateChoice === 'standard') service.templateChoice = '';
    service.expanded = true;
    return group;
  };
  const pick = async (si, gi, ri = null) => {
    const service = data[si];
    if (!service || busy || !editing) return;
    const group = service.groups[gi];
    if (!group) return;
    try { await inventoryLoad; }
    catch (e) { openNotice({ title: 'Расходники', message: text(e?.message) || 'Не удалось загрузить склад.' }); return; }
    if (!layer.isConnected) return;
    const excluded = new Set(group.items.filter((_, index) => index !== ri).map(row => text(row.itemId)));
    openConsumablePicker(excluded, selected => {
      if (!layer.isConnected || !editing || !service.groups.includes(group)) return;
      if (ri !== null) {
        const current = group.items[ri];
        if (!current) return;
        // Keep the quantity only if the stock consumption unit is unchanged.
        group.items[ri] = {
          ...selected, quantity: text(current.unit) === text(selected.unit) ? current.quantity : null,
        };
      } else group.items.push(selected);
      expandedRead.set(service,true);
      expandedRead.set(group,true);
      error.textContent = '';
      render();
    });
  };

  // Movement and Record consume the same native table and disclosure rows.
  // Norms remain a separate reference, never treated as actual expense.
  function render() {
    disposeReorders.forEach(dispose=>dispose());disposeReorders=[];
    const items=stock();
    const viewCost=editing?null:recordExpenseViewCosts(record.id,posted,data,[...items.values()],getInventoryMovements(),repairPlan);
    const makeRow=(row,si,gi,ri,norm=false)=>{
      const item=items.get(text(row.itemId));
      return {row,si,gi,ri,norm,k:si+':'+gi+':'+ri,
        title:item?.name||(loaded?'Товар недоступен':'…'),
        unit:row.unit||(item?procedureConsumableUnit(item):''),cost:viewCost?viewCost(data[si],row,norm):null};
    };
    const groups=data.map((service,si)=>({
      key:service,kind:'service',level:'group',name:service.name,si,rows:[],
      children:[
        ...(service.rows.some(row=>row?.itemId)?[{key:'norm:'+si,kind:'norm',level:'value',name:'Расчётный расход',si,rows:service.rows.filter(row=>row?.itemId).map((row,ri)=>makeRow(row,si,-1,ri,true))}]:[]),
        ...service.groups.map((group,gi)=>({key:group,kind:'recipe',level:'value',name:text(group.name)||'Без группы',si,gi,rows:group.items.map((row,ri)=>makeRow(row,si,gi,ri))})),
      ],
    }));
    const editable=row=>editing&&!row.norm;
    const quantity=row=>field({name:'recordConsumptionQuantity'+row.k,type:'number',min:'0.000001',step:'any',inputmode:'decimal',placeholder:'—',value:row.row.quantity??'',data:'data-record-consumption-quantity="'+row.k+'" aria-label="'+escapeHtml('Расход: '+row.title)+'"'});
    const usage=row=>editable(row)?'<div class="inventory-editor-number service-consumable-inline-quantity">'+(desktop?quantity(row):'<div class="desktop-inline-capacity">'+quantity(row)+'</div>')+'<span class="inventory-editor-number__suffix">'+escapeHtml(row.unit)+'</span></div>'
      : expenseQuantityMarkup(row.row.quantity==null||row.row.quantity===''?'—':expenseNumber(row.row.quantity),row.unit);
    const drag={key:'drag',label:'',narrow:true,render:row=>editable(row)?'<span class="list-entry__reorder-handle" data-reorder-handle data-record-consumption-position-drag role="button" tabindex="0" aria-label="'+escapeHtml('Переместить '+row.title)+'"><span aria-hidden="true">⋮⋮</span></span>':''};
    const columns=[
      ...(editing?[drag]:[]),
      {key:'name',label:'Наименование',render:row=>editable(row)?'<button type="button" class="service-consumable-replace" title="'+escapeHtml(row.title)+'" data-record-consumption-replace="'+row.k+'" aria-label="'+escapeHtml('Заменить '+row.title)+'">'+escapeHtml(row.title)+'</button>':escapeHtml(row.title)},
      {key:'usage',label:'Расход',narrow:true,render:usage},
      ...(!editing?[{key:'cost',label:'Себестоимость',narrow:true,render:row=>expenseCostMarkup([row.cost])}]:[]),
      ...(editing?[{key:'remove',label:'',narrow:true,render:row=>editable(row)?compactButton({kind:'remove',data:'data-record-consumption-remove="'+row.k+'"',aria:'Убрать '+row.title}):''}]:[]),
    ];
    host.toggleAttribute('data-record-expense-view',!editing);
    host.innerHTML=inventoryTable(groups.flatMap(nestedTableRows),columns,'Расходники',{columnLayout:true});
    const allActual=groups.flatMap(nestedTableRows).filter(row=>!row.norm);
    layer.querySelector('[data-record-consumption-costs]').innerHTML=editing?data.map((service,si)=>'<p class="ui-list__secondary" data-record-consumption-cost="'+si+'"></p>').join(''):
      (allActual.length?'<p class="record-expense-cost-note">'+(posted&&viewCost?.estimated?'Расчёт по текущим закупочным ценам · исторические суммы требуют сверки':posted?'По складским движениям':'Расчётная себестоимость')+(allActual.some(row=>row.cost==null)?' · * неполная; — нет данных':'')+'</p>':'');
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
          const rows=nestedTableRows(group).filter(row=>group.kind==='norm'||!row.norm);
          heading.colSpan=1;
          const wrap=doc.createElement('div');wrap.className='record-expense-view-heading';
          heading.append(wrap);wrap.append(details);
          const counter=doc.createElement('small');counter.dataset.tableGroupCount='';counter.textContent=count.textContent;wrap.append(counter);
          count.removeAttribute('data-table-group-count');
          count.dataset.tableColumn='usage';count.innerHTML=expenseTotalsMarkup(rows.map(row=>row.row));
          const cost=doc.createElement('td');cost.dataset.tableColumn='cost';cost.innerHTML=expenseCostMarkup(rows.map(row=>row.cost));tr.append(cost);
          // Keep the existing add/history actions accessible for unposted
          // records; they share the heading rather than the numeric columns.
          if(group.kind==='service'&&!posted){
            wrap.insertAdjacentHTML('afterbegin',compactButton({kind:'add',data:'data-record-consumption-add="'+si+'"',aria:'Добавить группу: '+group.name}));
            if(datesFor(data[si]).length)wrap.insertAdjacentHTML('beforeend',compactButton({kind:'history',data:'data-record-consumption-template="'+si+'" data-v2-anchor-width="260" aria-haspopup="dialog"',aria:'Расход предыдущих посещений: '+group.name}));
          }
          return;
        }
        if(group.kind==='service'&&(!posted||editing)){
          const wrap=doc.createElement('div');wrap.className='record-consumption-group-tools';
          heading.append(wrap);
          wrap.insertAdjacentHTML('beforeend',compactButton({kind:'add',data:'data-record-consumption-add="'+si+'"',aria:'Добавить группу: '+group.name}));
          wrap.append(details);
          if(datesFor(data[si]).length){
            wrap.insertAdjacentHTML('beforeend',compactButton({kind:'history',data:'data-record-consumption-template="'+si+'" data-v2-anchor-width="260" aria-haspopup="dialog"',aria:'Расход предыдущих посещений: '+group.name}));
          }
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
  }
  host.addEventListener('click', event => {
    const n = event.target.closest('button');
    if (!n || busy) return;
    const d = n.dataset;
    if (d.recordConsumptionAdd !== undefined) {
      const si=Number(d.recordConsumptionAdd),service=data[si];
      if(!service)return;
      editing=true;
      const group=addGroup(service);
      expandedRead.set(service,true);
      expandedRead.set(group,true);
      render();
    } else if(d.recordConsumptionTemplate !== undefined){
      openHistoryTemplate(Number(d.recordConsumptionTemplate),n);
    } else if (!editing) return;
    else if (d.recordConsumptionPick !== undefined) {
      void pick(...d.recordConsumptionPick.split(':').map(Number));
    } else if (d.recordConsumptionReplace !== undefined) {
      void pick(...d.recordConsumptionReplace.split(':').map(Number));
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
      if (row) row.quantity = event.target.value;
    } else if (d.recordConsumptionName !== undefined) {
      const [si,gi] = d.recordConsumptionName.split(':').map(Number);
      if (data[si]?.groups[gi]) data[si].groups[gi].name = event.target.value;
    } else return;
    error.textContent = ''; sync();
  });
  function openHistoryTemplate(si,anchor){
    const service=data[si];
    if(!service||busy||(posted&&!editing))return;
    const dates=datesFor(service);
    if(!dates.length)return;
    const choices=dates.map((previous,index)=>button(dateText(previous.date)+(previous.from?' · '+text(previous.from):''),{
      variant:'secondary',data:'data-record-consumption-template-choice="'+index+'"',
    })).join('')+button('Без индивидуального расхода',{variant:'secondary',data:'data-record-consumption-template-choice="standard"'});
    const popup=mountModal(anchor,modal('<div class="people-action-menu">'+choices+'</div>',{
      title:'Расход предыдущих посещений',variant:'x',surface:'app',xRole:'action',className:'people-action-popup',
    }));
    popup?.querySelectorAll('[data-record-consumption-template-choice]').forEach(control=>control.addEventListener('click',()=>{
      if(busy||!layer.isConnected)return;
      const choice=control.dataset.recordConsumptionTemplateChoice;
      const previous=choice==='standard'?null:dates[Number(choice)];
      if(choice!=='standard'&&!previous)return;
      service.groups=previous?actualGroups(previous,service.id):[];
      service.groups.forEach(group=>expandedRead.set(group,true));
      service.templateChoice=previous?'record:'+text(previous.id):'standard';
      service.expanded=true;
      expandedRead.set(service,true);
      editing=false;
      popup.v2Close?.();
      error.textContent='';
      render();
    }));
  }
  action.addEventListener('click', async () => {
    if (busy) return;
    if (!editing && signature() === initial) {
      editing = true;
      for (const service of data) {
        if (service.expanded && !service.groups.length) addGroup(service);
        // Existing manual folds are preserved when entering edit mode.
        // Newly created groups have no saved fold and default to open.
      }
      render();
      return;
    }
    if (signature() === initial) {
      editing = false;
      for (const service of data) service.groups = service.groups.filter(group => group.items?.length);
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
            const quantity = Number(String(row.quantity ?? '').replace(',', '.'));
            if (!text(row.itemId) || !text(row.unit) || !Number.isFinite(quantity) || quantity <= 0)
              throw new Error('Укажите количество каждого товара.');
            return { itemId: text(row.itemId), quantity, unit: text(row.unit) };
          }),
        })),
      })).filter(template => template.groups.length);
    } catch(e) { error.textContent = text(e.message); return; }
    busy = true; sync(); error.textContent = '';
    try {
      // Dedicated Core contract. Never send these as product sales, write
      // local-only facts, or issue manual movements from the frontend.
      const response = await apiRequest('/business-state/records/' + encodeURIComponent(record.id) + '/consumables', {
        method: 'PUT', body: JSON.stringify({ templates }), timeoutMs: 60000,
      });
      const payload = await response.json().catch(() => ({}));
      if (response.status === 404) throw new Error('Сервер ещё не обновлён до версии сохранения расхода.');
      if (!response.ok) throw new Error(Array.isArray(payload.message) ? payload.message.join('; ') : text(payload.message) || 'Не удалось сохранить расход.');
      if (text(payload.recordId) !== text(record.id) || !Array.isArray(payload.templates))
        throw new Error('Сервер не подтвердил сохранение шаблона.');
      // The server is the owner of the saved template. Switch immediately
      // to plain reading mode only after the acknowledgement.
      for (const service of data) {
        service.groups = actualGroups({ consumableTemplates: payload.templates }, service.id);
      }
      initial = signature();
      posted = payload.posted === true;
      editing = false;
      if (layer.isConnected) render();
      if (payload.posted === true) await loadInventory().catch(() => null);
      await Promise.resolve().then(onSaved).catch(() => null);
    } catch(e) {
      if (layer.isConnected) error.textContent = text(e.message) || 'Расход не сохранён.';
    } finally { busy = false; if (layer.isConnected) sync(); }
  });
  const inventoryLoad = loadInventory({ preferRecent: true }).then(() => {
    loaded = true;
    if (layer.isConnected && !host.contains(document.activeElement) && !host.querySelector('.is-reordering')) render();
  });
  void inventoryLoad.then(checkRecordCosts).catch(e => { if (layer.isConnected) error.textContent = text(e.message) || 'Склад недоступен.'; });
  render();
  return layer;
}
