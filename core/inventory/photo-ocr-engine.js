// Adapter for the pinned Tesseract WASM runtime. Input never leaves this worker.
export async function makeInvoiceOcr(initialize,{eng,rus}) {
  const wasm=await initialize({print:()=>{},printErr:()=>{}});
  wasm.FS.mkdir('/ocr-data');
  wasm.FS.writeFile('/ocr-data/eng.traineddata',eng);
  wasm.FS.writeFile('/ocr-data/rus.traineddata',rus);
  const api=new wasm.TessBaseAPI();
  if(api.Init('/ocr-data','rus+eng',1,'')!==0){api.End();throw Error('Не удалось запустить распознавание.');}
  const read=(bytes,psm,format,whitelist='')=>{
    if(!bytes)return '';
    wasm.FS.writeFile('/input',bytes);
    try{
      api.SetVariable('tessedit_char_whitelist',whitelist);
      api.SetVariable('tessedit_pageseg_mode',String(psm));
      if(api.SetImageFile(1,0)===1||api.Recognize(null)===-1)return '';
      return format==='tsv'?api.GetTSVText():api.GetUTF8Text();
    } finally { api.Clear(); wasm.FS.unlink('/input'); }
  };
  return {read,close:()=>{api.End();}};
}
