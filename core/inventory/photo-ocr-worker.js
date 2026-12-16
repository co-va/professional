import initialize from './photo-ocr-runtime/core-v1.js';
import {makeInvoiceOcr} from './photo-ocr-engine.js';
import {recognizeLocalInvoice} from './photo-ocr-plan.js?v=3';

async function model(key){
  const res=await fetch(new URL('./photo-ocr-runtime/'+key+'-v1.json',import.meta.url),{credentials:'same-origin'});
  if(!res.ok)throw Error('Не удалось загрузить распознавание.');
  const raw=atob(await res.json());
  const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
self.onmessage=async({data})=>{
  const {w,h,pixels}=data;
  try{
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<80||h<80||w>1800||h>2600||
      !(pixels instanceof Uint8Array)||pixels.length!==w*h)throw Error('Снимок слишком маленький или повреждён.');
    const [eng,rus]=await Promise.all([model('eng'),model('rus')]);
    const ocr=await makeInvoiceOcr(initialize,{eng,rus});
    try{
      const draft=await recognizeLocalInvoice({w,h,data:pixels},ocr.read);
      self.postMessage({draft});
    }finally{ocr.close();}
  }catch(error){self.postMessage({error:/^[А-ЯЁ]/.test(String(error?.message))?error.message:'Не удалось распознать фото. Попробуйте более чёткий снимок.'});}
};
