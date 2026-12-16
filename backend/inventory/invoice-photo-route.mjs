import {recognizeInvoicePhoto} from './invoice-photo.mjs';

const maxBody=6*1024*1024;
const picture=/^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/;
export function createInvoicePhotoHandler({
  coreOrigin=process.env.PROFESSIONAL_CORE_ORIGIN||'https://api.va-tools.ru',
  fetchImpl=fetch, recognize=recognizeInvoicePhoto,
}={}){
  const origin=new URL(coreOrigin);
  if(origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||
    (origin.protocol!=='https:'&&!(origin.protocol==='http:'&&['127.0.0.1','localhost'].includes(origin.hostname))))
    throw Error('Invalid Core origin');
  let active=0;
  return async(req,res)=>{
    if(req.url!=='/inventory/invoice-photo')return false;
    const send=(status,body)=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store'}).end(JSON.stringify(body));
      return true;
    };
    if(req.method!=='POST'){res.setHeader('Allow','POST');return send(405,{message:'Метод не поддерживается.'});}
    const authorization=req.headers.authorization;
    if(typeof authorization!=='string'||!/^Bearer [^\s]+$/.test(authorization))return send(401,{message:'Войдите в приложение.'});
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return send(400,{message:'Выберите фото JPG или PNG.'});
    if(Number(req.headers['content-length'])>maxBody)return send(413,{message:'Фото слишком большое. Пришлите файл до 4 МБ.'});
    if(active>=2){res.setHeader('Retry-After','10');return send(429,{message:'Распознавание занято. Повторите через несколько секунд.'});}
    active++;
    try{
      const me=await fetchImpl(new URL('/auth/me',origin),{headers:{authorization},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6000)});
      if(me.body)await me.body.cancel().catch(()=>{});
      if(!me.ok)return send([401,403].includes(me.status)?me.status:503,{message:'Не удалось подтвердить сеанс.'});
      const data=[];let size=0;
      for await(const part of req){
        size+=part.length;
        if(size>maxBody)return send(413,{message:'Фото слишком большое. Пришлите файл до 4 МБ.'});
        data.push(part);
      }
      let file;
      try{file=JSON.parse(Buffer.concat(data).toString('utf8'));}
      catch{return send(400,{message:'Не удалось прочитать файл.'});}
      const match=typeof file?.photo==='string'&&picture.exec(file.photo);
      if(!match)return send(400,{message:'Выберите фото JPG или PNG.'});
      // This is a read operation only: no image, OCR output, order or accounting
      // data is written to persistent storage or sent to external OCR providers.
      const draft=await recognize(Buffer.from(match[1],'base64'));
      return send(200,{draft});
    }catch(error){
      const msg=String(error?.message||'');
      return send(msg.includes('недоступно')?503:422,{message:/^[А-ЯЁ][А-Яа-яЁё ,.!\dМБA-Z]+$/.test(msg)
        ? msg : 'Не удалось распознать фото. Попробуйте изображение без полей чата или более чёткий снимок.'});
    }finally{active--;}
  };
}
