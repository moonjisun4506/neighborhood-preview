import type {Coordinates} from './demo-data';
import {straightLineDistance,type FacilityCategory} from './facilities';
import {searchFacilities} from './facility-search.server';
import {RouteError} from './kakao-route';
import {transitDirection} from './transit-route.server';
import {walkingRoute} from './walk-route.server';
// 도보는 화면과 같은 캐시 우선(카카오 → 한도 초과 시 TMAP) 경로를 쓴다.
const walkingLive=async(o:Coordinates,d:Coordinates)=>(await walkingRoute(o,d))!;// cacheOnly가 아니면 null을 돌려주지 않는다
import {sortPaths} from './transit';
import {alternativeCheck,anchorVerdict,zoneStatus,hasDistanceCondition,hasTimeCondition,type Anchor,type AnchorResult,type AnchorRole,type Check,type Conditions,type Zone,type ZoneResult} from './recommend';

const kakaoKey=()=>{const key=process.env.KAKAO_REST_API_KEY?.trim();if(!key)throw new Error('KAKAO_REST_API_KEY');return key;};
async function kakao(path:string,params:Record<string,string>,signal:AbortSignal){
  const url=new URL('https://dapi.kakao.com/v2/local/'+path);url.search=new URLSearchParams(params).toString();
  const response=await fetch(url,{headers:{Authorization:`KakaoAK ${kakaoKey()}`},cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])});
  if(!response.ok)throw new Error('Kakao '+response.status);return response.json();
}
/** Runs tasks with bounded concurrency; stops scheduling when the request is aborted. */
async function pool<T,R>(items:T[],limit:number,signal:AbortSignal,task:(item:T)=>Promise<R>):Promise<R[]>{
  const out:R[]=new Array(items.length);let next=0;
  await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{while(next<items.length){signal.throwIfAborted();const i=next++;out[i]=await task(items[i]);}}));return out;
}
type Region={code:string;city:string;district:string;dong:string};
const regionCache=new Map<string,Region|null>();
/** 행정동 (H) for a coordinate, via Kakao coord2regioncode. */
async function region(point:Coordinates,signal:AbortSignal):Promise<Region|null>{
  const key=point.lat.toFixed(5)+','+point.lng.toFixed(5);if(regionCache.has(key))return regionCache.get(key)!;
  const body=await kakao('geo/coord2regioncode.json',{x:String(point.lng),y:String(point.lat)},signal);
  const doc=(body.documents??[]).find((d:{region_type?:string})=>d.region_type==='H');
  const value=doc?{code:String(doc.code),city:String(doc.region_1depth_name),district:String(doc.region_2depth_name),dong:String(doc.region_3depth_name)}:null;
  if(regionCache.size>20000)regionCache.clear();regionCache.set(key,value);return value;
}
const metersToLat=(m:number)=>m/111320,metersToLng=(m:number,lat:number)=>m/(111320*Math.cos(lat*Math.PI/180));
const offset=(p:Coordinates,north:number,east:number)=>({lat:p.lat+metersToLat(north),lng:p.lng+metersToLng(east,p.lat)});
function hull(points:Coordinates[]):Coordinates[]{
  const pts=[...points].sort((a,b)=>a.lng-b.lng||a.lat-b.lat);if(pts.length<3)return pts;
  const cross=(o:Coordinates,a:Coordinates,b:Coordinates)=>(a.lng-o.lng)*(b.lat-o.lat)-(a.lat-o.lat)*(b.lng-o.lng);
  const lower:Coordinates[]=[],upper:Coordinates[]=[];
  for(const p of pts){while(lower.length>=2&&cross(lower.at(-2)!,lower.at(-1)!,p)<=0)lower.pop();lower.push(p);}
  for(const p of [...pts].reverse()){while(upper.length>=2&&cross(upper.at(-2)!,upper.at(-1)!,p)<=0)upper.pop();upper.push(p);}
  return [...lower.slice(0,-1),...upper.slice(0,-1)];
}
/** Generous upper bound of walking speed (1.6 m/s) — only used to size coordinate searches, never to state a time. */
export const searchRadius=(minutes:number)=>Math.min(2000,Math.ceil(minutes*60*1.6));

/** Seoul 행정동 zones around the destination; prefiltered by straight distance and facility coordinates only (no route calls). */
export async function candidateZones(c:Conditions,signal:AbortSignal,exclude:string[]=[]):Promise<{zones:Zone[];scanned:number;excluded:number}>{
  const dest=c.destination!.coordinates,walk=c.mode==='walk',timed=hasTimeCondition(c);
  // Time and distance are independent: the grid covers what both allow. Distance is a plain coordinate radius.
  const timeReach=!timed?Infinity:walk?Math.min(4000,c.maxMinutes!*85):Math.min(7000,Math.max(2000,c.maxMinutes!*180));
  const reach=Math.min(timeReach,hasDistanceCondition(c)?Math.round(c.maxKm!*1000):Infinity);
  const spacing=Math.min(timed&&!walk?800:Infinity,Math.max(timed&&walk?200:250,Math.round(reach/7)));
  const grid:Coordinates[]=[];
  for(let n=-reach;n<=reach;n+=spacing)for(let e=-reach;e<=reach;e+=spacing)if(Math.hypot(n,e)<=reach)grid.push(offset(dest,n,e));
  const regions=await pool(grid,10,signal,p=>region(p,signal).catch(()=>null));
  const groups=new Map<string,{region:Region;cells:Coordinates[]}>();
  grid.forEach((p,i)=>{const r=regions[i];if(!r||r.city!=='서울특별시')return;const g=groups.get(r.code)??{region:r,cells:[]};g.cells.push(p);groups.set(r.code,g);});
  let zones=[...groups.values()].map(({region:r,cells})=>{const centroid={lat:cells.reduce((s,p)=>s+p.lat,0)/cells.length,lng:cells.reduce((s,p)=>s+p.lng,0)/cells.length};
    const corners=cells.flatMap(p=>[offset(p,spacing/2,spacing/2),offset(p,spacing/2,-spacing/2),offset(p,-spacing/2,spacing/2),offset(p,-spacing/2,-spacing/2)]);
    return {code:r.code,name:r.dong,district:r.district,cells,spacing,centroid,hull:hull(corners),anchors:[] as Anchor[],straightKm:Math.round(straightLineDistance(centroid,dest)/100)/10};}).sort((a,b)=>a.straightKm-b.straightKm).slice(0,16);
  const scanned=zones.length;
  // A zone is dropped only if a required facility has no coordinate anywhere within the zone extent + search radius.
  const required=c.facilities.filter(f=>f.required);
  const present=await pool(zones,4,signal,async z=>{const extent=Math.max(...z.cells.map(p=>straightLineDistance(p,z.centroid)))+z.spacing/2;
    for(const f of required){const r=await searchFacilities(z.centroid,Math.min(20000,Math.round(extent+searchRadius(f.maxWalkMinutes))),f.category,signal);if(!r.failed&&!r.places.length)return false;}return true;});
  const kept=zones.filter((_,i)=>present[i]);zones=kept.filter(z=>!exclude.includes(z.code)).slice(0,6);
  await pool(zones,2,signal,async z=>{z.anchors=await anchors(z,signal);});
  return {zones:zones.filter(z=>z.anchors.length>=3),scanned,excluded:scanned-kept.length};
}
/** Center + four directions; each snapped to a residential place inside the same 행정동 when Kakao has one. */
async function anchors(z:Zone,signal:AbortSignal):Promise<Anchor[]>{
  const c=z.centroid,pick=(f:(p:Coordinates)=>number)=>z.cells.reduce((best,p)=>f(p)>f(best)?p:best,z.cells[0]);
  const toward=(p:Coordinates,fallbackN:number,fallbackE:number)=>z.cells.length>1&&straightLineDistance(p,c)>150?{lat:c.lat+(p.lat-c.lat)*.6,lng:c.lng+(p.lng-c.lng)*.6}:offset(c,fallbackN,fallbackE);
  const targets:[AnchorRole,Coordinates][]=[['center',c],['north',toward(pick(p=>p.lat),250,0)],['east',toward(pick(p=>p.lng),0,250)],['south',toward(pick(p=>-p.lat),-250,0)],['west',toward(pick(p=>-p.lng),0,-250)]];
  const chosen:Anchor[]=[];
  for(const [role,target] of targets){
    signal.throwIfAborted();let anchor:Anchor|null=null;
    try{
      const body=await kakao('search/keyword.json',{query:'아파트',x:String(target.lng),y:String(target.lat),radius:'350',sort:'distance',size:'15'},signal);
      for(const d of body.documents??[]){
        if(!/주거시설/.test(d.category_name??''))continue;const p={lat:Number(d.y),lng:Number(d.x)};
        if(chosen.some(a=>straightLineDistance(a.coordinates,p)<150))continue;
        const r=await region(p,signal);if(r?.code!==z.code)continue;
        anchor={id:`${z.code}-${role}`,role,name:d.place_name,address:d.road_address_name||d.address_name,coordinates:p,source:'residential'};break;
      }
    }catch(error){if(signal.aborted)throw error;}
    if(!anchor){const r=await region(target,signal).catch(()=>null);if(r?.code===z.code&&!chosen.some(a=>straightLineDistance(a.coordinates,target)<150))anchor={id:`${z.code}-${role}`,role,name:`${z.name} ${role==='center'?'중심':'격자'} 위치`,address:`서울 ${z.district} ${z.name}`,coordinates:target,source:'grid'};}
    if(anchor)chosen.push(anchor);
  }
  return chosen;
}
const minutes=(seconds:number)=>Math.max(1,Math.ceil(seconds/60));
// Route calls reuse the app's Kakao routing functions (in-flight requests are shared; nothing is stored, per Kakao terms).
// After a 429 every recommendation route call stops for a while instead of retrying.
let quotaBlockedUntil=0;const quotaPause=10*60*1000;
/** Upper bound of Kakao route calls for one zone verification (5 points × facilities + destination). */
export const zoneRouteBudget=45;
// 카카오 대중교통을 쓸 수 없을 때 ODsay 대체 조회는 동네(zone) 하나당 최대 3건만 허용한다(ODsay 일일 한도 보호).
export const zoneOdsayBudget=3;
type Budget={left:number;odsayLeft:number};
class BudgetError extends Error{}
async function routeCall<T>(budget:Budget,call:()=>Promise<T>):Promise<T>{
  if(Date.now()<quotaBlockedUntil)throw new RouteError('QUOTA',429,'카카오 경로 호출 한도 도달');
  if(budget.left<=0)throw new BudgetError();budget.left--;
  try{return await call();}catch(error){if(error instanceof RouteError&&error.code==='QUOTA')quotaBlockedUntil=Date.now()+quotaPause;throw error;}
}
function failure(error:unknown,check:Omit<Check,'status'|'minutes'|'meters'|'detail'>):Check{
  const quota=error instanceof RouteError&&error.code==='QUOTA';
  return {...check,status:quota?'quota':'unknown',minutes:null,meters:null,detail:quota?'경로 호출 한도 도달(카카오·대체 경로) · 확인 불가':error instanceof BudgetError?'호출량 보호를 위해 경로를 조회하지 않음 · 미확인':error instanceof RouteError?error.message:'경로를 확인하지 못했습니다.'};
}
/** Facility walk time: nearest coordinates (straight line) are only candidates; the time is Kakao's walking route result. */
async function facilityCheck(anchor:Anchor,category:FacilityCategory,limit:number,required:boolean,signal:AbortSignal,budget:Budget):Promise<Check>{
  const base={key:category,required,limit,target:null as string|null};const radius=searchRadius(limit);
  const found=await searchFacilities(anchor.coordinates,radius,category,signal);
  if(found.failed)return {...base,status:'unknown',minutes:null,meters:null,detail:'카카오 시설 검색 실패'};
  if(!found.places.length)return {...base,status:'none',minutes:null,meters:null,detail:`반경 ${radius}m 안에 카카오 검색 결과 없음`};
  let last:Check|null=null;
  for(const place of found.places.slice(0,2)){
    try{const walk=await routeCall(budget,()=>walkingLive(anchor.coordinates,place.coordinates));
      if(walk.status!=='ok'||walk.seconds===null){last={...base,target:place.name,status:'unknown',minutes:null,meters:null,detail:'도보 경로 없음 · 미확인'};continue;}
      const m=minutes(walk.seconds);last={...base,target:place.name,status:m<=limit?'ok':'over',minutes:m,meters:walk.distanceMeters,detail:null};if(m<=limit)return last;
    }catch(error){const result=failure(error,{...base,target:place.name});if(result.status==='quota')return result;last=result;}
  }
  return last!;
}
/** Straight-line distance from the destination, from coordinates only (no route API, never turned into minutes). */
function distanceCheck(anchor:Anchor,c:Conditions):Check{
  const limit=Math.round(c.maxKm!*1000),meters=Math.round(straightLineDistance(anchor.coordinates,c.destination!.coordinates));
  return {key:'distance',required:c.destinationRequired,limit,status:meters<=limit?'ok':'over',minutes:null,meters,target:c.destination!.label,detail:'좌표 기준 직선거리'};
}
async function destinationCheck(anchor:Anchor,c:Conditions,budget:Budget):Promise<Check>{
  if(c.mode==='either')return alternativeCheck(()=>destinationCheck(anchor,{...c,mode:'walk'},budget),()=>destinationCheck(anchor,{...c,mode:'transit'},budget));
  const base={key:'destination' as const,required:c.destinationRequired,limit:c.maxMinutes!,target:c.destination!.label};
  try{
    if(c.mode==='walk'){const walk=await routeCall(budget,()=>walkingLive(anchor.coordinates,c.destination!.coordinates));if(walk.status!=='ok'||walk.seconds===null)return {...base,status:'unknown',minutes:null,meters:null,detail:'도보 경로 없음 · 미확인'};const m=minutes(walk.seconds);return {...base,status:m<=base.limit?'ok':'over',minutes:m,meters:walk.distanceMeters,detail:walk.provider==='tmap'?'TMAP 도보 경로':'카카오 도보 경로'};}
    // 주요 장소 패널·AI와 같은 대중교통 조회(캐시 → 카카오 → 카카오 한도 초과·키 문제일 때만 ODsay)를 쓴다.
    const {provider,direction}=await routeCall(budget,()=>transitDirection(anchor.coordinates,c.destination!.coordinates,{allowOdsay:()=>budget.odsayLeft-->0})),best=sortPaths(direction.paths,'time')[0],name=provider==='odsay'?'ODsay':'카카오';
    if(direction.status!=='ok'||!best||best.minutes===null)return {...base,status:'unknown',minutes:null,meters:null,detail:direction.message??`${name} 대중교통 경로 없음 · 미확인`};
    const lines=best.legs.filter(l=>l.mode!=='walk').map(l=>l.lines[0]).filter(Boolean).join(' → ');
    return {...base,status:best.minutes<=base.limit?'ok':'over',minutes:best.minutes,meters:null,detail:`${name} 대중교통 최단 경로${lines?' · '+lines:''}`};
  }catch(error){return failure(error,base);}
}
/** Verifies one zone. Facilities first; destination transit is skipped for anchors already failing a required facility. */
export async function verifyZone(zone:Zone,c:Conditions,signal:AbortSignal):Promise<ZoneResult>{
  const budget:Budget={left:zoneRouteBudget,odsayLeft:zoneOdsayBudget};
  const results:AnchorResult[]=await pool(zone.anchors,3,signal,async anchor=>{
    const checks:Check[]=[];
    if(hasDistanceCondition(c)){const d=distanceCheck(anchor,c);checks.push(d);
      // Outside the required radius: skip facility route checks for this point (saves route calls).
      if(d.required&&d.status==='over'){for(const f of c.facilities)checks.push({key:f.category,required:f.required,limit:f.maxWalkMinutes,status:'skipped',minutes:null,meters:null,target:null,detail:'직선거리 조건 미충족으로 조회 생략(호출량 절약)'});return {anchorId:anchor.id,checks,verdict:anchorVerdict(checks)};}}
    for(const f of c.facilities){signal.throwIfAborted();checks.push(await facilityCheck(anchor,f.category,f.maxWalkMinutes,f.required,signal,budget));}
    return {anchorId:anchor.id,checks,verdict:anchorVerdict(checks)};
  });
  let quotaHit=results.some(r=>r.checks.some(c=>c.status==='quota'));
  for(const r of results){
    signal.throwIfAborted();const anchor=zone.anchors.find(a=>a.id===r.anchorId)!;
    if(!hasTimeCondition(c))continue;// Distance-only: no destination route call at all.
    if(r.verdict==='fail'&&c.mode!=='walk')r.checks.unshift({key:'destination',required:c.destinationRequired,limit:c.maxMinutes!,target:c.destination!.label,status:'skipped',minutes:null,meters:null,detail:'다른 필수 조건 미충족으로 대중교통 조회 생략(호출량 절약)'});
    else if(quotaHit&&c.mode!=='walk')r.checks.unshift({key:'destination',required:c.destinationRequired,limit:c.maxMinutes!,target:c.destination!.label,status:'quota',minutes:null,meters:null,detail:'카카오 경로 호출 한도(429) 도달 · 확인 불가'});
    else{const check=await destinationCheck(anchor,c,budget);if(check.status==='quota')quotaHit=true;r.checks.unshift(check);}
    r.verdict=anchorVerdict(r.checks);
  }
  return {zone,anchors:results,status:zoneStatus(results),quotaHit,checkedAt:new Date().toISOString()};
}
/** Resolves a destination name with Kakao keyword/address search. */
export async function findDestination(query:string,signal:AbortSignal){
  const body=await kakao('search/keyword.json',{query,size:'5'},signal);const doc=body.documents?.[0];
  if(!doc)return null;return {label:String(doc.place_name),address:String(doc.road_address_name||doc.address_name),coordinates:{lat:Number(doc.y),lng:Number(doc.x)}};
}
