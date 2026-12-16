import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {parseInvoiceHeader,recognizeInvoicePhoto,verifiedInvoicePrices} from './invoice-photo.mjs';
import {createInvoicePhotoHandler} from './invoice-photo-route.mjs';

test('reads exact invoice fields and totals; not payment or stock facts',()=>{
  assert.deepEqual(parseInvoiceHeader(
    'Счёт на оплату № 00081 от 4 декабря 2026 г.\nПоставщик: Тестовая компания, ИНН ...',
    'Всего наименований 2, на сумму 2 299,50 руб.'),{
    number:'00081',date:'2026-12-04',supplier:'Тестовая компания',expectedRows:2,total:229950,
  });
  assert.equal(parseInvoiceHeader('Счёт на оплату № 41 от 31 февраля 2026 г.', '').date,'');
});

test('final amount wins over printed catalog price and free items stay distinct from blanks',()=>{
  const rows=[{packages:2,lineAmount:27950,price:null},{packages:1,lineAmount:0,price:null},{packages:1,lineAmount:100,price:null}];
  assert.deepEqual(verifiedInvoicePrices({total:28050,expectedRows:3},rows).map(r=>r.price),[139.75,0,1]);
  assert.deepEqual(verifiedInvoicePrices({total:28060,expectedRows:3},rows).map(r=>r.price),[null,null,null]);
  assert.deepEqual(verifiedInvoicePrices({total:28050,expectedRows:3},rows.map((r,i)=>i===1?{...r,lineAmount:null}:r)).map(r=>r.price),[null,null,null]);
});

function fixture(){
  const columns=[44,97,240,412,737,808,859,979,1156];
  const horizontals=[387,447,503,559];
  const line=(x,y,j,k)=>'<path d="M'+x+' '+y+' L'+j+' '+k+'" stroke="black" stroke-width="2"/>';
  const labels=[['No','SKU','EAN','Products','Qty','Unit','Price','Sum'],
    ['1','SKU184','1234567890123','Cream first','2','pcs','139.75','279.50'],
    ['2','SKU192','1234567890124','Cream second','1','pcs','20.00','20.00']];
  const txt=(x,y,value)=>`text ${x},${y} '${value}'`;
  const ink='stroke black stroke-width 2 '+columns.map(x=>`line ${x},387 ${x},559`).join(' ')
    +' '+horizontals.map(y=>`line 44,${y} 1156,${y}`).join(' ')+' stroke none '
    +[txt(48,244,'Invoice #00081 06.11.2024'),txt(48,299,'Supplier: Test Company'),
    ...labels.flatMap((row,i)=>row.map((v,j)=>txt(columns[j]+10,horizontals[i]+38,v))),
    txt(48,610,'Total items: 2'),txt(885,615,'Total: 299.50')].join(' ');
  const image=spawnSync('magick',['-size','1200x780','xc:white','-font','DejaVu-Sans','-pointsize','24','-fill','black','-draw',ink,'png:-'],{maxBuffer:6000000});
  assert.equal(image.status,0,String(image.stderr));
  return image.stdout;
}
test('image OCR via verified Professional HTTP session returns editable order draft without publishing',async()=>{
  const img=fixture(), actual=await recognizeInvoicePhoto(img,{language:'eng'});
  assert.equal(actual.number,'00081');
  assert.equal(actual.date,'2024-11-06');
  assert.deepEqual(actual.rows.map(r=>[r.article,r.packages,r.price]),[['SKU184',2,139.75],['SKU192',1,20]]);
  assert.equal(actual.total,29950);
  let reader=0;
  const handler=createInvoicePhotoHandler({
    coreOrigin:'http://127.0.0.1:7777',
    fetchImpl:async(url,{headers})=>{
      assert.equal(url.pathname,'/auth/me');
      return new Response(null,{status:headers.authorization==='Bearer fixture'?200:401});
    },
    recognize:async source=>{reader++;assert.deepEqual(source,img);return actual;},
  });
  const server=createServer(async(req,res)=>{if(!await handler(req,res))res.writeHead(404).end();});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const url='http://127.0.0.1:'+server.address().port+'/inventory/invoice-photo';
    const options={method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({photo:'data:image/png;base64,'+img.toString('base64')})};
    assert.equal((await fetch(url,options)).status,401);
    assert.equal(reader,0);
    options.headers.authorization='Bearer fixture';
    const response=await fetch(url,options);
    assert.equal(response.status,200);
    assert.equal(response.headers.get('cache-control'),'private, no-store');
    assert.deepEqual((await response.json()).draft,actual);
    assert.equal(reader,1);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
