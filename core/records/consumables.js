import { actionBlock, button, compactButton, escapeHtml, field, modal, mountModal, openNotice, initV2ListReorder } from '../../ui/ui.js';
import { inventoryTable } from '../inventory/desktop.js';
import { applyNestedTableHierarchy, nestedTableRows, setSharedActionVisible } from '../../ui/page/page.js';
import { isV2DesktopWorkspace } from '../../ui/v2/geometry.js';
import { moveDesktopQTool } from '../../ui/v2/z-layout.js';
import { HISTORY_ICON } from '../../ui/buttons/index.js';
import { apiRequest } from '../auth.js';
import { getInventoryItems } from '../inventory/data.js';
import { loadInventory, previewInventoryHistoricalCosts, applyInventoryHistoricalCosts } from '../inventory/service.js';
import { getRecords } from '../record/index.js';
import { workplaceForId } from '../workplace-time.js';
import { zonedDateTimeParts } from '../time/index.js';
import { openConsumablePicker, procedureConsumableUnit } from '../service/procedures/consumables.js';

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

// Core returns amounts, not inputs for another local price calculation.
const finiteAmount=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))?Number(value):null;
const costKey=(procedureId,itemId)=>JSON.stringify([text(procedureId),text(itemId)]);
const unitKey=value=>text(value).toLowerCase().replace(/\.$/,'');
async function serverCostRequest(path,body){
  const response=await apiRequest('/inventory'+path,body?{method:'POST',body:JSON.stringify(body)}:{method:'GET'});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||!Array.isArray(result.rows))throw Error('Не удалось получить себестоимость');
  return result.rows;
}
// Core groups posted amounts by service/item. Split only the returned money
// between matching recipe rows, conserving the server amount to the kopeck.
export function recordExpenseViewCosts(entries,quotes,savedRows=null){
  const result=new Map(),groups=new Map();
  entries.forEach((entry,index)=>{
    const quote=quotes[index];
    if(savedRows===null||entry.norm){
      result.set(entry.k,quote?.itemId===entry.itemId?finiteAmount(quote.amount):null);
      return;
    }
    const key=costKey(entry.procedureId,entry.itemId);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push({entry,quote});
  });
  const saved=new Map((savedRows||[]).map(row=>[costKey(row.procedureId,row.itemId),row]));
  for(const [key,group] of groups){
    const row=saved.get(key),amount=finiteAmount(row?.amount),quantity=finiteAmount(row?.quantity);
    const quantities=group.map(({entry,quote})=>unitKey(entry.unit)===unitKey(row?.unit)
      ?finiteAmount(entry.quantity):quote?.itemId===entry.itemId?finiteAmount(quote.stockQuantity):null);
    if(amount===null||quantity===null||quantity<=0||quantities.some(q=>q===null||q<=0)||Math.abs(quantities.reduce((sum,q)=>sum+q,0)-quantity)>0.001){
      group.forEach(({entry})=>result.set(entry.k,null));continue;
    }
    const cents=Math.round(amount*100);let allocated=0;
    group.forEach(({entry},i)=>{
      const next=i===group.length-1?cents-allocated:Math.round(cents*quantities[i]/quantity);
      allocated+=next;result.set(entry.k,next/100);
    });
  }
  return result;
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
  const hasActual = () => data.some(service => service.groups.some(group => group.items?.length));
  let saved = hasActual();
  let editing = !saved;
  let historySelected = false;
  const ensureNewRecipe = () => {
    for (const service of data) if (!service.groups.length) {
      service.groups.push({name:'',items:[]});
      service.expanded = true;
    }
  };
  if (editing) ensureNewRecipe();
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
  // New expenses start empty. Past visits are read only after explicit selection.
  const history = getRecords();
  const datesFor = service => previousTemplates(record, service.id, history);
  const historyDates = [...new Map(data.flatMap(datesFor).map(previous => [text(previous.id), previous])).values()]
    .sort((left,right) => visitMoment(right).localeCompare(visitMoment(left)));
  const panel = '<div class="ui-table-totals" data-table-totals-align="end"><output data-record-consumption-count aria-label="Количество позиций">0</output></div><div data-record-consumption-services></div><div data-record-consumption-costs></div>' +
    '<div data-record-cost-repair hidden></div><div class="form-error" role="alert" data-record-consumption-error></div>' +
    button('Редактировать', { variant: 'outline', data: 'data-record-consumption-action' }) +
    button(HISTORY_ICON, { variant: 'secondary', aria:'История', data:'data-record-consumption-history data-v2-anchor-width="260" aria-haspopup="dialog"' });
  const layer = mountModal(document.body, modal(panel, { title: 'Расходники', variant: 'q', surface: 'app', className: 'record-consumption-q service-consumables-q' }));
  if (!layer) return null;
  const host = layer.querySelector('[data-record-consumption-services]');
  const desktop = isV2DesktopWorkspace(layer.closest('[data-v2-app]'));
  const count = layer.querySelector('[data-record-consumption-count]');
  const action = layer.querySelector('[data-record-consumption-action]');
  const error = layer.querySelector('[data-record-consumption-error]');
  const historyAction = layer.querySelector('[data-record-consumption-history]');
  moveDesktopQTool(action,{compactHeader:true,titleBelow:true});
  moveDesktopQTool(historyAction,{compactHeader:true,titleBelow:true});
  let busy = false;
  let loaded = false;
  let costMap=new Map(),costSignature='',costRevision=0,costStatus='idle',repairBusy=false;
  const repairHost=layer.querySelector('[data-record-cost-repair]');
  const stock = () => new Map(getInventoryItems().map(item => [text(item.itemId), item]));
  const draft = () => data.map(({ id, groups }) => ({ procedureId: id, groups }));
  const sync = () => {
    const changed = signature() !== initial;
    count.textContent = String(data.reduce((sum,service)=>sum+service.groups.reduce((n,group)=>n+group.items.length,0),0));
    setSharedActionVisible(action, saved || changed || historySelected);
    const applying = editing || changed || historySelected;
    action.textContent = applying ? 'Применить' : 'Редактировать';
    action.classList.toggle('ui-button--outline', !applying);
    action.disabled = busy;
    historyAction.disabled = busy || !historyDates.length;
    repairHost.hidden=!(posted&&!editing&&!historySelected&&signature()===initial&&hasActual());
    if(!repairHost.hidden&&!repairHost.firstElementChild)repairHost.innerHTML=actionBlock(button('Исправить себестоимость',{variant:'outline',data:'data-record-cost-repair-open'}));
    const repairAction=repairHost.querySelector('button');if(repairAction)repairAction.disabled=busy||repairBusy;
    updateCostLabels();
    requestCosts();
  };
  function costEntries(){
    const entries=[];
    data.forEach((service,si)=>{
      service.rows.filter(row=>row?.itemId).forEach((row,ri)=>entries.push({k:si+':-1:'+ri,procedureId:service.id,itemId:text(row.itemId),unit:text(row.unit),quantity:row.quantity??null,norm:true}));
      service.groups.forEach((group,gi)=>group.items.forEach((row,ri)=>entries.push({k:si+':'+gi+':'+ri,procedureId:service.id,itemId:text(row.itemId),unit:text(row.unit),quantity:row.quantity??null,norm:false})));
    });
    return entries;
  }
  function updateCostLabels(){
    layer.querySelectorAll('[data-record-consumption-cost]').forEach(node=>{
      const si=Number(node.dataset.recordConsumptionCost),service=data[si];
      if(!service)return;
      const entries=costEntries().filter(entry=>!entry.norm&&entry.procedureId===service.id);
      const values=entries.map(entry=>costMap.get(entry.k));
      const known=values.filter(value=>value!=null);
      node.textContent=costStatus==='historical-pending'&&entries.length?'Себестоимость по дате записи — после применения':known.length?service.name+' · Себестоимость: '+money(known.reduce((sum,value)=>sum+Math.round(value*100),0)/100)+(known.length!==values.length?' · неполная':''):'';
    });
  }
  function requestCosts(){
    const entries=costEntries(),useSaved=posted&&!editing&&!historySelected&&signature()===initial;
    const past=text(record.date).slice(0,10)<zonedDateTimeParts(new Date(),workplaceForId(record.workplaceId)?.timeZone).date;
    const key=JSON.stringify([useSaved,past,entries]);
    if(key===costSignature)return;
    costSignature=key;const revision=++costRevision;
    costMap=new Map();costStatus=entries.length?'loading':'idle';
    updateCostLabels();
    if(!entries.length)return;
    // The deployed quote endpoint accepts quantities, not a historical date.
    // Never present today's price as a past visit's expense. Core selects
    // and saves the applicable historical rate when the expense is posted.
    if(past&&!useSaved){costStatus='historical-pending';if(editing)updateCostLabels();else render();return;}
    const rows=entries.map(({itemId,unit,quantity})=>({itemId,unit,quantity:quantity===''?null:quantity}));
    // For posted rows the quote's money is ignored; only converted quantity
    // is used if recipe and accounting units differ.
    const historical=useSaved?serverCostRequest('/records/'+encodeURIComponent(record.id)+'/consumption-costs'):Promise.resolve(null);
    void historical.then(async savedRows=>{
      const needConversion=useSaved&&entries.some(entry=>!entry.norm&&savedRows.some(row=>costKey(row.procedureId,row.itemId)===costKey(entry.procedureId,entry.itemId)&&unitKey(row.unit)!==unitKey(entry.unit)));
      const needQuote=!past&&(entries.some(entry=>entry.norm)||!useSaved)||needConversion;
      const quotes=needQuote?await serverCostRequest('/consumption-costs/quote',{rows}).catch(error=>{if(!useSaved)throw error;return [];}):[];
      return [past?quotes.map(row=>({...row,amount:null})):quotes,savedRows];
    }).then(([quotes,savedRows])=>{
      if(!layer.isConnected||revision!==costRevision)return;
      costMap=recordExpenseViewCosts(entries,quotes,savedRows);costStatus='ready';
      if(editing)updateCostLabels();else render();
    }).catch(()=>{
      if(!layer.isConnected||revision!==costRevision)return;
      costStatus='error';
      if(editing)updateCostLabels();else render();
    });
  }
  // Explicit recovery is restricted to this saved visit. Normal reads never
  // scan or reprice history. Core owns the evidence, amount and commit token.
  repairHost.addEventListener('click',async event=>{
    if(!event.target.closest('[data-record-cost-repair-open]')||busy||repairBusy||editing||!posted||historySelected)return;
    repairBusy=true;sync();error.textContent='';
    try{
      const plan=await previewInventoryHistoricalCosts(text(record.id),{explicit:true});
      if(!layer.isConnected)return;
      if(!plan)throw Error('Не удалось получить исправление из Core.');
      if(!plan.changes.length){
        openNotice({title:'Себестоимость',message:plan.unresolved.length?'Core не подтвердил исправление для '+plan.unresolved.length+' поз. Сохранённые суммы не изменены.':'Core не предложил изменений сохранённой себестоимости.'});
        return;
      }
      const table=inventoryTable(plan.changes,[
        {key:'name',label:'Наименование',render:row=>escapeHtml(row.name)},
        {key:'before',label:'Было',narrow:true,render:row=>escapeHtml(money(row.beforeAmount))},
        {key:'after',label:'Станет',narrow:true,render:row=>escapeHtml(money(row.afterAmount))},
      ],'Исправление себестоимости');
      const popup=mountModal(layer,modal('<div class="form-grid"><p><strong>'+escapeHtml(money(plan.beforeAmount))+' → '+escapeHtml(money(plan.afterAmount))+'</strong></p>'+table+
        (plan.unresolved.length?'<p>Без подтверждённой стоимости: '+escapeHtml(String(plan.unresolved.length))+' поз. Эти позиции не изменятся.</p>':'')+
        '<div class="form-error" role="alert" data-cost-repair-error></div>'+actionBlock(button('Применить',{data:'data-cost-repair-apply'}))+'</div>',{title:'Исправление себестоимости',variant:'q',surface:'app'}));
      if(!popup)throw Error('Не удалось открыть исправление.');
      const apply=popup.querySelector('[data-cost-repair-apply]');
      apply.addEventListener('click',async()=>{
        if(apply.disabled||busy||!layer.isConnected)return;
        apply.disabled=true;busy=true;sync();
        try{
          await applyInventoryHistoricalCosts(plan);
          popup.v2Close?.();
          costSignature='';costMap=new Map();
          if(layer.isConnected)render();
        }catch(e){
          if(popup.isConnected){popup.querySelector('[data-cost-repair-error]').textContent=text(e.message)||'Исправление не выполнено.';apply.disabled=false;}
        }finally{busy=false;if(layer.isConnected)sync();}
      });
    }catch(e){if(layer.isConnected)error.textContent=text(e.message)||'Исправление недоступно.';}
    finally{repairBusy=false;if(layer.isConnected)sync();}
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
    const viewCost=editing?null:costMap;
    const makeRow=(row,si,gi,ri,norm=false)=>{
      const item=items.get(text(row.itemId));
      return {row,si,gi,ri,norm,k:si+':'+gi+':'+ri,
        title:item?.name||(loaded?'Товар недоступен':'…'),
        unit:row.unit||(item?procedureConsumableUnit(item):''),cost:viewCost?.get(si+':'+gi+':'+ri)??null};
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
    const costNotes=[];
    if(allActual.length&&costStatus==='historical-pending')costNotes.push('Себестоимость по дате записи — после применения');
    else if(allActual.length&&costStatus==='error')costNotes.push('Не удалось получить себестоимость');
    else if(costStatus==='ready'&&allActual.some(row=>row.cost==null))costNotes.push('* Не все цены известны');
    layer.querySelector('[data-record-consumption-costs]').innerHTML=editing?data.map((service,si)=>'<p class="ui-list__secondary" data-record-consumption-cost="'+si+'"></p>').join(''):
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
          const rows=nestedTableRows(group).filter(row=>group.kind==='norm'||!row.norm);
          heading.colSpan=1;
          const wrap=doc.createElement('div');wrap.className='record-expense-view-heading';
          heading.append(wrap);wrap.append(details);
          const counter=doc.createElement('small');counter.dataset.tableGroupCount='';counter.textContent=count.textContent;wrap.append(counter);
          count.removeAttribute('data-table-group-count');
          count.dataset.tableColumn='usage';count.innerHTML=expenseTotalsMarkup(rows.map(row=>row.row));
          const cost=doc.createElement('td');cost.dataset.tableColumn='cost';cost.innerHTML=expenseCostMarkup(rows.map(row=>row.cost));tr.append(cost);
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
  historyAction.addEventListener('click',()=>{
    if(busy||!historyDates.length)return;
    const choices=historyDates.map((previous,index)=>button(dateText(previous.date)+(previous.from?' · '+text(previous.from):''),{
      variant:'secondary',data:'data-record-consumption-template-choice="'+index+'"',
    })).join('');
    const popup=mountModal(historyAction,modal('<div class="people-action-menu">'+choices+'</div>',{
      title:'Расход предыдущих посещений',variant:'x',surface:'app',xRole:'action',className:'people-action-popup',
    }));
    popup?.querySelectorAll('[data-record-consumption-template-choice]').forEach(control=>control.addEventListener('click',()=>{
      if(busy||!layer.isConnected)return;
      const previous=historyDates[Number(control.dataset.recordConsumptionTemplateChoice)];
      if(!previous)return;
      for(const service of data){
        if(!datesFor(service).some(candidate=>text(candidate.id)===text(previous.id)))continue;
        service.groups=actualGroups(previous,service.id);
        service.groups.forEach(group=>expandedRead.set(group,true));
        service.expanded=true;
        expandedRead.set(service,true);
      }
      historySelected=true;
      editing=false;
      popup.v2Close?.();
      error.textContent='';
      render();
    }));
  });
  action.addEventListener('click', async () => {
    if (busy) return;
    if (!editing && !historySelected && signature() === initial) {
      editing = true;
      for (const service of data) {
        if (!service.groups.length) addGroup(service);
        // Existing manual folds are preserved when entering edit mode.
        // Newly created groups have no saved fold and default to open.
      }
      render();
      return;
    }
    if (signature() === initial) {
      historySelected = false;
      editing = !saved;
      for (const service of data) service.groups = service.groups.filter(group => group.items?.length);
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
      if (response.status === 404) throw new Error('Не удалось сохранить расход.');
      if (!response.ok) throw new Error(Array.isArray(payload.message) ? payload.message.join('; ') : text(payload.message) || 'Не удалось сохранить расход.');
      if (text(payload.recordId) !== text(record.id) || !Array.isArray(payload.templates))
        throw new Error('Не удалось подтвердить сохранение расхода.');
      // The server is the owner of the saved template. Switch immediately
      // to plain reading mode only after the acknowledgement.
      for (const service of data) {
        service.groups = actualGroups({ consumableTemplates: payload.templates }, service.id);
      }
      initial = signature();
      posted = payload.posted === true;
      saved = hasActual();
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
  const inventoryLoad = loadInventory({ preferRecent: true }).then(() => {
    loaded = true;
    if (layer.isConnected && !host.contains(document.activeElement) && !host.querySelector('.is-reordering')) render();
  });
  void inventoryLoad.catch(e => { if (layer.isConnected) error.textContent = text(e.message) || 'Склад недоступен.'; });
  render();
  return layer;
}
