import { planImportedFinance, planPaymentFunding, planPaymentRefund } from './payment-funding-plan.mjs';

// This route has no tenant lookup or writes. Core supplies throwaway references
// and monetary facts, never account IDs, names, records, or credentials.
import { planDepositDiscountPayment, planDepositDiscountRefund } from './deposit-discount-plan.mjs';

import { planFinancePriceCondition } from './price-condition-plan.mjs';

import { planDepositExpiry, planDepositFunding, planDepositOpening } from './deposit-lifecycle-plan.mjs';

import { planDepositHistory } from './deposit-history-plan.mjs';

import { planPersonalAccount } from './personal-account-plan.mjs';

import { planPersonalAccountRefund, planSettlementExecution } from './settlement-execution-plan.mjs';

import { planOperationChange } from './operation-change-plan.mjs';

import { planCanonicalFinanceSettlement, planFinanceRepricing, planStoredFinanceSettlement } from './canonical-settlement-plan.mjs';

import { planManualFinance } from './manual-finance-plan.mjs';

import { planDepositHistoryDisplay, planExcelDepositRules } from './deposit-display-plan.mjs';

import { planFinanceArticleClassification } from './article-classification-plan.mjs';

import { planSpecialFinance } from './special-finance-plan.mjs';

import { planDepositBalanceMovement } from './deposit-balance-plan.mjs';
import { depositHistoricalLedger } from './deposit-net-ledger.mjs';

import { splitCashByComponent } from './cash-component-plan.mjs';

import { detailDepositPositionComponents, projectPositionMovements } from './position-movements-plan.mjs';

import { planReceiptDestinations } from './existing-receipt-plan.mjs';

const ROOT = '/finance/payment-plan';
const reference = /^[wd][0-9]{1,6}$/;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const amount = value => value == null || typeof value === 'number' && Number.isFinite(value) ||
  typeof value === 'string' && value.length <= 48 && /^\s*[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?\s*$|^\s*$/.test(value);
const optionalBoolean = value => value == null || typeof value === 'boolean';
const shape = (value, rules) => isRecord(value) &&
  Object.keys(value).every(key => Object.hasOwn(rules, key) && rules[key](value[key]));
const optionalList = rule => value => value == null ||
  Array.isArray(value) && value.length <= 5000 && value.every(rule);
const allocation = shapeValue => shape(shapeValue, { walletId: value => typeof value === 'string' && reference.test(value), amount });
const deposit = shapeValue => shape(shapeValue, {
  depositId: value => typeof value === 'string' && reference.test(value), amount, principalAmount: amount, benefitAmount: amount,
});
const paidFacts = {
  serviceAmount: amount, tips: amount, depositAllocations: optionalList(deposit),
  personalAccountAmount: amount,
};
const refundFacts = { ...paidFacts, personalAccountRestored: amount };
const discountSource = {
  sourcePresent: optionalBoolean, netAmount: amount, programType: value => ['deposit','other'].includes(value),
  settlementTotal: amount, discountTotal: amount, paidBefore: amount,
};
const savedDiscount = { sourcePresent: optionalBoolean, netAmount: amount, benefitAmount: amount };
const priceDay = value => typeof value === 'string' && /^(?:\d{4}-\d{2}-\d{2})?$/.test(value);
const priceRef = value => typeof value === 'string' && /^[dx][0-9]{1,6}$/.test(value);
const priceMoment = value => value == null || Number.isSafeInteger(value) && Math.abs(value) <= 8640000000000000;
const priceDeposit = value => shape(value, {
  ref: priceRef, state: value => ['active','expired','withdrawn','other'].includes(value),
  fundedDay: priceDay, fundedAt: priceMoment, startDay: priceDay, endDay: priceDay,
  termMode: value => typeof value === 'string' && /^[a-z-]{0,24}$/.test(value),
  benefitType: value => typeof value === 'string' && /^[a-z-]{0,24}$/.test(value), percent: amount,
});
const extraPrice = value => shape(value, { ref: priceRef, percent: amount });
const depositTerm = value => shape(value, {
  ref: priceRef, state: value => ['active','expired','withdrawn','other'].includes(value),
  termMode: value => typeof value === 'string' && /^[a-z-]{0,24}$/.test(value), endDay: priceDay,
});
const depositFundingRow = value => shape(value, {
  initialAmount: amount, principalBalance: amount, benefitBalance: amount, balance: amount, amountMode: value => typeof value === 'string' && /^[a-zA-Z-]{0,24}$/.test(value),
  target: amount, benefitType: value => typeof value === 'string' && /^[a-z-]{0,24}$/.test(value), benefitValue: amount,
  state: value => ['active','expired','withdrawn','other'].includes(value), termMode: value => typeof value === 'string' && /^[a-z-]{0,24}$/.test(value),
  startDay: priceDay, endDay: priceDay, fundedAt: Number.isSafeInteger,
});
const historyEnum = value => typeof value === 'string' && /^[a-z-]{0,30}$/.test(value);
const opRef = value => typeof value === 'string' && /^(?:o[0-9]{1,6})?$/.test(value);
const depositRef = value => typeof value === 'string' && /^(?:d[0-9]{1,6})?$/.test(value);
const historyDate = value => typeof value === 'string' && /^(?:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)?$/.test(value);
const historyTerms = value => shape(value, { benefitType: historyEnum, benefitValue: amount, termMode: historyEnum, termStartDate: priceDay, termEndDate: priceDay });
const historyRow = value => shape(value, { depositId: depositRef, status: historyEnum, terms: historyTerms,
  principalBalance: amount, benefitBalance: amount, balance: amount, fundedDay:priceDay });
const historyDiscount = value => shape(value, { depositId: depositRef, netAmount: amount, benefitAmount: amount });
const historyCondition = value => shape(value, { depositId: depositRef, programType: historyEnum, type: historyEnum });
const historyOperationData = value => shape(value, {
  amount, total: amount, serviceAmount: amount, depositAllocations: optionalList(deposit),
  settlement: value => shape(value,{ planTotal: amount, pricePercentTotal: amount }),
  priceCondition: historyCondition, depositDiscount: historyDiscount,
});
const historyOperation = value => shape(value, {
  operationId: opRef, originalOperationId: opRef, sourceId: depositRef, sourceType: historyEnum,
  kind: historyEnum, status: historyEnum, occurredAt: historyDate, createdAt: historyDate, data: historyOperationData,
});
const reversalEntry = value => shape(value, {
  ref: value => typeof value === 'string' && /^l[0-9]{1,6}$/.test(value),
  direction: value => ['IN','OUT','other'].includes(value),
});
const settlementItem = value => shape(value, {
  ref: value => typeof value === 'string' && /^i[0-9]{1,6}$/.test(value),
  kind: value => ['product','procedure','other'].includes(value), price: amount,
  correctionMode: value => ['percent','money','none'].includes(value), correctionPercent: amount, correctionMoney: amount,
});
const manualWallet = ref => typeof ref === 'string' && /^(?:w[0-9]{1,6})?$/.test(ref);
const manualLine = value => shape(value, {
  ref: ref => typeof ref === 'string' && /^i[0-9]{1,6}$/.test(ref), quantity: amount, unitPrice: amount,
});
const manualAllocation = value => shape(value, { ref:manualWallet, amount });
const cashComponentWallet = value => shape(value, {
  walletId: value => typeof value === 'string' && /^w[0-9]{1,6}$/.test(value), amount, systemCash:optionalBoolean,
});
const positionRef = value => typeof value === 'string' && /^(?:[deinopwxyz][0-9]{1,6}|personal-account)?$/.test(value);
const financeArticleRef = value => typeof value === 'string' && /^(?:[au][0-9]{1,6}|mechanism-[a-z-]{1,24}|(?:services|products|purchase|deposit|personal)-[a-z-]{1,24})?$/.test(value);
const priceRefEntry = value => typeof value === 'string' && /^e[0-9]{1,6}$/.test(value);
const financeArticleCode = value => typeof value === 'string' && /^[A-Z_]{0,80}$/.test(value);
const financeDirection = value => ['IN','OUT','TRANSFER',''].includes(value);
const financeArticleIdentity = value => shape(value,{articleId:financeArticleRef,valueId:financeArticleRef});
const financeArticleRaw = value => shape(value,{
  articleId:financeArticleRef,parentArticleId:financeArticleRef,systemKey:financeArticleCode,
  economicType:financeArticleCode,direction:financeDirection,archived:optionalBoolean,
});
const movementKind = value => typeof value === 'string' && /^[a-z-]{0,30}$/.test(value);
const movementRoute = value => typeof value === 'string' && /^[A-Z_]{1,60}$/.test(value);
const movementDirection = value => ['IN','OUT','other'].includes(value);
const movementKey = value => typeof value === 'string' && /^(?:\["(?:procedure|product)","[in][0-9]{1,6}",[0-9]{1,6}\])?$/.test(value);
const partId = value => typeof value === 'string' && /^(?:p[0-9]{1,6}|\["o[0-9]{1,6}",[0-9]{1,6}\])?$/.test(value);
const part = value => shape(value,{
  id:partId,originalPartId:partId,sourceKind:movementKind,sourceId:positionRef,sourceName:positionRef,entryId:positionRef,
  component:movementKind,amount,positionKey:movementKey,positionId:positionRef,positionName:positionRef,
  positionType:movementKind,route:movementRoute,
});
const positionItem = value => shape(value,{ sourceType:movementKind,sourceId:positionRef,name:positionRef,planAmount:amount });
const linkedAllocation = value => shape(value,{ walletId:positionRef });
const positionAllocation = value => shape(value,{
  depositId:positionRef,amount,principalAmount:amount,benefitAmount:amount,name:positionRef,
});
const positionData = value => shape(value,{
  allocations:optionalList(linkedAllocation),depositAllocations:optionalList(positionAllocation),
  personalAccountAmount:amount,personalAccountRestored:amount,serviceAmount:amount,tips:amount,paymentTiming:movementKind,
  recordProcedureCorrection:optionalBoolean,
  settlement:value=>shape(value,{items:optionalList(positionItem), pricePercentTotal:amount}),
  positionMovements:optionalList(part),depositDiscount:value=>shape(value,{depositId:positionRef}),
  priceCondition:value=>shape(value,{depositId:positionRef,programType:movementKind}),
});
const positionOperation = value => shape(value,{
  id:positionRef,operationId:positionRef,originalOperationId:positionRef,sourceId:positionRef,sourceType:positionRef,
  occurredAt:historyDate,createdAt:historyDate,status:movementKind,kind:movementKind,data:positionData,
});
const positionEntry = value => shape(value,{
  financeOperationId:positionRef,entryId:positionRef,walletId:positionRef,amount,direction:movementDirection,economicType:movementRoute,
  data:value=>shape(value,{walletName:positionRef,component:movementKind}),
});
const positionAccounting = value => shape(value,{
  depositId:positionRef,confirmed:optionalBoolean,netAmount:amount,realDelta:amount,benefitDelta:amount,grossAmount:amount,
  benefitGranted:amount,benefitReversed:amount,benefitUsed:amount,benefitRestored:amount,
});
const repriceRow = value => shape(value,{
  ref: value=>typeof value==='string'&&/^i[0-9]{1,6}$/.test(value),
  kind: value=>typeof value==='string'&&/^(?:procedure|product|t[0-9]{1,6})$/.test(value),
  matchId: value=>typeof value==='string'&&/^(?:m[0-9]{1,6})?$/.test(value),
  price:amount,cost:amount,pricePercent:amount,
  correctionMode:value=>['percent','money','none',''].includes(value),correctionMoney:amount,correctionPercent:amount,
});
const inputs = {
  'receipt-destinations': { amount, businessDay:priceDay, eligible:optionalBoolean,
    programs:optionalList(value=>shape(value,{
      ref:priceRef,status:value=>['active','other'].includes(value),termMode:movementKind,
      termStartDate:priceDay,termEndDate:priceDay,amountMode:movementKind,amount,
    })),
  },
  'reprice-settlement': { mode:value=>['calculate','reprice'].includes(value), pricePercent:amount,
    items:optionalList(repriceRow), previous:value=>value==null||shape(value,{pricePercent:amount,planTotal:amount,items:optionalList(repriceRow)}) },
  'position-movements': { operations:optionalList(positionOperation), ledger:optionalList(positionEntry), lastId:positionRef },
  'position-deposit-details': { parts:optionalList(part), data:positionData, kind:movementKind, accounting:optionalList(positionAccounting) },
  'cash-components': { allocations:optionalList(cashComponentWallet), serviceAmount:amount, tips:amount },
  'article-classification': { mode:value=>['snapshot','manual'].includes(value), raw:optionalList(financeArticleRaw),
    manual:value=>shape(value,{articleId:financeArticleRef,valueId:financeArticleRef,direction:financeDirection}),
    ledger:optionalList(value=>shape(value,{ref:priceRefEntry,registered:value=>value==null||financeArticleIdentity(value),
      entry:value=>shape(value,{articleId:financeArticleRef,economicType:financeArticleCode,component:movementKind,direction:financeDirection}),
      operation:value=>value==null||shape(value,{kind:movementKind,types:optionalList(value=>['product','procedure','other'].includes(value))}),
    })),
  },
  'imported-finance': { mode:value=>['payment','refund'].includes(value), total:amount, tips:amount, fromDeposit:optionalBoolean,
    allocations:optionalList(allocation), payment:value=>shape(value,paidFacts),
    priorRefunds:optionalList(value=>shape(value,refundFacts)) },
  'deposit-activity': { mode: value=>['consume','restore','reconsume'].includes(value), row:historyRow,
    operations:optionalList(historyOperation), allocation:value=>shape(value,{ amount, principalAmount:amount, benefitAmount:amount }),
    eligibilityDay:priceDay, paymentDay:priceDay, today:priceDay, historical:optionalBoolean, withdrawalPresent:optionalBoolean },
  'deposit-display': { row:historyRow,operations:optionalList(historyOperation),presentDay:priceDay,
    asOf:historyDate,fundedAt:historyDate,nominal:amount,amountMode:historyEnum,refundableAmount:amount,accountingComplete:optionalBoolean },
  'deposit-excel-policy': { mode:value=>['term','funding'].includes(value),status:historyEnum,terms:historyTerms,
    day:priceDay,initialAmount:amount,toAdd:amount,nominal:amount,amountMode:historyEnum },
  'deposit-net-replay': { row:historyRow, operations:optionalList(historyOperation), at:historyDate, charge:amount },
  'special-finance': { kind:historyEnum, amount, fromPresent:optionalBoolean, toPresent:optionalBoolean,
    sameWallet:optionalBoolean, walletPresent:optionalBoolean, correction:optionalBoolean,
    role: value => value == null || ['raise','self','external'].includes(value) },
  'manual-finance': { lines:optionalList(manualLine), allocations:optionalList(manualAllocation), defaultWallet:manualWallet },
  'canonical-settlement': { pricePercent: amount, items: optionalList(settlementItem) },
  'stored-settlement': { pricePercent: amount, items: optionalList(value=>shape(value,{
    ref:positionRef, price:amount,cost:amount,correctionMode:value=>['','none','money','percent'].includes(value),
    correctionPercent:amount,correctionMoney:amount,correctedPrice:amount,pricePercent:amount,pricePercentMoney:amount,planAmount:amount,
  })) },
  'operation-change': {
    mode: value => ['correct','payment-correction','cancel','reverse-entries'].includes(value),
    kind: historyEnum, status: historyEnum, source: historyEnum, related: optionalBoolean, depositLinked: optionalBoolean,
    prepayment: optionalBoolean, wholeGroup: optionalBoolean, groupPresent: optionalBoolean,
    planTotal: amount, otherPaid: amount, serviceAmount: amount, tips: amount,
    now:Number.isSafeInteger, occurredAt:Number.isSafeInteger, entries:optionalList(reversalEntry),
  },
  'settlement-execution': {
    timing: value => typeof value === 'string' && /^[a-z-]{0,20}$/.test(value), occurredAt: Number.isSafeInteger,
    now: Number.isSafeInteger, visitStart: value => value == null || Number.isSafeInteger(value), visitDay: priceDay,
    record: optionalBoolean, recordUnavailable: optionalBoolean, finalizeDebt: optionalBoolean,
    containsProducts: optionalBoolean, conditionalDepositBenefit: optionalBoolean, requirePositivePlan: optionalBoolean,
    tips: amount, depositAllocated: amount, personalAccountAmount: amount, planTotal: amount, paid: amount, serviceAmount: amount,
    balance: amount, spendLimitPercent: amount, alreadyUsed: amount,
  },
  'personal-refund': { original: amount, restored: amount, requested: amount },
  'personal-account': {
    mode: value => ['movement','availability','record-debt','repay-debt'].includes(value),
    direction: value => ['IN','OUT'].includes(value), amount, balance: amount, chargeTotal: amount,
    spendLimitPercent: amount, outstandingAmount: amount, originalAmount: amount,
    enforceSpendLimit: optionalBoolean, hasDebt: optionalBoolean,
  },
  'deposit-history': { row: historyRow, operations: optionalList(historyOperation),
    withdrawal: value => value == null || shape(value, { amount, day: priceDay }) },
  'deposit-funding': { mode: value => ['add','correct','remove'].includes(value),
    row: depositFundingRow, contribution: amount, previous: amount, count: Number.isSafeInteger,
    occurredAt: Number.isSafeInteger, now: Number.isSafeInteger },
  'deposit-expiry': { today: priceDay, deposits: optionalList(depositTerm) },
  'deposit-opening': { initialAmount: amount, benefitValue: amount,
    benefitType: value => typeof value === 'string' && /^[a-z-]{0,24}$/.test(value) },
  'price-condition': {
    mode: value => ['automatic','selected','other','account'].includes(value), visitDay: priceDay, today: priceDay,
    deposits: optionalList(priceDeposit), extra: optionalList(extraPrice),
    personal: value => value == null || shape(value, { ref: priceRef, percent: amount, assignedAt: priceMoment }),
  },
  'discount-payment': discountSource,
  'discount-refund': {
    original: value => value == null || shape(value, discountSource),
    saved: value => value == null || shape(value, savedDiscount),
    netAmount: amount, refundedBefore: amount,
  },
  funding: {
    ...paidFacts, allocations: optionalList(allocation), hasAccountOwner: optionalBoolean,
  },
  refund: {
    payment: value => shape(value, paidFacts), priorRefunds: optionalList(value => shape(value, refundFacts)),
    amount, hasRefundWallet: optionalBoolean, correction: optionalBoolean,
  },
};
const planners = { 'receipt-destinations':planReceiptDestinations, funding: planPaymentFunding, refund: planPaymentRefund,
  'discount-payment': planDepositDiscountPayment, 'discount-refund': planDepositDiscountRefund,
  'price-condition': planFinancePriceCondition, 'deposit-expiry': planDepositExpiry, 'deposit-opening': planDepositOpening, 'deposit-funding': planDepositFunding, 'deposit-history': planDepositHistory, 'personal-account': planPersonalAccount,
  'settlement-execution': planSettlementExecution, 'personal-refund': planPersonalAccountRefund, 'operation-change': planOperationChange, 'canonical-settlement': planCanonicalFinanceSettlement, 'reprice-settlement':planFinanceRepricing, 'stored-settlement':planStoredFinanceSettlement, 'manual-finance': planManualFinance, 'special-finance': planSpecialFinance, 'deposit-activity':planDepositBalanceMovement,
  'deposit-display': planDepositHistoryDisplay,
  'deposit-excel-policy': planExcelDepositRules,
  'deposit-net-replay': ({operations,row,at,charge})=>depositHistoricalLedger(operations,row.depositId,row.terms,new Date(at),charge),
  'position-movements': ({operations,ledger,lastId})=>({positions:[...projectPositionMovements(operations,ledger,lastId)]}),
  'position-deposit-details': ({parts,data,kind,accounting})=>({parts:detailDepositPositionComponents(parts,data,kind,accounting)}),
  'imported-finance': planImportedFinance,
  'article-classification': planFinanceArticleClassification,
  'cash-components': ({allocations,serviceAmount,tips})=>{
    const entries=splitCashByComponent(allocations??[],serviceAmount,tips);
    if(!entries)throw new Error('Сумма по кошелькам не совпадает с оплатой');
    return { entries };
  } };

export function createPaymentPlanHandler() {
  return async (req, res) => {
    if (req.url !== ROOT) return false;
    const send = (status, data) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(data));
      return true;
    };
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return send(405, { message: 'Метод не поддерживается.' });
    }
    const invalid = 'Некорректный запрос расчёта оплаты.';
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
      return send(400, { message: invalid });
    }
    let input;
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 1_000_000) {
          req.resume();
          return send(413, { message: 'Расчёт оплаты слишком большой.' });
        }
        chunks.push(chunk);
      }
      input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!shape(input, { intent: value => typeof value === 'string' && Object.hasOwn(planners, value),
        revision: value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value), facts: isRecord }) ||
        !Object.hasOwn(planners, input.intent) || !/^[a-f0-9]{64}$/.test(input.revision) ||
        !shape(input.facts, inputs[input.intent])) return send(400, { message: invalid });
    } catch {
      return send(400, { message: invalid });
    }
    try {
      return send(200, { revision: input.revision, plan: planners[input.intent](input.facts) });
    } catch (error) {
      return send(400, { message: error instanceof Error ? error.message : invalid });
    }
  };
}
