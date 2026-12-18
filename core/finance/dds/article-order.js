// Presentation-only article sequence. IDs are canonical and account-scoped.
// Never change ledger routing, article parentage, or amounts to change order.
import {getProfile} from '../../profile/data.js';

function key(){
 const profile=getProfile(),id=profile.platformAccountId||profile.id;
 return id?'professional.finance.article-order.v1:'+id:'';
}
export function readArticleOrder(){
 try{const id=key();if(!id)return [];const value=JSON.parse(localStorage.getItem(id)||'[]');
  return Array.isArray(value)?[...new Set(value.filter(id=>typeof id==='string'&&id))]:[];
 }catch{return [];}
}
// Grouping is a view preference, independent of sorting and the article editor.
export function readDDSGrouping(){
 const fallback={groupArticles:true,groupValues:false};
 try{
  const id=key();if(!id)return fallback;
  const value=JSON.parse(localStorage.getItem(id+':grouping')||'null');
  return value&&typeof value.groupArticles==='boolean'&&typeof value.groupValues==='boolean'?{groupArticles:value.groupArticles,groupValues:value.groupValues}:fallback;
 }catch{return fallback;}
}
export function saveDDSGrouping(state){
 try{
  const id=key();if(!id)return false;
  localStorage.setItem(id+':grouping',JSON.stringify({groupArticles:state.groupArticles===true,groupValues:state.groupValues===true}));return true;
 }catch{return false;}
}
export function sortArticleDirectory(items,order=[]){
 const rank=new Map(order.map((id,index)=>[id,index]));
 return items.map((item,index)=>({item,index})).sort((a,b)=>
  Number(!a.item.systemKey)-Number(!b.item.systemKey)||
  (rank.get(a.item.articleId)??Number.MAX_SAFE_INTEGER)-(rank.get(b.item.articleId)??Number.MAX_SAFE_INTEGER)||
  a.index-b.index).map(row=>row.item);
}
export function mergeArticleSectionOrder(items,order,section,ids){
 if(!['system','custom'].includes(section))throw new Error('Неизвестный раздел статей.');
 const displayed=sortArticleDirectory(items,order);
 const matches=a=>(a.systemKey?'system':'custom')===section;
 const expected=new Set(displayed.filter(matches).map(a=>a.articleId));
 if(ids.length!==expected.size||new Set(ids).size!==expected.size||ids.some(id=>!expected.has(id)))throw new Error('Список статей изменился. Откройте его повторно.');
 let i=0;
 const visible=displayed.map(a=>matches(a)?ids[i++]:a.articleId);
 // Retain unavailable/historical IDs rather than clearing their preference.
 const known=new Set(visible);
 return [...visible,...order.filter(id=>!known.has(id))];
}
export function saveArticleSectionOrder(items,section,ids){
 const id=key();if(!id)throw new Error('Профиль ещё не загружен.');
 const next=mergeArticleSectionOrder(items,readArticleOrder(),section,ids);
 localStorage.setItem(id,JSON.stringify(next));return next;
}
export function orderDDSArticleRows(rows,catalog,order=[]){
 const rank=new Map(sortArticleDirectory(catalog||[],order).map((a,i)=>[a.articleId,i]));
 return rows.map((row,index)=>({row,index})).sort((a,b)=>
  (rank.get(a.row.articleId)??Number.MAX_SAFE_INTEGER)-(rank.get(b.row.articleId)??Number.MAX_SAFE_INTEGER)||a.index-b.index).map(x=>x.row);
}

 // Finance articles have no color column in Core. Keep color alongside the
 // other account-scoped presentation preferences, never in the ledger.
 function readColors(){
   const id=key();
   if(!id)return {};
   const v=JSON.parse(localStorage.getItem(id+':colors')||'{}');
   return v&&typeof v==='object'&&!Array.isArray(v)?v:{};
 }
 const validColor=color=>color==='none'||/^#[0-9A-F]{6}$/i.test(color||'');
 export function readArticleColor(articleId){
   try{const c=readColors()[articleId];return validColor(c)?c:'';}catch{return '';}
 }
 export function saveArticleColor(articleId,color){
   const id=key();
   if(!id)throw Error('Профиль ещё не загружен.');
   if(!articleId||!validColor(color))throw Error('Некорректный цвет группы.');
   const next={...readColors(),[articleId]:color};
   localStorage.setItem(id+':colors',JSON.stringify(next));
 }

 // Value order is also presentation-only and scoped to the owning group.
 function valueOrderKey(groupId){
   const id=key();
   return id&&groupId?id+':values:'+encodeURIComponent(groupId):'';
 }
 export function readArticleValueOrder(groupId){
   try{const id=valueOrderKey(groupId);if(!id)return [];
     const data=JSON.parse(localStorage.getItem(id)||'[]');
     return Array.isArray(data)?data.filter(v=>typeof v==='string'&&v):[];
   }catch{return [];}
 }
 export function orderArticleValues(groupId,values){
   const rank=new Map(readArticleValueOrder(groupId).map((id,index)=>[id,index]));
   return [...values].sort((a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity)||0);
 }
 export function saveArticleValueOrder(groupId,values,ids){
   const expected=new Set(values.map(value=>value.id));
   if(ids.length!==expected.size||new Set(ids).size!==expected.size||ids.some(id=>!expected.has(id)))throw Error('Состав значений изменился. Откройте группы повторно.');
   const id=valueOrderKey(groupId);
   if(!id)throw Error('Профиль ещё не загружен.');
   localStorage.setItem(id,JSON.stringify(ids));
 }
