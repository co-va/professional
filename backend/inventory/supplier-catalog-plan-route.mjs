import {planSupplierCatalogFile} from './supplier-catalog-parser.mjs';
export function createSupplierCatalogPlanHandler(){
  return async(req,res)=>{
    if(req.url!=='/inventory/supplier-catalog-parse')return false;
    const reply=(status,data)=>{res.setHeader('Cache-Control','private, no-store');res.writeHead(status,{'content-type':'application/json; charset=utf-8'}).end(JSON.stringify(data));return true;};
    if(req.method!=='POST'){res.setHeader('Allow','POST');return reply(405,{message:'Метод не поддерживается.'});}
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??''))return reply(400,{message:'Некорректный прайс.'});
    try{
      const data=[];let size=0;
      for await(const part of req){if((size+=part.length)>12_000_000)throw Error('Слишком большой файл.');data.push(part);}
      const {revision,facts}=JSON.parse(Buffer.concat(data).toString('utf8'));
      if(!/^[a-f0-9]{64}$/.test(revision??'')||!facts)throw Error('Некорректный прайс.');
      return reply(200,{revision,plan:await planSupplierCatalogFile(facts)});
    }catch(error){return reply(400,{message:error instanceof Error?error.message:'Не удалось разобрать прайс.'});}
  };
}
