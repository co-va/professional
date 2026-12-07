// Tips use the system cash wallet before the remaining wallets in reverse order.
const cents = value => Math.round(Number(value || 0) * 100);
export function splitCashByComponent(allocations,serviceAmount,tips){
 const rows=allocations.map(a=>({a,left:cents(a.amount),tip:0}));
 let rest=cents(tips);
 const order=[...rows.filter(r=>(r.a.systemCash ?? r.a.walletId==='cash')),...rows.filter(r=>!(r.a.systemCash ?? r.a.walletId==='cash')).reverse()];
 for(const row of order){row.tip=Math.min(row.left,rest);row.left-=row.tip;rest-=row.tip;}
 if(rest!==0||rows.reduce((n,r)=>n+r.left,0)!==cents(serviceAmount))return null;
 return rows.flatMap(r=>[
  ...(r.left>0?[{walletId:r.a.walletId,walletName:r.a.walletName,amount:r.left/100,component:'service'}]:[]),
  ...(r.tip>0?[{walletId:r.a.walletId,walletName:r.a.walletName,amount:r.tip/100,component:'tips'}]:[]),
 ]);
}
