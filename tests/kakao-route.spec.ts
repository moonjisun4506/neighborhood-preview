import {test,expect} from '@playwright/test';
import {kakaoTransitDirection,kakaoWalk,kakaoLink,kakaoFailure,routeFresh,walkFresh,RouteError} from '../src/lib/kakao-route';
// 카카오 응답 모양은 my-area에서 쓰는 필드(status, routes[].properties, steps[].properties, route.properties)만 사용한다.
test('MOCK Kakao transit: fastest first, fare/transfer/lines kept, walking steps not shown as rides',()=>{
  const body={status:'OK',properties:{landingURL:'https://map.kakao.com/?map_type=TYPE_MAP&target=traffic'},routes:[
    {properties:{totalTime:1500,transfers:1,fare:{value:1550},type:'BUS_SUBWAY'},steps:[{properties:{type:'WALK'}},{properties:{type:'SUBWAY',vehicles:[{name:'2호선'}]}},{properties:{type:'BUS',vehicles:[{name:'7024'},{name:'7024'},{name:'7737'}]}}]},
    {properties:{totalTime:840,transfers:0,fare:{value:1500},type:'BUS'},steps:[{properties:{type:'BUS',vehicles:[{name:'7024'}]}}]}
  ]};
  const d=kakaoTransitDirection(body);
  expect(d.status).toBe('ok');expect(d.paths.map(p=>p.minutes)).toEqual([14,25]);
  expect(d.paths[0]).toMatchObject({fare:1500,transfers:0});
  expect(d.paths[1].legs.map(l=>[l.mode,l.lines])).toEqual([['subway',['2호선']],['bus',['7024','7737']]]);
  expect(d.landingUrl).toContain('map.kakao.com');
});
test('MOCK Kakao transit: no-route statuses become friendly messages, broken bodies throw',()=>{
  expect(kakaoTransitDirection({status:'NO_RESULTS'})).toMatchObject({status:'no_route',code:'NO_RESULTS'});
  expect(kakaoTransitDirection({status:'EQUAL_POINTS'}).message).toContain('같은 위치');
  expect(()=>kakaoTransitDirection({status:'OK',routes:'x'})).toThrow(RouteError);
  expect(kakaoTransitDirection({status:'OK',routes:[{properties:{totalTime:'?',fare:{value:-1}}}]}).paths[0]).toMatchObject({minutes:null,fare:null,transfers:null,legs:[]});
});
test('MOCK Kakao walk and link safety',()=>{
  const now=new Date().toISOString();
  expect(kakaoWalk({status:'OK',route:{properties:{totalDistance:230,totalTime:200}}},now)).toMatchObject({provider:'kakao',status:'ok',distanceMeters:230,seconds:200});
  expect(kakaoWalk({status:'TOO_FAR_AWAY'},now)).toMatchObject({status:'no_route',seconds:null});
  expect(walkFresh(kakaoWalk({status:'OK',route:{properties:{totalDistance:1,totalTime:1}}},now))).toBe(true);
  expect(routeFresh({expiresAt:new Date(Date.now()-1000).toISOString()})).toBe(false);
  expect(kakaoLink('javascript:alert(1)')).toBeNull();expect(kakaoLink('https://evil.example/kakao.com')).toBeNull();expect(kakaoLink('https://map.kakao.com/x')).toContain('map.kakao.com');
});
test('MOCK Kakao quota: HTTP 400 code -10 is reported as QUOTA, not a generic upstream error',()=>{
  expect(kakaoFailure(400,{errorType:'BadRequest',message:'API limit has been exceeded.',code:-10,msg:'API limit has been exceeded.'})).toMatchObject({code:'QUOTA',status:429});
  expect(kakaoFailure(429,null).code).toBe('QUOTA');
  expect(kakaoFailure(401,{code:-401}).code).toBe('AUTH');
  expect(kakaoFailure(400,{code:-2,msg:'invalid'}).code).toBe('UPSTREAM');
});
test('MOCK route API rejects cross-site requests and coordinates outside Korea',async({request,baseURL})=>{
  const origin=new URL(baseURL!).origin;
  expect((await request.post('/api/routes/transit',{headers:{Origin:'https://evil.example'},data:{origin:{lat:37.5,lng:127},destination:{lat:37.6,lng:127}}})).status()).toBe(403);
  const outside=await request.post('/api/routes/walk',{headers:{Origin:origin},data:{origin:{lat:0,lng:0},destination:{lat:37.6,lng:127}}});
  expect(outside.status()).toBe(400);
});
