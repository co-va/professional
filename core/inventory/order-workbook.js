const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', {fatal:true});
const MAX_XML = 20 * 1024 * 1024;
const MAX_ROWS = 10000;
export const orderColumns = ['Группа','Дата заказа','Поставщик','Номер счёта','Дата оплаты','Кошелёк','Код товара','Артикул','Наименование','Количество','Цена за ед., ₽','Примечание','Дата поступления','Номер заказа','Статус'];
const blocks = [
  ['Дата заказа','Поставщик','Номер счёта'],
  ['Дата оплаты','Кошелёк','Примечание'],
  ['Артикул','Наименование','Количество','Цена за ед., ₽'],
];
const templateBlock = (order=[], payment=[], lines=[]) => [
  blocks[0], order, blocks[1], payment, blocks[2], ...(lines.length?lines:Array.from({length:5},()=>[])),
];
const root = 'http://schemas.openxmlformats.org/';
const xlsx = root + 'spreadsheetml/2006/main';
const rel = root + 'officeDocument/2006/relationships';
const pack = root + 'package/2006/relationships';
function xmlText(value) {
  return String(value??'').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
const crcTable = Uint32Array.from({length:256},(_,i)=>{
  for(let n=0;n<8;n++) i=(i>>>1)^((i&1)?0xedb88320:0);
  return i;
});
function crc32(data) {
  let n=0xffffffff;
  for(const x of data)n=crcTable[(n^x)&255]^(n>>>8);
  return (n^0xffffffff)>>>0;
}
function zip(parts) {
  const local=[], central=[];
  let offset=0, size=0;
  for(const [name,value] of Object.entries(parts)){
    const path=enc.encode(name), raw=enc.encode(value), crc=crc32(raw);
    const l=new Uint8Array(30+path.length), c=new Uint8Array(46+path.length);
    const a=new DataView(l.buffer), b=new DataView(c.buffer);
    a.setUint32(0,0x04034b50,true); a.setUint16(4,20,true); a.setUint32(14,crc,true);
    a.setUint32(18,raw.length,true); a.setUint32(22,raw.length,true); a.setUint16(26,path.length,true);
    b.setUint32(0,0x02014b50,true); b.setUint16(4,20,true); b.setUint16(6,20,true);
    b.setUint32(16,crc,true); b.setUint32(20,raw.length,true); b.setUint32(24,raw.length,true);
    b.setUint16(28,path.length,true); b.setUint32(42,offset,true);
    l.set(path,30); c.set(path,46); local.push(l,raw); central.push(c);
    size+=c.length; offset+=l.length+raw.length;
  }
  const end=new Uint8Array(22), v=new DataView(end.buffer);
  v.setUint32(0,0x06054b50,true); v.setUint16(8,central.length,true); v.setUint16(10,central.length,true);
  v.setUint32(12,size,true); v.setUint32(16,offset,true);
  return new Blob([...local,...central,end],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
export function orderWorkbook(rows=[], template=false) {
  const sheet=(data,widths,textColumns=[],headerRows=[],formatCell=()=>0)=>'<worksheet xmlns="'+xlsx+'"><cols>'+widths.map((width,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1"'+(textColumns.includes(i)?' style="1"':'')+'/>').join('')+'</cols><sheetData>'+data.map((row,i)=>'<row r="'+(i+1)+'"'+(headerRows.includes(i)?' ht="23" customHeight="1"':'')+'>'+row.map((v,j)=>'<c r="'+String.fromCharCode(65+j)+(i+1)+'"'+(headerRows.includes(i)?' s="2"':formatCell(i,j)===1?' s="1"':'')+' t="inlineStr"><is><t xml:space="preserve">'+xmlText(v)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData></worksheet>';
  const labels=template?['Заказы','Как заполнить']:['Заказы'];
  const manifest=labels.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('');
  return zip({
    '[Content_Types].xml':'<Types xmlns="'+root+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+manifest+'</Types>',
    '_rels/.rels':'<Relationships xmlns="'+pack+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':'<workbook xmlns="'+xlsx+'" xmlns:r="'+rel+'"><sheets>'+labels.map((s,i)=>'<sheet name="'+s+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+pack+'">'+labels.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="rIdStyles" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml':'<styleSheet xmlns="'+xlsx+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF303238"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    'xl/worksheets/sheet1.xml':template
      ? sheet(templateBlock().map((row,i)=>i===1||i===3||i>=5?Array.from({length:4},()=> ''):row),
        [23,38,28,21],[],[0,2,4],(i,j)=>i===1&&j===2||i>=5&&j===0?1:0)
      : sheet([orderColumns,...rows],[14,16,30,18,16,24,18,18,32,14,19,30,18,18,18],[0,2,3,5,6,7,8,11,13,14],[0]),
    ...(template?{'xl/worksheets/sheet2.xml':sheet([
      ['Как заполнить'],
      ['Один блок на заказ. Для следующего скопируйте блок целиком.'],
      ['Обязательно: дата заказа и поставщик. Номер счёта и примечание — если есть.'],
      ['Для уже оплаченного заказа: фактическая дата оплаты и кошелёк.'],
      ['На каждой позиции: количество и либо артикул, либо точное название.'],
      ['Цена необязательна для заказа; пустая цена не станет нулём.'],
      ['Внутренний номер назначается системой. Поступление оформляется отдельно.'],
      ['Пример'],
      ...templateBlock(['12.11.2026','Поставщик','00081'],['13.11.2026','Карта',''],[
        ['Т-01','',2,950],['Т-02','',1,560],
      ]),
      [],
      ...templateBlock(['20.11.2026','Другой поставщик'],[],[['','Оксид',1]]),
    ],[103,38,28,21],[],[0,7,8,10,12,16,18,20])}:{})
  });
}
async function unzip(buffer) {
  const bytes=new Uint8Array(buffer), view=new DataView(buffer);
  const u16=i=>view.getUint16(i,true), u32=i=>view.getUint32(i,true);
  let e=bytes.length-22;
  while(e>=Math.max(0,bytes.length-65557)&&(u32(e)!==0x06054b50||e+22+u16(e+20)!==bytes.length))e--;
  if(e<Math.max(0,bytes.length-65557)||u16(e+4)||u16(e+6)||u16(e+8)!==u16(e+10))throw Error('Выберите файл Excel (.xlsx).');
  const end=u32(e+16)+u32(e+12), files=new Map();let p=u32(e+16), total=0;
  if(end>e||u16(e+10)>512)throw Error('Таблица слишком большая.');
  for(let n=0;n<u16(e+10);n++){
    if(p+46>end||u32(p)!==0x02014b50)throw Error('Не удалось прочитать Excel.');
    const length=u16(p+28), size=u32(p+24), compressed=u32(p+20), pos=u32(p+42), method=u16(p+10), crc=u32(p+16), flags=u16(p+8);
    const name=dec.decode(bytes.subarray(p+46,p+46+length));
    p+=46+length+u16(p+30)+u16(p+32);
    if(p>end)throw Error('Не удалось прочитать Excel.');
    if(!/^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[A-Za-z0-9_.-]+\.xml)$/.test(name))continue;
    if((total+=size)>MAX_XML||files.has(name)||pos+30>e||u32(pos)!==0x04034b50||(flags&1)||![0,8].includes(method))throw Error('Не удалось прочитать Excel.');
    const at=pos+30+u16(pos+26)+u16(pos+28);
    if(at+compressed>e)throw Error('Не удалось прочитать Excel.');
    let raw=bytes.subarray(at,at+compressed);
    if(method===8){
      if(typeof DecompressionStream!=='function')throw Error('Этот браузер не может открыть сжатый Excel.');
      const reader=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      raw=new Uint8Array(size);
      let offset=0;
      try{
        for(;;){
          const {done,value}=await reader.read();
          if(done)break;
          if(offset+value.length>size)throw Error('Таблица слишком большая.');
          raw.set(value,offset); offset+=value.length;
        }
      }finally{await reader.cancel().catch(()=>{});}
      if(offset!==size)throw Error('Не удалось прочитать Excel.');
    }
    if(raw.length!==size||crc32(raw)!==crc)throw Error('Не удалось прочитать Excel.');
    files.set(name,dec.decode(raw));
  }
  return files;
}
function doc(xml) {
  if(!xml||/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('Не удалось прочитать лист Excel.');
  const root=new DOMParser().parseFromString(xml,'application/xml');
  if(root.querySelector('parsererror'))throw Error('Не удалось прочитать лист Excel.');
  return root;
}
const tags=(node,name)=>[...node.getElementsByTagNameNS('*',name)];
const dateText=value=>typeof value==='number'&&Number.isInteger(value)&&value>=61&&value<=109575
  ? new Date(Date.UTC(1899,11,30)+value*86400000).toISOString().slice(0,10)
  : String(value??'').trim();
function date(value) {
  let s=dateText(value), m=/^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s);
  if(m)s=m[3]+'-'+m[2]+'-'+m[1];
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s)return '';
  return s;
}
export async function inspectOrderWorkbook(buffer) {
  const files=await unzip(buffer);
  const book=doc(files.get('xl/workbook.xml'));
  if(tags(book,'workbookPr').some(n=>['1','true'].includes(n.getAttribute('date1904'))))throw Error('В Excel сохраните файл с обычной системой дат 1900 года.');
  const sheet=tags(book,'sheet').find(n=>n.getAttribute('name')==='Заказы')||tags(book,'sheet')[0];
  const id=sheet?.getAttributeNS(rel,'id');
  const path=tags(doc(files.get('xl/_rels/workbook.xml.rels')),'Relationship').find(n=>n.getAttribute('Id')===id&&n.getAttribute('TargetMode')!=='External')?.getAttribute('Target')||'';
  const data=doc(files.get(path.startsWith('/')?path.slice(1):'xl/'+path));
  const shared=files.has('xl/sharedStrings.xml')?tags(doc(files.get('xl/sharedStrings.xml')),'si').map(n=>tags(n,'t').map(t=>t.textContent).join('')):[];
  const rows=tags(data,'row');
  if(rows.length>MAX_ROWS+1)throw Error('В одном файле может быть до 10 000 позиций.');
  const cells=n=>Object.fromEntries(tags(n,'c').map(c=>{
    const col=/^([A-Z]+)\d+$/.exec(c.getAttribute('r')||'')?.[1];
    const type=c.getAttribute('t'), value=tags(c,'v')[0]?.textContent??'';
    const result=type==='s'?shared[Number(value)]??'':type==='inlineStr'?tags(c,'t').map(t=>t.textContent).join(''):
      (!type||type==='n')&&value!==''?Number(value):value;
    return [col,result];
  }));
  const first=rows.find(n=>Object.values(cells(n)).some(v=>str(v)!=='')); 
  if(cells(first??data).A===blocks[0][0])return inspectOrderBlocks(rows,cells);
  const header=cells(first??data), cols=orderColumns.map(name=>Object.keys(header).find(k=>header[k]===name));
  if(cols.slice(0,11).some(c=>!c))throw Error('Не найдены столбцы заказов. Скачайте шаблон и вставьте в него свои данные.');
  const failures=[], orders=new Map();
  for(const [i,n] of rows.slice(rows.indexOf(first)+1).entries()){
    const row=cells(n), x=cols.map(c=>row[c]??''), s=k=>String(x[k]??'').trim();
    if(x.every(v=>String(v).trim()===''))continue;
    const rowNumber=Number(n.getAttribute('r'))||i+2;
    const fail=reason=>failures.push({row:rowNumber,reason});
    const day=date(x[1]), paid=date(x[4]), received=date(x[12]), packages=Number(s(9).replace(',','.')), price=Number(s(10).replace(/\s/g,'').replace(',','.'));
    if(tags(n,'f').length){fail('Замените формулы готовыми значениями.');continue;}
    if(!s(0)||!day||!s(2)||(!s(6)&&!s(7)&&!s(8))){fail('Укажите группу, дату, поставщика и код, артикул или название.');continue;}
    if((s(4)&&!paid)||(s(12)&&!received)||Boolean(paid)!==Boolean(s(5))||paid&&paid<day||received&&(!paid||received<paid)){
      fail('Проверьте даты, кошелёк и порядок оплаты и поступления.');continue;
    }
    if(!Number.isSafeInteger(packages)||packages<1||packages>100000||!Number.isFinite(price)||price<0||price>100000000){fail('Проверьте количество и цену за единицу.');continue;}
    const current={group:s(0),date:day,supplier:s(2),invoice:s(3),paid,wallet:s(5),received,note:s(11),number:s(13)};
    if(!orders.has(current.group))orders.set(current.group,{...current,lines:[]});
    const order=orders.get(current.group);
    if(Object.keys(current).some(key=>order[key]!==current[key])){fail('Данные заказа различаются внутри одной группы.');continue;}
    order.lines.push({code:s(6),article:s(7),name:s(8),packages,price:s(10)?price:null});
  }
  return {orders:[...orders.values()],failures};
}

const str = value => String(value??'').trim();
const numeric = value => Number(str(value).replace(/\s/g,'').replace(',','.'));
function inspectOrderBlocks(rows,cells) {
  const values=rows.map((n,i)=>({n,num:Number(n.getAttribute('r'))||i+1,data:cells(n)}));
  const indexed=new Map(values.map(row=>[row.num,row]));
  const orders=[], failures=[];
  const fail=(row,reason)=>failures.push({row,reason});
  const isHeader=(row,labels)=>labels.every((label,i)=>row?.data[String.fromCharCode(65+i)]===label);
  const starts=values.filter(row=>row.data.A===blocks[0][0]);
  for(const [index,start] of starts.entries()){
    const n=start.num,end=starts[index+1]?.num??Infinity;
    if(!isHeader(start,blocks[0])||!isHeader(indexed.get(n+2),blocks[1])||!isHeader(indexed.get(n+4),blocks[2])||end<=n+4){
      fail(n,'Не меняйте заголовки. Скопируйте блок заказа целиком из шаблона.');continue;
    }
    const meta=indexed.get(n+1), payment=indexed.get(n+3);
    const lines=values.filter(row=>row.num>=n+5&&row.num<end&&
      (Object.values(row.data).some(v=>str(v)!=='')||tags(row.n,'f').length));
    if(![meta,payment,...lines].some(row=>row&&(Object.values(row.data).some(v=>str(v)!=='')||tags(row.n,'f').length)))continue;
    const a=meta?.data||{}, p=payment?.data||{};
    const day=date(a.A), paid=date(p.A), wallet=str(p.B);
    if([meta,payment].some(row=>row&&tags(row.n,'f').length)){
      fail(n,'Замените формулы в реквизитах готовыми значениями.');continue;
    }
    if(!day||!str(a.B)){fail(n+1,'Укажите дату заказа и поставщика.');continue;}
    if((str(p.A)&&!paid)||Boolean(paid)!==Boolean(wallet)||paid&&paid<day){
      fail(n+3,'Для оплаты укажите дату не раньше заказа и кошелёк.');continue;
    }
    if(!lines.length){fail(n+5,'Добавьте хотя бы одну позицию.');continue;}
    const order={group:String(index+1),date:day,supplier:str(a.B),invoice:str(a.C),paid,wallet,note:str(p.C),received:'',lines:[]};
    for(const row of lines){
      const x=row.data, article=str(x.A), name=str(x.B), packages=numeric(x.C), price=str(x.D)?numeric(x.D):null;
      if(tags(row.n,'f').length){fail(row.num,'Замените формулы готовыми значениями.');continue;}
      if(!article&&!name){fail(row.num,'Укажите артикул или точное название.');continue;}
      if(!Number.isSafeInteger(packages)||packages<1||packages>100000||
        price!==null&&(!Number.isFinite(price)||price<0||price>100000000)){
        fail(row.num,'Проверьте количество и цену за единицу.');continue;
      }
      order.lines.push({code:'',article,name,packages,price});
    }
    if(order.lines.length===lines.length)orders.push(order);
  }
  return {orders,failures};
}
