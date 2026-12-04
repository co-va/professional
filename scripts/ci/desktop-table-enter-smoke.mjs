import assert from 'node:assert/strict';
import { bindDesktopTableEnter } from '../../ui/lists/inline-editor.js';
const doc={defaultView:{getComputedStyle:node=>({visibility:node.visible?'visible':'hidden'})}};
const rows=[];
for(let i=0;i<5;i++){
  const row={fields:[],querySelectorAll:()=>row.fields};
  for(const field of ['code','price']){
    row.fields.push({field,visible:i!==1,disabled:i===2,readOnly:i===3&&field==='code',ownerDocument:doc,
      matches:()=>true,closest:selector=>selector==='tr'?row:null,getClientRects:()=>[{}],
      focus(){active=this;},select(){selected=this;}});
  }
  rows.push(row);
}
let active=rows[0].fields[0],selected=null,listener=null,enabled=true;
const host={contains:()=>true,querySelectorAll:()=>rows,addEventListener:(type,fn)=>{listener=fn;},removeEventListener:(type,fn)=>{if(listener===fn)listener=null;}};
const options={fieldKey:node=>node.field,enabled:()=>enabled};
bindDesktopTableEnter(host,options);
const press=(target,extra={})=>{const event={key:'Enter',target,preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.stopped=true;},...extra};listener(event);return event;};
assert.equal(press(active).defaultPrevented,true);
assert.equal(active,rows[4].fields[0]);assert.equal(selected,active);
assert.equal(press(active).defaultPrevented,true);assert.equal(active,rows[4].fields[0]);
assert.equal(press(rows[0].fields[1]).defaultPrevented,true);assert.equal(active,rows[3].fields[1]);
assert.equal(press(rows[0].fields[0],{isComposing:true}).defaultPrevented,undefined);
assert.equal(press(rows[0].fields[0],{ctrlKey:true}).defaultPrevented,undefined);
enabled=false;assert.equal(press(rows[0].fields[0]).defaultPrevented,undefined);
const dispose=bindDesktopTableEnter(host,options);dispose();assert.equal(listener,null);
console.log('PASS: Enter follows the same field, skips hidden/disabled/readonly, avoids form submission and IME interference');
