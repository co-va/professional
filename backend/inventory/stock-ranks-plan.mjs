const LAST = Number.MAX_SAFE_INTEGER;
const MAX_INT = 2147483647;
const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
const rank = row => Number(row.position) > 0 ? Number(row.position) : LAST;
const order = items => [...items].sort((a,b) => rank(a)-rank(b)
  || collator.compare(String(a.name || ''),String(b.name || '')) || String(a.id).localeCompare(String(b.id)));
const ranks = items => items.map((item,index) => ({ id:item.id, position:index+1 }));
const groups = items => {
  const result = new Map();
  for (const item of items) {
    const manufacturer = item.manufacturer || '';
    const values = result.get(manufacturer) ?? [];
    values.push(item);
    result.set(manufacturer,values);
  }
  return result;
};
export function planStockRanks({operation,items,moved=[],requested,existingId,plans=[]}) {
  if (items.length > MAX_INT) throw Error('Слишком много позиций для нумерации.');
  if (operation === 'compact') {
    const selected = new Set(moved), sorted = order(items);
    return { ranks: ranks([...sorted.filter(row=>!selected.has(row.itemId)),...sorted.filter(row=>selected.has(row.itemId))]) };
  }
  if (operation === 'place') {
    const number = requested == null ? 0 : requested;
    if (!Number.isSafeInteger(number) || number < 0 || number > MAX_INT)
      throw Error('Порядковый номер должен быть целым положительным числом или пустым');
    const without = order(items).filter(row => row.id !== existingId);
    if (existingId && without.length === items.length) throw Error('Порядок товаров уже изменился.');
    if (without.length >= MAX_INT) throw Error('Невозможно добавить позицию: список заполнен.');
    const position = number > 0 ? Math.min(number,without.length + 1) : without.length + 1;
    return { position, ranks: without.map((row,index) => ({ id:row.id, position:index + (index + 1 >= position ? 2 : 1) })) };
  }
  const byManufacturer = groups(items);
  if (operation === 'reorder') {
    const changed = [];
    for (const plan of plans) {
      const facts = byManufacturer.get(plan.manufacturer) ?? [];
      const byId = new Map(facts.map(row => [row.itemId,row]));
      if (plan.itemIds.length !== facts.length || plan.itemIds.some(id => !byId.has(id)))
        throw Error('Список материалов изменился. Обновите склад.');
      const sorted = plan.itemIds.map(id => byId.get(id));
      if (sorted.some((row,index) => Number(row.position) !== plan.previousPositions[index]))
        throw Error('Порядок изменён в другом окне. Обновите список.');
      for (const change of ranks(sorted)) changed.push(change);
    }
    return { ranks:changed };
  }
  if (operation === 'repair') {
    const changed = [], manufacturers = [];
    for (const [manufacturer,rows] of byManufacturer) {
      const positions = rows.map(row=>Number(row.position)||0).sort((a,b)=>a-b);
      if (positions.every((value,index)=>value === index+1)) continue;
      manufacturers.push(manufacturer);
      for (const change of ranks(order(rows))) changed.push(change);
    }
    return { ranks:changed, manufacturers };
  }
  throw Error('Некорректная операция нумерации.');
}
