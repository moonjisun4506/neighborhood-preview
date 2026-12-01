import {RouteError,walkTtl,type WalkingRoute} from './kakao-route';
// TMAP 보행자 경로안내 POST https://apis.openapi.sk.com/tmap/routes/pedestrian?version=1
// 응답 features[0].properties.{totalDistance(m),totalTime(초)}만 읽는다. 직선거리로 시간을 만들지 않는다.
const number=(v:unknown):number|null=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
export function tmapWalk(body:unknown,fetchedAt:string):WalkingRoute{
  const b=body as {features?:{properties?:{totalDistance?:unknown;totalTime?:unknown}}[]};
  if(!Array.isArray(b?.features))throw new RouteError('UPSTREAM',502,'TMAP 보행자 응답 형식을 확인하지 못했습니다.');
  const expiresAt=new Date(Date.parse(fetchedAt)+walkTtl).toISOString();
  const p=b.features.find(f=>number(f.properties?.totalDistance)!==null&&number(f.properties?.totalTime)!==null)?.properties;
  if(!p)return {provider:'tmap',status:'no_route',distanceMeters:null,seconds:null,fetchedAt,expiresAt,message:'도보 경로를 찾지 못했습니다.'};
  return {provider:'tmap',status:'ok',distanceMeters:number(p.totalDistance),seconds:number(p.totalTime),fetchedAt,expiresAt};
}
/** Maps a failed TMAP response. Quota (429 or a quota/limit message) is kept apart from auth and other upstream errors. */
export function tmapFailure(status:number,body:unknown):RouteError{
  const b=body as {error?:{code?:unknown;id?:unknown;message?:unknown}}|null;
  const detail=String(b?.error?.message??'')+' '+String(b?.error?.code??b?.error?.id??'');
  if(status===429||/quota|limit|exceed|too many|한도|초과/i.test(detail))return new RouteError('QUOTA',429,'TMAP 도보 호출 한도에 도달했습니다.');
  if(status===401||status===403||/app.?key|auth|인증|권한/i.test(detail))return new RouteError('AUTH',503,'TMAP 앱 키 또는 보행자 경로 상품 권한을 확인해 주세요.');
  return new RouteError('UPSTREAM',502,'TMAP이 도보 경로 요청을 처리하지 못했습니다.');
}
