import type {Coordinates} from './demo-data';
export type TransitStation={id:string;name:string;kind:'bus'|'subway';coordinates:Coordinates;distanceMeters:number;lineName:string|null;arsId:string|null;source?:string;sourceUrl?:string};
export type NearbySource={status:'ok'|'empty'|'partial'|'config_error'|'auth_error'|'permission_error'|'rate_limited'|'unavailable'|'unsupported';source:string;sourceUrl:string;message:string;code?:string};
export type TransitNearby={provider:'odsay'|'public';origin:Coordinates;radius:number;stations:TransitStation[];fetchedAt:string;sources?:{bus:NearbySource;subway:NearbySource}};
export type TransitLeg={mode:'bus'|'subway'|'walk';minutes:number|null;lines:string[];startName:string|null;endName:string|null;direction?:string|null;wayCode?:1|2|null;distanceMeters?:number|null;stationCount?:number|null;startExit?:string|null;endExit?:string|null;transferDoor?:string|null};
export type TransitPath={id:string;minutes:number|null;fare:number|null;transfers:number|null;legs:TransitLeg[];walkMinutes?:number|null};
export type TransitDirection={status:'ok'|'no_route'|'error';paths:TransitPath[];message?:string;code?:string;landingUrl?:string};
export type TransitRoutes={provider:'odsay'|'kakao';inboundProvider?:'odsay'|'kakao';origin:Coordinates;destination:Coordinates;outbound:TransitDirection;inbound:TransitDirection;fetchedAt:string;expiresAt?:string};
export function validCoordinates(value:unknown):value is Coordinates{
  if(!value||typeof value!=='object')return false;const point=value as Coordinates;
  return typeof point.lat==='number'&&typeof point.lng==='number'&&Number.isFinite(point.lat)&&Number.isFinite(point.lng)&&Math.abs(point.lat)<=90&&Math.abs(point.lng)<=180;
}
/**
 * 월 예상 교통비 (모든 화면·AI 근거가 이 한 가지 계산식만 사용):
 * 편도 = 선택한 가는 편 실제 요금 × 월 이용 일수, 왕복 = 가는 편 요금 × 2 × 월 이용 일수.
 * 오는 편 경로·요금은 필요하지 않다. 가는 편 요금이 없으면 null(임의 요금을 만들지 않음).
 */
export const validFare=(fare:number|null|undefined):fare is number=>typeof fare==='number'&&Number.isFinite(fare)&&fare>=0;
export const dailyTransportFare=(oneWayFare:number|null|undefined,roundTrip:boolean):number|null=>validFare(oneWayFare)?Math.round(oneWayFare*(roundTrip?2:1)):null;
export function monthlyTransportCost(oneWayFare:number|null|undefined,days:number,roundTrip:boolean):number|null{
  const perDay=dailyTransportFare(oneWayFare,roundTrip);
  return perDay===null||!Number.isInteger(days)||days<1||days>31?null:perDay*days;
}
/** 계산식 문구: "1,500원 × 2 × 20일"(왕복) / "1,500원 × 20일"(편도). */
export const monthlyFormula=(oneWayFare:number,days:number,roundTrip:boolean)=>`${oneWayFare.toLocaleString('ko-KR')}원${roundTrip?' × 2':''} × ${days}일`;

// --- Route comparison helpers: only values returned by the provider are used; nothing is estimated. ---
export type RouteSort='time'|'transfers'|'walk';
export const routeSortLabels:Record<RouteSort,string>={time:'최소 시간',transfers:'최소 환승',walk:'최소 도보'};
/** Provider total walk time, else the sum of walk legs when every walk leg has a time. */
export function pathWalkMinutes(path:TransitPath):number|null{
  if(typeof path.walkMinutes==='number'&&Number.isFinite(path.walkMinutes))return path.walkMinutes;
  const walks=path.legs.filter(l=>l.mode==='walk');if(!path.legs.length||walks.some(l=>l.minutes===null))return null;
  return walks.reduce((sum,l)=>sum+(l.minutes??0),0);
}
export function pathKind(path:TransitPath){const bus=path.legs.some(l=>l.mode==='bus'),subway=path.legs.some(l=>l.mode==='subway');return bus&&subway?'버스+지하철':subway?'지하철':bus?'버스':path.legs.length?'도보':'구간 정보 없음';}
export function pathLines(path:TransitPath){return path.legs.filter(l=>l.mode!=='walk').map(l=>(l.mode==='bus'?'버스 ':'지하철 ')+(l.lines.length?l.lines.join('/'):'노선 미제공'));}
const nullLast=(a:number|null,b:number|null)=>a===null?(b===null?0:1):b===null?-1:a-b;
/** Stable re-ordering of the provider's own paths; unknown values sort last. */
export function sortPaths(paths:TransitPath[],sort:RouteSort):TransitPath[]{
  const keys:Record<RouteSort,(p:TransitPath)=>(number|null)[]>={time:p=>[p.minutes,p.transfers,pathWalkMinutes(p)],transfers:p=>[p.transfers,p.minutes,pathWalkMinutes(p)],walk:p=>[pathWalkMinutes(p),p.minutes,p.transfers]};
  return paths.map((p,i)=>({p,i})).sort((a,b)=>{const x=keys[sort](a.p),y=keys[sort](b.p);for(let k=0;k<x.length;k++){const d=nullLast(x[k],y[k]);if(d)return d;}return a.i-b.i;}).map(v=>v.p);
}
