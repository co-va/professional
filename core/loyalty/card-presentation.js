import { normalizeEntityCardAppearance, remapEntityCardAppearanceFields, entityCardDefaultRows, hasConfiguredEntityCardAppearance } from '../../ui/ui.js';
import { getCardAppearanceTemplate, hasPublishedCardLayout } from '../card-appearance-templates.js';

const TYPES = {
  'personal-account': { scope: 'loyalty-personal-account', label: 'Личный счёт' },
  certificate: { scope: 'loyalty-certificate', label: 'Сертификат' },
  subscription: { scope: 'loyalty-subscription', label: 'Абонемент' },
  referral: { scope: 'loyalty-referral', label: 'Реферальная программа' },
  bonus: { scope: 'loyalty-bonus', label: 'Бонусная программа' },
};

function typeConfig(type = '') {
  return TYPES[String(type || '').trim()] || TYPES['personal-account'];
}


export function loyaltyCardTypes() {
  return Object.entries(TYPES).map(([value, config]) => ({ value, ...config }));
}

export function loyaltyCardScope(type = '') {
  return typeConfig(type).scope;
}

export function loyaltyCardLabel(type = '') {
  return typeConfig(type).label;
}

export function loyaltyProgramCardScope(type = '', programId = '') {
  const scope = loyaltyCardScope(type);
  return programId && type !== 'personal-account' ? scope + ':' + encodeURIComponent(String(programId)) : scope;
}

function appearanceTemplate(type, programId) {
  const common = getCardAppearanceTemplate(loyaltyCardScope(type));
  if (!programId || type === 'personal-account') return common;
  const program = getCardAppearanceTemplate(loyaltyProgramCardScope(type, programId));
  return hasPublishedCardLayout(program?.appearance) ? program : common;
}

export function loyaltyCardAppearance(type = '', programId = '') {
  const personal = type === 'personal-account';
  const template = appearanceTemplate(type, programId);
  if (personal ? hasConfiguredEntityCardAppearance(template?.appearance) : hasPublishedCardLayout(template?.appearance)) {
    return personal ? remapEntityCardAppearanceFields(template.appearance, {metaLeft:'amountLabel',metaRight:'currentAmount'}) : normalizeEntityCardAppearance(template.appearance);
  }
  return normalizeEntityCardAppearance({
    lines: entityCardDefaultRows([
      { row: 1, field: 'uei', bold: true },
      { row: 2, field: 'status', align: 'right' },
      { row: 6, field: 'title', size: 'xl', bold: true },
      { row: 7, field: 'subtitle' },
      { row: 8, field: personal ? 'amountLabel' : 'metaLeft' },
      { row: 9, field: personal ? 'currentAmount' : 'metaRight', align: 'right' },
    ]),
  });
}

export function loyaltyCardPhoto(type = '', programId = '') {
  return String(appearanceTemplate(type, programId)?.photo || '');
}

export function loyaltyCardPhotoPosition(type = '', programId = '') {
  return String(appearanceTemplate(type, programId)?.photoPosition || '50% 50%');
}

export function loyaltyCardFields({
  uei = '',
  title = '',
  subtitle = '',
  status = '',
  metaLeft = '',
  metaRight = '',
} = {}) {
  return [
    { value: 'uei', label: 'Код', text: String(uei || '') },
    { value: 'title', label: 'Название', text: String(title || '') },
    { value: 'subtitle', label: 'Подпись', text: String(subtitle || '') },
    { value: 'status', label: 'Статус', text: String(status || '') },
    { value: 'metaLeft', label: 'Данные слева', text: String(metaLeft || '') },
    { value: 'metaRight', label: 'Данные справа', text: String(metaRight || '') },
  ];
}
