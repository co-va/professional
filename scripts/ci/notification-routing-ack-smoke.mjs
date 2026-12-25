import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../../core/notifications/routing.js',import.meta.url),'utf8')
  .replace(/^import .*;\s*$/m,'').replace(/^export /gm,'');
let response,request;
const api = Function('apiRequest',src+'\nreturn {setNotificationEnabled,setAllNotificationsEnabled,saveNotificationDeliveryRouting,saveNotificationRouting,validateNotificationRouting,getNotificationDeliveryRouting};')
  (async(path,options)=>{request={path,body:options?.body ? JSON.parse(options.body):null};return {ok:true,json:async()=>response};});
const a='booking.created',b='booking.cancelled';
response={};
await assert.rejects(api.setNotificationEnabled(a,true),/Сервер не подтвердил/);
response={eventType:a,enabled:false};
await assert.rejects(api.setNotificationEnabled(a,true),/Сервер не подтвердил/);
response={eventType:a,enabled:true};
assert.deepEqual(await api.setNotificationEnabled(a,true),response);
assert.deepEqual(request.body,{enabled:true});
response=[{eventType:a,enabled:true}];
await assert.rejects(api.setAllNotificationsEnabled(true,[a,b]),/Сервер не подтвердил/);
response.push({eventType:b,enabled:true});
assert.deepEqual(await api.setAllNotificationsEnabled(true,[a,b]),response);
response={eventType:'__delivery__',mode:'fallback',channels:['PUSH','EMAIL','TELEGRAM']};
assert.deepEqual(await api.saveNotificationDeliveryRouting({mode:'fallback',channels:['email','telegram']}),response);
assert.deepEqual(await api.saveNotificationDeliveryRouting({mode:'FALLBACK',channels:['email','telegram']}),response);
response={...response,channels:['PUSH','TELEGRAM','EMAIL']};
await assert.rejects(api.saveNotificationDeliveryRouting({mode:'fallback',channels:['email','telegram']}),/Сервер не подтвердил/);
response={eventType:'booking.reminder',reminderMinutes:[1440,180,60]};
assert.deepEqual(await api.saveNotificationRouting('booking.reminder',{reminderMinutes:[60,180,1440]}),response);
await assert.rejects(api.saveNotificationRouting('booking.reminder',{reminderMinutes:[60,180]}),/Сервер не подтвердил/);
response={eventType:'finance.payment',delayMinutes:20,titleTemplate:'Оплата',bodyTemplate:'Оплата получена'};
assert.deepEqual(await api.saveNotificationRouting('finance.payment',{delayMinutes:20,titleTemplate:' Оплата ',bodyTemplate:'Оплата получена'}),response);
await assert.rejects(api.saveNotificationRouting('finance.payment',{delayMinutes:5}),/Сервер не подтвердил/);
console.log('PASS: notification policy acknowledgement, bulk coverage, fallback order, reminder, delay and text');

const catalog=[{type:a},{type:b}];
assert.throws(()=>api.validateNotificationRouting(catalog,[{eventType:a,enabled:true}]));
assert.throws(()=>api.validateNotificationRouting(catalog,[{eventType:a,enabled:true},{eventType:b,enabled:'false'}]));
const routing=[{eventType:a,enabled:true},{eventType:b,enabled:false}];
assert.equal(api.validateNotificationRouting(catalog,routing),routing);
response={}; await assert.rejects(api.getNotificationDeliveryRouting());
response={eventType:'__delivery__',mode:'fallback',channels:['PUSH','EMAIL']};
assert.deepEqual(await api.getNotificationDeliveryRouting(),response);
console.log('PASS: incomplete saved policies and malformed delivery configuration cannot become unchecked defaults');

// The current Core channel contract returns CHAT, not the old PUSH alias.
const chat=fs.readFileSync(new URL('../../chat/chat.js',import.meta.url),'utf8');
const channelSource=chat.slice(chat.indexOf('const DIRECT_CHANNEL_LABELS'),chat.indexOf('function renderChatSurface'));
const direct=Function(channelSource+'\nreturn {directChannelOptions,lastDirectChannel};')();
const channelOptions=direct.directChannelOptions(['CHAT','EMAIL']);
assert.deepEqual(channelOptions,[{value:'PUSH',label:'Чат'},{value:'EMAIL',label:'Email'}]);
assert.deepEqual(direct.directChannelOptions(['TELEGRAM'],{defaultPush:false}),[{value:'TELEGRAM',label:'Telegram'}]);
assert.equal(direct.lastDirectChannel([{direction:'outbound',channel:'IN_APP'}]),'PUSH');
const selection=chat.match(/const channel = channelOptions\.some\(\(option\) => option\.value === 'PUSH'\)[\s\S]*?;/)[0];
assert.equal(Function('channelOptions','previousChannel',selection+'\nreturn channel;')(channelOptions,'EMAIL'),'PUSH');
console.log('PASS actual Professional native chat option preserved with Email available, preferred over previous external channel');
