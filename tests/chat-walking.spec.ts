import {test,expect} from '@playwright/test';
import {answerWalkingQuestion,walkingIntent} from '../src/lib/chat-walking';
import {fetchChatWalking,walkingStatus} from '../src/lib/route-client';
import type {FacilityPlace} from '../src/lib/facilities';
import type {WalkingRoute} from '../src/lib/kakao-route';
import {RouteError} from '../src/lib/kakao-route';
const origin={lat:37.55,lng:126.91};
const place=(id:string,step:number):FacilityPlace=>({id,name:'편의점 '+id,category:'convenience',categoryName:'편의점',address:'주소',jibunAddress:'주소',coordinates:{lat:origin.lat+step,lng:origin.lng},distanceMeters:999});
const route=(seconds=240):WalkingRoute=>({provider:'tmap',status:'ok',seconds,distanceMeters:260,fetchedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+3600000).toISOString()});

test('MOCK chat walking intent: straight nearest versus explicit walking comparison; unrelated questions do not query',async()=>{
  for(const question of ['가장 가까운 편의점 어디야?','근처 카페까지 걸어서 몇 분이야?','가장 가까운 지하철역까지 얼마나 걸려?','주변 다이소 중 어디가 제일 가까워?','가장 가까운 버스정류장 알려줘.'])expect(walkingIntent(question)).toMatchObject({byWalk:false});
  expect(walkingIntent('도보 기준으로 가장 가까운 편의점은?')).toMatchObject({byWalk:true});
  expect(walkingIntent('가장 가까운 편의점은 도보 시간 기준으로 알려줘')).toMatchObject({byWalk:true});
  expect(walkingIntent('근처 공원 소음은 어때?')).toBeNull();
  let calls=0;expect(await answerWalkingQuestion('소음 알려줘',origin,[],[],async()=>{calls++;return route();})).toBeNull();expect(calls).toBe(0);
  const hospital={...place('hospital',.001),category:'medical' as const,categoryName:'병원',name:'검증 의원'};
  expect((await answerWalkingQuestion('가장 가까운 약국은?',origin,[hospital],[],async()=>{calls++;return route();}))?.places).toEqual([]);expect(calls).toBe(0);
});
test('MOCK chat walking: existing cache makes no live call; a miss queries once and shares results with map/list',async()=>{
  const real=globalThis.fetch;const live:unknown[]=[];const peeks:unknown[]=[];
  globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{const body=JSON.parse(init?.body as string);if(String(input).endsWith('/cached')){peeks.push(body);return Response.json({results:body.destinations.map((d:{lat:number})=>d.lat===37.5501?route():null)});}live.push(body);return Response.json(route(180));}) as typeof fetch;
  try{
    const cached=place('cached',.0001),fresh=place('fresh',.0002);
    const answer=await answerWalkingQuestion('가장 가까운 편의점 어디야?',origin,[fresh,cached],[],d=>fetchChatWalking(origin,d));
    expect(answer?.reply).toContain('도보 4분 · 260m');expect(live).toHaveLength(0);expect(peeks).toHaveLength(1);
    const [a,b]=await Promise.all([fetchChatWalking(origin,fresh.coordinates),fetchChatWalking(origin,fresh.coordinates)]);
    expect(a).toEqual(b);expect(live).toHaveLength(1);expect(walkingStatus(origin,fresh.coordinates)).toMatchObject({state:'ok',route:{seconds:180}});
    await fetchChatWalking(origin,fresh.coordinates);expect(live).toHaveLength(1);
  }finally{globalThis.fetch=real;}
});
test('MOCK chat walking: nearest uses one candidate; walking comparison caps at three and does not claim fastest on failure',async()=>{
  const candidates=[place('a',.001),place('b',.002),place('c',.003),place('d',.004)];const calls:string[]=[];
  const lookup=async(d:{lat:number})=>{calls.push(String(d.lat));return route(d.lat===candidates[0].coordinates.lat?300:120);};
  const straight=await answerWalkingQuestion('가장 가까운 편의점 어디야?',origin,candidates,[],lookup);expect(straight?.places[0].id).toBe('a');expect(calls).toHaveLength(1);
  calls.length=0;const walk=await answerWalkingQuestion('도보 기준 가장 가까운 편의점은?',origin,candidates,[],lookup);expect(calls).toHaveLength(3);expect(walk?.places[0].id).toBe('b');expect(walk?.reply).toContain('후보 3곳 중');
  const partial=await answerWalkingQuestion('도보 기준 가장 가까운 편의점은?',origin,candidates,[],async d=>{if(d.lat===candidates[0].coordinates.lat)throw Error('mock failure');return route();});
  expect(partial?.reply).toContain('가장 빠른 곳이라고 단정할 수 없어요');expect(partial?.reply).toContain('📍 직선거리 약');expect(partial?.reply).toContain('현재 도보 시간은 확인할 수 없어요');
  const failed=await answerWalkingQuestion('가장 가까운 편의점 어디야?',origin,candidates,[],async()=>null);expect(failed?.reply).not.toContain('🚶');expect(failed?.reply).toContain('직선거리 약');
});
test('MOCK chat walking: subway/bus use the same transit results and aborted questions do not request routes',async()=>{
  const stations=[{id:'s',name:'지하철역',kind:'subway' as const,coordinates:origin,distanceMeters:0,lineName:null,arsId:null},{id:'b',name:'버스정류장',kind:'bus' as const,coordinates:origin,distanceMeters:0,lineName:null,arsId:null}];
  expect((await answerWalkingQuestion('가장 가까운 지하철역은?',origin,[],stations,async()=>route()))?.places[0].id).toBe('s');
  expect((await answerWalkingQuestion('가장 가까운 버스정류장은?',origin,[],stations,async()=>route()))?.places[0].id).toBe('b');
  const abort=new AbortController();abort.abort();let calls=0;await expect(answerWalkingQuestion('가장 가까운 편의점은?',origin,[place('x',.001)],[],async()=>{calls++;return route();},abort.signal)).rejects.toThrow();expect(calls).toBe(0);
});
test('MOCK chat walking endpoint failure reports straight distance without guessed minutes',async()=>{
  const real=globalThis.fetch;let calls=0;
  globalThis.fetch=(async(input:RequestInfo|URL)=>{if(String(input).endsWith('/cached'))return Response.json({results:[null]});calls++;return Response.json({code:'NETWORK',error:'mock failure'},{status:502});}) as typeof fetch;
  try{
    const answer=await answerWalkingQuestion('가장 가까운 편의점은?',origin,[place('failure',.0003)],[],d=>fetchChatWalking(origin,d));
    expect(calls).toBe(1);expect(answer?.reply).toContain('📍 직선거리 약');expect(answer?.reply).toContain('현재 도보 시간은 확인할 수 없어요');expect(answer?.reply).not.toContain('🚶');
  }finally{globalThis.fetch=real;}
});
test('MOCK chat walking distinguishes authentication, configuration, quota, network and upstream failures',async()=>{
  for(const code of ['AUTH','CONFIG','QUOTA','NETWORK','UPSTREAM','BUSY']){
    const answer=await answerWalkingQuestion('가장 가까운 편의점은?',origin,[place('failure-'+code,.001)],[],async()=>{throw new RouteError(code,503,'mock failure');});
    expect(answer?.errors).toEqual([{placeId:'failure-'+code,code}]);expect(answer?.reply).toContain('직선거리 약');expect(answer?.reply).not.toContain('🚶');expect(answer?.sources).toHaveLength(1);
  }
  const noRoute=await answerWalkingQuestion('가장 가까운 편의점은?',origin,[place('no-route',.001)],[],async()=>({...route(),status:'no_route',seconds:null,distanceMeters:null}));
  expect(noRoute?.errors[0].code).toBe('NO_ROUTE');expect(noRoute?.reply).toContain('제공사가 보행 경로를 찾지 못함');
});
