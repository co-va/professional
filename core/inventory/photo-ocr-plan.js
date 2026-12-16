// Shared receipt preview rules: all money is verified against the printed total.
// Raster and OCR run entirely in the browser worker; no tenant or server IO.
const cap=(value,max)=>String(value??'').trim().slice(0,max);
const digits=s=>String(s??'').replace(/\D/g,'');
const empty=()=>({number:'',date:'',supplier:'',rows:[],total:null,expectedRows:null,verified:false});
const encoder=new TextEncoder();
const concat=([header,pixels])=>{
  const buf=encoder.encode(header), result=new Uint8Array(buf.length+pixels.length);
  result.set(buf);result.set(pixels,buf.length);return result;
};
function collapse(groups){
  const result=[];
  for(const n of groups){
    if(result.length&&n<=result.at(-1).at(-1)+1)result.at(-1).push(n);
    else result.push([n]);
  }
  return result.map(g=>g[Math.floor((g.length-1)/2)]);
}
function longestVertical(p,x,from,to){
  let run=0,best=0;
  for(let y=from;y<=to;y++){
    if(p.data[y*p.w+x]<198){run++;best=Math.max(run,best);}else run=0;
  }
  return best;
}
export function findInvoiceGrid(p){
  let top=p.h,bottom=0;
  const long=[];
  for(let y=0;y<p.h;y++){
    let whites=0,run=0,start=0,best=0,left=0,right=0;
    for(let x=0;x<p.w;x++){
      const v=p.data[y*p.w+x];if(v>224)whites++;
      if(v<195){if(run++===0)start=x;if(run>best){best=run;left=start;right=x;}}else run=0;
    }
    if(whites>p.w*.48){top=Math.min(top,y);bottom=y;}
    if(best>p.w*.63&&best<p.w*.98)long.push({y,left,right});
  }
  if(bottom<=top)return null;
  const horizontals=collapse(long.filter(v=>v.y>=top&&v.y<=bottom).map(v=>v.y));
  let best=null;
  for(let i=0;i<horizontals.length;i++){
    const group=[horizontals[i]];
    for(let k=i+1;k<horizontals.length;k++){
      const dy=horizontals[k]-group.at(-1);
      if(dy>p.w*.065)break;
      if(dy>=p.w*.008)group.push(horizontals[k]);
    }
    if(group.length<4||group.length>63||best&&group.length<=best.ys.length)continue;
    const from=group[0],to=group.at(-1);
    const candidates=[];
    for(let x=0;x<p.w;x++)if(longestVertical(p,x,from,to)>=(to-from)*.76)candidates.push(x);
    const xs=collapse(candidates);
    if(xs.length!==9)continue;
    if(xs[1]-xs[0]>p.w*.15||xs[4]-xs[3]<p.w*.22||xs[8]-xs[0]<p.w*.64)continue;
    best={xs,ys:group,top,bottom};
  }
  return best;
}
function pgm(p,left,top,right,bottom, zoom=1, pad=0){
  left=Math.max(0,left);top=Math.max(0,top);right=Math.min(p.w,right);bottom=Math.min(p.h,bottom);
  const w=(right-left)*zoom+2*pad,h=(bottom-top)*zoom+2*pad;
  if(w<=2*pad||h<=2*pad)return null;
  const img=new Uint8Array(w*h).fill(255);
  for(let y=pad;y<h-pad;y++)for(let x=pad;x<w-pad;x++){
    const v=p.data[(top+Math.floor((y-pad)/zoom))*p.w+left+Math.floor((x-pad)/zoom)];
    img[y*w+x]=Math.min(255,Math.max(0,(v-45)*1.25));
  }
  return concat(['P5\n'+w+' '+h+'\n255\n',img]);
}
function blendRows(p,grid){
  const {xs,ys}=grid;
  // Remove table lines, retain real row boundaries and widen the gaps between
  // columns. OCR can then assign each word by coordinate rather than spacing.
  const ranges=[[1,2],[2,3],[3,4],[4,5],[6,7],[7,8]];
  const widths=ranges.map(([a,b])=>(xs[b]-xs[a])*3+24);
  const edge=[0];for(const w of widths)edge.push(edge.at(-1)+w);
  const starts=[0];for(let i=1;i<ys.length-1;i++)starts.push(starts.at(-1)+(ys[i+1]-ys[i])*3+24);
  const width=edge.at(-1),height=starts.at(-1),out=new Uint8Array(width*height).fill(255);
  for(let i=0;i<starts.length-1;i++)for(let j=0;j<ranges.length;j++){
    const [a,b]=ranges[j],x0=xs[a]+2,x1=xs[b]-1,y0=ys[i+1]+2,y1=ys[i+2]-1;
    for(let y=0;y<(y1-y0)*3;y++)for(let x=0;x<(x1-x0)*3;x++){
      const v=p.data[(y0+Math.floor(y/3))*p.w+x0+Math.floor(x/3)];
      out[(starts[i]+12+y)*width+edge[j]+12+x]=Math.min(255,Math.max(0,(v-45)*1.25));
    }
  }
  return {bytes:concat(['P5\n'+width+' '+height+'\n255\n',out]),edge,starts};
}
function normalizedMoney(s){
  const v=String(s??'').replace(/\s/g,'').replace(/[^\d.,]/g,'');
  // 0 and 1 ruble may denote a promo item. Higher integers without an
  // explicit separator are not read automatically from a low-resolution photo.
  if(v==='0'||v==='1')return Number(v)*100;
  const m=/^([\d.,]*\d)[.,](\d{2})$/.exec(v);
  if(!m)return null;
  const cents=Number(digits(m[1]))*100+Number(m[2]);
  return Number.isSafeInteger(cents)&&cents<=1_000_000_000_000?cents:null;
}
export function parseInvoiceHeader(header,footer) {
  const clean=header.replace(/[|]/g,' ').replace(/\s+/g,' ');
  const n=clean.match(/(?:[сc]ч[еёe]т\s+на\s+оплату|invoice)\s*[:№#Nоo°]*\s*([0-9][0-9А-ЯA-Z/.-]{0,22})/iu);
  // Only dates printed alongside this invoice number, not the chat timestamp.
  const around=n?clean.slice(n.index+n[0].length,n.index+n[0].length+90):'';
  const months=['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
  const written=/\b(\d{1,2})\s+([а-яё]+)\s+(20\d\d)/iu.exec(around);
  const numbered=/\b(\d{1,2})[./](\d{1,2})[./](20\d\d)/u.exec(around);
  const month=written?months.indexOf(written[2].toLowerCase())+1:0;
  const parts=numbered?[Number(numbered[1]),Number(numbered[2]),Number(numbered[3])]:month?[Number(written[1]),month,Number(written[3])]:null;
  let date='';
  if(parts){
    const t=new Date(Date.UTC(parts[2],parts[1]-1,parts[0]));
    if(t.getUTCDate()===parts[0]&&t.getUTCMonth()+1===parts[1])date=t.toISOString().slice(0,10);
  }
  const supplier=header.match(/^[ \t]*(?:поставщик|supplier)\s*[:.]?\s*(.*?)\s*(?=,\s*инн|\s+инн\b|$)/imu)?.[1];
  const count=footer.match(/(?:всего\s+наименований|total\s+items)\s*[:.]?\s*(\d{1,3})/iu);
  const explicitTotal=footer.match(/(?:итого\s+с\s+ндс|на\s+сумму|total)\s*[:.]?[ \t]*([\d][\d ,.'\u00a0]*[.,]\d{2})/iu);
  return {number:cap(n?.[1],32),date,supplier:cap(supplier,160).replace(/^[«»“”"']+|[«»“”"']+$/g,'').trim(),expectedRows:count?Number(count[1]):null,
    total:explicitTotal?normalizedMoney(explicitTotal[1]):null};
}
function parseCells(tsv,montage) {
  const grid=Array.from({length:montage.starts.length-1},()=>Array.from({length:6},()=>[]));
  const index=(cuts,x)=>cuts.findIndex((v,i)=>i<cuts.length-1&&x>=v&&x<cuts[i+1]);
  for(const row of tsv.split('\n').slice(1)){
    const c=row.split('\t'),v=c[11]?.trim();
    if(c[0]!=='5'||!v)continue;
    const x=Number(c[6])+Number(c[8])/2,y=Number(c[7])+Number(c[9])/2;
    const i=index(montage.starts,y),j=index(montage.edge,x);
    if(i>=0&&j>=0)grid[i][j].push({value:v,confidence:Number(c[10])});
  }
  return grid.map(cells=>{
    const clean=(i,min)=>cells[i].filter(x=>x.confidence>=min).map(x=>x.value).join(' ');
    const article=cap(clean(0,40).replace(/\s+/g,''),40);
    const barcode=digits(clean(1,38));
    const name=cap(clean(2,30),200), qty=clean(3,44);
    const titleWords=cells[2].filter(x=>x.confidence>=30);
    const nameConfidence=titleWords.length?titleWords.reduce((sum,w)=>sum+w.confidence,0)/titleWords.length:0;
    const packages=/^\d{1,5}$/.test(qty)?Number(qty):null;
    const p=normalizedMoney(clean(4,44)), total=normalizedMoney(clean(5,44));
    return {article:/^[\p{L}\d./-]+$/u.test(article)?article:'',barcode:invoiceBarcode(barcode),
      name,nameConfidence,packages:packages>0?packages:null,lineAmount:total,price:p!==null&&total!==null&&p*packages===total?p/100:null};
  });
}
export function verifiedInvoicePrices(details,rows) {
  // A bill may list gross unit price plus a separate discount. Use the final
  // line amounts only when they reconcile with the explicitly read invoice.
  if(details.total===null||details.expectedRows!==rows.length||
    !rows.every(r=>Number.isSafeInteger(r.lineAmount)&&r.lineAmount>=0)||
    rows.reduce((sum,r)=>sum+r.lineAmount,0)!==details.total)return rows;
  return rows.map(row=>row.packages&&row.lineAmount%row.packages===0
    ? {...row,price:row.lineAmount/row.packages/100}:row);
}

function receiptTextRows(txt) {
  const rows=[];
  const lines=String(txt||'').split('\n');
  // Simpler cash receipts: a description followed by an explicit "qty x
  // unit price = line total" line. Discard tenders, VAT and headings.
  for(let i=0;i<lines.length;i++){
    const pattern=/^(.*?)\s*(\d{1,5})\s*[xхXХ×*]\s*([\d.,]+)\s*(?:[=]|\s)\s*([\d.,]+)\s*$/u;
    const match=pattern.exec(lines[i].trim());
    if(!match)continue;
    const name=cap(match[1]||lines[i-1],150),packages=Number(match[2]),
      price=normalizedMoney(match[3]),lineAmount=normalizedMoney(match[4]);
    if(!name||!/\p{L}/u.test(name)||/итог|оплат|безнал|налич|ндс|чек|касса/i.test(name)||
      packages<1||price===null||lineAmount===null||packages*price!==lineAmount)continue;
    rows.push({name,nameConfidence:65,article:'',barcode:'',packages,price:price/100,lineAmount});
    if(rows.length>=50)break;
  }
  return rows;
}
const wholeQuantity=value=>/^\d{1,5}$/.test(value)&&Number(value)>0?Number(value):null;
function majority(values){
  const tally=new Map();
  for(const value of values)if(value!==null&&value!=='')tally.set(value,(tally.get(value)||0)+1);
  const ranked=[...tally].sort((a,b)=>b[1]-a[1]);
  return ranked[0]?.[1]>=2&&ranked[0][1]>(ranked[1]?.[1]||0)?ranked[0][0]:null;
}
export function invoiceBarcode(value){
  const code=String(value??'').replace(/\s/g,'');
  if(!/^(?:\d{8}|\d{12,14})$/.test(code)||!/[1-9]/.test(code))return '';
  const sum=[...code].reduce((n,d,i)=>n+Number(d)*((code.length-i)%2?1:3),0);
  return sum%10===0?code:'';
}
function recoverInvoiceRows(p,grid,details,rows,ocr,strictLayout){
  const numeric='0123456789',money=numeric+'.,',sku='ABCDEFGHIJKLMNOPQRSTUVWXYZ'+numeric+'-./';
  const inspect=(i,l,r,mode,chars,styles)=>styles.map(style=>
    String(ocr(invoiceTile(p,grid,i,l,r,style),mode,'txt',chars)||'').trim().replace(/\s/g,''));
  const scanned=rows.map((row,i)=>{
    const price=majority(inspect(i,6,7,7,money,[0,2,3]).map(normalizedMoney));
    const totals=inspect(i,7,8,7,money,[0,2,3]).map(normalizedMoney);
    const qty=majority(inspect(i,4,5,7,numeric,[2,4,5,6]).map(wholeQuantity));
    const product=price!==null&&qty!==null?qty*price:null;
    const total=product!==null&&totals.includes(product)?product:majority(totals);
    const articles=inspect(i,1,2,7,sku,[0,2,5,6]).map(v=>/^[A-Z0-9][A-Z0-9./-]{2,36}$/.test(v)&&!/[./-]$/.test(v)?v:'');
    const goodSku=majority([...articles,row.article]);
    const articleCandidates=[...new Set(articles.filter(Boolean))];
    const barcode=majority(inspect(i,2,3,7,numeric,[0,2,3,4,5,6]).map(invoiceBarcode))||row.barcode;
    const name=String(ocr(pgm(p,grid.xs[3]+1,grid.ys[i+1]+1,grid.xs[4]-1,grid.ys[i+2]-1,4,18),6,'txt')||'').trim().replace(/\s+/g,' ');
    return {row,price,total,qty,barcode,goodSku,name,articleCandidates};
  });
  // Derive a missing printed quantity only for the recognized simple table,
  // with independent unit and line amounts and a reconciled invoice total.
  const balanced=strictLayout&&details.expectedRows===scanned.length&&details.total!==null&&
    scanned.every(x=>x.total!==null)&&scanned.reduce((sum,x)=>sum+x.total,0)===details.total;
  return scanned.map(({row,price,total,qty,barcode,goodSku,name,articleCandidates})=>{
    const quotient=price>0&&total>0&&total%price===0?wholeQuantity(String(total/price)):null;
    const knownQty=qty??row.packages;
    const agrees=price!==null&&total!==null&&knownQty&&price*knownQty===total;
    const packages=agrees?knownQty:(balanced&&quotient&&(qty===null||qty===quotient)?quotient:knownQty);
    const actualPrice=price!==null&&total!==null&&packages&&packages*price===total?price/100:row.price;
    const plausible=name&&/\p{Script=Cyrillic}/u.test(name)&&/(?:[а-яё]{3,}\s+){1,}[а-яё]{3,}/iu.test(name+' ');
    const useOriginal=row.price!==null&&row.packages!==null&&actualPrice===row.price&&
      (total===null||packages*price!==total);
    return {...row,article:goodSku||'',articleConfirmed:!!goodSku,articleCandidates,barcode,name:plausible?cap(name,200):row.name,
      nameConfidence:plausible?68:row.nameConfidence,packages:useOriginal?row.packages:packages,price:actualPrice,lineAmount:useOriginal?row.lineAmount:total??row.lineAmount};
  });
}
export async function recognizeLocalInvoice(p,ocr) {
  const grid=findInvoiceGrid(p);
  if(!grid){
    const text=await ocr(pgm(p,0,0,p.w,p.h),11,'txt');
    const details=parseInvoiceHeader(text,text),rows=receiptTextRows(text);
    return {...empty(),...details,rows};
  }
  const margin=Math.max(5,Math.round(p.w*.02));
  const headerTop=Math.max(grid.top,grid.ys[0]-Math.round(p.w*.36));
  const table=blendRows(p,grid);
  const header=await ocr(pgm(p,grid.xs[0]-margin,headerTop,grid.xs[8]+margin,grid.ys[0],2,10),11,'txt');
  const footer=await ocr(pgm(p,grid.xs[0]-margin,grid.ys.at(-1),grid.xs[8]+margin,Math.min(grid.bottom+1,grid.ys.at(-1)+Math.round(p.w*.11)),2,10),11,'txt');
  const tsv=await ocr(table.bytes,11,'tsv');
  const details=parseInvoiceHeader(header,footer);
  const draftRows=parseCells(tsv,table);
  const needsRecovery=draftRows.some(row=>row.packages===null||row.price===null||(!row.article&&!row.barcode));
  const head=needsRecovery?await ocr(pgm(p,grid.xs[4]+1,grid.ys[0]+1,grid.xs[8]-1,grid.ys[1]-1,4,16),7,'txt'):'';
  const strictLayout=/ко[лп]ичеств[оа]\s*[|!]?\s*цен[аы]\s*[|!]?\s*сумм/iu.test(head)||
    /quantity\s+(?:unit\s+)?price\s+(?:amount|total)/iu.test(head);
  const recovered=needsRecovery?recoverInvoiceRows(p,grid,details,draftRows,ocr,strictLayout):draftRows;
  const rows=verifiedInvoicePrices(details,recovered);
  const verified=Boolean(details.number&&details.date&&details.supplier&&details.expectedRows===rows.length&&
    details.total!==null&&rows.every(r=>(r.article||r.barcode)&&r.packages!==null&&r.price!==null)&&
    rows.reduce((sum,r)=>sum+Math.round(r.price*100)*r.packages,0)===details.total);
  return {...details,rows,verified};
}
// Remove horizontal grid bleed at source resolution before enlarging tiny cells.
function invoiceTile(p,grid,i,left,right,style=0){
  const {xs,ys}=grid;
  const x0=xs[left]+1,x1=xs[right]-(style===2||style>=4?0:1)+(style===6?1:0);
  const y1=ys[i+2]-(style===1?1:0),y0=Math.max(ys[i+1]+1,y1-(style>=4?10:13));
  const sx=style>=4?(style===5?10:8):style===3?8:6,sy=style>=4?(style===5?8:11):style===3?9:7,pad=20,w=(x1-x0)*sx+2*pad,h=(y1-y0)*sy+2*pad;
  if(w<=2*pad||h<=2*pad)return null;
  const clean=new Float32Array((x1-x0)*(y1-y0)).fill(255);
  const band=x1-x0;
  let darkest=255;
  for(let y=y0;y<y1;y++){
    const row=p.data.slice(y*p.w+x0,y*p.w+x1);
    const mid=[...row].sort((a,b)=>a-b)[Math.floor(row.length*.52)]||255;
    for(let x=x0;x<x1;x++){
      const v=Math.min(255,255-(mid-p.data[y*p.w+x])*255/Math.max(28,mid));
      clean[(y-y0)*band+x-x0]=v;darkest=Math.min(darkest,v);
    }
  }
  const out=new Uint8Array(w*h).fill(255);
  for(let y=pad;y<h-pad;y++)for(let x=pad;x<w-pad;x++){
    const px=(x-pad)/sx,py=(y-pad)/sy,ix=Math.floor(px),iy=Math.floor(py),fx=px-ix,fy=py-iy;
    const at=(a,b)=>a<band&&b<y1-y0?clean[b*band+a]:255;
    const v=(at(ix,iy)*(1-fx)+at(ix+1,iy)*fx)*(1-fy)+(at(ix,iy+1)*(1-fx)+at(ix+1,iy+1)*fx)*fy;
    const norm=Math.max(0,Math.min(255,(v-darkest)*255/Math.max(22,255-darkest)));
    out[y*w+x]=style===1?norm<165?0:255:style===2||style===5?Math.max(0,Math.min(255,(norm-38)*1.37)):norm;
  }
  return concat(['P5\n'+w+' '+h+'\n255\n',out]);
}
