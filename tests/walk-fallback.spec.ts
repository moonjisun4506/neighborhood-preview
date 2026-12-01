import {test,expect} from '@playwright/test';
import {tmapWalk,tmapFailure} from '../src/lib/tmap-walk';
import {walkFresh} from '../src/lib/kakao-route';
// MOCK only: fetch is replaced, no real Kakao/TMAP request is made. DATABASE_URL is cleared so the in-memory cache is used.
test('MOCK TMAP pedestrian parser keeps only real distance/time',()=>{
  const now=new Date().toISOString();
  expect(tmapWalk({features:[{properties:{totalDistance:1238,totalTime:1126}},{properties:{}}]},now)).toMatchObject({provider:'tmap',status:'ok',distanceMeters:1238,seconds:1126});
  expect(walkFresh(tmapWalk({features:[{properties:{totalDistance:1,totalTime:1}}]},now))).toBe(true);
  expect(tmapWalk({features:[]},now)).toMatchObject({status:'no_route',seconds:null});
  expect(()=>tmapWalk({},now)).toThrow();
  expect(tmapFailure(429,null).code).toBe('QUOTA');
  expect(tmapFailure(400,{error:{id:'400',code:'QUOTA_EXCEEDED',message:'Quota exceeded'}}).code).toBe('QUOTA');
  expect(tmapFailure(403,{error:{message:'Invalid appKey'}}).code).toBe('AUTH');
  expect(tmapFailure(500,{}).code).toBe('UPSTREAM');
});
test('MOCK walking fallback: cache → Kakao → TMAP on Kakao quota, then stop when TMAP quota is reached',async()=>{
  const saved={db:process.env.DATABASE_URL,kakao:process.env.KAKAO_REST_API_KEY,tmap:process.env.TMAP_APP_KEY},realFetch=globalThis.fetch;
  delete process.env.DATABASE_URL;process.env.KAKAO_REST_API_KEY='test-kakao';process.env.TMAP_APP_KEY='test-tmap';
  const calls:string[]=[];let tmapQuota=false;
  globalThis.fetch=(async(input:RequestInfo|URL)=>{const url=String(input);
    if(url.includes('dapi.kakao.com/v2/routing/walk')){calls.push('kakao');return Response.json({errorType:'BadRequest',message:'API limit has been exceeded.',code:-10,msg:'API limit has been exceeded.'},{status:400});}
    if(url.includes('apis.openapi.sk.com/tmap/routes/pedestrian')){calls.push('tmap');return tmapQuota?Response.json({error:{id:'429',code:'QUOTA_EXCEEDED',message:'Quota exceeded'}},{status:429}):Response.json({features:[{properties:{totalDistance:321,totalTime:250}}]});}
    throw new Error('unexpected '+url);}) as typeof fetch;
  try{
    const {walkingRoute,peekWalks}=await import('../src/lib/walk-route.server');
    const home={lat:37.5501,lng:126.9101},a={lat:37.5511,lng:126.9111},b={lat:37.5521,lng:126.9121},c={lat:37.5531,lng:126.9131};
    expect(await peekWalks(home,[a])).toEqual([null]);
    const [first,duplicate]=await Promise.all([walkingRoute(home,a),walkingRoute(home,a)]);
    expect(first).toMatchObject({provider:'tmap',status:'ok',distanceMeters:321,seconds:250});expect(duplicate).toEqual(first);
    expect(calls).toEqual(['kakao','tmap']);// Kakao 400/-10 → TMAP, duplicate request shared
    expect(await walkingRoute(home,a)).toEqual(first);expect((await peekWalks(home,[a,b]))[0]).toEqual(first);expect(calls).toHaveLength(2);// cache hit, no API
    expect(await walkingRoute(home,b,{cacheOnly:true})).toBeNull();expect(calls).toHaveLength(2);
    await walkingRoute(home,b);expect(calls).toEqual(['kakao','tmap','tmap']);// Kakao stays blocked for today: no repeat Kakao call
    tmapQuota=true;
    await expect(walkingRoute(home,c)).rejects.toMatchObject({code:'QUOTA'});expect(calls).toHaveLength(4);
    await expect(walkingRoute(home,{lat:37.554,lng:126.914})).rejects.toMatchObject({code:'QUOTA'});expect(calls).toHaveLength(4);// both blocked: no further calls
  }finally{
    globalThis.fetch=realFetch;
    for(const [k,v] of [['DATABASE_URL',saved.db],['KAKAO_REST_API_KEY',saved.kakao],['TMAP_APP_KEY',saved.tmap]] as const){if(v===undefined)delete process.env[k];else process.env[k]=v;}
  }
});
