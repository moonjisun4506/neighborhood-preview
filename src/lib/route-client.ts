'use client';
import type {Coordinates} from './demo-data';
import type {TransitRoutes} from './transit';
import {RouteError,routeFresh,type WalkingRoute} from './kakao-route';
// 카카오 경로 결과는 이 브라우저 탭의 메모리에만 잠깐(최대 30분) 두고 저장소에는 쓰지 않는다.
type Value=(TransitRoutes|WalkingRoute)&{expiresAt:string};
const memory=new Map<string,Value>(),pending=new Map<string,Promise<Value>>();
const failures=new Set<string>(),listeners=new Set<()=>void>();
const emit=()=>listeners.forEach(listener=>listener());
const key=(kind:string,origin:Coordinates,destination:Coordinates)=>JSON.stringify([kind,origin.lat,origin.lng,destination.lat,destination.lng]);
function read(id:string){const hit=memory.get(id);if(hit&&!routeFresh(hit)){memory.delete(id);return undefined;}return hit;}
function store(id:string,value:Value){memory.set(id,value);while(memory.size>64)memory.delete(memory.keys().next().value!);}
export function cachedRoutes(origin:Coordinates,destination:Coordinates){return read(key('transit',origin,destination)) as TransitRoutes|undefined??null;}
async function query<T extends Value>(kind:'transit'|'walk',origin:Coordinates,destination:Coordinates,signal?:AbortSignal):Promise<T>{
  signal?.throwIfAborted();const id=key(kind,origin,destination),hit=read(id);if(hit)return hit as T;
  let task=pending.get(id);
  if(!task){
    task=(async()=>{
      const response=await fetch('/api/routes/'+kind,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({origin,destination}),signal:AbortSignal.timeout(35000)});
      let body;try{body=await response.json();}catch{throw new RouteError('NETWORK',502,'경로 응답을 읽지 못했습니다. 다시 시도해 주세요.');}
      if(!response.ok)throw new RouteError(body.code??'UPSTREAM',response.status,body.error??'카카오 경로 조회 실패');
      if(!routeFresh(body))throw new RouteError('EXPIRED',502,'경로 자료의 유효기간을 확인하지 못했습니다.');
      if(kind!=='transit'||(body.outbound?.status!=='error'&&body.inbound?.status!=='error'))store(id,body);
      failures.delete(id);return body as Value;
    })().catch(error=>{failures.add(id);throw error;}).finally(()=>{pending.delete(id);emit();});
    pending.set(id,task);failures.delete(id);emit();
  }
  const result=await task;signal?.throwIfAborted();return result as T;
}
export const fetchRoutes=(origin:Coordinates,destination:Coordinates,signal?:AbortSignal)=>query<TransitRoutes&{expiresAt:string}>('transit',origin,destination,signal);
export const fetchWalking=(origin:Coordinates,destination:Coordinates,signal?:AbortSignal)=>query<WalkingRoute>('walk',origin,destination,signal);
export type WalkingStatus={state:'idle'|'loading'}|{state:'unavailable';message?:string}|{state:'ok';route:WalkingRoute&{distanceMeters:number;seconds:number}};
export function subscribeRoutes(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};}
/** Reads this tab's walking results without calling Kakao. "idle" means it was never looked up. */
export function walkingStatus(origin:Coordinates,destination:Coordinates):WalkingStatus{
  const id=key('walk',origin,destination),hit=read(id) as WalkingRoute|undefined;
  if(hit)return hit.status==='ok'&&hit.distanceMeters!==null&&hit.seconds!==null?{state:'ok',route:hit as WalkingRoute&{distanceMeters:number;seconds:number}}:{state:'unavailable',message:hit.message};
  return pending.has(id)?{state:'loading'}:failures.has(id)?{state:'unavailable'}:{state:'idle'};
}
