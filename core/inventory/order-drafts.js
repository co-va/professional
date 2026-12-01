// Desktop order workbench drafts. Account and stable source IDs isolate catalogs.
const volatile=new Map();
export const orderDraftStorageKey=(accountId,companyId='')=>accountId?'professional.inventory.order-draft.v1:'+encodeURIComponent(String(accountId))+':'+(companyId?'company:'+encodeURIComponent(String(companyId)):'stock'):'';
export function readOrderDraft(key){
  if(!key)return new Map();
  try{
    const raw=volatile.has(key)?volatile.get(key):JSON.parse(localStorage.getItem(key)||'[]');
    return new Map(Array.isArray(raw)?raw.filter(entry=>Array.isArray(entry)&&typeof entry[0]==='string'&&entry[1]&&typeof entry[1].quantity==='string'&&typeof entry[1].price==='string'&&typeof entry[1].checked==='boolean'):[]);
  }catch{return new Map();}
}
export function writeOrderDraft(key,draft){
  if(!key)return false;
  const entries=[...draft];
  try{
    if(entries.length)localStorage.setItem(key,JSON.stringify(entries));
    else localStorage.removeItem(key);
    volatile.delete(key);
    return true;
  }catch{volatile.set(key,entries);return false;}
}
export function remainingOrderDraft(draft,submitted){
  const remaining=new Map(draft);
  for(const id of submitted)remaining.delete(id);
  return remaining;
}
