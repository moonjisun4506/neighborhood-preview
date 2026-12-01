import {neon} from '@neondatabase/serverless';
import type {Coordinates} from './demo-data';
import type {TransitDirection,TransitRoutes} from './transit';
import {RouteError,routeTtl} from './kakao-route';
import {kakaoDirection} from './kakao-route.server';
import {callOdsay,normalizeDirection,OdsayError} from './odsay.server';
// 대중교통 경로 우선순위: ① 이 서버의 캐시(30분) → ② 카카오 대중교통 → ③ ODsay(서버 키가 있을 때만).
// 카카오가 한도 초과이거나 키·권한 문제로 쓸 수 없을 때만 ODsay로 넘어간다. 네트워크·일시 오류는 그대로 알린다(ODsay 한도를 쓰지 않음).
// 캐시: 카카오·ODsay 모두 저장 허용 범위가 명확하지 않아 DB에 쓰지 않고, 이 서버 인스턴스 메모리에만 30분 둔다.
// 호출 제한: 기존 np_tmap_daily(namespace='transit')에 제공사별 하루 호출 수와 차단 여부만 기록한다(경로 결과는 저장하지 않음).
// ODsay는 계정 할당량을 확인하지 못해 보수적으로 하루 100건(ODSAY_DAILY_LIMIT로 조정)만 허용하고, 한도 응답을 받으면 그날 다시 부르지 않는다.
export type TransitProvider='kakao'|'odsay';
const positive=(v:string|undefined,fallback:number)=>{const n=Number(v);return Number.isInteger(n)&&n>0?n:fallback;};
export const transitDailyLimit=():Record<TransitProvider,number>=>({kakao:positive(process.env.KAKAO_TRANSIT_DAILY_LIMIT,1000),odsay:positive(process.env.ODSAY_DAILY_LIMIT,100)});
export const odsayServerConfigured=()=>!!process.env.ODSAY_SERVER_API_KEY?.trim();
const sqlClient=()=>process.env.DATABASE_URL?neon(process.env.DATABASE_URL):null;
type Sql=NonNullable<ReturnType<typeof sqlClient>>;
const kstDay=()=>new Date(Date.now()+9*3600_000).toISOString().slice(0,10);
const nextKstMidnight=()=>Date.parse(kstDay()+'T00:00:00+09:00')+24*3600_000;
async function safe<T>(sql:Sql|null,run:(sql:Sql)=>Promise<T>,fallback:T):Promise<T>{if(!sql)return fallback;try{return await run(sql);}catch{return fallback;}}
const blockedUntil=new Map<TransitProvider,number>(),used=new Map<string,number>();
export async function transitBlocked(provider:TransitProvider){
  if(Date.now()<(blockedUntil.get(provider)??0))return true;
  const rows=await safe(sqlClient(),s=>s`SELECT blocked FROM np_tmap_daily WHERE namespace='transit' AND day=${kstDay()}::date AND kind=${provider}`,[] as Record<string,unknown>[]);
  if(rows[0]?.blocked){blockedUntil.set(provider,nextKstMidnight());return true;}return false;
}
export async function blockTransit(provider:TransitProvider){
  blockedUntil.set(provider,nextKstMidnight());
  await safe(sqlClient(),s=>s`INSERT INTO np_tmap_daily(namespace,day,kind,used,blocked) VALUES('transit',${kstDay()}::date,${provider},0,true) ON CONFLICT(namespace,day,kind) DO UPDATE SET blocked=true`,undefined);
}
/** Reserves `count` calls for today (KST) under the provider's daily cap; at the cap the provider is blocked for the day. */
export async function reserveTransit(provider:TransitProvider,count=1){
  const limit=transitDailyLimit()[provider],local=provider+kstDay(),next=(used.get(local)??0)+count,sql=sqlClient();
  const ok=sql?await safe(sql,async s=>(await s`INSERT INTO np_tmap_daily(namespace,day,kind,used) VALUES('transit',${kstDay()}::date,${provider},${count}) ON CONFLICT(namespace,day,kind) DO UPDATE SET used=np_tmap_daily.used+${count} WHERE np_tmap_daily.used+${count}<=${limit} AND NOT np_tmap_daily.blocked RETURNING used`).length>0,next<=limit):next<=limit;
  if(ok)used.set(local,next);else await blockTransit(provider);return ok;
}
type Cached={provider:TransitProvider;direction:TransitDirection;until:number};
const cache=new Map<string,Cached>(),pending=new Map<string,Promise<{provider:TransitProvider;direction:TransitDirection}>>();
const dirKey=(s:Coordinates,e:Coordinates,only?:TransitProvider)=>JSON.stringify([only??'auto',s.lat,s.lng,e.lat,e.lng]);
async function odsayDirection(start:Coordinates,end:Coordinates):Promise<TransitDirection>{
  if(!odsayServerConfigured())throw new RouteError('KAKAO_UNAVAILABLE',503,'카카오 대중교통을 이용할 수 없고 서버에서 쓸 대체 경로(ODsay) 키가 없습니다.');
  if(await transitBlocked('odsay')||!await reserveTransit('odsay'))throw new RouteError('QUOTA',429,'카카오·ODsay 대중교통 호출 한도에 도달했습니다. 오늘은 새 경로를 조회하지 않습니다.');
  try{const response=await callOdsay('searchPubTransPathT',{SX:String(start.lng),SY:String(start.lat),EX:String(end.lng),EY:String(end.lat),OPT:'0',SearchType:'0',SearchPathType:'0'},new AbortController().signal);return normalizeDirection(response.result,response.emptyCode);}
  catch(error){if(error instanceof OdsayError){if(error.code==='QUOTA')await blockTransit('odsay');throw new RouteError(error.code,error.status,error.message);}throw error;}
}
/**
 * One direction with the shared fallback. `allowOdsay` lets a caller (e.g. 동네 추천) cap its own ODsay use;
 * `only:'odsay'` keeps the existing ODsay-only mode (NEXT_PUBLIC_TRANSIT_ROUTE_PROVIDER=odsay) under the same cache and limits.
 */
export async function transitDirection(start:Coordinates,end:Coordinates,options:{allowOdsay?:()=>boolean;only?:'odsay'}={}):Promise<{provider:TransitProvider;direction:TransitDirection}>{
  const id=dirKey(start,end,options.only),hit=cache.get(id);if(hit&&hit.until>Date.now())return {provider:hit.provider,direction:hit.direction};if(hit)cache.delete(id);
  const existing=pending.get(id);if(existing)return existing;
  const task=(async()=>{
    let kakaoUnavailable:RouteError|null=null;
    if(options.only!=='odsay'){
      if(await transitBlocked('kakao'))kakaoUnavailable=new RouteError('QUOTA',429,'카카오 대중교통 호출 한도에 도달했습니다.');
      else if(!await reserveTransit('kakao'))kakaoUnavailable=new RouteError('QUOTA',429,'카카오 대중교통 일일 호출 한도에 도달했습니다.');
      else try{return {provider:'kakao' as const,direction:await kakaoDirection(start,end)};}
      catch(error){
        if(!(error instanceof RouteError))throw error;
        if(error.code==='QUOTA'){await blockTransit('kakao');kakaoUnavailable=error;}
        else if(error.code==='AUTH'||error.code==='CONFIG')kakaoUnavailable=error;
        else throw error;// 일시적 오류: ODsay로 넘기지 않는다
      }
    }
    if(options.allowOdsay&&!options.allowOdsay())throw kakaoUnavailable??new RouteError('QUOTA',429,'대체 경로 호출 한도에 도달했습니다.');
    return {provider:'odsay' as const,direction:await odsayDirection(start,end)};
  })().then(value=>{if(value.direction.status!=='error'){cache.set(id,{...value,until:Date.now()+routeTtl});while(cache.size>500)cache.delete(cache.keys().next().value!);}return value;}).finally(()=>pending.delete(id));
  pending.set(id,task);return task;
}
/** 캐시만 확인한다(외부 호출·한도 사용 없음). 종합 질문처럼 경로 조회까지는 필요 없는 곳에서 쓴다. */
export function cachedTransitDirection(start:Coordinates,end:Coordinates,options:{only?:'odsay'}={}):{provider:TransitProvider;direction:TransitDirection}|null{
  const hit=cache.get(dirKey(start,end,options.only));return hit&&hit.until>Date.now()?{provider:hit.provider,direction:hit.direction}:null;
}
/** 가는 편·오는 편을 따로 조회한다. 오는 편 요금이 가는 편과 같다고 가정하지 않는다. */
export async function transitRoutes(origin:Coordinates,destination:Coordinates,options:{only?:'odsay'}={}):Promise<TransitRoutes>{
  const fetchedAt=new Date().toISOString();
  const outbound=await transitDirection(origin,destination,options);
  let inbound:{provider:TransitProvider;direction:TransitDirection};
  try{inbound=await transitDirection(destination,origin,options);}
  catch(error){inbound={provider:outbound.provider,direction:{status:'error',paths:[],code:error instanceof RouteError?error.code:'UPSTREAM',message:error instanceof Error?error.message:'오는 편 경로 조회 실패'}};}
  return {provider:outbound.provider,...(inbound.provider!==outbound.provider?{inboundProvider:inbound.provider}:{}),origin,destination,outbound:outbound.direction,inbound:inbound.direction,fetchedAt,expiresAt:new Date(Date.parse(fetchedAt)+routeTtl).toISOString()};
}
/** Test helper: clears this instance's transit cache, in-flight requests and in-memory limits (DB is untouched). */
export function resetTransitRouteState(){cache.clear();pending.clear();blockedUntil.clear();used.clear();}
