export function groupColorStyle(color){
 if(color==='none')return '--table-level-bg:var(--v2-inner-surface,var(--white));--table-level-ink:var(--text)';
 if(!/^#[0-9A-F]{6}$/i.test(color||''))return '';
 const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 const lum=.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
 const darkLum=.063; // approximate luminance of the standard #41484F ink
 const ink=(lum+.05)/(darkLum+.05)>=4.5?'#41484F':(lum+.05)/.05>=4.5?'#000000':'#FFFFFF';
 return '--table-level-bg:'+color+';--table-level-ink:'+ink;
}
