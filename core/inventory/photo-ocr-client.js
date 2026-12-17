// Photo decoder for the receipt review. Only same-origin code/model files are
// fetched; the selected image is processed privately in a local worker.
export async function readInvoicePhoto(file,signal) {
  const upload=file?.dataUrl;
  if(Number(file?.size)>10*1024*1024||typeof upload!=='string'||
    !/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(upload))
    throw Error('Выберите фото JPG или PNG до 10 МБ.');
  const img=new Image();
  await new Promise((resolve,reject)=>{
    img.onload=resolve;img.onerror=()=>reject(Error('Не удалось открыть фото.'));
    img.src=upload;
  });
  signal?.throwIfAborted();
  const scale=Math.min(1,1800/img.naturalWidth,2600/img.naturalHeight);
  const w=Math.round(img.naturalWidth*scale),h=Math.round(img.naturalHeight*scale);
  if(w<80||h<80)throw Error('Снимок слишком маленький.');
  const canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw Error('Не удалось подготовить фото.');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.drawImage(img,0,0,w,h);
  const rgba=ctx.getImageData(0,0,w,h).data,pixels=new Uint8Array(w*h);
  for(let i=0;i<pixels.length;i++)pixels[i]=Math.round(.299*rgba[i*4]+.587*rgba[i*4+1]+.114*rgba[i*4+2]);
  canvas.width=0;canvas.height=0;
  signal?.throwIfAborted();
  return await new Promise((resolve,reject)=>{
    const workerUrl=new URL('/core/inventory/photo-ocr-worker.js?v=3',import.meta.url);
    const worker=new Worker(workerUrl,{type:'module'});
    let stopped=false;
    const finish=(error,result)=>{
      if(stopped)return;
      stopped=true;clearTimeout(timer);worker.terminate();
      signal?.removeEventListener('abort',cancel);
      if(error)reject(error);else resolve(result);
    };
    const cancel=()=>finish(signal.reason||new DOMException('Aborted','AbortError'));
    const timer=setTimeout(()=>finish(Error('Распознавание заняло слишком много времени. Попробуйте более чёткий снимок.')),150000);
    signal?.addEventListener('abort',cancel,{once:true});
    worker.onmessage=({data})=>{
      if(!data?.draft||!Array.isArray(data.draft.rows))finish(Error(data?.error||'Не удалось получить черновик.'));
      else finish(null,data.draft);
    };
    worker.onerror=()=>finish(Error('Не удалось запустить распознавание в браузере.'));
    worker.postMessage({w,h,pixels},[pixels.buffer]);
  });
}
