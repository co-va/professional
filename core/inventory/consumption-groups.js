import {inventoryDesktop,inventoryDesktopHeader,inventoryDesktopFilter,inventoryDesktopSort,inventoryTable,inventoryRowButton,bindInventoryTableRows} from './desktop.js';
import {
  actionBlock, button, compactButton, emptyState, escapeHtml, field,
  modal, mountModal, page, select, setV2ZHeaderRows, workspaceHeaderContext,
} from '../../ui/ui.js';
import { apiRequest } from '../auth.js';
import { getInventoryItems } from './data.js';
import { loadInventory } from './service.js';
import { inventoryCriterionGroups } from './classification.js';
import { renderStockBrandList, stockGroupedSections } from './stock-catalog.js';
import { compactCheck } from '../../ui/selection/check-list.js';
import { moveDesktopQTool } from '../../ui/v2/z-layout.js';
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
const money = value => Number(value).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽';

async function request(path = '', method = 'GET', body = null) {
  const response = await apiRequest(PATH + path, {
    method,
    ...(body !== null ? { headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body) } : {}),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = Array.isArray(result.message) ? result.message.join('; ') : text(result.message);
    throw new Error(detail || 'Не удалось сохранить группу расхода.');
  }
  return result;
}

export async function loadConsumptionGroups() {
  const result = await request();
  return Array.isArray(result.groups) ? result.groups : [];
}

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


function openGroupItemPicker(draft, onApply) {
  const panel = [
    '<div data-consumption-group-chooser>',
      '<p class="ui-list__secondary" data-consumption-picker-status></p>',
      '<div data-consumption-picker-brand-list></div>',
      '<div data-consumption-picker-items hidden>',
        '<div class="ui-search-field">' +
          field({ name:'consumptionItemSearch',type:'search',
            placeholder:'Название, артикул, группа…' }) +
        '</div>',
        '<div class="ui-list__item">' +
          compactCheck({ label:'Выбрать все', data:'data-consumption-picker-select-all',
            aria:'Выбрать все позиции производителя' }) +
        '</div>',
        '<div data-consumption-picker-product-list></div>',
      '</div>',
    '</div>',
    actionBlock(button('Применить', { data:'data-consumption-picker-apply' })),
  ].join('');
  const layer = mountModal(document.body, modal(panel, {
    title:'Складские позиции', variant:'q', surface:'app', className:'inventory-consumption-picker',
  }));
  if (!layer) return null;
  const brandHost = layer.querySelector('[data-consumption-picker-brand-list]');
  const itemSection = layer.querySelector('[data-consumption-picker-items]');
  const itemHost = layer.querySelector('[data-consumption-picker-product-list]');
  const search = layer.querySelector('[name="consumptionItemSearch"]');
  const selectAll = layer.querySelector('[data-consumption-picker-select-all]');
  const status = layer.querySelector('[data-consumption-picker-status]');
  const apply = layer.querySelector('[data-consumption-picker-apply]');
  const actions = apply?.closest('.modal-actions');
  const title = layer.querySelector('.v2-q-title');
  const checked = new Set(draft.itemIds);
  const initial = new Set(draft.itemIds);
  let brand = null;
  let allItems = [];
  let criteria = [];
  let renderedItems = [];

  const sync = () => {
    const changes = checked.size !== initial.size ||
      [...checked].some(id => !initial.has(id));
    if (actions) actions.hidden = !changes;
    status.textContent = checked.size ? 'Выбрано: ' + checked.size : '';
    status.hidden = checked.size === 0;
    itemHost.querySelectorAll('[data-stock-item-check]').forEach(input => {
      input.checked = checked.has(String(input.dataset.stockItemCheck));
    });
    itemHost.querySelectorAll('[data-stock-group-check]').forEach(input => {
      const descendants = [...input.closest('.inventory-editor-panel')
        .querySelectorAll('[data-stock-item-check]')];
      const chosen = descendants.filter(child => child.checked).length;
      input.checked = descendants.length > 0 && chosen === descendants.length;
      input.indeterminate = chosen > 0 && chosen < descendants.length;
    });
    const chosenVisible = renderedItems.filter(item => checked.has(String(item.itemId))).length;
    if (selectAll) {
      selectAll.checked = renderedItems.length > 0 && chosenVisible === renderedItems.length;
      selectAll.indeterminate = chosenVisible > 0 && chosenVisible < renderedItems.length;
      selectAll.disabled = renderedItems.length === 0;
    }
  };
  const renderBrandItems = () => {
    if (!brand) return;
    const phrase = text(search.value).toLocaleLowerCase('ru-RU');
    const rows = (brand.items || []).filter(item => !phrase ||
      [item.name, item.catalogName, item.sku, item.barcode, item.category, item.productType]
        .some(value => text(value).toLocaleLowerCase('ru-RU').includes(phrase)));
    renderedItems = rows;
    itemHost.innerHTML = rows.length
      ? stockGroupedSections(rows, checked, undefined, criteria, { selectGroups:true })
      : emptyState('Позиции не найдены','Измените поиск.');
    const selectAllLabel = selectAll?.closest('.ui-compact-check')
      ?.querySelector('.ui-compact-check__label');
    if (selectAllLabel) selectAllLabel.textContent = phrase ? 'Выбрать найденные' : 'Выбрать все';
    if (selectAll) selectAll.setAttribute('aria-label',
      phrase ? 'Выбрать найденные позиции' : 'Выбрать все позиции производителя');
    sync();
  };
  selectAll?.addEventListener('change', () => {
    renderedItems.forEach(item => {
      const id = String(item.itemId);
      if (selectAll.checked) checked.add(id);
      else checked.delete(id);
    });
    sync();
  });
  itemHost.addEventListener('change', event => {
    const groupCheck = event.target.closest('[data-stock-group-check]');
    if (groupCheck) {
      groupCheck.closest('.inventory-editor-panel')
        ?.querySelectorAll('[data-stock-item-check]').forEach(input => {
          const id = String(input.dataset.stockItemCheck);
          if (groupCheck.checked) checked.add(id);
          else checked.delete(id);
        });
      sync();
      return;
    }
    const input = event.target.closest('[data-stock-item-check]');
    if (!input) return;
    const id = input.dataset.stockItemCheck;
    if (input.checked) checked.add(id);
    else checked.delete(id);
    sync();
  });
  // An existing stock row keeps its visual form; clicking it toggles the
  // adjacent check without opening an unrelated product card.
  itemHost.addEventListener('click', event => {
    const rowButton = event.target.closest('[data-stock-product]');
    if (!rowButton) return;
    const choice = rowButton.closest('.inventory-counterparty-product-row')
      ?.querySelector('[data-stock-item-check]');
    if (!choice) return;
    choice.checked = !choice.checked;
    choice.dispatchEvent(new Event('change', { bubbles:true }));
  });
  search.addEventListener('input', renderBrandItems);
  // The existing Q back arrow navigates to the manufacturer list first.
  // No oversized "Производители" button or competing navigation controls.
  layer.addEventListener('click', event => {
    if (!brand || !event.target.closest('[data-modal-close]')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    showBrands();
  }, true);

  // Groups are discovered first, precisely as in Stock Z1.
  const showBrands = () => {
    brand = null;
    renderedItems = [];
    if (title) title.textContent = 'Складские позиции';
    itemSection.hidden = true;
    brandHost.hidden = false;
    renderStockBrandList(brandHost, allItems, {
      criteria,
      onBrandOpen: next => {
        brand = next;
        if (title) title.textContent = next.name;
        brandHost.hidden = true;
        itemSection.hidden = false;
        search.value = '';
        renderBrandItems();
      },
    });
    sync();
  };

  layer.querySelector('[data-consumption-picker-apply]')?.addEventListener('click', () => {
    if (actions?.hidden) return;
    const ordered = allItems.filter(item => checked.has(String(item.itemId))).map(item => String(item.itemId));
    // Retain selections for archived / temporarily unavailable positions.
    const retained = draft.itemIds.filter(id => checked.has(id) && !ordered.includes(id));
    layer.v2Close?.();
    onApply([...ordered, ...retained]);
  });
  const load = async () => {
    try {
      await loadInventory({ preferRecent:true });
      if (!layer.isConnected) return;
      allItems = getInventoryItems().filter(item => item.itemId && item.name);
      criteria = inventoryCriterionGroups();
      showBrands();
      // The shared top-left Q close returns from the picker. Do not create a
      // second navigation component or a replacement for Stock's grouping.
    } catch (error) {
      if (!layer.isConnected) return;
      status.textContent = error instanceof Error ? error.message : 'Склад недоступен.';
    }
  };
  status.textContent = 'Загружаем склад…';
  if (actions) actions.hidden = true;
  void load();
  return layer;
}

function openGroupEditor(current, onSaved) {
  const draft = consumptionGroupDraft(current);
  const panel = [
    '<div class="compact-form" data-consumption-group-form>',
      field({ label:'Название', name:'consumptionGroupName',value:draft.name,
        placeholder:'Название группы',required:true }),
      select({ label:'Единица расхода', name:'consumptionGroupUnit', value:draft.unit,
        options:UNIT_OPTIONS }),
      ...(current?.estimatedUse>0&&current.estimatedBalance!=null?[
        '<div class="ui-table-totals" data-table-totals-align="end"><output>'+
          escapeHtml('Расчётный остаток: '+quantityText(current.estimatedBalance)+' '+current.unit)+'</output></div>',
      ]:[]),
      '<div class="inventory-consumption-group-items">',
        '<div class="ui-list__item">',
          '<strong class="ui-list__title">Складские позиции</strong>',
          compactButton({ kind:'add', data:'data-consumption-group-pick',
            aria:'Выбрать складские позиции' }),
        '</div>',
        '<div data-consumption-group-selected></div>',
      '</div>',
      '<div class="form-error" role="alert" data-consumption-group-error></div>',
    '</div>',
    actionBlock(button('Применить', { data:'data-consumption-group-save' })),
  ].join('');
  const layer = mountModal(document.body, modal(panel, {
    title:current?.name || 'Новая группа расхода', variant:'q',
    surface:'app', className:'inventory-consumption-editor',
  }));
  if (!layer) return null;
  const name = layer.querySelector('[name="consumptionGroupName"]');
  const unit = layer.querySelector('[name="consumptionGroupUnit"]');
  const selected = layer.querySelector('[data-consumption-group-selected]');
  const save = layer.querySelector('[data-consumption-group-save]');
  const actions = save?.closest('.modal-actions');
  const movedSave = moveDesktopQTool(save,{compactHeader:true});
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
  unit.addEventListener('change', syncSave);
  const errorNode = layer.querySelector('[data-consumption-group-error]');
  const options = () => new Map(getInventoryItems().map(item => [String(item.itemId), item]));

  const renderSelection = () => {
    const stock = options();
    const rows=draft.itemIds.map(id=>({id,label:text(stock.get(id)?.shortName||stock.get(id)?.name)||'Недоступная позиция'}));
    selected.innerHTML = rows.length ? inventoryTable(rows,[
      {key:'name',label:'Позиция',render:row=>escapeHtml(row.label)},
      {key:'actions',label:'',narrow:true,render:row=>compactButton({kind:'remove',
        data:'data-consumption-group-remove="'+escapeHtml(row.id)+'"',aria:'Убрать '+row.label})},
    ],'Состав группы',{columnLayout:true}) : emptyState('Позиции не выбраны','Добавьте товары со склада.');
    syncSave();
  };
  selected.addEventListener('click', event => {
    const target = event.target.closest('[data-consumption-group-remove]');
    if (!target) return;
    draft.itemIds = draft.itemIds.filter(id => id !== target.dataset.consumptionGroupRemove);
    renderSelection();
  });
  layer.querySelector('[data-consumption-group-pick]')?.addEventListener('click', () => {
    openGroupItemPicker(draft, ids => {
      draft.itemIds = ids;
      renderSelection();
    });
  });
  // Do not wait for stock refresh just to open the editable group.
  void loadInventory({ preferRecent:true }).then(() => {
    if (layer.isConnected && !selected.contains(document.activeElement)) renderSelection();
  }).catch(() => {});
  save.addEventListener('click', async () => {
    const newName = text(name.value);
    const newUnit = text(unit.value);
    if (!newName) { errorNode.textContent = 'Укажите название группы.'; return; }
    if (!UNIT_OPTIONS.some(option => option.value === newUnit)) {
      errorNode.textContent = 'Выберите единицу расхода.'; return;
    }
    save.disabled = true;
    errorNode.textContent = '';
    try {
      await request(draft.groupId ? '/' + encodeURIComponent(draft.groupId) : '',
        draft.groupId ? 'PUT' : 'POST',
        { name:newName, unit:newUnit, itemIds:draft.itemIds });
      layer.v2Close?.();
      onSaved();
    } catch (error) {
      errorNode.textContent = error instanceof Error ? error.message : 'Не удалось сохранить группу.';
      save.disabled = false;
    }
  });
  renderSelection();
  return layer;
}

export function renderConsumptionGroups(root) {
  let disposed = false;
  const desktop=inventoryDesktop(root);
  root.innerHTML = page([
    workspaceHeaderContext({
      title:'Группы расхода',
    }),
    '<div data-consumption-groups-list'+(desktop?' data-inventory-desktop-table':'')+'></div>',
  ]);
  const host = root.querySelector('[data-consumption-groups-list]');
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
  let allGroups=[],filters={unit:'',balance:''},sort='name-asc';
  const search=header?.querySelector('[data-consumption-groups-search]');
  const render=()=>{
      if(disposed||!host.isConnected)return;
      const query=text(search?.value).toLocaleLowerCase('ru');
      const groups=allGroups.filter(group=>(!query||text(group.name).toLocaleLowerCase('ru').includes(query))&&(!filters.unit||group.unit===filters.unit)&&(!filters.balance||(filters.balance==='positive'?Number(group.physicalBalance)>0:group.physicalBalance!=null&&Number(group.physicalBalance)<=0))).sort((a,b)=>{
        const byName=text(a.name).localeCompare(text(b.name),'ru',{numeric:true});
        return sort==='name-desc'?-byName:sort==='count-desc'?(b.itemIds||[]).length-(a.itemIds||[]).length||byName:byName;
      });
      host.innerHTML = groups.length ? inventoryTable(groups,[
        {key:'name',label:'Группа',render:group=>inventoryRowButton(group.name,'data-consumption-group-open',group.groupId)},
        {key:'count',label:'Позиций',narrow:true,render:group=>String((group.itemIds||[]).length)},
        {key:'balance',label:'Остаток',narrow:true,render:group=>group.physicalBalance==null?'—':escapeHtml(quantityText(group.physicalBalance)+' '+group.unit)},
        {key:'price',label:'Себест. за ед.',narrow:true,render:group=>group.averageUnitCost==null?'—':escapeHtml(money(group.averageUnitCost)+'/'+group.unit)},
      ],'Группы расхода',{columnLayout:true}):allGroups.length?emptyState('Группы не найдены','Измените поиск или фильтр.'):emptyState('Групп пока нет','Создайте первую группу расхода кнопкой «+».');
      bindInventoryTableRows(host,'[data-consumption-group-open]',node=>{
        const group=groups.find(row=>String(row.groupId)===node.dataset.consumptionGroupOpen);
        if(group)openGroupEditor(group,()=>{if(!disposed)void refresh();});
      });
  };
  const refresh=async()=>{
    host.innerHTML=emptyState('Загрузка','Загружаем группы расхода.');
    try{
      const result=await request();
      if(disposed||!host.isConnected)return;
      allGroups=Array.isArray(result.groups)?result.groups:[];
      render();
    } catch (error) {
      if (disposed || !root.isConnected) return;
      host.innerHTML = emptyState('Не удалось загрузить группы',
        error instanceof Error ? error.message : 'Проверьте соединение.');
    }
  };
  search?.addEventListener('input',render);
  header?.querySelector('[data-consumption-groups-sort]')?.addEventListener('click',event=>inventoryDesktopSort(event.currentTarget,[{value:'name-asc',label:'Название А—Я'},{value:'name-desc',label:'Название Я—А'},{value:'count-desc',label:'Больше позиций сначала'}],sort,value=>{sort=value;render();}));
  header?.querySelector('[data-consumption-groups-filter]')?.addEventListener('click',event=>inventoryDesktopFilter(event.currentTarget,filters,state=>'<div class="form-grid">'+
    select({label:'Единица',name:'unit',value:state.unit,options:[{value:'',label:'Все'},...[...new Set(allGroups.map(g=>g.unit).filter(Boolean))].map(value=>({value,label:value}))]})+
    select({label:'Остаток',name:'balance',value:state.balance,options:[{value:'',label:'Все'},{value:'positive',label:'Есть остаток'},{value:'zero',label:'Нет остатка'}]})+'</div>',value=>{filters=value;render();}));
  (header?.querySelector('[data-consumption-group-add]')||root.querySelector('[data-consumption-group-add]'))?.addEventListener('click',
    () => openGroupEditor(null, () => { if (!disposed) void refresh(); }));
  void refresh();
  return () => { disposed = true; };
}
