import { randomUUID } from 'node:crypto';
const SEEDS = [
  { id: 'manufacturer', name: 'Производитель', legacyField: 'manufacturer' },
  { id: 'category', name: 'Категория', legacyField: 'category' },
  { id: 'productType', name: 'Тип', legacyField: 'productType' },
];
const legacyKeys = new Set(SEEDS.map(v => v.legacyField));
const text = (value) => String(value ?? '').trim();
const asObject = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const equal = (a, b) => a.localeCompare(b, 'ru', { sensitivity: 'accent' }) === 0;
function validName(value) {
  const name = text(value);
  if (!name || name.length > 120) throw Error('Название должно содержать 1–120 символов.');
  return name;
}
// The criterion owns its optional presentation color. Older catalogs have no
// color and retain the existing Professional default palette. "none" is an
// explicit selection, not a missing value; no inventory assignment is changed.
function storedColor(value) {
  if (value === 'none') return 'none';
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) return null;
  return value.toUpperCase();
}
function validColor(value) {
  if (value === null) return null;
  const color = storedColor(value);
  if (color === null) throw Error('Неверный цвет группы.');
  return color;
}
function normalize(value) {
  const entries = asObject(value).groups;
  return (Array.isArray(entries) ? entries : []).filter(row => row && text(row.id))
    .map(row => ({
      id: text(row.id), name: text(row.name), legacyField: text(row.legacyField),
      position: Number.isSafeInteger(row.position) ? row.position : 0,
      archived: row.archived === true,
      color: storedColor(row.color),
      values: (Array.isArray(row.values) ? row.values : [])
        .filter((v) => v && text(v.id))
        .map((v) => ({ id: text(v.id), name: text(v.name), archived: v.archived === true })),
    }));
}


const output = groups => groups.filter(group=>!group.archived)
  .sort((a,b)=>a.position-b.position || a.name.localeCompare(b.name,'ru'))
  .map(({id,name,legacyField,position,color,values})=>({id,name,legacyField,position,color,
    values:values.filter(value=>!value.archived).map(({id,name})=>({id,name}))}));
export function planInventoryCriteria({operation,stored,data,input={},items=[],id,valueId,previous={}}) {
  const groups = normalize(data);
  let changed = !stored, rename = null;
  for (const [position, seed] of SEEDS.entries()) {
    if (groups.some(group=>group.id===seed.id)) continue;
    groups.push({...seed,position,archived:false,color:null,values:[]});
    changed = true;
  }
  if (!stored) for (const group of groups) {
    if (!legacyKeys.has(group.legacyField)) continue;
    const known = new Set(group.values.map(value=>value.name));
    for (const item of items) {
      const name = text(item[group.legacyField]);
      if (!name || known.has(name)) continue;
      known.add(name);
      group.values.push({id:randomUUID(),name,archived:false});
    }
    group.values.sort((a,b)=>a.name.localeCompare(b.name,'ru',{numeric:true,sensitivity:'base'}));
  }
  const done = extra => ({groups:changed?groups:null,visible:output(groups),rename,...extra});
  if (operation === 'list') return done({});
  if (operation === 'selections') {
    const selection = {};
    for (const [key,value] of Object.entries(asObject(previous))) if (text(value)) selection[key] = text(value);
    for (const [key,raw] of Object.entries(asObject(input))) {
      const value = text(raw);
      const group = groups.find(row=>row.id===key && !row.archived && !row.legacyField);
      if (!group) throw Error('Группа классификации недоступна.');
      if (!value) { delete selection[key]; continue; }
      if (!group.values.some(row=>row.id===value&&!row.archived)) throw Error('Неизвестное значение классификации.');
      selection[key] = value;
    }
    return done({selection});
  }
  const source = asObject(input);
  changed = true;
  if (operation==='create') {
    const name=validName(source.name),color='color' in source?validColor(source.color):null;
    if (groups.some(group=>!group.archived&&equal(group.name,name)))
      throw Error('Группа с таким названием уже существует.');
    groups.push({id:randomUUID(),name,legacyField:'',archived:false,color,
      position:groups.reduce((n,group)=>Math.max(n,group.position),-1)+1,values:[]});
    return done({});
  }
  const group = groups.find(row=>row.id===id&&!row.archived);
  if (!group) throw Error('Группа не найдена.');
  if (operation==='update') {
    if ('name' in source) {
      const name=validName(source.name);
      if (groups.some(row=>row!==group&&!row.archived&&equal(row.name,name)))
        throw Error('Группа с таким названием уже существует.');
      group.name=name;
    }
    if ('position' in source) {
      const position=Number(source.position);
      if (!Number.isSafeInteger(position)||position<0) throw Error('Неверный порядок группы.');
      group.position=position;
    }
    if ('color' in source) group.color=validColor(source.color);
    if (source.archived===true) group.archived=true;
    return done({});
  }
  if (operation==='create-value') {
    const name=validName(source.name),existing=group.values.find(row=>equal(row.name,name));
    if (existing&&!existing.archived) throw Error('Такое значение уже существует.');
    if (existing) existing.archived=false;
    else group.values.push({id:randomUUID(),name,archived:false});
    return done({});
  }
  if (operation==='reorder-values') {
    const ids=source.valueIds;
    if (!Array.isArray(ids)||ids.some(value=>!text(value))||new Set(ids.map(text)).size!==ids.length)
      throw Error('Некорректный порядок значений.');
    const byId=new Map(group.values.filter(value=>!value.archived).map(value=>[value.id,value]));
    if (ids.some(value=>!byId.has(text(value)))) throw Error('Значение больше не существует. Обновите список.');
    group.values=[...ids.map(value=>byId.get(text(value))),...group.values.filter(value=>!ids.includes(value.id))];
    return done({});
  }
  if (operation!=='update-value') throw Error('Неизвестная операция группы.');
  const value=group.values.find(row=>row.id===valueId&&!row.archived);
  if (!value) throw Error('Значение не найдено.');
  const field=group.legacyField;
  if (source.archived===true) {
    const used=legacyKeys.has(field)?items.some(item=>text(item[field])===value.name)
      : items.some(item=>text(asObject(item.criteriaValues)[id])===valueId);
    if (used) throw Error('Значение используется в товарах. Сначала переназначьте товары.');
    value.archived=true;
  } else if ('name' in source) {
    const name=validName(source.name);
    if (group.values.some(row=>row!==value&&!row.archived&&equal(row.name,name))) throw Error('Такое значение уже существует.');
    if (name!==value.name&&legacyKeys.has(field)) rename={field,before:value.name,after:name};
    value.name=name;
  }
  return done({});
}
