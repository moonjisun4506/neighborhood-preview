'use client';
import type {Coordinates} from './demo-data';
import type {TransitRoutes} from './transit';
import {validCoordinates} from './transit';
import {RouteError,routeFresh,walkFresh,type WalkingRoute} from './kakao-route';
// 대중교통 경로는 이 탭 메모리에만 잠깐(30분) 둔다.
// 도보 경로: TMAP 결과는 서버 DB 캐시(24시간)와 이 탭의 sessionStorage에 둔다.
// 카카오 결과는 저장소에 쓰지 않고 이 탭 메모리에서만 30분 재사용한다.
type Value=(TransitRoutes|WalkingRoute)&{expiresAt:string};
const memory=new Map<string,Value>(),pending=new Map<string,Promise<Value>>();
const failures=new Map<string,string>(),peeking=new Set<string>(),peeked=new Set<string>(),listeners=new Set<()=>void>();
const emit=()=>listeners.forEach(listener=>listener());
const key=(kind:string,origin:Coordinates,destination:Coordinates)=>JSON.stringify([kind,origin.lat,origin.lng,destination.lat,destination.lng]);
const isWalk=(id:string)=>id.startsWith('["walk"');
const sessionKey='np-walk-cache-v1';let restored=false;
function restore(){if(restored)return;restored=true;try{const saved=JSON.parse(sessionStorage.getItem(sessionKey)??'{}') as Record<string,Value>;for(const [id,value] of Object.entries(saved))if(isWalk(id)&&(value as WalkingRoute).provider==='tmap'&&walkFresh(value))memory.set(id,value);}catch{}}
function persist(){try{sessionStorage.setItem(sessionKey,JSON.stringify(Object.fromEntries([...memory].filter(([id,v])=>isWalk(id)&&(v as WalkingRoute).provider==='tmap'&&walkFresh(v)))));}catch{}}
function read(id:string){restore();const hit=memory.get(id);if(hit&&!(isWalk(id)?walkFresh(hit):routeFresh(hit))){memory.delete(id);return undefined;}return hit;}
function store(id:string,value:Value){restore();memory.set(id,value);while(memory.size>200)memory.delete(memory.keys().next().value!);if(isWalk(id))persist();}
export function cachedRoutes(origin:Coordinates,destination:Coordinates){return read(key('transit',origin,destination)) as TransitRoutes|undefined??null;}
// 카카오·TMAP 공통 도보 요청 제한: 동시에 2건까지만 보내고, 두 API 모두 한도 초과·키 없음이면 잠시 새 요청을 보내지 않는다.
const walkConcurrency=2,walkPause=10*60*1000;let walkActive=0,walkBlockedUntil=0;const walkQueue:(()=>void)[]=[];
async function walkSlot<T>(run:()=>Promise<T>):Promise<T>{
  if(walkActive>=walkConcurrency)await new Promise<void>(resolve=>walkQueue.push(resolve));walkActive++;
  try{return await run();}finally{walkActive--;walkQueue.shift()?.();}
}
const walkBlocked=()=>Date.now()<walkBlockedUntil;
async function query<T extends Value>(kind:'transit'|'walk',origin:Coordinates,destination:Coordinates,signal?:AbortSignal):Promise<T>{
  signal?.throwIfAborted();const id=key(kind,origin,destination),hit=read(id);if(hit)return hit as T;
  let task=pending.get(id);
  if(!task){
    if(kind==='walk'&&walkBlocked()){failures.set(id,'QUOTA');emit();throw new RouteError('QUOTA',429,'도보 경로 호출 한도에 도달했습니다.');}
    const request=async()=>{
      if(kind==='walk'){const late=read(id);if(late)return late;if(walkBlocked())throw new RouteError('QUOTA',429,'도보 경로 호출 한도에 도달했습니다.');}
      const response=await fetch('/api/routes/'+kind,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({origin,destination}),signal:AbortSignal.timeout(35000)});
      let body;try{body=await response.json();}catch{throw new RouteError('NETWORK',502,'경로 응답을 읽지 못했습니다. 다시 시도해 주세요.');}
      if(!response.ok)throw new RouteError(body.code??'UPSTREAM',response.status,body.error??'경로 조회 실패');
      if(!(kind==='walk'?walkFresh(body):routeFresh(body)))throw new RouteError('EXPIRED',502,'경로 자료의 유효기간을 확인하지 못했습니다.');
      if(kind!=='transit'||(body.outbound?.status!=='error'&&body.inbound?.status!=='error'))store(id,body);
      return body as Value;
    };
    task=(kind==='walk'?walkSlot(request):request()).then(value=>{failures.delete(id);return value;})
      .catch(error=>{const code=error instanceof RouteError?error.code:'NETWORK';if(kind==='walk'&&(code==='QUOTA'||code==='CONFIG'))walkBlockedUntil=Date.now()+walkPause;failures.set(id,code);throw error;})
      .finally(()=>{pending.delete(id);emit();});
    pending.set(id,task);failures.delete(id);emit();
  }
  const result=await task;signal?.throwIfAborted();return result as T;
}
export const fetchRoutes=(origin:Coordinates,destination:Coordinates,signal?:AbortSignal)=>query<TransitRoutes&{expiresAt:string}>('transit',origin,destination,signal);
export const fetchWalking=(origin:Coordinates,destination:Coordinates,signal?:AbortSignal)=>query<WalkingRoute>('walk',origin,destination,signal);
/** Verified server chat results populate the existing map/list cache without a second walking request. */
export function rememberChatWalking(origin:Coordinates,results:{destination:Coordinates;route:WalkingRoute}[]){
  if(!Array.isArray(results))return;
  for(const {destination,route} of results.slice(0,3)){
    if(!validCoordinates(destination)||!route||!['kakao','tmap'].includes(route.provider)||!walkFresh(route)||route.status!=='ok'||typeof route.seconds!=='number'||!Number.isFinite(route.seconds)||route.seconds<0||typeof route.distanceMeters!=='number'||!Number.isFinite(route.distanceMeters)||route.distanceMeters<0)continue;
    const id=key('walk',origin,destination);store(id,route);failures.delete(id);
  }
  emit();
}
/** A chat question uses the same tab/server caches and deduplicated walking endpoint as list selections. */
export async function fetchChatWalking(origin:Coordinates,destination:Coordinates,signal?:AbortSignal){
  signal?.throwIfAborted();await peekWalking(origin,[destination]);signal?.throwIfAborted();
  return fetchWalking(origin,destination,signal);
}
/** Copies already-saved walking routes (server DB cache) into this tab in one request. Never calls Kakao or TMAP. */
export async function peekWalking(origin:Coordinates,destinations:Coordinates[]){
  const wanted=destinations.filter(d=>{const id=key('walk',origin,d);return !peeked.has(id)&&!pending.has(id)&&!read(id);}).slice(0,60);
  if(!wanted.length)return;const ids=wanted.map(d=>key('walk',origin,d));ids.forEach(id=>{peeked.add(id);peeking.add(id);});emit();
  try{
    const response=await fetch('/api/routes/walk/cached',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({origin,destinations:wanted}),signal:AbortSignal.timeout(15000)});
    if(response.ok){const body=await response.json() as {results?:unknown[]};wanted.forEach((_,i)=>{const value=body.results?.[i] as WalkingRoute|null|undefined;if(value&&walkFresh(value)&&!read(ids[i]))store(ids[i],value as Value);});}
  }catch{/* 캐시 확인은 선택 사항이다. 장소를 고르면 다시 조회한다. */}
  finally{ids.forEach(id=>peeking.delete(id));emit();}
}
export type WalkingStatus={state:'idle'|'loading'}|{state:'unavailable';reason?:string}|{state:'ok';route:WalkingRoute&{distanceMeters:number;seconds:number}};
export function subscribeRoutes(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};}
const straightText=(m:number)=>m>=1000?(m/1000).toFixed(1)+'km':Math.round(m)+'m';
export type WalkDisplay={state:'walk'|'pending'|'straight'|'none';text:string;checking:boolean};
/** 생활편의 카드·동네정보 요약·가까운 정류장 공통 표시 규칙.
 *  실제 조회된 도보 시간만 '도보 N분'으로 쓰고, 캐시 없음·조회 중이면 '직선 Nm'+'도보 확인 중', 실패·한도 초과면 '직선 Nm'만 둔다.
 *  직선거리를 도보 시간으로 바꾸지 않는다. */
export function walkDisplay(status:WalkingStatus,straightMeters:number|null|undefined,hasTarget=true):WalkDisplay{
  if(!hasTarget)return {state:'none',text:'정보 없음',checking:false};
  if(status.state==='ok')return {state:'walk',text:`도보 ${Math.max(1,Math.ceil(status.route.seconds/60))}분`,checking:false};
  const text=typeof straightMeters==='number'&&Number.isFinite(straightMeters)&&straightMeters>=0?'직선 '+straightText(straightMeters):'정보 없음';
  return status.state==='unavailable'?{state:'straight',text,checking:false}:{state:'pending',text,checking:true};
}
const reasons:Record<string,string>={QUOTA:'호출 한도 초과',CONFIG:'호출 한도 초과',NETWORK:'일시적 연결 오류',BUSY:'조회 중복'};
/** Reads this tab's walking results without calling any API. "idle" means it was never looked up. */
export function walkingStatus(origin:Coordinates,destination:Coordinates):WalkingStatus{
  const id=key('walk',origin,destination),hit=read(id) as WalkingRoute|undefined;
  if(hit)return hit.status==='ok'&&hit.distanceMeters!==null&&hit.seconds!==null?{state:'ok',route:hit as WalkingRoute&{distanceMeters:number;seconds:number}}:{state:'unavailable',reason:'경로 없음'};
  if(pending.has(id)||peeking.has(id))return {state:'loading'};
  const failed=failures.get(id);if(failed)return {state:'unavailable',reason:reasons[failed]};
  return walkBlocked()?{state:'unavailable',reason:'호출 한도 초과'}:{state:'idle'};
}
