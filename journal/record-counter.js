import { hasZonedIntervalEnded } from '../core/time/index.js';

// The total in the header and the workplace counts use the same served rule.
// A payment or an event never counts as a completed visit.
export function summarizeJournalRecords(records = [], workplaces = [], now = new Date()) {
  const zones=new Map(workplaces.map(entry=>[String(entry?.key || ''),entry?.timeZone || '']));
  let served=0;
  for(const record of records) {
    if(record.status==='cancelled'||record.attendance==='no-show') continue;
    if(record.completed===true||(record.attendance==='arrived'&&hasZonedIntervalEnded(record,zones.get(String(record.workplaceId || '')) || '',now))) served++;
  }
  return {total:records.length,served};
}

export function journalRecordCountLabel({total,served}) {
  return `Записи: всего ${total}, обслужено ${served}`;
}
