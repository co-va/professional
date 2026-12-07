import { randomUUID } from 'node:crypto';
const clean = (value) => String(value ?? '').trim();
const keyOf = (row) =>
  clean(row.manufacturer).toLocaleUpperCase('ru-RU') + '\u0000' +
  clean(row.sku).toLocaleUpperCase('ru-RU');
const isObject = (value) =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));

function rowsFrom(body) {
  const value = isObject(body) ? body.rows : null;
  if (!Array.isArray(value) || !value.length || value.length > 1000)
    throw Error('Файл должен содержать от 1 до 1000 товаров.');
  const unique = new Set();
  return value.map((record) => {
    if (!isObject(record)) throw Error('Некорректная строка файла.');
    const row = {
      sku: clean(record.sku), manufacturer: clean(record.manufacturer),
      category: clean(record.category), productType: clean(record.productType),
    };
    if (!row.sku || !row.manufacturer || !row.category
      || Object.values(row).some(value => value.length > 200))
      throw Error('Неполные данные классификации в файле.');
    const key = keyOf(row);
    if (unique.has(key)) throw Error('В файле повторяется артикул: ' + row.sku);
    unique.add(key);
    return row;
  });
}


export function planCriteriaRecovery({mode,body,items,changes,remaining,catalog}) {
  if(mode==='preview'){
    const rows=rowsFrom(body);
    const index = new Map();
    for (const item of items) {
      if (!clean(item.sku)) continue;
      const key = keyOf({ sku: item.sku || '', manufacturer: item.manufacturer });
      const matches = index.get(key) || [];
      matches.push(item);
      index.set(key, matches);
    }
    const changes = [];
    const notFound = [];
    const ambiguous = [];
    let unchanged = 0;
    for (const row of rows) {
      const matches = index.get(keyOf(row)) || [];
      if (!matches.length) { notFound.push(row.sku); continue; }
      if (matches.length !== 1) { ambiguous.push(row.sku); continue; }
      const item = matches[0];
      if (item.category === row.category && item.productType === row.productType) {
        unchanged++;
        continue;
      }
      changes.push({
        ...row, itemId: item.itemId, name: item.name,
        beforeCategory: item.category, beforeProductType: item.productType,
      });
    }
    return {
      sourceCount: rows.length, stockCount: items.length,
      matchedCount: unchanged + changes.length, unchangedCount: unchanged,
      changes, notFound, ambiguous,
    };
  }
  if(mode==='apply'){
    const value = isObject(body) ? body.changes : null;
    if (!Array.isArray(value) || !value.length || value.length > 1000)
      throw Error('Нет позиций для восстановления.');
    const unique = new Set();
    const prepared = value.map((input) => {
      if (!isObject(input)) throw Error('Некорректные изменения.');
      const itemId = clean(input.itemId);
      const row = {
        itemId, sku: clean(input.sku), manufacturer: clean(input.manufacturer),
        category: clean(input.category), productType: clean(input.productType),
        beforeCategory: clean(input.beforeCategory),
        beforeProductType: clean(input.beforeProductType),
      };
      if (!row.itemId || !row.sku || !row.manufacturer || !row.category
        || Object.values(row).some(part => part.length > 200))
        throw Error('Некорректная строка восстановления.');
      if (unique.has(itemId)) throw Error('Повторяется товар ' + itemId);
      unique.add(itemId);
      return row;
    });

      changes=prepared;
      const byId = new Map(items.map(item => [item.itemId, item]));
      for (const change of changes) {
        const item = byId.get(change.itemId);
        if (!item || keyOf({ sku: item.sku || '', manufacturer: item.manufacturer }) !== keyOf(change)
          || item.category !== change.beforeCategory
          || item.productType !== change.beforeProductType)
          throw Error('Склад изменился после проверки. Ничего не записано: обновите сравнение.');
      }

      return {changes};
  }
  if(mode!=='labels')throw Error('Неизвестный режим восстановления.');
  if(!isObject(catalog)||!Array.isArray(catalog.groups))return {data:null,hiddenValuesCount:0};
  const data=structuredClone(catalog);
  let hiddenValuesCount=0;
        const remainingCategories = new Set(remaining.map(item => item.category));
        const remainingTypes = new Set(remaining.map(item => item.productType));
        const previousCategories = new Set(changes.map(change => change.beforeCategory));
        const previousTypes = new Set(changes.map(change => change.beforeProductType));
        const requiredCategories = new Set(changes.map(change => change.category));
        const requiredTypes = new Set(changes.map(change => change.productType));
        let addedValuesCount = 0;
        for (const group of data.groups) {
          if (!Array.isArray(group.values)) continue;
          const field = group.legacyField;
          if (field !== 'category' && field !== 'productType') continue;
          const oldNames = field === 'category' ? previousCategories : previousTypes;
          const stillUsed = field === 'category' ? remainingCategories : remainingTypes;
          const required = field === 'category' ? requiredCategories : requiredTypes;
          for (const label of required) {
            if (!label) continue; // Blank Type is a legitimate unclassified source row.
            const existing = group.values.find((entry) => entry.name === label);
            if (existing) {
              if (existing.archived) { existing.archived = false; addedValuesCount++; }
            } else {
              group.values.push({ id: randomUUID(), name: label, archived: false });
              addedValuesCount++;
            }
          }
          for (const value of group.values) {
            if (value.archived === true || !oldNames.has(value.name) || stillUsed.has(value.name)) continue;
            value.archived = true;
            hiddenValuesCount++;
          }
        }

  return {data:hiddenValuesCount||addedValuesCount?data:null,hiddenValuesCount};
}
