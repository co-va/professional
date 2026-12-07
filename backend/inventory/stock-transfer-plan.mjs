import { canonicalInventoryUnit, stockQuantityForUnit } from './stock-movement-quantity.mjs';
const EPSILON=0.000001;
const PRIMARY_STORAGE='primary';
const text=v=>String(v??'').trim();
const objectValue=v=>v&&typeof v==='object'&&!Array.isArray(v)?v:{};
const decimalNumber=v=>Number.isFinite(Number(v))?Number(v):0;

export function planStockTransfer({source,items,balances,clock}){
  const from=text(source.fromLocationId)||PRIMARY_STORAGE,to=text(source.toLocationId)||PRIMARY_STORAGE;
  const requested=Array.isArray(source.lines)?source.lines.map(objectValue):[];
  if(!requested.length)throw Error('Укажите положительное количество для перемещения.');
  if(requested.length>500)throw Error('За один раз можно выбрать не более 500 позиций.');
  if(from===to)throw Error('Выберите другое место хранения.');
  const ids=requested.map(row=>text(row.itemId));
  if(ids.some(id=>!id)||new Set(ids).size!==ids.length)throw Error('Товар нельзя повторять в одной операции.');
  const byId=new Map(items.map(item=>[item.itemId,item])),amounts=new Map();
  if(ids.some(id=>!byId.has(id)))throw Error('Одна из позиций переноса не найдена.');
  for(const entry of balances){
    const row=amounts.get(entry.itemId)??{stock:0,containers:0};
    row.stock+=(entry.direction==='OUT'?-1:1)*decimalNumber(entry.quantity);
    row.containers+=decimalNumber(entry.containerDelta);
    amounts.set(entry.itemId,row);
  }
  const quantities=new Map(),physicalQuantities=new Map();
      for (const row of requested) {
        const itemId = text(row.itemId);
        const item = byId.get(itemId);
        const full = row.fullBalance === true;
        if (full && row.measurement != null) throw new Error('Укажите один способ перемещения.');
        // A measured request deliberately has no ordinary quantity, so an older API rejects it rather than silently losing its physical count.
        const quantity = full ? 0 : Number(String((row.measurement == null ? row.quantity : row.expectedStockQuantity) ?? '').replace(',', '.'));
        if (!full && (!Number.isFinite(quantity) || quantity <= 0))
          throw new Error('Количество переноса должно быть положительным.');
        let stock: number;
        if (full) {
          stock = (amounts.get(itemId)?.stock??0);
          if (!(stock > EPSILON)) throw new Error('Нет учтённого остатка для перемещения: ' + item.name + '. Сначала проведите инвентаризацию, затем повторите перемещение.');
          // A full move includes the actual number of containers recorded at
          // this source. Do not infer tubes from grams or nominal size.
          const count=amounts.get(itemId)?.containers??0;
          if (count < 0) throw new Error('Исправьте учёт упаковок перед переносом: ' + item.name);
          if (count > 0) physicalQuantities.set(itemId, count);
        } else if (row.measurement != null) {
          // A weighed subset uses its actual container count and gross weight.
          // Count without weight means sealed units of the configured nominal.
          const measurement = objectValue(row.measurement);
          const count = Number(measurement.count);
          const tare = item.tareWeight == null ? NaN : Number(item.tareWeight);
          const grossNominal = item.grossWeight == null ? NaN : Number(item.grossWeight);
          const stored = canonicalInventoryUnit(item.unit);
          const expense = canonicalInventoryUnit(item.consumeUnit) || (stored === 'г' ? stored : null);
          if (expense !== 'г' || !Number.isSafeInteger(count) || count <= 0 ||
              canonicalInventoryUnit(row.unit) !== stored)
            throw new Error('Укажите количество тюбиков и единицу учёта.');
          const nominal = Number(item.nominalQuantity);
          const net = Number.isFinite(tare) && tare >= 0 && grossNominal > tare
            ? grossNominal - tare : canonicalInventoryUnit(item.nominalUnit) === 'г' && nominal > 0
              ? nominal : Number(item.packageQuantity);
          const rules = Array.isArray(item.conversionRules) ? item.conversionRules : [];
          const gramRule = rules.find((r) => canonicalInventoryUnit(r.unit) === 'г');
          const pieceRule = rules.find((r) => canonicalInventoryUnit(r.unit) === 'шт.');
          const gramFactor = stored === 'г' ? 1 : gramRule ? Number(gramRule.stockPerUnit)
            : stored === 'шт.' && net > 0 ? 1 / net : null;
          if (!(gramFactor != null && Number.isFinite(gramFactor) && gramFactor > 0))
            throw new Error('Не указан перевод граммов в складскую единицу.');
          if (measurement.grossWeight != null) {
            const gross = Number(measurement.grossWeight);
            if (!Number.isFinite(gross) || gross <= 0 || !Number.isFinite(tare) || tare < 0)
              throw new Error('Укажите общий вес и массу тары.');
            const content = Math.round((gross - count * tare) * 1000) / 1000;
            if (!(content > 0) || (net > 0 && content > count * net + 0.001))
              throw new Error('Проверьте общий вес и количество тюбиков.');
            stock = content * gramFactor;
          } else {
            const pieceFactor = stored === 'шт.' ? 1 : pieceRule ? Number(pieceRule.stockPerUnit)
              : net > 0 ? net * gramFactor : null;
            if (!(pieceFactor != null && Number.isFinite(pieceFactor) && pieceFactor > 0))
              throw new Error('Укажите содержимое одной штуки.');
            stock = count * pieceFactor;
          }
          if (Math.abs(Math.round(stock * 1000) / 1000 - quantity) > EPSILON)
            throw new Error('Пересчёт количества изменился. Откройте позицию повторно.');
          physicalQuantities.set(itemId, count);
        } else {
          try {
            stock = stockQuantityForUnit({ unit: item.unit, receiptUnit: item.receiptUnit, packageQuantity: item.packageQuantity,
              netPackageWeight: item.grossWeight != null
                ? decimalNumber(item.grossWeight) - decimalNumber(item.tareWeight) : null,
              nominalQuantity: item.nominalQuantity, nominalUnit: item.nominalUnit,
              conversionRules: item.conversionRules }, quantity, row.unit || item.unit);
          } catch (error) { throw new Error(error instanceof Error ? error.message : 'Единица переноса'); }
        }
        // Reject values that round to zero at the ledger's actual precision.
        stock = Math.round(stock * 1000) / 1000;
        if (!Number.isFinite(stock) || stock <= 0)
          throw new Error('Количество переноса должно быть положительным.');
        quantities.set(itemId, (quantities.get(itemId) || 0) + stock);
        // A weighed tube transferred by 'шт.' has two independent dimensions:
        // its usable grams/ml and the exact number of physical containers.
        if (!full && row.measurement == null && ['г','мл'].includes(canonicalInventoryUnit(item.unit) || '') &&
            canonicalInventoryUnit(row.unit || item.unit) === 'шт.') {
          if (!Number.isSafeInteger(quantity))
            throw new Error('Тюбики переносятся целыми штуками.');
          physicalQuantities.set(itemId, (physicalQuantities.get(itemId) || 0) + quantity);
        }
      }
      for (const [itemId, quantity] of quantities) {
        const item = byId.get(itemId);
        const available = (amounts.get(itemId)?.stock??0);
        if (quantity > available + EPSILON) throw new Error('Недостаточно учтённого остатка: ' + item.name + '. Сначала проведите инвентаризацию, затем повторите перемещение.');
      }
      for (const [itemId, containers] of physicalQuantities) {
        const item = byId.get(itemId);
        const available=amounts.get(itemId)?.containers??0;
        if (containers > available)
          throw new Error('Недостаточно учтённых единиц тары. Сначала проведите инвентаризацию, затем повторите перемещение.');
      }

  const date=new Date(String(source.occurredAt||clock));
  if(!Number.isFinite(date.getTime()))throw Error('Дата переноса: неверная дата.');
  return {from,to,occurredAt:date.toISOString(),note:text(source.note),
    lines:[...quantities].map(([itemId,quantity])=>({itemId,quantity,containers:physicalQuantities.get(itemId)??null}))};
}
