const activeByDocument=new WeakMap();

// Action choices stay next to their trigger; they do not open a Q or X layer.
export function openActionDropdown(anchor,{label,options}) {
  if(!anchor?.isConnected||!options.length)return null;
  const doc=anchor.ownerDocument, win=doc.defaultView;
  const previous=activeByDocument.get(doc);
  if(previous?.anchor===anchor){previous.close(true);return null;}
  previous?.close();
  const panel=doc.createElement('div'), events=new AbortController();
  const listener={signal:events.signal};
  const supportsPopover=typeof panel.showPopover==='function';
  panel.className='ui-action-dropdown';
  panel.setAttribute('role','menu');
  panel.setAttribute('aria-label',label);
  if(supportsPopover)panel.setAttribute('popover','manual');
  const close=(restore=false)=>{
    if(activeByDocument.get(doc)?.panel!==panel)return;
    activeByDocument.delete(doc);events.abort();observer.disconnect();
    anchor.setAttribute('aria-expanded','false');
    panel.remove();
    if(restore&&anchor.isConnected)anchor.focus({preventScroll:true});
  };
  const buttonList=options.map(({label, attributes,action})=>{
    const button=doc.createElement('button');
    button.type='button';
    button.className='ui-selector__option';
    button.setAttribute('role','menuitem');
    button.tabIndex=-1;
    button.textContent=label;
    for(const [key,value] of Object.entries(attributes||{}))button.setAttribute(key,value);
    button.addEventListener('click',()=>{close(true);action();},listener);
    panel.append(button);
    return button;
  });
  const position=()=>{
    if(!anchor.isConnected)return close();
    const box=anchor.getBoundingClientRect(), viewport=win.visualViewport;
    const minX=(viewport?.offsetLeft||0)+8,minY=(viewport?.offsetTop||0)+8;
    const maxX=minX+(viewport?.width||win.innerWidth)-16,maxY=minY+(viewport?.height||win.innerHeight)-16;
    panel.style.maxWidth=Math.max(0,maxX-minX)+'px';
    const width=panel.offsetWidth;
    const below=Math.max(0,maxY-box.bottom-6),above=Math.max(0,box.top-minY-6);
    const naturalHeight=panel.scrollHeight+2;
    const upward=below<naturalHeight&&above>below;
    panel.style.maxHeight=Math.max(0,upward?above:below)+'px';
    panel.style.left=Math.max(minX,Math.min(box.right-width,maxX-width))+'px';
    panel.style.top=(upward?box.top-panel.offsetHeight-6:box.bottom+6)+'px';
  };
  const observer=new MutationObserver(()=>{
    if(!anchor.isConnected||!panel.isConnected)close();
  });
  activeByDocument.set(doc,{anchor,panel,close});
  // A dropdown opened from Q/X belongs to that sheet. Its clicks must not
  // be treated as outside taps by the modal, even in the popover top layer.
  (anchor.closest('.v2-layer')||doc.body).append(panel);
  if(supportsPopover)panel.showPopover();
  anchor.setAttribute('aria-haspopup','menu');
  anchor.setAttribute('aria-expanded','true');
  position();
  observer.observe(doc.body,{subtree:true,childList:true});
  doc.addEventListener('pointerdown',event=>{
    if(!anchor.contains(event.target)&&!panel.contains(event.target))close();
  },{...listener,capture:true});
  doc.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close(true);return;}
    if(event.key==='Tab'){close(true);return;}
    const idx=buttonList.indexOf(doc.activeElement), length=buttonList.length;
    const next=event.key==='Home'?0:event.key==='End'?length-1:event.key==='ArrowDown'?(idx+1)%length:
      event.key==='ArrowUp'?(idx<=0?length-1:idx-1):-1;
    if(next>=0){event.preventDefault();buttonList[next].focus();}
  },{...listener,capture:true});
  win.addEventListener('resize',position,listener);
  doc.addEventListener('scroll',position,{...listener,capture:true,passive:true});
  win.visualViewport?.addEventListener('resize',position,listener);
  win.visualViewport?.addEventListener('scroll',position,listener);
  buttonList[0].focus({preventScroll:true});
  return panel;
}

export function openSelectionActionPanel(anchor,{label,className='ui-action-dropdown',marker='data-selection-action-panel',errorMarker='data-selection-action-error'}={}){
  const doc=anchor.ownerDocument,win=doc.defaultView;
  const sheet=doc.createElement('div'),scoped=new AbortController();
  sheet.className=className;
  sheet.setAttribute(marker,'');
  const deleteColor=win.getComputedStyle(anchor).getPropertyValue('--ui-delete-foreground').trim();
  if(deleteColor)sheet.style.setProperty('--ui-delete-foreground',deleteColor);
  sheet.setAttribute('role','group');
  sheet.setAttribute('aria-label',label||'Действия');
  const native=typeof sheet.showPopover==='function';
  if(native)sheet.setAttribute('popover','manual');
  doc.body.append(sheet);
  if(native)sheet.showPopover();
  anchor.setAttribute('aria-expanded','true');
  const close=({focus=true,force=false}={})=>{
    if(!force&&sheet.getAttribute('aria-busy')==='true')return;
    scoped.abort();watch.disconnect();
    sheet.remove();
    anchor.setAttribute('aria-expanded','false');
    if(focus&&anchor.isConnected&&!anchor.hidden)anchor.focus({preventScroll:true});
  };
  const fit=()=>{
    if(!anchor.isConnected||anchor.hidden){close({focus:false});return;}
    const r=anchor.getBoundingClientRect(),viewport=win.visualViewport;
    const minX=(viewport?.offsetLeft||0)+8,minY=(viewport?.offsetTop||0)+8;
    const maxX=(viewport?.offsetLeft||0)+(viewport?.width||win.innerWidth)-8;
    const maxY=(viewport?.offsetTop||0)+(viewport?.height||win.innerHeight)-8;
    const width=Math.min(300,maxX-minX);
    const below=maxY-r.bottom-6,above=r.top-minY-6;
    const useTop=below<160&&above>below;
    sheet.style.width=width+'px';
    sheet.style.left=Math.max(minX,Math.min(r.right-width,maxX-width))+'px';
    sheet.style.maxHeight=Math.max(0,useTop?above:below)+'px';
    sheet.style.top=(useTop?Math.max(minY,r.top-6-sheet.offsetHeight):Math.max(minY,r.bottom+6))+'px';
  };
  doc.addEventListener('pointerdown',event=>{
    if(!sheet.contains(event.target)&&!anchor.contains(event.target))close({focus:false});
  },{capture:true,signal:scoped.signal});
  doc.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}
  },{capture:true,signal:scoped.signal});
  win.addEventListener('resize',fit,{signal:scoped.signal});
  win.visualViewport?.addEventListener('resize',fit,{signal:scoped.signal});
  win.visualViewport?.addEventListener('scroll',fit,{signal:scoped.signal});
  const watch=new MutationObserver(()=>{if(!anchor.isConnected||anchor.hidden||!sheet.isConnected)close({focus:false,force:true});});
  watch.observe(doc.body,{childList:true,subtree:true});watch.observe(anchor,{attributes:true,attributeFilter:['hidden']});
  const show=(inner,{focus=true}={})=>{
    sheet.innerHTML=inner+'<p class="form-error" '+errorMarker+' role="alert"></p>';
    fit();
    if(focus)sheet.querySelector('button')?.focus({preventScroll:true});
  };
  const error=message=>{const target=sheet.querySelector('['+errorMarker+']');if(target)target.textContent=message;fit();};
  return {sheet,show,error,close};
}

