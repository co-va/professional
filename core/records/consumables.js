import { actionBlock, button, compactButton, escapeHtml, field, modal, mountModal, openNotice, initV2ListReorder } from '../../ui/ui.js';
import { inventoryTable } from '../inventory/desktop.js';
import { applyNestedTableHierarchy, nestedTableRows, setSharedActionVisible } from '../../ui/page/page.js';
import { isV2DesktopWorkspace } from '../../ui/v2/geometry.js';
import { apiRequest } from '../auth.js';
import { getInventoryItems } from '../inventory/data.js';
import { loadInventory } from '../inventory/service.js';
import { getRecords } from '../record/index.js';
import { openConsumablePicker, procedureConsumableUnit, procedureConsumableFactor } from '../service/procedures/consumables.js';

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

// Core returns saved monetary amounts grouped by procedure and item.
 // Only divide an already calculated amount between repeated recipe rows.
 // Quotes (including norms) are supplied individually by Core.
export function recordExpenseViewCosts(recordId, posted, services, items, serverRows, quotes = new Map()) {
  const byId=new Map(items.map(item=>[text(item.itemId),item]));
  const key=(serviceId,itemId)=>JSON.stringify([text(serviceId),text(itemId)]);
  const ledger=new Map((serverRows||[]).map(row=>[key(row.procedureId,row.itemId),row]));
  const required=new Map();
  const valid=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value));
  if(posted)for(const service of services)for(const group of service.groups)for(const row of group.items){
    const k=key(service.id,row.itemId),entry=required.get(k)||{quantity:0,known:true};
    const saved=ledger.get(k),factor=saved?procedureConsumableFactor({...byId.get(text(row.itemId)),unit:saved.unit},row.unit):null;
    const qty=Number(row.quantity);
    if(factor==null||!Number.isFinite(qty)||qty<=0)entry.known=false;
    else entry.quantity+=qty*factor;
    required.set(k,entry);
  }
  return (service,row,norm=false)=>{
    if(!posted||norm){
      const amount=quotes.get(row);
      return valid(amount)&&Number(amount)>=0?Number(amount):null;
    }
    const k=key(service.id,row.itemId),saved=ledger.get(k),need=required.get(k);
    if(!saved||!need?.known||!valid(saved.amount)||Number(saved.amount)<0||
       !valid(saved.quantity)||Number(saved.quantity)<=0||Math.abs(Number(saved.quantity)-need.quantity)>0.001)return null;
    const factor=procedureConsumableFactor({...byId.get(text(row.itemId)),unit:saved.unit},row.unit);
    if(factor==null)return null;
    const quantity=Number(row.quantity)*factor;
    return Math.abs(quantity-Number(saved.quantity))<0.000001?Number(saved.amount):
      Number(saved.amount)*quantity/Number(saved.quantity);
  };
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
    '<div class="form-error" role="alert" data-record-consumption-error></div>' +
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
  const stock = () => new Map(getInventoryItems().map(item => [text(item.itemId), item]));
  const draft = () => data.map(({ id, groups }) => ({ procedureId: id, groups }));
  let costState=null, requestedKey=null, costTimer=null;
  const savedRead=()=>posted&&!editing&&signature()===initial;
  const quoteRows=()=>data.flatMap(service=>[
    ...service.rows.filter(row=>row?.itemId),
    ...(!savedRead()?service.groups.flatMap(group=>group.items):[]),
  ]);
  const costKey=()=>JSON.stringify([savedRead(),editing,signature(),quoteRows().map(row=>[row.itemId,row.quantity,row.unit])]);
  const activeCosts=()=>costState?.key===costKey()?costState:null;
  function refreshCosts(){
    const key=costKey();
    if(key===requestedKey)return;
    requestedKey=key;
    clearTimeout(costTimer);
    const saved=savedRead(), rows=quoteRows();
    costTimer=setTimeout(async()=>{
      if(!layer.isConnected||key!==requestedKey)return;
      const request=async(path,options)=>{
        const response=await apiRequest(path,options);
        if(!response.ok)throw new Error('Себестоимость недоступна.');
        const value=await response.json();
        if(!Array.isArray(value.rows))throw new Error('Себестоимость недоступна.');
        return value;
      };
      const [actual,quote]=await Promise.all([
        saved?request('/inventory/records/'+encodeURIComponent(record.id)+'/consumption-costs').then(value=>{
          if(text(value.recordId)!==text(record.id))throw new Error('Себестоимость недоступна.');
          return value.rows;
        }).catch(()=>[]):Promise.resolve([]),
        rows.length?request('/inventory/consumption-costs/quote',{
          method:'POST',body:JSON.stringify({recordId:record.id,date:record.date,rows:rows.map(row=>({
            itemId:row.itemId,quantity:Number(String(row.quantity??'').replace(',','.')),unit:row.unit,
          }))}),
        }).then(value=>value.rows.length===rows.length?value.rows:[]).catch(()=>[]):Promise.resolve([]),
      ]);
      if(!layer.isConnected||key!==requestedKey||key!==costKey())return;
      costState={key,actual,quotes:new Map(rows.map((row,i)=>[row,
        text(quote[i]?.itemId)===text(row.itemId)?quote[i].amount:null]))};
      if(editing)sync();
      else render();
    },editing?250:0);
  }
  const sync = () => {
    const changed = signature() !== initial;
    count.textContent = String(data.reduce((sum,service)=>sum+service.groups.reduce((n,group)=>n+group.items.length,0),0));
    const hasOpen = posted || data.some(service => service.expanded || service.groups.length);
    setSharedActionVisible(actions, hasOpen || editing || changed);
    const applying = editing || changed;
    action.textContent = applying ? 'Применить' : 'Редактировать';
    action.classList.toggle('ui-button--outline', !applying);
    action.disabled = busy;
    layer.querySelectorAll('[data-record-consumption-cost]').forEach(node => {
      const service = data[Number(node.dataset.recordConsumptionCost)];
      if (!service) return;
      const rows = service.groups.flatMap(group => group.items || []);
      const values=rows.map(row=>activeCosts()?.quotes.get(row)).filter(value=>value!=null&&Number.isFinite(Number(value)));
      node.textContent = values.length ? service.name + ' · Себестоимость: ' + money(values.reduce((sum,value)=>sum+Number(value),0)) +
        (values.length===rows.length ? '' : ' · неполная') : '';
    });
    refreshCosts();
  };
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
    const costs=activeCosts();
    const viewCost=editing?null:recordExpenseViewCosts(record.id,savedRead(),data,[...items.values()],costs?.actual||[],costs?.quotes);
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
    layer.querySelector('[data-record-consumption-costs]').innerHTML=editing?data.map((service,si)=>'<p class="ui-list__secondary" data-record-consumption-cost="'+si+'"></p>').join(''):
      '';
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
      costState=null; requestedKey=null;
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
  void inventoryLoad.catch(e => { if (layer.isConnected) error.textContent = text(e.message) || 'Склад недоступен.'; });
  render();
  return layer;
}
