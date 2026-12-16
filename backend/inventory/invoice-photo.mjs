import {spawn} from 'node:child_process';

const maxFile=6*1024*1024, widthMax=1800, heightMax=2600;
const cap=(value, max)=>String(value??'').trim().slice(0,max);
const digits=(s)=>String(s??'').replace(/\D/g,'');
const empty=()=>({number:'',date:'',supplier:'',rows:[],total:null,expectedRows:null,verified:false});
function command(path,args,input,timeout=14000,max=10_000_000) {
  return new Promise((resolve,reject)=>{
    const child=spawn(path,args,{stdio:['pipe','pipe','ignore']});
    const chunks=[]; let size=0,ended=false;
    const finish=(error,result)=>{
      if(ended)return;
      ended=true;clearTimeout(timer);
      if(error){child.kill('SIGKILL');reject(error);}else resolve(result);
    };
    const timer=setTimeout(()=>finish(new Error('Распознавание заняло слишком много времени.')),timeout);
    child.once('error',()=>finish(new Error('Распознавание недоступно.')));
    child.stdout.on('data',part=>{
      if((size+=part.length)>max)finish(new Error('Изображение слишком большое.'));
      else chunks.push(part);
    });
    child.once('close',code=>code===0?finish(null,Buffer.concat(chunks)):finish(new Error('Не удалось прочитать изображение.')));
    child.stdin.on('error',()=>{});
    child.stdin.end(input);
  });
}
function format(bytes){
  if(bytes.length<10)return '';
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'jpeg';
  if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'png';
  return '';
}
async function pixels(source){
  const type=format(source);
  if(!type)throw Error('Выберите фото JPG или PNG.');
  const result=await command('magick',['-limit','memory','96MiB','-limit','map','128MiB','-limit','disk','0','-limit','time','10',
    type+':-','-auto-orient','-alpha','remove','-background','white','-colorspace','gray','-resize',widthMax+'x'+heightMax+'>','-depth','8','pgm:-'],source);
  const match=/^P5\s+(\d+)\s+(\d+)\s+255\n/.exec(result.subarray(0,80).toString('ascii'));
  if(!match)throw Error('Не удалось прочитать изображение.');
  const [,x,y]=match,w=Number(x),h=Number(y);
  if(w<100||h<100||w>widthMax||h>heightMax||result.length!==match[0].length+w*h)throw Error('Проверьте размер фото.');
  return {w,h,data:result.subarray(match[0].length)};
}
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
  const img=Buffer.alloc(w*h,255);
  for(let y=pad;y<h-pad;y++)for(let x=pad;x<w-pad;x++){
    const v=p.data[(top+Math.floor((y-pad)/zoom))*p.w+left+Math.floor((x-pad)/zoom)];
    img[y*w+x]=Math.min(255,Math.max(0,(v-45)*1.25));
  }
  return Buffer.concat([Buffer.from('P5\n'+w+' '+h+'\n255\n'),img]);
}
function blendRows(p,grid){
  const {xs,ys}=grid;
  // Remove table lines, retain real row boundaries and widen the gaps between
  // columns. OCR can then assign each word by coordinate rather than spacing.
  const ranges=[[1,2],[2,3],[3,4],[4,5],[6,7],[7,8]];
  const widths=ranges.map(([a,b])=>(xs[b]-xs[a])*3+24);
  const edge=[0];for(const w of widths)edge.push(edge.at(-1)+w);
  const starts=[0];for(let i=1;i<ys.length-1;i++)starts.push(starts.at(-1)+(ys[i+1]-ys[i])*3+24);
  const width=edge.at(-1),height=starts.at(-1),out=Buffer.alloc(width*height,255);
  for(let i=0;i<starts.length-1;i++)for(let j=0;j<ranges.length;j++){
    const [a,b]=ranges[j],x0=xs[a]+2,x1=xs[b]-1,y0=ys[i+1]+2,y1=ys[i+2]-1;
    for(let y=0;y<(y1-y0)*3;y++)for(let x=0;x<(x1-x0)*3;x++){
      const v=p.data[(y0+Math.floor(y/3))*p.w+x0+Math.floor(x/3)];
      out[(starts[i]+12+y)*width+edge[j]+12+x]=Math.min(255,Math.max(0,(v-45)*1.25));
    }
  }
  return {bytes:Buffer.concat([Buffer.from('P5\n'+width+' '+height+'\n255\n'),out]),edge,starts};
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
    const packages=/^\d{1,5}$/.test(qty)?Number(qty):null;
    const p=normalizedMoney(clean(4,44)), total=normalizedMoney(clean(5,44));
    return {article:/^[\p{L}\d./-]+$/u.test(article)?article:'',barcode:barcode.length===13?barcode:'',
      name,packages:packages>0?packages:null,lineAmount:total,price:p!==null&&total!==null&&p*packages===total?p/100:null};
  });
}
function smallField(p,grid,i,left,right,threshold){
  const [ys,xs]=[grid.ys,grid.xs];
  const x0=xs[left]+1,x1=xs[right]-1,y0=ys[i+1]+1,y1=ys[i+2];
  const scale=6,pad=14,w=(x1-x0)*scale+2*pad,h=(y1-y0)*scale+2*pad;
  if(w<=2*pad||h<=2*pad)return null;
  const out=Buffer.alloc(w*h,255);
  let min=255,max=0;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const u=p.data[y*p.w+x]; min=Math.min(min,u);max=Math.max(max,u);
  }
  const span=Math.max(32,max-min);
  for(let y=pad;y<h-pad;y++)for(let x=pad;x<w-pad;x++){
    const sx=(x-pad)/scale+x0,sy=(y-pad)/scale+y0,ix=Math.floor(sx),iy=Math.floor(sy);
    const fx=sx-ix,fy=sy-iy,base=iy*p.w+ix;
    const value=(p.data[base]*(1-fx)+p.data[base+1]*fx)*(1-fy)+
      (p.data[base+p.w]*(1-fx)+p.data[base+p.w+1]*fx)*fy;
    const contrast=(value-min)*255/span;
    out[y*w+x]=threshold?contrast<threshold?0:255:Math.round(contrast);
  }
  return Buffer.concat([Buffer.from('P5\n'+w+' '+h+'\n255\n'),out]);
}
async function recoverSmallPrint(p,grid,rows){
  if(rows.length>10||rows.every(row=>row.article&&row.packages!==null&&row.price!==null))return;
  const tasks=[];
  const opts={sku:[1,2],qty:[4,5],price:[6,7],total:[7,8]};
  const guesses=rows.map(()=>({sku:[],qty:[],price:[],total:[]}));
  for(const [i,row] of rows.entries()){
    if(!row.article)tasks.push([i,'sku',0],[i,'sku',165]);
    if(row.packages===null)tasks.push([i,'qty',0],[i,'qty',165]);
    if(row.price===null)tasks.push([i,'price',0],[i,'total',165]);
  }
  // Old chat screenshots often have 6-pixel letters. Read each cell separately
  // rather than concatenating stray digits or assuming quantity is one.
  await Promise.all(Array.from({length:Math.min(4,tasks.length)},async()=>{
    for(let task;task=tasks.shift();){
      const [i,kind,threshold]=task,tile=smallField(p,grid,i,...opts[kind],threshold);
      if(!tile)continue;
      try{
        const out=await command('tesseract',['stdin','stdout','-l','eng','--psm','7',
          '-c','tessedit_char_whitelist='+(kind==='sku'?'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-./':'0123456789.,'),'-c','tessedit_create_tsv=1'],tile,1800,64000);
        const words=out.toString('utf8').split('\n').slice(1).map(s=>s.split('\t'))
          .filter(c=>c[0]==='5'&&c[11]&&(kind==='sku'||Number(c[10])>=27)).map(c=>c[11]);
        if(words.length)guesses[i][kind].push(words.join(''));
      }catch{/* Leave the field open for the user to confirm. */}
    }
  }));
  function agrees(values,validate){
    if(values.length<2)return '';
    const unique=[...new Set(values.filter(validate))];
    return unique.length===1&&values.every(x=>x===unique[0])?unique[0]:'';
  }
  rows.forEach((row,i)=>{
    const g=guesses[i];
    if(!row.article){
      row.article=agrees(g.sku,x=>/^[A-Z0-9][A-Z0-9./-]{2,31}$/.test(x));
      row.articleSuggestions=[...new Set(g.sku.filter(x=>/^[A-Z0-9][A-Z0-9./-]{2,31}$/.test(x)))];
    }
    if(row.packages===null){
      const q=agrees(g.qty,x=>/^\d{1,5}$/.test(x)&&Number(x)>0);
      if(q)row.packages=Number(q);
    }
    if(row.price===null&&row.packages!==null){
      const price=normalizedMoney(g.price[0]),total=normalizedMoney(g.total[0]);
      if(total!==null&&row.lineAmount===null)row.lineAmount=total;
      if(price!==null&&total!==null&&price*row.packages===total)row.price=price/100;
    }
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
export async function recognizeInvoicePhoto(source,{language='rus+eng'}={}){
  if(!Buffer.isBuffer(source)||source.length>maxFile)throw Error('Выберите фото до 6 МБ.');
  const p=await pixels(source), grid=findInvoiceGrid(p);
  const ocr=(bytes,psm,format)=>bytes?command('tesseract',['stdin','stdout','-l',language,'--psm',String(psm),...(format==='tsv'?['-c','tessedit_create_tsv=1']:[])],bytes,13500,2000000)
    .then(x=>x.toString('utf8')):Promise.resolve('');
  if(!grid){
    const raw=await ocr(pgm(p,0,0,p.w,p.h),11,'txt');
    return {...empty(),...parseInvoiceHeader(raw,raw)};
  }
  const margin=Math.max(5,Math.round(p.w*.02));
  const headerTop=Math.max(grid.top,grid.ys[0]-Math.round(p.w*.36));
  const mongo=blendRows(p,grid);
  const [header,footer,table]=await Promise.all([
    ocr(pgm(p,grid.xs[0]-margin,headerTop,grid.xs[8]+margin,grid.ys[0],2,10),11,'txt'),
    ocr(pgm(p,grid.xs[0]-margin,grid.ys.at(-1),grid.xs[8]+margin,Math.min(grid.bottom+1,grid.ys.at(-1)+Math.round(p.w*.11)),2,10),11,'txt'),
    ocr(mongo.bytes,11,'tsv'),
  ]);
  const details=parseInvoiceHeader(header,footer);
  const draftRows=parseCells(table,mongo);
  await recoverSmallPrint(p,grid,draftRows);
  const rows=verifiedInvoicePrices(details,draftRows);
  const verified=Boolean(details.number&&details.date&&details.supplier&&details.expectedRows===rows.length&&
    details.total!==null&&rows.every(r=>r.article&&r.packages!==null&&r.price!==null)&&
    rows.reduce((sum,r)=>sum+Math.round(r.price*100)*r.packages,0)===details.total);
  return {...details,rows,verified};
}
