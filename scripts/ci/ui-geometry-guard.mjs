// Guard against NEW bypasses of the shared UI geometry. Existing debt is
// grandfathered against a fixed reference, never automatically rebaselined.
// A screen may own data columns, not row/header/button/spacing geometry.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root=fileURLToPath(new URL('../../',import.meta.url));
const baseline='898effe11e3cb6307519ec26d75628f5555100b4';
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:32*1024*1024});
const clean=s=>s.replace(/\s+/g,' ').trim();
const trackedGeometry=/(?:data-v2-[qz]-(?:header|body)|data-q-table-(?:layout|title-row|query|totals|scroll-host|actions)|\.v2-[qz]-title|\.ui-header-(?:actions|query)|\.ui-table-totals|\.ui-data-table(?:--compact)?[^{}]*(?:\btr\b|\btd\b|\bth\b)|\.inventory-editor-summary)/;
const geometryProperty=/^(?:(?:min-|max-)?height|(?:row-|column-)?gap|padding(?:-[\w-]+)?|margin(?:-[\w-]+)?|top|bottom|grid-template-rows|overflow(?:-[xy])?|position)$/;
const buttonSelector=/(?:\.ui-button\b|\.ui-compact-button\b)/;
const buttonProperty=/^(?:(?:min-|max-)?(?:width|height)|border-radius|(?:row-|column-)?gap|padding(?:-[\w-]+)?)$/;
const sharedGeometryOwners=new Set(['ui/v2/v2.css','ui/page/page.css','ui/buttons/buttons.css','ui/v2/z-layout.js','ui/page/page.js']);
// Domain-specific selectors in the central CSS file are still domain rules.
// Only the unscoped shared owner (including its viewport/media context) may
// change canonical geometry. Column widths remain outside the table rule.
function isSharedSelector(selector){
  const prefix=selector.replace(/^\s*\.v2-app--workspace\s*/,'');
  return /^(?:\[data-q-table-layout\]|\[data-q-compact-header\]|\[data-q-title-below\]|\[data-v2-[qz]-(?:header|body)\]|\.ui-data-table(?:--compact)?|\.ui-header-(?:actions|query)|\.ui-table-totals|\.ui-button(?:--[\w-]+)?|\.ui-compact-button(?:--[\w-]+)?|\.inventory-editor-summary)(?:[\s.:>#\[]|$)/.test(prefix);
}
function cssViolations(path,source){
  const result=[];
  for(const match of source.replace(/\/\*[\s\S]*?\*\//g,'').matchAll(/([^{}]+)\{([^{}]*)\}/g)){
    const selector=clean(match[1]);
    if(!trackedGeometry.test(selector)&&!buttonSelector.test(selector))continue;
    if(sharedGeometryOwners.has(path)&&isSharedSelector(selector))continue;
    for(const declaration of match[2].split(';')){
      const colon=declaration.indexOf(':');if(colon<0)continue;
      const property=declaration.slice(0,colon).trim(),value=clean(declaration.slice(colon+1));
      if(trackedGeometry.test(selector)&&geometryProperty.test(property)||buttonSelector.test(selector)&&buttonProperty.test(property))
        result.push(selector+' { '+property+': '+value+' }');
    }
  }
  return result;
}
function jsViolations(path,source){
  if(!path.startsWith('core/'))return [];
  // Native table construction belongs to DataTable. Domain code must call it.
  // Report explicit local writes to the shared header, counter or Q geometry.
  return source.split('\n').flatMap(line=>{
    const value=clean(line);
    if(!value||value.startsWith('//')||value.startsWith('*'))return [];
    if(/<table(?:\s|>)/i.test(value))return ['raw table: '+value];
    if(/(?:data-v2-[qz]-(?:header|body)|data-q-table-|ui-table-totals|ui-header-query)/.test(value)
      && /(?:\.style\.(?:height|minHeight|maxHeight|padding|margin|gap|top|overflow|position)\s*=|style\s*=\s*["'][^"']*(?:height|padding|margin|gap|top|overflow|position)\s*:)/.test(value))
      return ['local layout: '+value];
    return [];
  });
}
function violations(path,source){
  return path.endsWith('.css')?cssViolations(path,source):jsViolations(path,source);
}
function addedViolations(before,after){
  const remaining=new Map();
  for(const value of before)remaining.set(value,(remaining.get(value)||0)+1);
  return after.filter(value=>{const n=remaining.get(value)||0;if(!n)return true;remaining.set(value,n-1);return false;});
}
// Positive and negative fixtures protect the guard itself.
assert.equal(cssViolations('core/sample.css','.screen .ui-data-table tbody td { height: 52px; }').length,1);
assert.equal(cssViolations('ui/v2/v2.css','.v2-app--workspace .screen .ui-header-query { gap: 30px; }').length,1);
assert.equal(cssViolations('ui/v2/v2.css','.v2-app--workspace [data-q-table-layout] [data-q-table-query] { height: var(--ui-button-height); }').length,0);
assert.equal(cssViolations('core/sample.css','.screen .ui-data-table td[data-table-column="price"] { width: 90px; }').length,0);
assert.equal(jsViolations('core/sample.js','const x = "<table><tr></tr></table>";').length,1);
assert.equal(jsViolations('core/sample.js','const x = inventoryTable(rows,columns,"Каталог");').length,0);
assert.deepEqual(addedViolations(['a'],['a','a']),['a']);

try{git('cat-file','-e',baseline+'^{commit}');}
catch{git('fetch','--quiet','--depth=1','origin',baseline);}
// Compare exact tracked files, not a moving branch or the previous commit.
const files=git('diff','--name-only','--no-renames','--diff-filter=ACM',baseline,'HEAD','--','core','ui','css').split('\n').filter(p=>/\.(?:css|js)$/.test(p));
const errors=[];
for(const path of files){
  let before='';
  try{before=git('show',baseline+':'+path);}catch{/* newly introduced file */}
  const after=readFileSync(new URL('../../'+path,import.meta.url),'utf8');
  for(const value of addedViolations(violations(path,before),violations(path,after)))errors.push(path+': '+value);
}
if(errors.length){
  throw Error('New local UI geometry is prohibited; use the shared layout/table/buttons.\n'+errors.join('\n'));
}
console.log('PASS: no new detected domain-specific table/header/button geometry overrides or raw tables (fixed baseline '+baseline.slice(0,8)+')');
