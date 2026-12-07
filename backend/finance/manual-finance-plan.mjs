const number = value => {
  const num = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(num) ? num : 0;
};
const money = value => Math.round(Math.max(0, number(value)) * 100) / 100;
const cents = value => Math.round(Number(value) * 100);

export function planManualFinance(input) {
  const lines = input.lines.map(row => {
    const quantity = number(row.quantity ?? 1);
    const unitPrice = money(row.unitPrice);
    return { ref:row.ref, quantity, unitPrice, total:money(quantity * unitPrice) };
  });
  if (lines.some(row=>row.quantity<=0||row.unitPrice<=0||row.total<=0)) {
    throw new Error('Введите положительную сумму каждой позиции');
  }
  const amounts = lines.map(row=>cents(row.total));
  const sum = amounts.reduce((total,row)=>total+row,0);
  const allocations = input.allocations ?? [{ ref:input.defaultWallet, amount:sum/100 }];
  if (!lines.length || !allocations.length) throw new Error('Введите сумму и выберите кошелёк');
  if (!Number.isSafeInteger(sum)||sum<=0||amounts.some(a=>!Number.isSafeInteger(a)||a<=0)) {
    throw new Error('Некорректная сумма позиции');
  }
  const seen = new Set();
  const wallets = allocations.map(row=>{
    const ref=String(row.ref??'');
    const amount=cents(row.amount);
    if(!ref||seen.has(ref)||!Number.isSafeInteger(amount)||amount<=0) throw new Error('Выберите разные кошельки и положительные суммы');
    seen.add(ref);return {ref,amount};
  });
  if(wallets.reduce((n,a)=>n+a.amount,0)!==sum) throw new Error('Сумма по кошелькам не совпадает с итогом');
  let index=0,remaining=amounts[0];
  const documents=wallets.map(wallet=>{
    let left=wallet.amount;
    const slices=[];
    while(left>0){
      const size=Math.min(left,remaining),line=lines[index];
      slices.push({...line,positionIndex:index,positionTotal:amounts[index]/100,total:size/100,partial:size!==amounts[index]});
      left-=size;remaining-=size;
      if(!remaining){index++;remaining=amounts[index]||0;}
    }
    return {ref:wallet.ref,total:wallet.amount/100,lines:slices};
  });
  return {total:sum/100,documents};
}
