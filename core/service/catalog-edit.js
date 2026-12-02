import { procedureVisibleInBooking } from './procedures/selection.js';

// Draft validation for the one Service catalogue editor. Derived statistics and
// Stock identity are not editable fields. All persistence stays with data owners.
export function serviceEditFields(kind){
  return kind==='procedures'?['name','price','duration','booking']:['name','price'];
}
export function serviceDraftValue(item,id){
  if(id==='booking')return {
    base:item.visibleInPublicBooking!==false,
    spaces:(Array.isArray(item.workplaces)?item.workplaces:[]).map(space=>{
      const id=String(space.workplaceId??space.key??space.id??'');
      return [id,procedureVisibleInBooking(item,id)];
    }).sort((a,b)=>a[0].localeCompare(b[0]))
  };
  if(id==='price')return item.cost||{mode:'amount',amount:'',free:false};
  return String(item[id]??'');
}
export function serviceBookingState(value){
  if(typeof value==='boolean')return value;
  if(!value)return null;
  const states=[value.base,...value.spaces.map(([,enabled])=>enabled)];
  return states.every(Boolean)?true:states.every(enabled=>!enabled)?false:null;
}
export function serviceSameValue(id,a,b){
  if(id==='booking'){
    if(typeof a==='boolean'||typeof b==='boolean'){
      return serviceBookingState(a)===serviceBookingState(b);
    }
    return JSON.stringify(a)===JSON.stringify(b);
  }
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
export function applyServiceDraft(item,draft,kind,validateCostDefinition){
  const next={...item};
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
    }else if(id==='booking'){
      if(typeof value!=='boolean')throw Error('Укажите участие в онлайн-записи.');
      next.visibleInPublicBooking=value;
      if(Array.isArray(item.workplaces))next.workplaces=item.workplaces.map(space=>({...space,visibleInPublicBooking:value}));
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
