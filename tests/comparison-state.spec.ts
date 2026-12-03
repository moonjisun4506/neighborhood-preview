import {test,expect} from '@playwright/test';
import {comparisonChanges,comparisonKeys,comparisonRecord,comparisonResult,comparisonParts,emptyComparisonState,compareAddress,type CompareOptions,type ComparisonData} from '../src/lib/comparison';
import {cachedPublicNearby} from '../src/lib/nearby-stations-client';
import {rentCacheTtl} from '../src/lib/rent';
import type {AddressRecord} from '../src/lib/demo-data';
const home:AddressRecord={id:'state-A',label:'집 A',address:'검증 주소',source:'kakao',coordinates:{lat:37.501,lng:126.901}};
const destination:AddressRecord={...home,id:'state-school',coordinates:{lat:37.6,lng:127}};
const options:CompareOptions={radius:2000,destination,days:20,roundTrip:true,type:'sh',month:'202611',min:'0',max:''};
test('MOCK comparison dependencies invalidate only changed facts; days and ordering do not invalidate fetched data',()=>{
  const record=comparisonResult(home,options,{facilities:[]},comparisonParts);
  expect(comparisonChanges(record,home,options)).toEqual([]);
  expect(comparisonChanges(record,home,{...options,days:22,roundTrip:false})).toEqual([]);
  expect(comparisonChanges(record,home,{...options,type:'rh'})).toEqual(['rent']);
  expect(comparisonChanges(record,home,{...options,destination:{...destination,coordinates:{lat:37.61,lng:127.01}}})).toEqual(['routes']);
  expect(comparisonChanges(undefined,{...home,id:'added'},options)).toEqual([...comparisonParts]);
  expect(comparisonChanges(record,{...home,coordinates:{lat:37.55,lng:126.9}},options)).toEqual([...comparisonParts]);
});
test('MOCK comparison owner and exact address identity isolate results and conditions',()=>{
  const state={...emptyComparisonState('user:A'),started:true,records:{[home.id]:comparisonResult(home,options,{facilities:[]},comparisonParts)}};
  expect(comparisonRecord(state,'user:A',home)).toBeDefined();expect(comparisonRecord(state,'user:B',home)).toBeUndefined();expect(comparisonRecord(state,'guest',home)).toBeUndefined();expect(comparisonRecord(state,null,home)).toBeUndefined();
  expect(comparisonRecord(state,'user:A',{...home,coordinates:{lat:37.502,lng:126.901}})).toBeUndefined();
  expect(emptyComparisonState('user:B')).toEqual({scope:'user:B',started:false,type:'sh',records:{}});
});
test('MOCK comparison expiry refreshes only expired parts without changing TTLs',()=>{
  const now=Date.now(),record=comparisonResult(home,options,{facilities:[]},comparisonParts);record.expires={routes:now+30000,nearby:now+60000,rent:now+rentCacheTtl};
  expect(rentCacheTtl).toBe(900000);expect(comparisonChanges(record,home,options,now+30001)).toEqual(['routes']);expect(comparisonChanges(record,home,options,now+60001)).toEqual(['nearby','routes']);
  expect(comparisonChanges(record,home,options,now+rentCacheTtl+1)).toEqual(['nearby','routes','rent']);
});
test('MOCK partial refresh reuses existing objects, shared nearby expiry and route cache; canceled responses never replace a snapshot',async()=>{
  const original=globalThis.fetch,calls:string[]=[];let release:()=>void=()=>{};const gate=new Promise<void>(r=>release=r);let slow=false;
  globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=new URL(String(input),'http://localhost');calls.push(url.pathname);
    const iso=new Date().toISOString();
    if(url.pathname==='/api/facilities')return Response.json({source:'kakao',origin:home.coordinates,radius:2000,category:url.searchParams.get('category'),places:[],limited:false,fetchedAt:iso});
    if(url.pathname==='/api/transit/nearby')return Response.json({provider:'public',origin:home.coordinates,radius:2000,stations:[],fetchedAt:iso});
    if(url.pathname==='/api/routes/transit'){const body=JSON.parse(String(init?.body));return Response.json({provider:'kakao',...body,outbound:{status:'ok',paths:[{id:'p',minutes:20,fare:1000,transfers:0,legs:[]}]},inbound:{status:'no_route',paths:[]},fetchedAt:iso,expiresAt:new Date(Date.now()+600000).toISOString()});}
    if(url.pathname==='/api/rent'){if(slow)await gate;return Response.json({region:{name:'검증구',code:'1'},month:'202611',type:url.searchParams.get('type'),retrievedAt:iso,statistics:{medianRent:50,count:12}});}
    if(url.pathname==='/api/noise')return Response.json({origin:home.coordinates,radius:1000,points:[],warnings:[],period:'',fetchedAt:iso,limited:false});
    throw new Error('Unexpected mock URL '+url.pathname);
  }) as typeof fetch;
  try{
    const first=await compareAddress(home,options,new AbortController().signal),record=comparisonResult(home,options,first,comparisonParts);
    expect(record.expires.nearby).toBe(cachedPublicNearby(home.coordinates!,2000)!.until);expect(record.expires.routes).toBe(Date.parse(first.routes!.expiresAt!));expect(record.expires.rent).toBe(Date.parse(first.rent!.retrievedAt)+rentCacheTtl);
    calls.length=0;const next={...options,type:'rh'},second=await compareAddress(home,next,new AbortController().signal,first,['rent']);
    expect(calls).toEqual(['/api/rent']);expect(second.facilities).toBe(first.facilities);expect(second.nearby).toBe(first.nearby);expect(second.routes).toBe(first.routes);expect(second.noise).toBe(first.noise);
    expect(second.rent!.type).toBe('rh');expect(comparisonKeys(home,{...options,days:31})).toEqual(comparisonKeys(home,options));
    slow=true;const abort=new AbortController(),pending=compareAddress(home,{...next,type:'offi'},abort.signal,second,['rent']);abort.abort();release();await expect(pending).rejects.toMatchObject({name:'AbortError'});expect(second.rent!.type).toBe('rh');
  }finally{globalThis.fetch=original;release();}
});
