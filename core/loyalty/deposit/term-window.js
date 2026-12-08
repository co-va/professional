const text = value => String(value ?? '').trim();
export function localDateKey(value=new Date()){
  // Appointment dates are civil YYYY-MM-DD keys, not UTC instants.
  const raw=typeof value==='string'?value.trim():'';
  if(/^\d{4}-\d{2}-\d{2}$/.test(raw))return raw;
  const date=value instanceof Date?value:new Date(value);
  if(!Number.isFinite(date.getTime()))return '';
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
export function termsActive(terms={},at=new Date()){
  if(!['dated','fixed'].includes(text(terms?.termMode).toLowerCase()))return true;
  const day=localDateKey(at);
  const start=text(terms?.termStartDate).slice(0,10);
  const end=text(terms?.termEndDate).slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!/^\d{4}-\d{2}-\d{2}$/.test(end))return false;
  if(/^\d{4}-\d{2}-\d{2}$/.test(start)&&day<start)return false;
  // The end date in the "По" field is included, just as in Core.
  return day<=end;
}
