// Inventory grouping is controlled by the ordered list of independent
// criteria, never by their labels or hard-coded Category/Type levels.
// Products can omit any criterion: the next assigned value is placed at
// the next visible level. Every item is included exactly once.
const name = value => String(value ?? '').trim();
const compare = (left, right) => name(left).localeCompare(name(right), 'ru', {
  numeric: true, sensitivity: 'base',
});

export function stockGroupValue(item, criterion) {
  if (criterion?.legacyField) return name(item?.[criterion.legacyField]);
  const id = name(item?.criteriaValues?.[criterion?.id]);
  return criterion?.values?.find(entry => entry.id === id)?.name || '';
}

export function stockGroupPath(item, criteria = []) {
  return criteria.flatMap(group => {
    const value = stockGroupValue(item, group);
    if (!value) return [];
    const valueId = group.legacyField ? value : name(item?.criteriaValues?.[group.id]);
    return [{ group, value, valueId }];
  });
}

// The caller excludes the screen's root criterion (e.g. Manufacturer).
export function stockGroupTree(items = [], criteria = []) {
  const root = { items: [], direct: [], children: new Map(), key: '' };
  for (const item of items) {
    root.items.push(item);
    let parent = root;
    for (const { group, value, valueId } of stockGroupPath(item, criteria)) {
      const id = name(group.id);
      const segment = JSON.stringify([id, valueId]);
      let node = parent.children.get(segment);
      if (!node) {
        node = {
          group, value, valueId, key: parent.key + '/' + segment,
          items: [], direct: [], children: new Map(),
        };
        parent.children.set(segment, node);
      }
      node.items.push(item);
      parent = node;
    }
    parent.direct.push(item);
  }
  return root;
}

export function sortedStockChildren(parent, criteria = []) {
  const order = new Map(criteria.map((group, index) => [group.id, index]));
  return [...parent.children.values()].sort((a, b) => {
    const groupRank = (order.get(a.group.id) ?? Number.MAX_SAFE_INTEGER) -
      (order.get(b.group.id) ?? Number.MAX_SAFE_INTEGER);
    if (groupRank) return groupRank;
    const values = a.group.values || [];
    const orderA = values.findIndex(value => value.id === a.valueId || value.name === a.value);
    const orderB = values.findIndex(value => value.id === b.valueId || value.name === b.value);
    return (orderA < 0 ? Number.MAX_SAFE_INTEGER : orderA) -
      (orderB < 0 ? Number.MAX_SAFE_INTEGER : orderB) || compare(a.value, b.value);
  });
}

// The directory previews the same existing palette used by stock hierarchy rows.
export function stockHierarchyLevel(depth){return depth<0?'manufacturer':depth===0?'group':depth===1?'value':'additional';}

// Colors describe the configured hierarchy, not the presence of a value on one item.
export function stockCriterionLevel(criterion,criteria=[]){
  const isManufacturer=group=>(group?.legacyField||group?.id)==='manufacturer';
  if(isManufacturer(criterion))return stockHierarchyLevel(-1);
  return stockHierarchyLevel(Math.max(0,criteria.filter(group=>!isManufacturer(group)).findIndex(group=>group.id===criterion?.id)));
}

export const STOCK_GROUP_DEFAULT_COLORS=Object.freeze({
 manufacturer:'#FFFFFF',group:'#CDBABA',value:'#EFE5E5',additional:'#DCE5EC',
});
export function stockCriterionColor(group){
 if(group?.color==='none')return 'none';
 const color=String(group?.color||'').trim().toUpperCase();
 if(/^#[0-9A-F]{6}$/.test(color))return color;
 const id=group?.legacyField||group?.id;
 return STOCK_GROUP_DEFAULT_COLORS[id==='manufacturer'?'manufacturer':id==='category'?'group':id==='productType'?'value':'additional'];
}
export function stockColorStyle(color){
 if(color==='none')return '--table-level-bg:var(--v2-inner-surface,var(--white));--table-level-ink:var(--text)';
 if(!/^#[0-9A-F]{6}$/i.test(color||''))return '';
 const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 const lum=.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
 const darkLum=.063; // approximate luminance of the standard #41484F ink
 const ink=(lum+.05)/(darkLum+.05)>=4.5?'#41484F':(lum+.05)/.05>=4.5?'#000000':'#FFFFFF';
 return '--table-level-bg:'+color+';--table-level-ink:'+ink;
}
