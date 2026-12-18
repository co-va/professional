import { openGroupTableEditor } from '../../ui/groups/group-table-editor.js';
import { compactAddButton,compactRemoveButton,compactButton,initV2ListReorder,select,v2ListEntries,modal,mountModal } from '../../ui/ui.js';
import { escapeHtml } from '../../ui/utils/escape-html.js';
import { catalogDisclosure } from '../inventory/catalog-ui.js';
import { stockGroupTree, sortedStockChildren } from '../inventory/grouping.js';
import {
  getServiceGroupLevels, commitServiceGroupLevels,
  getServiceGroupEntries, commitServiceGroupOrder, commitServiceGroupSection,
} from './products/data.js';

const id = () => crypto.randomUUID();

// A group definition is not an assignment. The owner chooses each group with
// the compact + in the individual Service card, and may leave it unassigned.
// Explicit group-only selection must survive saved and rehydrated data.
export const SERVICE_GROUP_ONLY = '__service_group_only__';

function serviceGroupSlots(levels, selected = {}) {
  const assigned = levels.filter(group => Object.prototype.hasOwnProperty.call(selected || {}, group.id)
    && String(selected[group.id] || '').trim())
    .map(group => ({ id: group.id, value: String(selected[group.id]) }));
  return assigned.length ? assigned : [{ id: '', value: '' }];
}

function serviceGroupRow(slot, index, levels, used) {
  const group = levels.find(entry => entry.id === slot.id);
  const groupOptions = [{ value: '', label: 'Выберите группу' },
    ...levels.filter(entry => entry.id === slot.id || !used.has(entry.id))
      .map(entry => ({ value: entry.id, label: entry.name }))];
  const valueOptions = [{ value: '', label: 'Не указано' },
    ...(Array.isArray(group?.values) ? group.values : [])
      .map(entry => ({ value: entry.id, label: entry.name }))];
  return '<div class="stock-position-group-row stock-position-group-row--removable" data-service-group-row="' + index + '">' +
    select({ name: 'serviceGroupKind' + index, aria: 'Группа ' + (index + 1),
      value: slot.id, options: groupOptions }) +
    select({ name: 'serviceGroupValue' + index, aria: 'Значение группы ' + (index + 1),
      value: slot.value === SERVICE_GROUP_ONLY ? '' : slot.value, options: valueOptions }) +
    compactRemoveButton({ data: 'data-service-group-remove="' + index + '"',
      aria: 'Снять группу', disabled: !slot.id }) + '</div>';
}

export function serviceGroupFields(kind, selected = {}) {
  const levels = getServiceGroupLevels(kind);
  const slots = serviceGroupSlots(levels, selected);
  const used = new Set(slots.map(slot => slot.id).filter(Boolean));
  return '<section class="inventory-editor-group" data-service-position-groups="' + escapeHtml(kind) + '">' +
    '<div class="stock-position-group-heading"><span>Группы</span>' +
      '<div class="inventory-editor-extra-toggles">' +
        compactAddButton({ data: 'data-service-group-add', aria: 'Добавить группу' }) +
        compactButton({ kind: 'info', data: 'data-service-group-info', aria: 'О группировке' }) +
      '</div></div>' +
    '<div data-service-group-rows>' +
      slots.map((slot, index) => serviceGroupRow(slot, index, levels, used)).join('') +
    '</div></section>';
}

// No chosen group means no assignment; an explicitly chosen group with no
// value remains assigned to its top-level folder only.
export function readServiceGroupFields(root) {
  return Object.fromEntries(
    [...(root?.querySelectorAll?.('[data-service-group-row]') || [])].map(row => {
      const id = String(row.querySelector('[name^="serviceGroupKind"]')?.value || '');
      const value = String(row.querySelector('[name^="serviceGroupValue"]')?.value || '');
      return [id, value || SERVICE_GROUP_ONLY];
    }).filter(([id]) => id),
  );
}

export function bindServiceGroupFields(root) {
  const sections = [...(root?.querySelectorAll?.('[data-service-position-groups]') || [])];
  const unsubscribers = sections.map(section => {
    const levels = getServiceGroupLevels(section.dataset.servicePositionGroups);
    const rows = section.querySelector('[data-service-group-rows]');
    const plus = section.querySelector('[data-service-group-add]');
    if (!rows || !plus) return () => {};
    let slots = serviceGroupSlots(levels, readServiceGroupFields(section));
    const draw = () => {
      const used = new Set(slots.map(slot => slot.id).filter(Boolean));
      rows.innerHTML = slots.map((slot, index) => serviceGroupRow(slot, index, levels, used)).join('');
      plus.disabled = slots.length >= levels.length || !slots.every(slot => slot.id);
    };
    const changed = () => section.dispatchEvent(new Event('change', { bubbles: true }));
    const onClick = event => {
      if (event.target.closest?.('[data-service-group-info]')) {
        const title = 'Группы';
        const message = 'Выберите группу и при необходимости её значение. Кнопка «+» добавляет ещё одну группу. Без выбора группировка не применяется.';
        mountModal(document.body, modal(
          '<div class="modal-title"><h2>' + escapeHtml(title) + '</h2><p>' +
            escapeHtml(message) + '</p></div>',
          { title, variant: 'technical', surface: 'app' },
        ));
        return;
      }
      const remove = event.target.closest?.('[data-service-group-remove]');
      if (remove && section.contains(remove)) {
        const index = Number(remove.dataset.serviceGroupRemove);
        if (!Number.isSafeInteger(index) || index < 0 || index >= slots.length) return;
        if (slots.length === 1) slots = [{ id: '', value: '' }];
        else slots.splice(index, 1);
        draw();
        changed();
        return;
      }
      if (!event.target.closest?.('[data-service-group-add]')) return;
      if (slots.length >= levels.length || !slots.every(slot => slot.id)) return;
      slots.push({ id: '', value: '' });
      draw();
    };
    const onChange = event => {
      const name = String(event.target?.name || '');
      const kind = name.match(/^serviceGroupKind(\d+)$/);
      const value = name.match(/^serviceGroupValue(\d+)$/);
      if (kind && slots[Number(kind[1])]) {
        slots[Number(kind[1])] = { id: String(event.target.value || ''), value: '' };
      } else if (value && slots[Number(value[1])]) {
        slots[Number(value[1])].value = String(event.target.value || '');
      } else return;
      draw();
      changed();
    };
    section.addEventListener('click', onClick);
    section.addEventListener('change', onChange);
    draw();
    return () => {
      section.removeEventListener('click', onClick);
      section.removeEventListener('change', onChange);
    };
  });
  return () => unsubscribers.forEach(dispose => dispose());
}

// Existing Stock disclosure and V2 items, but a named group must fold even if
// it has NO values. With values: "Инструменты" → "Брашинг" → V2 positions.
// Multiple chosen groups are nested in the configured order, never implicit.
export function renderServiceGroupTree(items = [], kind = 'procedures', renderRow = () => '', onReorder = () => {}, onError = () => {}, { desktop = false, onCount = () => {} } = {}) {
  const levels = getServiceGroupLevels(kind);
  if (!levels.length && !desktop) return null;
  const criteria = levels.flatMap(group => [
    { id: '__service_group_' + group.id, values: [{ id: 'selected', name: group.name }] },
    { id: group.id, values: group.values || [] },
  ]);
  const decorated = items.map(item => {
    const criteriaValues = {};
    for (const group of levels) {
      const value = String(item.groupValues?.[group.id] || '').trim();
      if (!value) continue;
      criteriaValues['__service_group_' + group.id] = 'selected';
      if (value !== SERVICE_GROUP_ONLY &&
          group.values?.some(option => option.id === value)) criteriaValues[group.id] = value;
    }
    return { ...item, criteriaValues };
  });
  const tree = stockGroupTree(decorated, criteria);
  const directRows = rows => rows.length
    ? v2ListEntries(rows.map(renderRow)) : '';
  const walk = node => sortedStockChildren(node, criteria).map(child => {
    // No auto-expansion: one group is still deliberately collapsible.
    return catalogDisclosure(child.value, walk(child), Boolean(node.key), child.items.length);
  }).join('') + directRows(node.direct);
  // Desktop selects one existing top-level branch instead of folding all
  // branches into separate panels. The shared tree still owns membership,
  // order and nested groups; unassigned items remain reachable.
  const branches = desktop ? sortedStockChildren(tree, criteria).map(node => ({
    key: node.key, label: node.value, count: node.items.length, content: walk(node),
  })) : [];
  if (desktop && tree.direct.length) branches.push({
    key: '', label: levels.length ? 'Без группы' : (kind === 'products' ? 'Товары' : 'Услуги'), count: tree.direct.length, content: directRows(tree.direct),
  });
  const initial = branches[0];
  const html = desktop && initial
    ? '<section data-service-desktop-group-list>' +
      '<div class="service-desktop-group-header">' +
      (levels.length ? select({ name: 'serviceCatalogGroup', value: initial.key,
        options: branches.map(branch => ({ value: branch.key, label: branch.label })),
        aria: 'Группа каталога', className: 'service-desktop-group-select' }) :
        '<span class="service-desktop-group-title">' + escapeHtml(initial.label) + '</span>') +
      '<span class="service-desktop-price-title">Цена</span></div>' +
      '<div class="service-desktop-group-body" data-service-group-catalog>' +
      branches.map((branch, index) => '<div data-service-group-branch="' + index + '"' +
        (index === 0 ? '' : ' hidden') + '>' + branch.content + '</div>').join('') +
      '</div></section>'
    : '<div data-service-group-catalog>' + walk(tree) + '</div>';
  const attach = host => {
    const selector = host.querySelector('input[name="serviceCatalogGroup"]');
    if (desktop && initial) onCount(initial.count);
    const views = [...host.querySelectorAll('[data-service-group-branch]')];
    // Open the selected list's nested groups initially as well. They remain
    // normal native disclosures, with the original subgroup reorder scopes.
    if (desktop) host.querySelectorAll('[data-service-group-branch] details').forEach(details => {
      details.open = true;
    });
    const switchBranch = () => {
      const index = branches.findIndex(branch => branch.key === selector?.value);
      if (index < 0) return;
      views.forEach((view, i) => { view.hidden = i !== index; });
      if (desktop) onCount(branches[index].count);
      const body = host.querySelector('.service-desktop-group-body');
      if (body) body.scrollTop = 0;
    };
    selector?.addEventListener('change', switchBranch);
    const disposers = [...host.querySelectorAll('.list-entries')].map(groupList =>
      initV2ListReorder(groupList, {
        onReorder: async ids => {
          const currentOrder = items.map(item => String(item.id));
          const chosen = new Set(ids);
          let offset = 0;
          const merged = currentOrder.map(key => chosen.has(key) ? ids[offset++] : key);
          await onReorder(merged);
        },
        onError,
      }));
    return () => {
      selector?.removeEventListener('change', switchBranch);
      disposers.forEach(dispose => dispose?.());
    };
  };
  return { html, attach };
}

const serviceGroupSections=[['procedures','Услуги'],['products','Товары']];
export function openServiceGroupingQ({root=document.body,onSaved=()=>{},desktop=false,kind='procedures'}={}){
  const newSection=kind==='products'?'products':'procedures';
  const options=serviceGroupSections.map(([value,label])=>({value,label}));
  const readGroups=()=>{
    const entries=getServiceGroupEntries(),counts=new Map();
    for(const entry of entries)counts.set(entry.id,(counts.get(entry.id)||0)+1);
    // Keep an editor identity stable if a group moves between sections.
    // Older configurations with the same ID in both sections remain distinct.
    return entries.map(entry=>({...entry,serviceId:entry.id,id:counts.get(entry.id)>1?entry.key:entry.id}));
  };
  const saveLevels=async(section,entries)=>{await commitServiceGroupLevels(section,entries);return readGroups();};
  const findGroup=group=>{
    const fresh=getServiceGroupLevels(group.kind).find(g=>g.id===group.serviceId);
    if(!fresh)throw Error('Группа больше не существует.');
    return fresh;
  };
  const replaceGroup=(group,replace)=>{
    findGroup(group);
    return saveLevels(group.kind,getServiceGroupLevels(group.kind).map(g=>g.id===group.serviceId?replace(g):g));
  };
  const replaceValues=(group,replace)=>replaceGroup(group,fresh=>({...fresh,values:replace(fresh.values||[])}));
  const requireIds=(ids,expected)=>{
    const valid=new Set(expected);
    if(ids.length!==valid.size||new Set(ids).size!==valid.size||ids.some(id=>!valid.has(id)))throw Error('Список изменился. Откройте группы повторно.');
  };
  return openGroupTableEditor({
    root,onSaved,getGroups:readGroups,headerless:!desktop,
    toolsClass:'ui-table-totals inventory-group-table-tools',totalsAlign:'start',
    sections:serviceGroupSections,newGroupSection:newSection,groupReorderScope:g=>g.kind,
    defaultColor:g=>g.color||'#CDBABA',
    draftOptions:g=>g?[]:options.map(option=>({...option,default:option.value===newSection})),
    editGroupOptions:()=>options,groupChoice:g=>g.kind,choiceLabel:'Раздел',choiceSection:section=>section,
    createGroup:(name,color,section)=>saveLevels(section,[...getServiceGroupLevels(section),{id:id(),name,values:[],...(color?{color}:{})}]),
    updateGroup:async(group,name,color,section)=>{
      if(section&&section!==group.kind){
        const fresh=findGroup(group);
        await commitServiceGroupSection(group.kind,section,{...fresh,name,...(color?{color}:{})});
        return readGroups();
      }
      return replaceGroup(group,g=>({...g,name,...(color?{color}:{})}));
    },
    updateColor:(group,color)=>replaceGroup(group,g=>({...g,color})),
    createValue:(group,name)=>replaceValues(group,values=>[...values,{id:id(),name}]),
    updateValue:(group,value,name)=>replaceValues(group,values=>values.map(v=>v.id===value.id?{...v,name}:v)),
    deleteValue:(group,value)=>replaceValues(group,values=>values.filter(v=>v.id!==value.id)),
    deleteGroup:group=>{findGroup(group);return saveLevels(group.kind,getServiceGroupLevels(group.kind).filter(g=>g.id!==group.serviceId));},
    removeMessage:(group,value)=>value
      ? 'Значение «'+value.name+'» будет удалено. Остальные значения, группа, услуги и товары останутся на месте.'
      : 'Группа «'+group.name+'» и её значения будут удалены. Услуги и товары останутся на месте.',
    reorderGroups:async(ids,_current,section)=>{
      const fresh=readGroups(),members=fresh.filter(g=>g.kind===section);
      requireIds(ids,members.map(g=>g.id));
      const keyById=new Map(members.map(g=>[g.id,g.key])),keys=ids.map(id=>keyById.get(id));
      let offset=0;
      await commitServiceGroupOrder(fresh.map(g=>g.kind===section?keys[offset++]:g.key));
      return readGroups();
    },
    reorderValues:(groupId,ids)=>{
      const group=readGroups().find(g=>g.id===groupId);
      if(!group)throw Error('Группа больше не существует.');
      return replaceValues(group,values=>{
        requireIds(ids,values.map(v=>v.id));
        const byId=new Map(values.map(v=>[v.id,v]));
        return ids.map(id=>byId.get(id));
      });
    },
  });
}
