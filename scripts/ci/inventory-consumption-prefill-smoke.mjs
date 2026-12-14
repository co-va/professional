import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { movementDocumentUnit, stockQuantityForUnit } from '../../core/inventory/stock-movement-quantity.js';
const src=readFileSync('core/inventory/inventory.js','utf8');
for(const key of ['item.consumeQuantity','item.consumeUnit','data-quantity-unit','quantityUnit: inputUnit','wholeContainer'])
  assert.ok(src.includes(key), key);
const a=src.indexOf('const movementUnitLabel='),b=src.indexOf('function movementItemName(',a);
const d=src.indexOf('  const newDraft=(item,selected=false)=>'),e=src.indexOf('  const selectMobile=',d);
assert.ok(a>=0&&b>a&&d>=0&&e>d);
const draft=new Function('actualKind','correcting','movementDocumentUnit',src.slice(a,b)+src.slice(d,e)+';return newDraft;');
const product={unit:'г',receiptUnit:'шт.',consumeUnit:'г',consumeQuantity:7,packageQuantity:85};
const consume=draft('CONSUMPTION',false,movementDocumentUnit);
assert.deepEqual(consume(product,true),{quantity:'7',unit:'г',containers:'',direction:''});
assert.equal(consume(product,false).quantity,'','Unselected items have no invented quantity');
assert.equal(consume({...product,consumeQuantity:null},true).quantity,'');
assert.equal(consume({...product,consumeUnit:'unknown'},true).quantity,'','Never prefill a quantity from a different unit');
const byPiece=consume({...product,consumeUnit:'шт.',consumeQuantity:2},true);
assert.equal(byPiece.unit,'шт.');
assert.equal(stockQuantityForUnit(product,Number(byPiece.quantity),byPiece.unit),170);
assert.deepEqual(draft('RECEIPT',false,movementDocumentUnit)(product,true),{quantity:'',unit:'шт.',containers:'',direction:''});
assert.equal(draft('WRITE_OFF',false,movementDocumentUnit)(product,true).quantity,'');
assert.equal(consume({...product,consumeQuantity:1.25},true).quantity,'1.25');
assert.match(src,/if\(target\.matches\('\[data-movement-quantity\]'\)\)draft\.quantity=target\.value/);
assert.doesNotMatch(src,/draft\.unit=target\.value/,'Movement unit is not editable independently of its card');
console.log('PASS: actual shared document defaults, editable draft, selected rows, unit-safe prefill');

