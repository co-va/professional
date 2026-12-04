import { changeWorkplaceAssignment } from './workplace-assignment.js';

// Draft validation for the one Service catalogue editor. Derived statistics and
// Stock identity are not editable fields. All persistence stays with data owners.
export function serviceEditFields(kind){
  return kind==='procedures'?['name','price','duration','workplaces']:['name','price'];
}
export function serviceWorkplaceIds(item){
  return [...new Set((Array.isArray(item?.workplaces)?item.workplaces:[]).map(w=>String(w.workplaceId||w.key||w.id||'')).filter(Boolean))];
}
export function serviceDraftValue(item,id){
  if(id==='workplaces')return serviceWorkplaceIds(item);
  if(id==='price')return item.cost||{mode:'amount',amount:'',free:false};
  return String(item[id]??'');
}
export function serviceSameValue(id,a,b){
  if(id==='workplaces')return Array.isArray(a)&&Array.isArray(b)&&JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
  if(id==='price'){
    const normalize=cost=>{
      if(!cost)return null;
      const mode=cost.mode||'amount';
      if(cost.free===true)return {free:true};
      const value=v=>v==null||String(v).trim()===''?'':String(Number.isFinite(Number(String(v).replace(',','.')))?Number(String(v).replace(',','.')):v);
      return mode==='from-to'?{mode,from:value(cost.from),to:value(cost.to)}:mode==='from'?{mode,amount:value(cost.from!==''&&cost.from!=null?cost.from:cost.amount)}:{mode,amount:value(cost.amount!==''&&cost.amount!=null?cost.amount:cost.from)};
    };
    return JSON.stringify(normalize(a))===JSON.stringify(normalize(b));
  }
  if(a==null||b==null)return a===b;
  return String(a).trim()===String(b).trim();
}
export function applyServiceDraft(item,draft,kind,validateCostDefinition,workplaces=[]){
  let next={...item};
  for(const [id,value] of Object.entries(draft)){
    if(!serviceEditFields(kind).includes(id))throw Error('Поле доступно только для просмотра.');
    if(id==='name'){
      if(item.inventoryItemId)throw Error('Наименование складского товара изменяется на Складе.');
      const name=String(value).trim();if(!name)throw Error('Укажите наименование: '+item.name);
      next.name=name;
    }else if(id==='duration'){
      const raw=String(value).trim(),duration=Number(raw);
      if(!raw||!Number.isSafeInteger(duration)||duration<0)throw Error('Укажите время работы в минутах: '+item.name);
      next.duration=duration;
    }else if(id==='workplaces'){
      const existing=serviceWorkplaceIds(item);
      if(!Array.isArray(value)||value.some(id=>typeof id!=='string'||!id)||new Set(value).size!==value.length||existing.some(id=>!value.includes(id)))throw Error('Рабочие пространства можно только добавлять в общем редакторе.');
      const catalog=new Map(workplaces.map(space=>[String(space.key||space.id||''),space]));
      for(const id of value){
        if(existing.includes(id))continue;
        const space=catalog.get(id);
        if(!space)throw Error('Рабочее пространство больше не доступно.');
        next=changeWorkplaceAssignment(next,id,{workplaceId:id,name:String(space.name||'').trim()});
      }
    }else{
      const cost={...value};
      if(item.inventoryItemId){
        const raw=String(cost.amount??'').trim().replace(',','.');
        if(cost.mode!=='amount'||cost.free||!/^\d+(?:\.\d{1,2})?$/.test(raw)||!Number.isFinite(Number(raw)))throw Error('Укажите цену продажи: '+item.name);
        next.cost={mode:'amount',amount:Number(raw),free:false};
      }else{
        const error=validateCostDefinition(cost);
        if(error)throw Error(item.name+': '+error);
        next.cost=cost;
      }
    }
  }
  return {...next,updatedAt:new Date().toISOString()};
}
