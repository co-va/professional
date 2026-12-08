
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createPaymentPlanHandler } from '../../backend/finance/payment-plan-route.mjs';
const handler=createPaymentPlanHandler();
const server=createServer(async (req,res)=>{if(!await handler(req,res))res.writeHead(404).end();});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const root='http://127.0.0.1:'+server.address().port+'/finance/payment-plan';
const request=(facts)=>fetch(root,{method:'POST',headers:{'content-type':'application/json'},
 body:JSON.stringify({intent:'receipt-destinations',revision:'a'.repeat(64),facts})});
try {
 const active={ref:'d0',status:'active',termMode:'',termStartDate:'',termEndDate:'',amountMode:'fixed',amount:75000};
 const facts={amount:1500,businessDay:'2026-12-08',eligible:true,programs:[
   active,{...active,ref:'d1',status:'other'},
   {...active,ref:'d2',termMode:'dated',termStartDate:'2026-11-01',termEndDate:'2026-12-07'},
   {...active,ref:'d3',amount:1499},{...active,ref:'d4',termMode:'dated',termStartDate:'2026-12-08',termEndDate:'2026-12-08'}]};
 const response=await request(facts);
 assert.equal(response.status,200);
 assert.deepEqual((await response.json()).plan,{personalAccount:true,programRefs:['d0','d4']});
 assert.deepEqual((await (await request({...facts,eligible:false})).json()).plan,{personalAccount:false,programRefs:[]});
 assert.equal((await request({...facts,programs:[{...active,name:'Not a planner input'}]})).status,400);
 assert.equal((await request({...facts,programs:[{...active,ref:'real-program-id'}]})).status,400);
 console.log('PASS: existing funds can be credited without a second payment; current capable programmes only, anonymous planner inputs.');
} finally { await new Promise(resolve=>server.close(resolve)); }
