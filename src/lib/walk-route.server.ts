import {neon} from '@neondatabase/serverless';
import {createHash,randomUUID} from 'node:crypto';
import type {Coordinates} from './demo-data';
import {RouteError,walkFresh,type WalkingRoute} from './kakao-route';
import {kakaoWalking} from './kakao-route.server';
import {tmapFailure,tmapWalk} from './tmap-walk';
// 도보 경로 우선순위: ① 저장된 캐시(24시간) → ② 카카오 도보 → ③ TMAP 보행자.
// 카카오가 한도 초과(400/-10·429)이거나 키·권한이 없을 때만 TMAP으로 넘어간다. 네트워크 오류는 일시적 오류로 그대로 알린다.
// TMAP 결과만 기존 np_tmap_cache 테이블(id·content jsonb·expires_at, id는 'walk:' 접두사)에 24시간 저장한다.
// 카카오 결과는 약관(운영정책 제5조 제20호: 사용자 경험 개선 목적·최신 데이터 유지)상 DB 영속 저장이 확인되지 않아 저장하지 않고,
// 이 서버 인스턴스 메모리에서만 30분 동안 재사용한다.
// 일일 호출 수·차단 여부는 기존 np_tmap_daily(namespace='walk')에, 동시 중복 호출 방지는 np_tmap_locks에 둔다. 새 테이블·삭제 마이그레이션 없음.
// DATABASE_URL이 없거나 DB가 응답하지 않으면 같은 규칙을 이 서버 인스턴스 메모리에서만 적용한다.
type Provider='kakao'|'tmap';
const dailyLimit:Record<Provider,number>={kakao:1000,tmap:1000};
const cacheId=(o:Coordinates,d:Coordinates)=>'walk:'+createHash('sha256').update(JSON.stringify([o.lat,o.lng,d.lat,d.lng])).digest('hex');
const sqlClient=()=>process.env.DATABASE_URL?neon(process.env.DATABASE_URL):null;
type Sql=NonNullable<ReturnType<typeof sqlClient>>;
const kstDay=()=>new Date(Date.now()+9*3600_000).toISOString().slice(0,10);
const nextKstMidnight=()=>Date.parse(kstDay()+'T00:00:00+09:00')+24*3600_000;
/** DB is a cache and quota guard, never a hard dependency: a DB failure falls back to instance memory. */
async function safe<T>(sql:Sql|null,run:(sql:Sql)=>Promise<T>,fallback:T):Promise<T>{if(!sql)return fallback;try{return await run(sql);}catch{return fallback;}}
const memory=new Map<string,WalkingRoute>(),blockedUntil=new Map<Provider,number>(),used=new Map<string,number>();
const pending=new Map<string,Promise<WalkingRoute|null>>();
// 개발 환경에서만 캐시 적중·미적중을 남긴다(좌표·주소·키는 남기지 않는다).
const devLog=(event:'hit'|'miss'|'shared'|'live')=>{if(process.env.NODE_ENV==='development')console.debug('[walk-cache] '+event);};

async function readCache(sql:Sql|null,ids:string[]):Promise<Map<string,WalkingRoute>>{
  const found=new Map<string,WalkingRoute>();
  for(const id of ids){const hit=memory.get(id);if(hit&&walkFresh(hit))found.set(id,hit);else if(hit)memory.delete(id);}
  const missing=ids.filter(id=>!found.has(id));if(!missing.length)return found;
  const rows=await safe(sql,s=>s`SELECT id,content FROM np_tmap_cache WHERE id = ANY(${missing}) AND expires_at>now()`,[] as Record<string,unknown>[]);
  for(const row of rows){const value=row.content as WalkingRoute;if(value&&value.provider==='tmap'&&walkFresh(value))found.set(String(row.id),value);}
  return found;
}
async function writeCache(sql:Sql|null,id:string,value:WalkingRoute){
  memory.set(id,value);while(memory.size>2000)memory.delete(memory.keys().next().value!);
  if(value.provider!=='tmap')return;// 카카오 결과는 DB에 쓰지 않는다
  await safe(sql,async s=>{await s`DELETE FROM np_tmap_cache WHERE id LIKE 'walk:%' AND expires_at<=now()`;await s`INSERT INTO np_tmap_cache(id,content,expires_at) VALUES(${id},${JSON.stringify(value)}::jsonb,${value.expiresAt}) ON CONFLICT(id) DO UPDATE SET content=EXCLUDED.content,expires_at=EXCLUDED.expires_at`;},undefined);
}
async function isBlocked(sql:Sql|null,provider:Provider){
  if(Date.now()<(blockedUntil.get(provider)??0))return true;
  const rows=await safe(sql,s=>s`SELECT blocked FROM np_tmap_daily WHERE namespace='walk' AND day=${kstDay()}::date AND kind=${provider}`,[] as Record<string,unknown>[]);
  if(rows[0]?.blocked){blockedUntil.set(provider,nextKstMidnight());return true;}return false;
}
async function block(sql:Sql|null,provider:Provider){
  blockedUntil.set(provider,nextKstMidnight());
  await safe(sql,s=>s`INSERT INTO np_tmap_daily(namespace,day,kind,used,blocked) VALUES('walk',${kstDay()}::date,${provider},0,true) ON CONFLICT(namespace,day,kind) DO UPDATE SET blocked=true`,undefined);
}
/** Common request limit for both providers: reserve one call for today (KST) or report the limit as reached. */
async function reserve(sql:Sql|null,provider:Provider){
  const local=provider+kstDay(),count=(used.get(local)??0)+1;
  const ok=sql?await safe(sql,async s=>(await s`INSERT INTO np_tmap_daily(namespace,day,kind,used) VALUES('walk',${kstDay()}::date,${provider},1) ON CONFLICT(namespace,day,kind) DO UPDATE SET used=np_tmap_daily.used+1 WHERE np_tmap_daily.used<${dailyLimit[provider]} AND NOT np_tmap_daily.blocked RETURNING used`).length>0,count<=dailyLimit[provider]):count<=dailyLimit[provider];
  if(ok)used.set(local,count);else await block(sql,provider);return ok;
}
async function tmapCall(start:Coordinates,end:Coordinates):Promise<WalkingRoute>{
  const key=process.env.TMAP_APP_KEY?.trim();if(!key)throw new RouteError('CONFIG',503,'TMAP 키가 설정되지 않았습니다.');
  let response:Response;
  try{response=await fetch('https://apis.openapi.sk.com/tmap/routes/pedestrian?version=1',{method:'POST',headers:{appKey:key,accept:'application/json','Content-Type':'application/json'},cache:'no-store',signal:AbortSignal.timeout(15000),
    body:JSON.stringify({startX:String(start.lng),startY:String(start.lat),endX:String(end.lng),endY:String(end.lat),startName:encodeURIComponent('출발지'),endName:encodeURIComponent('도착지'),reqCoordType:'WGS84GEO',resCoordType:'WGS84GEO'})});}
  catch{throw new RouteError('NETWORK',502,'TMAP 연결이 지연되거나 실패했습니다.');}
  const body=await response.json().catch(()=>null);
  if(!response.ok||(body as {error?:unknown})?.error)throw tmapFailure(response.status,body);
  return tmapWalk(body,new Date().toISOString());
}
async function live(sql:Sql|null,start:Coordinates,end:Coordinates):Promise<WalkingRoute>{
  if(!await isBlocked(sql,'kakao')){
    try{if(await reserve(sql,'kakao'))return await kakaoWalking(start,end);}
    catch(error){
      if(!(error instanceof RouteError))throw error;
      if(error.code==='QUOTA')await block(sql,'kakao');
      else if(error.code!=='CONFIG'&&error.code!=='AUTH')throw error;// 일시적 오류: TMAP 한도를 쓰지 않는다
    }
  }
  if(!process.env.TMAP_APP_KEY?.trim())throw new RouteError('CONFIG',503,'카카오 도보 호출 한도에 도달했고 TMAP 키가 없어 도보 경로를 확인할 수 없습니다.');
  if(await isBlocked(sql,'tmap')||!await reserve(sql,'tmap'))throw new RouteError('QUOTA',429,'카카오·TMAP 도보 호출 한도에 도달했습니다.');
  try{return await tmapCall(start,end);}
  catch(error){if(error instanceof RouteError&&error.code==='QUOTA')await block(sql,'tmap');throw error;}
}
/** Cache-first walking route. With cacheOnly, never calls an external API and returns null on a miss. */
export async function walkingRoute(origin:Coordinates,destination:Coordinates,options:{cacheOnly?:boolean}={}):Promise<WalkingRoute|null>{
  const id=cacheId(origin,destination),sql=sqlClient();
  const hit=(await readCache(sql,[id])).get(id);devLog(hit?'hit':'miss');if(hit||options.cacheOnly)return hit??null;
  const existing=pending.get(id);if(existing){devLog('shared');return existing;}
  const task=(async()=>{
    const token=randomUUID();
    // 다른 서버 인스턴스가 같은 경로를 조회 중이면 잠시 기다렸다가 그 결과(캐시)를 쓴다.
    for(let attempt=0;;attempt++){
      const locked=await safe(sql,async s=>(await s`INSERT INTO np_tmap_locks(id,until_at,token) VALUES(${id},now()+interval '30 seconds',${token}) ON CONFLICT(id) DO UPDATE SET until_at=EXCLUDED.until_at,token=EXCLUDED.token WHERE np_tmap_locks.until_at<=now() RETURNING id`).length>0,true);
      if(locked)break;
      if(attempt>=6)throw new RouteError('BUSY',409,'같은 도보 경로를 조회 중입니다.');
      await new Promise(r=>setTimeout(r,1000));const done=(await readCache(sql,[id])).get(id);if(done)return done;
    }
    try{
      const again=(await readCache(sql,[id])).get(id);if(again)return again;
      devLog('live');const value=await live(sql,origin,destination);await writeCache(sql,id,value);return value;
    }finally{await safe(sql,s=>s`DELETE FROM np_tmap_locks WHERE id=${id} AND token=${token}`,undefined);}
  })().finally(()=>pending.delete(id));
  pending.set(id,task);return task;
}
/** Batched read-only cache lookup (no external API call). */
export async function peekWalks(origin:Coordinates,destinations:Coordinates[]):Promise<(WalkingRoute|null)[]>{
  const ids=destinations.map(d=>cacheId(origin,d)),found=await readCache(sqlClient(),ids);return ids.map(id=>found.get(id)??null);
}
