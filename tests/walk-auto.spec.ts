import {test,expect} from '@playwright/test';
import {fetchWalking,peekWalking,walkDisplay,walkingStatus} from '../src/lib/route-client';
// MOCK only (no browser, no dev server): globalThis.fetch is replaced, so no Kakao/TMAP/DB request is made.
// Covers the browser-side walking client that every auto lookup (동네정보.zip 요약·버스·지하철, 생활편의 카드) goes through.
const iso=(ms:number)=>new Date(Date.now()+ms).toISOString();
const ok=(distanceMeters:number,seconds:number)=>({provider:'tmap',status:'ok',distanceMeters,seconds,fetchedAt:iso(0),expiresAt:iso(86_000_000)});
type Call={url:string;destination?:{lat:number;lng:number};origin?:{lat:number;lng:number}};
function mock(handler:(call:Call)=>Promise<Response>|Response){
  const calls:Call[]=[];const real=globalThis.fetch;
  globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{const body=init?.body?JSON.parse(String(init.body)):{};const call={url:String(input),destination:body.destination,origin:body.origin};calls.push(call);return handler(call);}) as typeof fetch;
  return {calls,walks:()=>calls.filter(c=>c.url==='/api/routes/walk'),restore:()=>{globalThis.fetch=real;}};
}
test.describe.configure({mode:'serial'});
test('MOCK display rule: real walking time only, otherwise straight line',()=>{
  expect(walkDisplay({state:'ok',route:{...ok(321,125),provider:'tmap',status:'ok'} as never},43)).toEqual({state:'walk',text:'도보 3분',checking:false});
  expect(walkDisplay({state:'loading'},43)).toEqual({state:'pending',text:'직선 43m',checking:true});
  expect(walkDisplay({state:'idle'},1234)).toEqual({state:'pending',text:'직선 1.2km',checking:true});
  expect(walkDisplay({state:'unavailable',reason:'호출 한도 초과'},364)).toEqual({state:'straight',text:'직선 364m',checking:false});
  expect(walkDisplay({state:'idle'},null,false)).toEqual({state:'none',text:'정보 없음',checking:false});
});
test('MOCK summary targets: cached facility reused, only bus + subway fetched, duplicates shared',async()=>{
  const home={lat:37.501,lng:127.001},facility={lat:37.5011,lng:127.0011},bus={lat:37.5012,lng:127.0012},subway={lat:37.5013,lng:127.0013};
  const m=mock(call=>{
    if(call.url==='/api/routes/walk/cached')return Response.json({results:[ok(130,110),null,null]});// facility already looked up in 생활편의 tab
    return Response.json(ok(200,170));
  });
  try{
    await peekWalking(home,[facility,bus,subway]);
    expect(walkingStatus(home,facility).state).toBe('ok');
    // Same route requested twice at once (summary card + 생활편의 card) → one request.
    const targets=[facility,bus,subway].filter(d=>walkingStatus(home,d).state==='idle');
    expect(targets).toEqual([bus,subway]);
    await Promise.all([...targets.map(d=>fetchWalking(home,d)),fetchWalking(home,bus)]);
    expect(m.walks()).toHaveLength(2);
    // Cache hit afterwards: no new request (tab switch / re-render).
    await fetchWalking(home,bus);await fetchWalking(home,facility);await peekWalking(home,[facility,bus,subway]);
    expect(m.walks()).toHaveLength(2);expect(m.calls.filter(c=>c.url.endsWith('/cached'))).toHaveLength(1);
    expect(walkDisplay(walkingStatus(home,bus),43).text).toBe('도보 3분');
    // Address change: another house never sees house A's result.
    const other={lat:37.6,lng:127.1};
    expect(walkingStatus(other,bus).state).toBe('idle');expect(walkDisplay(walkingStatus(other,bus),43).text).toBe('직선 43m');
  }finally{m.restore();}
});
test('MOCK visible cards: at most 2 concurrent requests, failure keeps straight line without retry',async()=>{
  const home={lat:37.502,lng:127.002},cards=[1,2,3,4].map(i=>({lat:37.502+i*1e-4,lng:127.002}));
  let active=0,peak=0;
  const m=mock(async call=>{active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,30));active--;
    return Math.abs(call.destination!.lat-cards[3].lat)<1e-9?Response.json({code:'UPSTREAM',error:'모의 실패'},{status:502}):Response.json(ok(150,100));});
  try{
    await Promise.allSettled(cards.map(d=>fetchWalking(home,d)));
    expect(peak).toBeLessThanOrEqual(2);expect(m.walks()).toHaveLength(4);
    expect(walkDisplay(walkingStatus(home,cards[0]),80).text).toBe('도보 2분');
    const failed=walkingStatus(home,cards[3]);expect(failed.state).toBe('unavailable');expect(walkDisplay(failed,80)).toEqual({state:'straight',text:'직선 80m',checking:false});
  }finally{m.restore();}
});
test('MOCK quota: no automatic repeat after Kakao·TMAP quota',async()=>{
  const home={lat:37.503,lng:127.003},a={lat:37.5031,lng:127.0031},b={lat:37.5032,lng:127.0032};
  const m=mock(()=>Response.json({code:'QUOTA',error:'카카오·TMAP 도보 호출 한도에 도달했습니다.'},{status:429}));
  try{
    await expect(fetchWalking(home,a)).rejects.toMatchObject({code:'QUOTA'});
    await expect(fetchWalking(home,b)).rejects.toMatchObject({code:'QUOTA'});// paused: not sent
    expect(m.walks()).toHaveLength(1);
    expect(walkingStatus(home,b).state).toBe('unavailable');expect(walkDisplay(walkingStatus(home,a),364).text).toBe('직선 364m');
  }finally{m.restore();}
});
