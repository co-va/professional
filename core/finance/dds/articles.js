import { financeDesktop } from '../desktop.js';
import { canUseCapability } from '../../access.js';
import { desktopAvailableArticles, desktopArticleGroups, desktopArticleValues } from './classification.js';
import { openGroupTableEditor } from '../../../ui/groups/group-table-editor.js';
import { getFinanceArticles, getFinanceArticleCatalog } from '../data.js';
import { availableArticleDirectory, mechanismValueParents } from './article-view.js';
import {readArticleOrder,sortArticleDirectory,saveArticleSectionOrder,readArticleColor,saveArticleColor,orderArticleValues,saveArticleValueOrder} from './article-order.js';
import { archiveFinanceArticle, createFinanceArticle, updateFinanceArticle } from '../service.js';

function treeRows(items = []) {
  const children = new Map();
  items.forEach((item) => {
    const key = String(item.parentArticleId || '');
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(item);
  });
  const result = [];
  const visit = (parentId = '', depth = 0, visited = new Set()) => {
    (children.get(parentId) || []).forEach((item) => {
      if (visited.has(item.articleId)) return;
      const nextVisited = new Set(visited);
      nextVisited.add(item.articleId);
      result.push({ ...item, depth });
      visit(item.articleId, depth + 1, nextVisited);
    });
  };
  visit('');
  items.filter((item) => !result.some((row) => row.articleId === item.articleId))
    .forEach((item) => result.push({ ...item, depth: 0 }));
  return result;
}

const cashGroupDirections = [{value:'IN',label:'Приход'},{value:'OUT',label:'Расход'}];
function newCashGroup(items,name,direction) {
  const parentKey=direction==='IN'?'INCOME_ROOT':direction==='OUT'?'EXPENSE_ROOT':'';
  return {name,parentArticleId:parentKey?items.find(a=>a.systemKey===parentKey&&a.direction===direction)?.articleId||'':'',
    direction,economicType:({IN:'OPERATING_REVENUE',OUT:'OPERATING_EXPENSE',TRANSFER:'TRANSFER'})[direction]};
}

const normalized=value=>String(value??'').toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
// Use the same compact table and system disclosure geometry as Service Groups.
function legacyArticleGroups(items){
  const roots=new Set(items.filter(a=>['INCOME_ROOT','EXPENSE_ROOT'].includes(a.systemKey)).map(a=>a.articleId));
  const articles=items.filter(a=>!roots.has(a.articleId)).map(a=>({...a,parentArticleId:roots.has(a.parentArticleId)?'':a.parentArticleId}));
  return treeRows(desktopArticleGroups(articles));
}
const articleRemovalMessage=item=>'Группа «'+item.name+'» и все её значения будут удалены из доступного справочника. Проведённые операции останутся в истории.';
// Finance supplies articles and permissions, not a second editor.
function openArticleDirectory(root,getArticles,getDirectory,onSaved,headerless){
  const readGroups=()=>{
    const raw=getArticles(),catalog=getDirectory();
    const rows=sortArticleDirectory(catalog||legacyArticleGroups(raw),readArticleOrder());
    return rows.map(a=>({
      ...a,id:a.articleId,color:readArticleColor(a.articleId)||undefined,
      values:orderArticleValues(a.articleId,(catalog?a.values:desktopArticleValues(raw,a.articleId)).map(v=>({
        ...v,id:v.valueId||v.articleId,editable:catalog?Boolean(v.custom)&&raw.some(r=>r.articleId===v.valueId&&!r.systemKey):!v.systemKey,
      }))),
    }));
  };
  const parents=group=>{
    if(!group)return [];
    const raw=getArticles();
    if(group.capability)return mechanismValueParents(group,raw);
    return raw.filter(a=>a.articleId===group.id&&['IN','OUT'].includes(a.direction)&&a.economicType!=='GROUP');
  };
  const duplicate=(rows,name,except)=>rows.some(row=>row.id!==except&&normalized(row.name)===normalized(name));
  const checked=async (promise,check)=>{
    if(!await promise)throw Error('Сервер не подтвердил изменение.');
    const next=readGroups();
    if(!check(next))throw Error('Изменение не подтвердилось в справочнике. Откройте группы повторно.');
    return next;
  };
  const rename=async (item,name,peers,check)=>{
    if(duplicate(peers,name,item.id))throw Error('Это название уже используется.');
    if(!getArticles().some(a=>a.articleId===item.id&&!a.systemKey))throw Error('Системное название изменить нельзя.');
    return checked(updateFinanceArticle(item.id,{name}),check);
  };
  const remove=(id,check)=>{
    if(!getArticles().some(a=>a.articleId===id&&!a.systemKey))throw Error('Системную запись удалить нельзя.');
    return checked(archiveFinanceArticle(id),check);
  };
  const values=(rows,group)=>rows.find(g=>g.id===group.id)?.values||[];
  const saveColor=(id,color)=>{if(id&&color)saveArticleColor(id,color);return readGroups();};
  const defaultColor=group=>group.color||'#DCE5EC';
  return openGroupTableEditor({
    root,onSaved,getGroups:readGroups,headerless,
    toolsClass:headerless?'ui-table-totals inventory-group-table-tools':'ui-table-totals',totalsAlign:headerless?'start':'',
    canEditGroup:group=>!group.systemKey,
    canEditValue:value=>Boolean(value?.editable),
    canAddValue:group=>parents(group).length>0,
    defaultColor,
    draftOptions:group=>group?parents(group).map(a=>({value:a.articleId,label:a.direction==='IN'?'Приход':'Расход'})):cashGroupDirections,
    createGroup:async(name,color,direction,before)=>{
      if(duplicate(before,name))throw Error('Группа с таким названием уже есть.');
      const ids=new Set(before.map(g=>g.id));
      const next=await checked(createFinanceArticle(newCashGroup(getArticles(),name,direction)),rows=>rows.some(g=>!g.systemKey&&!ids.has(g.id)&&g.name===name));
      const created=next.find(g=>!g.systemKey&&!ids.has(g.id)&&g.name===name);
      return saveColor(created.id,color);
    },
    updateGroup:async(group,name,color)=>{
      await rename(group,name,readGroups(),rows=>rows.some(g=>g.id===group.id&&g.name===name));
      return saveColor(group.id,color);
    },
    updateColor:async(group,color)=>saveColor(group.id,color),
    createValue:(group,name,route)=>{
      const owner=parents(group).find(a=>a.articleId===route);
      if(!owner)throw Error('Добавление значения недоступно.');
      const before=values(readGroups(),group);
      if(duplicate(before,name))throw Error('Значение с таким названием уже есть.');
      return checked(createFinanceArticle({name,parentArticleId:owner.articleId,direction:owner.direction,economicType:owner.economicType}),
        rows=>values(rows,group).some(v=>v.editable&&v.name===name&&!before.some(b=>b.id===v.id)));
    },
    updateValue:(group,value,name)=>rename(value,name,values(readGroups(),group),rows=>values(rows,group).some(v=>v.id===value.id&&v.name===name)),
    deleteGroup:group=>remove(group.id,rows=>!rows.some(g=>g.id===group.id)),
    deleteValue:(group,value)=>remove(value.id,rows=>!values(rows,group).some(v=>v.id===value.id)),
    removeMessage:(group,value)=>value?'Значение «'+value.name+'» будет удалено из списка. Проведённые операции останутся в истории.':articleRemovalMessage(group),
    sections:[['system','Системные'],['custom','Пользовательские']],newGroupSection:'custom',
    groupReorderScope:group=>group.systemKey?'system':'custom',
    reorderGroups:async(ids,current,section)=>{
      saveArticleSectionOrder(getDirectory()||current,section,ids);
      return readGroups();
    },
    reorderValues:async(groupId,ids)=>{
      const group=readGroups().find(g=>g.id===groupId);
      if(!group)throw Error('Группа больше не существует.');
      saveArticleValueOrder(groupId,group.values,ids);
      return readGroups();
    },
  });
}

export function openFinanceArticlesQ(root,{onSaved=()=>{}}={}){
  const getArticles=()=>desktopAvailableArticles(getFinanceArticles(),canUseCapability);
  const getDirectory=()=>availableArticleDirectory(getFinanceArticleCatalog(),getArticles(),canUseCapability);
  return openArticleDirectory(root,getArticles,getDirectory,onSaved,!financeDesktop(root));
}
