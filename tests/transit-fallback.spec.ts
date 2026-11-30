import {test,expect} from '@playwright/test';
import type {Zone,Conditions} from '../src/lib/recommend';
import {monthlyTransportCost} from '../src/lib/transit';
// MOCK only: fetch is replaced, so no real Kakao or ODsay request is made. DATABASE_URL is cleared (in-memory limits).
test.describe.configure({mode:'serial'});
const home={lat:37.5501,lng:126.9101},school={lat:37.5702,lng:126.9403};
type Mode='ok'|'quota'|'network'|'auth';
let kakaoMode:Mode='ok',odsayMode:'ok'|'quota'='ok';const calls:string[]=[];
const saved={db:process.env.DATABASE_URL,kakao:process.env.KAKAO_REST_API_KEY,odsay:process.env.ODSAY_SERVER_API_KEY,limit:process.env.ODSAY_DAILY_LIMIT},realFetch=globalThis.fetch;
const isOut=(x:string|null)=>Math.abs(Number(x)-home.lng)<1e-9;// outbound starts at home
const kakaoBody=(out:boolean)=>({status:'OK',properties:{landingURL:'https://map.kakao.com/x'},routes:[{properties:{totalTime:out?1800:1860,transfers:0,fare:{value:out?1500:1550}},steps:[{properties:{type:'BUS',vehicles:[{name:'7016'}]}}]}]});
const odsayBody=(out:boolean)=>({result:{searchType:0,path:[{info:{totalTime:out?31:33,payment:out?1450:1650},subPath:[{trafficType:2,sectionTime:out?25:27,lane:[{busNo:'7022'}],startName:'출발',endName:'도착'}]}]}});
test.beforeAll(()=>{
  delete process.env.DATABASE_URL;process.env.KAKAO_REST_API_KEY='test-kakao';process.env.ODSAY_SERVER_API_KEY='test-odsay';
  globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{const url=String(input);
    if(url.includes('dapi.kakao.com/v2/routing/publictraffic')){calls.push('kakao');const out=isOut(new URL(url).searchParams.get('start_x'));
      if(kakaoMode==='network')throw new TypeError('network down');
      if(kakaoMode==='quota')return Response.json({errorType:'BadRequest',message:'API limit has been exceeded.',code:-10,msg:'API limit has been exceeded.'},{status:400});
      if(kakaoMode==='auth')return Response.json({msg:'unauthorized'},{status:401});
      return Response.json(kakaoBody(out));}
    if(url.includes('api.odsay.com/v1/api/searchPubTransPathT')){calls.push('odsay');const out=isOut(new URLSearchParams(String(init?.body)).get('SX'));
      return odsayMode==='quota'?Response.json({error:[{code:'429',message:'daily quota exceeded'}]}):Response.json(odsayBody(out));}
    throw new Error('unexpected '+url);}) as typeof fetch;
});
test.afterAll(()=>{globalThis.fetch=realFetch;for(const [k,v] of [['DATABASE_URL',saved.db],['KAKAO_REST_API_KEY',saved.kakao],['ODSAY_SERVER_API_KEY',saved.odsay],['ODSAY_DAILY_LIMIT',saved.limit]] as const){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
const mod=()=>import('../src/lib/transit-route.server');
test.beforeEach(async()=>{(await mod()).resetTransitRouteState();calls.length=0;kakaoMode='ok';odsayMode='ok';delete process.env.ODSAY_DAILY_LIMIT;});

test('MOCK Kakao works: no ODsay call, separate one-way fares, cache reused',async()=>{
  const {transitRoutes}=await mod();
  const routes=await transitRoutes(home,school);
  expect(routes.provider).toBe('kakao');expect(routes.inboundProvider).toBeUndefined();
  expect(routes.outbound.paths[0].fare).toBe(1500);expect(routes.inbound.paths[0].fare).toBe(1550);// 오는 편 요금을 가는 편과 같다고 가정하지 않음
  expect(calls).toEqual(['kakao','kakao']);
  const again=await transitRoutes(home,school);expect(again.outbound).toEqual(routes.outbound);expect(calls).toEqual(['kakao','kakao']);// cache, no new call
  expect(monthlyTransportCost(routes.outbound.paths[0].fare,routes.inbound.paths[0].fare,20,true)).toBe((1500+1550)*20);
  expect(monthlyTransportCost(routes.outbound.paths[0].fare,null,20,true)).toBeNull();// missing fare is never shown as 0원
});
test('MOCK temporary Kakao network error does not switch to ODsay',async()=>{
  const {transitRoutes}=await mod();kakaoMode='network';
  await expect(transitRoutes(home,school)).rejects.toMatchObject({code:'NETWORK'});expect(calls).toEqual(['kakao']);
});
test('MOCK Kakao key/permission problem without a server ODsay key asks the caller to fall back (no ODsay call)',async()=>{
  const {transitRoutes}=await mod();kakaoMode='auth';delete process.env.ODSAY_SERVER_API_KEY;
  try{await expect(transitRoutes(home,school)).rejects.toMatchObject({code:'KAKAO_UNAVAILABLE'});expect(calls).toEqual(['kakao']);}
  finally{process.env.ODSAY_SERVER_API_KEY='test-odsay';}
});
test('MOCK Kakao quota (400/-10) switches to ODsay with each direction’s own fare; Kakao is not called again today',async()=>{
  const {transitRoutes}=await mod();kakaoMode='quota';
  const routes=await transitRoutes(home,school);
  expect(routes.provider).toBe('odsay');expect(calls).toEqual(['kakao','odsay','odsay']);// inbound skips Kakao: already blocked
  expect(routes.outbound.paths[0]).toMatchObject({fare:1450,minutes:31});expect(routes.inbound.paths[0]).toMatchObject({fare:1650,minutes:33});
  expect(monthlyTransportCost(routes.outbound.paths[0].fare,routes.inbound.paths[0].fare,20,true)).toBe((1450+1650)*20);
  await transitRoutes(home,school);expect(calls).toHaveLength(3);// cache
  await transitRoutes(home,{lat:37.58,lng:126.95});expect(calls.slice(3)).toEqual(['odsay','odsay']);// Kakao stays blocked
});
test('MOCK ODsay quota: no further ODsay requests (and Kakao still blocked)',async()=>{
  const {transitRoutes}=await mod();kakaoMode='quota';odsayMode='quota';
  await expect(transitRoutes(home,school)).rejects.toMatchObject({code:'QUOTA'});const made=calls.length;
  expect(calls.filter(c=>c==='odsay')).toHaveLength(1);
  await expect(transitRoutes(home,{lat:37.59,lng:126.96})).rejects.toMatchObject({code:'QUOTA'});expect(calls).toHaveLength(made);// nothing called
});
test('MOCK ODsay is conservative: default 100/day, and a lower configured cap stops calls without contacting ODsay',async()=>{
  const {transitRoutes,transitDailyLimit}=await mod();expect(transitDailyLimit().odsay).toBe(100);
  process.env.ODSAY_DAILY_LIMIT='3';kakaoMode='quota';
  await transitRoutes(home,school);expect(calls.filter(c=>c==='odsay')).toHaveLength(2);
  const r=await transitRoutes(home,{lat:37.6,lng:126.97});// 3rd call allowed, 4th (inbound) over the cap
  expect(r.outbound.status).toBe('ok');expect(r.inbound).toMatchObject({status:'error',code:'QUOTA'});expect(calls.filter(c=>c==='odsay')).toHaveLength(3);
  await expect(transitRoutes(home,{lat:37.61,lng:126.98})).rejects.toMatchObject({code:'QUOTA'});expect(calls.filter(c=>c==='odsay')).toHaveLength(3);
});
test('MOCK AI 동네 추천 uses the same fallback and at most 3 ODsay calls per zone',async()=>{
  const {verifyZone}=await import('../src/lib/recommend.server');kakaoMode='quota';
  const destination={label:'학교',address:'학교 주소',coordinates:school};
  const zone:Zone={code:'1141058500',name:'검증동',district:'서대문구',cells:[home],spacing:800,centroid:home,hull:[home],straightKm:1,anchors:(['center','north','east','south','west'] as const).map((role,j)=>({id:'a'+j,role,name:'기준점'+j,address:'주소',coordinates:{lat:home.lat+j*.001,lng:home.lng},source:'residential' as const}))};
  const c:Conditions={destination,destinationQuery:'학교',mode:'transit',maxMinutes:40,destinationRequired:true,facilities:[],count:3,unsupported:[]};
  const result=await verifyZone(zone,c,new AbortController().signal);
  const checks=result.anchors.map(a=>a.checks.find(x=>x.key==='destination')!);
  expect(checks.filter(x=>x.detail?.startsWith('ODsay 대중교통 최단 경로'))).toHaveLength(3);
  expect(checks.filter(x=>x.status==='ok')).toHaveLength(3);expect(checks.every(x=>x.status==='ok'||x.status==='quota')).toBe(true);
  expect(calls.filter(c=>c==='odsay')).toHaveLength(3);
});
