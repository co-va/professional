import {personDisplay} from './presentation.js';
import {buildPersonVisitIndex} from './metadata.js';
const name=person=>[person?.name,person?.surname].filter(Boolean).join(' ').trim()||'Без имени';
export function sortItems(items, mode, visitIndex = null) {
  const metric=mode.replace(/Asc$|Desc$/,'');
  const visits = ['first','last','visitCount','paidTotal','debt'].includes(metric)?(visitIndex||buildPersonVisitIndex({finance:['paidTotal','debt'].includes(metric)})):null;
  return [...items].sort((a, b) => {
    if (mode.startsWith('name')) {
      const compared = name(a).localeCompare(name(b), 'ru');
      return mode === 'nameDesc' ? -compared : compared;
    }
    if (mode.startsWith('uei')) {
      const compared = String(personDisplay(a).uei || '').localeCompare(String(personDisplay(b).uei || ''), 'ru', { numeric: true });
      return mode === 'ueiDesc' ? -compared : compared;
    }
    const key=metric==='first'?'firstAttended':metric==='last'?'lastAttended':metric;
    const value=p=>visits?.get(String(p.key))?.[key];
    const x=value(a),y=value(b),missing=v=>v==null||v==='';
    if(missing(x)||missing(y))return Number(missing(x))-Number(missing(y))||name(a).localeCompare(name(b),'ru');
    const diff=['first','last'].includes(metric)?Date.parse(x)-Date.parse(y):Number(x)-Number(y);
    return diff*(mode.endsWith('Desc')?-1:1)||name(a).localeCompare(name(b),'ru');
  });
}
