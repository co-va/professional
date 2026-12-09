import { formatPhone } from '../phone/index.js';
import { getUEI } from '../uei.js';
import { readPersonIdentity } from './data.js';

export function personDisplay(person = {}) {
  const key = String(person?.key || '').trim();
  const linkedCode = key ? getUEI('person',key) : '';
  const uei = String(linkedCode || person?.uei || '').trim();
  const firstName = String(person?.name || '').trim();
  const surname = String(person?.surname || '').trim();
  const name = [firstName,surname].filter(Boolean).join(' ') || 'Без имени';
  return {
    uei, firstName, surname, name, title: [uei,name].filter(Boolean).join(' '),
    phone: formatPhone(person?.phones?.[0] || person?.phone || ''),
  };
}

export function recordPersonDisplay(record = {}) {
  const stored = record?.person || {};
  const key = String(record?.personKey || stored.key || '').trim();
  const current = readPersonIdentity(key);
  return personDisplay({
    ...stored, key,
    name: current?.name || stored.name,
    surname: current ? current.surname : stored.surname,
    phone: stored.phone || current?.phone || '',
  });
}
