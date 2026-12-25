import {inventoryDesktop,inventoryDesktopHeader,inventoryDesktopFilter,inventoryDesktopSort,inventoryTable,inventoryRowButton,bindInventoryTableRows,applyInventoryTableHierarchy} from './desktop.js';
import {
  actionBlock, button, compactButton, emptyState, escapeHtml, field,
  modal, mountModal, page, select, setV2ZHeaderRows, workspaceHeaderContext,
} from '../../ui/ui.js';
import { apiRequest, getAuthToken } from '../auth.js';
import { getInventoryItems } from './data.js';
import { loadInventory, loadInventoryCriteria, getInventorySessionEpoch, inventorySubmission } from './service.js';
import { inventoryCriterionGroups } from './classification.js';
import { buildStockCatalogGroups, stockNestedCriteria } from './stock-catalog.js';
import { createStockSelectionControls } from './inventory.js';
import { inventoryDisplayBalance } from './stock-targets.js';
import { canonicalInventoryUnit } from './stock-movement-quantity.js';
import { consumptionGroupTotals } from './consumption-group-totals.js';
import { stockIdentitySearchValues } from './stock-identity.js';
import { stockTableStockUnitCost } from './stock-table-values.js';
import { compactCheck } from '../../ui/selection/check-list.js';
import { moveDesktopQTool } from '../../ui/v2/z-layout.js';
import { openActionDropdown } from '../../ui/selectors/action-dropdown.js';
import { setSharedActionVisible } from '../../ui/page/page.js';

const PATH = '/inventory/consumption-groups';
const UNIT_OPTIONS = [
  { value: 'г', label: 'г' }, { value: 'мл', label: 'мл' },
  { value: 'шт.', label: 'шт.' }, { value: 'уп.', label: 'уп.' },
  { value: 'кг', label: 'кг' }, { value: 'л', label: 'л' },
  { value: 'м', label: 'м' }, { value: 'см', label: 'см' },
  { value: 'м²', label: 'м²' }, { value: 'пара', label: 'пара' },
  { value: 'компл.', label: 'компл.' },
];
const text = value => String(value ?? '').trim();
const quantityText = value => Number(value).toLocaleString('ru-RU', { maximumFractionDigits: 3 });
const itemBalance = item => inventoryDisplayBalance(item);
const itemUnit = item => canonicalInventoryUnit(item.unit)||item.unit||'';
const itemBalanceLabel = item => item ? quantityText(itemBalance(item))+' '+itemUnit(item) : '—';
const itemCostLabel = item => {
  const unit=itemUnit(item),rate=unit?stockTableStockUnitCost(item,unit):null;
  return rate==null?'—':money(rate)+'/'+unit;
};
const balanceTotal = items => {
  const values=new Map();
  for(const item of items){
    const unit=canonicalInventoryUnit(item?.unit)||text(item?.unit);
    if(unit)values.set(unit,(values.get(unit)||0)+itemBalance(item));
  }
  return [...values].map(([unit,value])=>quantityText(value)+' '+unit).join(' · ')||'—';
};
const money = value => Number(value).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽';
const balanceSummary = (totals,unit) => totals.quantity==null?'—':quantityText(totals.quantity)+' '+unit;
const costSummary = (totals,unit) => totals.averageUnitCost==null?'—':money(totals.averageUnitCost)+'/'+unit;
const costLabel = totals => totals.pricePartial?'Себестоимость единицы по позициям с известной ценой':'Средневзвешенная себестоимость единицы';

function consumptionGroupsShape(result){return !!result&&Array.isArray(result.groups)&&result.groups.every(g=>g&&typeof g.groupId==='string'&&g.groupId&&typeof g.name==='string'&&typeof g.unit==='string'&&Array.isArray(g.itemIds)&&g.itemIds.every(id=>typeof id==='string'&&id))&&new Set(result.groups.map(g=>g.groupId)).size===result.groups.length;}
function verifyConsumptionGroup(result,groupId,body,knownIds=new Set()){
  const name=text(body.name).replace(/\s+/g,' '),unit=canonicalInventoryUnit(body.unit);
  const expected=[...body.itemIds].map(String).sort();
  const match=g=>g.name===name&&g.unit===unit&&g.itemIds.length===expected.length&&JSON.stringify([...g.itemIds].sort())===JSON.stringify(expected);
  const rows=groupId?result.groups.filter(g=>g.groupId===groupId&&match(g)):result.groups.filter(g=>!knownIds.has(g.groupId)&&match(g));
  if(rows.length!==1)throw Error('Сервер не подтвердил сохранение группы расхода. Проверьте список перед повтором.');
}
async function request(path='',method='GET',body=null,verify=null){
  const token=getAuthToken(),epoch=getInventorySessionEpoch();
  const response=await apiRequest(PATH+path,{method,...(body!==null?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const result=await response.json().catch(()=>({}));
  if(token!==getAuthToken()||epoch!==getInventorySessionEpoch())throw Error('Сеанс изменился. Откройте группы расхода заново.');
  if(!response.ok){const detail=Array.isArray(result.message)?result.message.join('; '):text(result.message);const error=Error(detail||(method==='GET'?'Не удалось загрузить группы расхода.':'Не удалось подтвердить сохранение группы расхода.'));error.httpStatus=response.status;throw error;}
  if(!consumptionGroupsShape(result))throw Error('Сервер не подтвердил список групп расхода.');
  verify?.(result);return result;
}
export async function loadConsumptionGroups(){return (await request()).groups;}

// These are references to physical stock items, not additional physical stock.
// Do not update inventory movements, lots, prices or stock balances here.
export function consumptionGroupDraft(group = null) {
  return {
    groupId: text(group?.groupId),
    name: text(group?.name),
    unit: text(group?.unit) || 'шт.',
    itemIds: [...new Set((Array.isArray(group?.itemIds) ? group.itemIds : [])
      .map(text).filter(Boolean))],
  };
}


async function openGroupItemPicker(anchor, draft, onApply, onError) {
  anchor.disabled=true;
  let brands, criteria, items;
  try {
    await Promise.all([loadInventory(),loadInventoryCriteria().catch(()=>null)]);
    items=getInventoryItems().filter(item=>item.itemId&&item.name&&!item.archivedAt);
    criteria=inventoryCriterionGroups();
    brands=buildStockCatalogGroups(items,criteria);
  } catch {
    if(anchor.isConnected)onError('Склад недоступен.');
    return;
  } finally { anchor.disabled=false; }
  if(!anchor.isConnected)return;
  if(!brands.length){onError('Нет позиций на складе.');return;}
  openActionDropdown(anchor,{label:'Производитель',options:brands.map(brand=>({
    label:brand.name,action:()=>openGroupProductTable(brand,draft,stockNestedCriteria(criteria),onApply,items),
  }))});
}

function openGroupProductTable(brand,draft,levels,onApply,catalog) {
  const desktop=inventoryDesktop(document.querySelector('[data-v2-app]'));
  const allCheck=()=>compactCheck({data:'data-consumption-picker-all',aria:'Выбрать все показанные позиции'});
  const panel=mountModal(document.body,modal([
    '<div class="ui-header-action-stack"><div class="ui-header-query"><div class="ui-search-field">'+field({name:'consumptionItemSearch',type:'search',
      aria:'Поиск позиций',placeholder:'Поиск',autocomplete:'off'})+'</div>'+
      compactButton({kind:'filter',aria:'Фильтр',data:'data-consumption-picker-filter aria-pressed="false"'})+
      compactButton({kind:'sort',aria:'Сортировка',data:'data-consumption-picker-sort'})+'</div>',
    '<div class="ui-table-totals" data-table-totals-align="edges">'+(!desktop?allCheck():'')+
      '<output data-consumption-picker-count aria-live="polite"></output>'+
      '<output data-consumption-picker-balance aria-label="Общий остаток выбранных позиций"></output></div></div>',
    '<div data-consumption-picker-list data-x-table-scroll data-v2-layer-gesture-ignore'+(!desktop?' data-stock-mobile-table-scroll':'')+'></div>',
    actionBlock(button('Применить',{data:'data-consumption-picker-apply'})),
  ].join(''),{title:brand.name,surface:'app',variant:'x',xRole:'editor',className:'modal--table-sheet inventory-consumption-picker'}));
  if(!panel)return;
  const search=panel.querySelector('[name="consumptionItemSearch"]');
  const list=panel.querySelector('[data-consumption-picker-list]');
  const apply=panel.querySelector('[data-consumption-picker-apply]');
  const total=panel.querySelector('[data-consumption-picker-count]');
  const totalBalance=panel.querySelector('[data-consumption-picker-balance]');
  const initial=new Set(draft.itemIds);
  const selected=new Set(initial);
  const expanded=new Map();
  let rows=[],membership=new Map();
  const controls=createStockSelectionControls({root:panel,manufacturer:brand.name,items:brand.items,levels,onChange:()=>render()});
  const sync=()=>{
    const all=panel.querySelector('[data-consumption-picker-all]');
    const available=rows;
    const checked=available.filter(item=>selected.has(String(item.itemId))).length;
    if(all){
      all.checked=available.length>0&&checked===available.length;
      all.indeterminate=checked>0&&checked<available.length;
      all.disabled=available.length===0;
    }
    const selectedRows=catalog.filter(item=>selected.has(String(item.itemId)));
    total.textContent=selectedRows.length+' / '+catalog.length;
    total.setAttribute('aria-label','Выбрано '+selectedRows.length+' из '+catalog.length+' позиций каталога');
    totalBalance.textContent=balanceTotal(selectedRows);
    list.querySelectorAll('[data-consumption-picker-group]').forEach(control=>{
      const ids=membership.get(control.dataset.consumptionPickerGroup)||[];
      control.disabled=ids.length===0;
      const count=ids.filter(id=>selected.has(id)).length;
      const counter=control.closest('tr')?.querySelector('.mobile-editor-group-count,[data-stock-group-count]');
      if(counter){
        counter.textContent=count+' / '+ids.length;
        counter.setAttribute('aria-label','В группе выбрано '+count+' из '+ids.length);
      }
      control.checked=ids.length>0&&count===ids.length;
      control.indeterminate=count>0&&count<ids.length;
    });
    apply.disabled=selected.size===initial.size&&[...selected].every(id=>initial.has(id));
  };
  const render=()=>{
    const query=text(search.value);
    rows=controls.visible(query);
    list.innerHTML=rows.length?inventoryTable(rows,[
      {key:'select',narrow:true,width:36,header:allCheck,
        render:item=>compactCheck({checked:selected.has(String(item.itemId)),aria:item.shortName||item.name,
          data:'data-consumption-picker-item="'+escapeHtml(item.itemId)+'"'})},
      {key:'name',label:'Наименование',render:item=>'<span'+(itemBalance(item)===0?' class="ui-list__secondary"':'')+'>'+
        escapeHtml((Number(item.position)>0?item.position+' · ':'')+(item.shortName||item.name))+'</span>'+
        (item.sku?'<small class="ui-list__secondary">'+escapeHtml(item.sku)+'</small>':'')},
      {key:'balance',label:'Остаток',narrow:true,width:80,render:item=>escapeHtml(itemBalanceLabel(item))},
    ],brand.name,{columnLayout:true,headerless:!desktop}):emptyState('Пустой список');
    const filtered=Boolean(query)||controls.filtered();
    membership=applyInventoryTableHierarchy(list,rows,controls.levels(),filtered?new Map():expanded,selected,{
      rowSelector:'[data-consumption-picker-item]',rowId:control=>control.dataset.consumptionPickerItem,
      groupAttribute:'data-consumption-picker-group',openAll:filtered,fullWidthGroup:true,
    });
    sync();
  };
  const setSelected=(id,on)=>{if(on)selected.add(id);else selected.delete(id);};
  panel.addEventListener('change',event=>{
    const control=event.target;
    if(control.matches('[data-consumption-picker-all]')){
      list.querySelectorAll('[data-consumption-picker-item]').forEach(input=>{
        if(input.disabled)return;
        input.checked=control.checked;
        setSelected(input.dataset.consumptionPickerItem,input.checked);
      });
    }else if(control.matches('[data-consumption-picker-group]')){
      const ids=new Set(membership.get(control.dataset.consumptionPickerGroup)||[]);
      list.querySelectorAll('[data-consumption-picker-item]').forEach(input=>{
        if(input.disabled||!ids.has(input.dataset.consumptionPickerItem))return;
        input.checked=control.checked;
        setSelected(input.dataset.consumptionPickerItem,control.checked);
      });
    }else if(control.matches('[data-consumption-picker-item]')){
      setSelected(control.dataset.consumptionPickerItem,control.checked);
    }else return;
    sync();
  });
  search.addEventListener('input',render);
  panel.querySelector('[data-consumption-picker-sort]').addEventListener('click',event=>controls.sort(event.currentTarget));
  panel.querySelector('[data-consumption-picker-filter]').addEventListener('click',event=>controls.filter(event.currentTarget));
  apply.addEventListener('click',()=>{
    panel.v2Close?.();
    onApply([...selected]);
  });
  render();
}

function openGroupEditor(current,onSaved,knownGroups=[]) {
  const session=getAuthToken(),epoch=getInventorySessionEpoch(),knownIds=new Set(knownGroups.map(g=>g.groupId));
  const ensureSession=()=>{if(session!==getAuthToken()||epoch!==getInventorySessionEpoch())throw Error('Сеанс изменился. Откройте группы расхода заново.');};
  const groupId=text(current?.groupId),submission=inventorySubmission('consumption-group:'+(groupId||'create'));
  const confirms=(groups,command)=>{try{verifyConsumptionGroup({groups},groupId,command,new Set(command.knownIds));return true;}catch{return false;}};
  if(submission.reconcile(knownGroups,confirms)){onSaved();return;}
  const pending=submission.pending();
  const desktop=inventoryDesktop(document.querySelector('[data-v2-app]'));
  const draft=consumptionGroupDraft(pending?{...pending,groupId}:current);
  const panel = [
    '<div class="compact-form" data-consumption-group-form>',
      field({ aria:'Название группы', name:'consumptionGroupName',value:draft.name,
        placeholder:'Название группы',required:true }),
      '<div class="data-edit-row"><span class="data-edit-row__name">Единица расхода</span>'+
        select({name:'consumptionGroupUnit',value:draft.unit,options:UNIT_OPTIONS,aria:'Единица расхода'})+'</div>',
      '<div data-consumption-group-selected></div>',
      '<div class="form-error" role="alert" data-consumption-group-error></div>',
    '</div>',
    button('+',{variant:'secondary',data:'data-consumption-group-pick aria-haspopup="menu" aria-expanded="false"',aria:'Добавить позиции'}),
    actionBlock(button('Применить', { data:'data-consumption-group-save' })),
  ].join('');
  const layer = mountModal(document.body, modal(panel, {
    title:'Группа расхода', titleVisible:false, variant:'q',
    surface:'app', className:'inventory-consumption-editor',
  }));
  if (!layer) return null;
  const name = layer.querySelector('[name="consumptionGroupName"]');
  const unit = layer.querySelector('[name="consumptionGroupUnit"]');
  const pick = layer.querySelector('[data-consumption-group-pick]');
  const selected = layer.querySelector('[data-consumption-group-selected]');
  const save = layer.querySelector('[data-consumption-group-save]');
  const actions = save?.closest('.modal-actions');
  moveDesktopQTool(pick,{compactHeader:true,toolsOnly:true});
  const movedSave = moveDesktopQTool(save,{compactHeader:true,toolsOnly:true});
  const initialName = draft.name;
  const initialUnit = draft.unit;
  const initialIds = new Set(draft.itemIds);
  const syncSave = () => {
    const changed = text(name.value) !== initialName ||
      text(unit.value) !== initialUnit ||
      draft.itemIds.length !== initialIds.size ||
      draft.itemIds.some(id => !initialIds.has(id));
    if(actions)actions.hidden=!changed;
    if(movedSave)setSharedActionVisible(save,changed);
  };
  name.addEventListener('input', syncSave);
  unit.addEventListener('change', () => renderSelection());
  const errorNode = layer.querySelector('[data-consumption-group-error]');
  const options = () => new Map(getInventoryItems().filter(item=>!item.archivedAt).map(item => [String(item.itemId), item]));

  const renderSelection = () => {
    const stock = options();
    const rows=draft.itemIds.filter(id=>stock.has(id)).map(id=>{
      const item=stock.get(id);
      return {id,item,label:text(item.shortName||item.name)||'—'};
    });
    const scrollTop=selected.querySelector('[data-v2-body-scrollport]')?.scrollTop ?? 0;
    const groupUnit=canonicalInventoryUnit(unit.value)||draft.unit;
    const summary=consumptionGroupTotals(rows.map(row=>row.item),groupUnit);
    const totals='<div class="ui-table-totals" data-table-totals-align="edges" data-consumption-group-totals>'+
      '<output data-consumption-group-count aria-label="Позиций в группе">'+rows.length+' поз.</output>'+
      '<output data-consumption-group-balance aria-label="'+(summary.quantityPartial?'Известный остаток':'Общий остаток')+'">'+
      escapeHtml(balanceSummary(summary,groupUnit))+'</output>'+
      '<output data-consumption-group-value aria-label="'+costLabel(summary)+'">'+
      escapeHtml(costSummary(summary,groupUnit))+'</output></div>';
    const estimated = current?.estimatedUse>0 && current.estimatedBalance!=null
      ? '<tfoot><tr><td colspan="4">'+escapeHtml('Расчётный остаток: '+quantityText(current.estimatedBalance)+' '+current.unit)+'</td></tr></tfoot>' : '';
    const rowText = (row,value) => row.item && itemBalance(row.item)===0
      ? '<span class="ui-list__secondary">'+escapeHtml(value)+'</span>' : escapeHtml(value);
    selected.innerHTML = rows.length ? totals+'<div data-v2-body-scrollport'+(!desktop?' data-stock-mobile-table-scroll data-v2-layer-gesture-ignore':'')+'>'+inventoryTable(rows,[
      {key:'name',label:'Наименование',render:row=>rowText(row,row.label)},
      {key:'balance',label:'Остаток',narrow:!desktop,width:80,render:row=>rowText(row,itemBalanceLabel(row.item))},
      {key:'price',label:'Себестоимость',narrow:!desktop,width:92,render:row=>rowText(row,itemCostLabel(row.item))},
      {key:'actions',label:'',narrow:!desktop,width:36,render:row=>compactButton({kind:'remove',
        data:'data-consumption-group-remove="'+escapeHtml(row.id)+'"',aria:'Убрать '+row.label})},
    ],'Состав группы',{columnLayout:true,headerless:!desktop}).replace('</table>',estimated+'</table>')+'</div>' : emptyState('Пустой список');
    const scrollport=selected.querySelector('[data-v2-body-scrollport]');
    if(scrollport)scrollport.scrollTop=scrollTop;
    syncSave();
  };
  selected.addEventListener('click', event => {
    const target = event.target.closest('[data-consumption-group-remove]');
    if (!target) return;
    draft.itemIds = draft.itemIds.filter(id => id !== target.dataset.consumptionGroupRemove);
    renderSelection();
  });
  pick.addEventListener('click', () => {
    errorNode.textContent='';
    void openGroupItemPicker(pick, draft, ids => {
      draft.itemIds = ids;
      renderSelection();
    }, message=>{errorNode.textContent=message;});
  });
  // Do not wait for stock refresh just to open the editable group.
  void loadInventory({ preferRecent:true }).then(() => {
    if (layer.isConnected && !selected.contains(document.activeElement)) renderSelection();
  }).catch(() => {});
  save.addEventListener('click', async () => {
    if(save.disabled)return;
    try{ensureSession();}catch(cause){errorNode.textContent=cause.message;return;}
    const newName = text(name.value);
    const newUnit = text(unit.value);
    if (!newName) { errorNode.textContent = 'Укажите название группы.'; return; }
    if (!UNIT_OPTIONS.some(option => option.value === newUnit)) {
      errorNode.textContent = 'Выберите единицу расхода.'; return;
    }
    save.disabled = true;
    errorNode.textContent = '';
    try {
      const active=options();
      const body={name:newName.replace(/\s+/g,' '),unit:canonicalInventoryUnit(newUnit),itemIds:draft.itemIds.filter(id=>active.has(id)).sort()};
      const captured=submission.capture({...body,knownIds:[...knownIds]},body);
      const {knownIds:originalIds,...command}=captured;
      try{
        await request(groupId?'/' + encodeURIComponent(groupId):'',groupId?'PUT':'POST',command,result=>verifyConsumptionGroup(result,groupId,command,new Set(originalIds)));
        submission.confirm();
      }catch(error){
        ensureSession();submission.reject(error);
        const groups=await loadConsumptionGroups().catch(()=>null);
        ensureSession();
        if(!groups||!submission.reconcile(groups,confirms))throw error;
      }
      ensureSession();if(!layer.isConnected)return;layer.v2Close?.();onSaved();
    } catch (error) {
      if(layer.isConnected){errorNode.textContent = error instanceof Error ? error.message : 'Не удалось сохранить группу.';save.disabled = false;}
    }
  });
  renderSelection();
  return layer;
}

const russianCount = new Intl.PluralRules('ru');
const countLabel = (n, labels) => n+' '+labels[russianCount.select(n)];

export function renderConsumptionGroups(root) {
  let disposed = false;
  const desktop=inventoryDesktop(root);
  root.innerHTML = page([
    workspaceHeaderContext({
      title:'Группы расхода',
    }),
    '<div class="ui-table-totals" data-table-totals-align="start"><output data-consumption-groups-count aria-live="polite"></output></div>',
    '<div data-consumption-groups-list'+(desktop?' data-inventory-desktop-table':' data-stock-mobile-table-scroll data-v2-layer-gesture-ignore')+'></div>',
  ]);
  const host = root.querySelector('[data-consumption-groups-list]');
  const mobileCount=root.querySelector('[data-consumption-groups-count]');
  const searchField=field({name:'consumptionGroupsSearch',type:'search',placeholder:'Поиск',autocomplete:'off',data:'data-consumption-groups-search'});
  const header=desktop?inventoryDesktopHeader(root,'Группы расхода',searchField,[
    {kind:'filter',data:'data-consumption-groups-filter',aria:'Фильтр'},
    {kind:'sort',data:'data-consumption-groups-sort',aria:'Сортировка'},
    {label:'+',className:'v2-desktop-tool-primary',data:'data-consumption-group-add',aria:'Добавить группу расхода'},
  ]):setV2ZHeaderRows(root,[
    '<div class="ui-header-action-stack"><div class="ui-header-actions">'+
      compactButton({kind:'add',data:'data-consumption-group-add',aria:'Добавить группу расхода'})+
    '</div><div class="ui-header-query"><div class="ui-search-field">'+searchField+'</div>'+
      compactButton({kind:'filter',data:'data-consumption-groups-filter',aria:'Фильтр'})+
      compactButton({kind:'sort',data:'data-consumption-groups-sort',aria:'Сортировка'})+
    '</div></div>',
  ])[0];
  let allGroups=[],summaries=new Map(),filters={unit:'',balance:'',count:'',cost:'',item:''},sort='name-asc';
  const search=header?.querySelector('[data-consumption-groups-search]');
  const render=()=>{
      if(disposed||!host.isConnected)return;
      const clean=v=>String(v??'').toLocaleLowerCase('ru').replace(/ё/g,'е');
      const words=clean(search?.value).trim().split(/\s+/).filter(Boolean);
      const items=new Map(getInventoryItems().map(item=>[String(item.itemId),item]));
      const groups=allGroups.filter(group=>{const summary=summaries.get(group.groupId);return words.every(word=>clean([group.name,group.unit,...group.itemIds.flatMap(id=>{const item=items.get(String(id))||{};return [item.name,...stockIdentitySearchValues(item)];})].join(' ')).includes(word))&&(!filters.unit||group.unit===filters.unit)&&(!filters.balance||(filters.balance==='positive'?summary.quantity>0:summary.quantity!=null&&summary.quantity<=0))&&(!filters.count||String(group.itemIds.length)===filters.count)&&(!filters.item||group.itemIds.some(id=>String(id)===filters.item))&&(!filters.cost||(filters.cost==='known'?summary.averageUnitCost!=null:summary.averageUnitCost==null));}).sort((a,b)=>{
        const byName=text(a.name).localeCompare(text(b.name),'ru',{numeric:true});
        if(sort==='name-desc')return -byName;
        if(sort.startsWith('count-'))return (a.itemIds.length-b.itemIds.length)*(sort.endsWith('desc')?-1:1)||byName;
        const metric=sort.startsWith('balance-')?'quantity':sort.startsWith('cost-')?'averageUnitCost':'';
        if(metric){const x=summaries.get(a.groupId)[metric],y=summaries.get(b.groupId)[metric];return x==null||y==null?(x==null?(y==null?byName:1):-1):(x-y)*(sort.endsWith('desc')?-1:1)||byName;}
        return byName;
      });
      if(mobileCount)mobileCount.textContent=countLabel(groups.length,{one:'группа',few:'группы',many:'групп'});
      const desktopColumns=[
        {key:'name',label:'Группа',render:group=>inventoryRowButton(group.name,'data-consumption-group-open',group.groupId)},
        {key:'count',label:'Позиций',render:group=>String((group.itemIds||[]).length)},
        {key:'balance',label:'Остаток',render:group=>escapeHtml(balanceSummary(summaries.get(group.groupId),group.unit))},
        {key:'price',label:'Себест. за ед.',render:group=>'<span title="'+costLabel(summaries.get(group.groupId))+'">'+escapeHtml(costSummary(summaries.get(group.groupId),group.unit))+'</span>'},
      ];
      const mobileColumns=[
        {key:'name',render:group=>'<button type="button" class="stock-mobile-identity" data-consumption-group-open="'+
          escapeHtml(group.groupId)+'" aria-label="'+escapeHtml(group.name)+'"><strong>'+escapeHtml(group.name)+
          '</strong><span>'+escapeHtml(countLabel(group.itemIds.length,{one:'позиция',few:'позиции',many:'позиций'}))+'</span></button>'},
        {key:'amount',width:116,render:group=>{
          const summary=summaries.get(group.groupId);
          return '<div class="stock-mobile-identity"><strong>'+escapeHtml(balanceSummary(summary,group.unit))+
            '</strong><span title="'+costLabel(summary)+'">'+escapeHtml(costSummary(summary,group.unit))+'</span></div>';
        }},
      ];
      host.innerHTML = groups.length ? inventoryTable(groups,desktop?desktopColumns:mobileColumns,
        'Группы расхода',{columnLayout:true,headerless:!desktop}):allGroups.length?emptyState('Группы не найдены','Измените поиск или фильтр.'):emptyState('Групп пока нет','Создайте первую группу расхода кнопкой «+».');
      bindInventoryTableRows(host,'[data-consumption-group-open]',node=>{
        const group=groups.find(row=>String(row.groupId)===node.dataset.consumptionGroupOpen);
        if(group)openGroupEditor(group,()=>{if(!disposed)void refresh();},allGroups);
      });
  };
  const refresh=async()=>{
    host.innerHTML=emptyState('Загрузка','Загружаем группы расхода.');
    try{
      const [result,snapshot]=await Promise.all([request(),loadInventory({preferRecent:true})]);
      if(disposed||!host.isConnected)return;
      // Only a successful warehouse read may exclude a removed position.
      // No inventory or group writes happen when opening this list.
      const stock=new Map(snapshot.items.filter(item=>!item.archivedAt).map(item=>[String(item.itemId),item]));
      allGroups=(Array.isArray(result.groups)?result.groups:[]).map(group=>({...group,
        itemIds:consumptionGroupDraft(group).itemIds.filter(id=>stock.has(id)),
      }));
      summaries=new Map(allGroups.map(group=>[group.groupId,
        consumptionGroupTotals(group.itemIds.map(id=>stock.get(id)),group.unit)]));
      render();
    } catch (error) {
      if (disposed || !root.isConnected) return;
      host.innerHTML = emptyState('Не удалось загрузить группы',
        error instanceof Error ? error.message : 'Проверьте соединение.');
    }
  };
  search?.addEventListener('input',render);
  header?.querySelector('[data-consumption-groups-sort]')?.addEventListener('click',event=>inventoryDesktopSort(event.currentTarget,[{value:'name-asc',label:'Название А—Я'},{value:'name-desc',label:'Название Я—А'},{value:'count-desc',label:'Больше позиций сначала'},{value:'count-asc',label:'Меньше позиций сначала'},{value:'balance-asc',label:'Остаток: по возрастанию'},{value:'balance-desc',label:'Остаток: по убыванию'},{value:'cost-asc',label:'Себестоимость: по возрастанию'},{value:'cost-desc',label:'Себестоимость: по убыванию'}],sort,value=>{sort=value;render();}));
  header?.querySelector('[data-consumption-groups-filter]')?.addEventListener('click',event=>inventoryDesktopFilter(event.currentTarget,filters,state=>'<div class="form-grid">'+
    select({label:'Единица',name:'unit',value:state.unit,options:[{value:'',label:'Все'},...[...new Set(allGroups.map(g=>g.unit).filter(Boolean))].map(value=>({value,label:value}))]})+
    select({label:'Остаток',name:'balance',value:state.balance,options:[{value:'',label:'Все'},{value:'positive',label:'Есть остаток'},{value:'zero',label:'Нет остатка'}]})+
    select({label:'Количество позиций',name:'count',value:state.count,options:[{value:'',label:'Все'},...[...new Set(allGroups.map(g=>String(g.itemIds.length)))].sort((a,b)=>Number(a)-Number(b)).map(value=>({value,label:value}))]})+
    select({label:'Позиция',name:'item',value:state.item,options:[{value:'',label:'Все'},...getInventoryItems().filter(i=>allGroups.some(g=>g.itemIds.some(id=>String(id)===String(i.itemId)))).map(i=>({value:String(i.itemId),label:[i.name,i.code,i.sku].filter(Boolean).join(' · ')}))],searchable:true})+
    select({label:'Себестоимость',name:'cost',value:state.cost,options:[{value:'',label:'Все'},{value:'known',label:'Рассчитана'},{value:'unknown',label:'Не рассчитана'}]})+'</div>',value=>{filters=value;render();}));
  (header?.querySelector('[data-consumption-group-add]')||root.querySelector('[data-consumption-group-add]'))?.addEventListener('click',
    () => openGroupEditor(null, () => { if (!disposed) void refresh(); },allGroups));
  void refresh();
  return () => { disposed = true; };
}
