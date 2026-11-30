import type {TransitDirection,TransitLeg,TransitPath} from './transit';
// 카카오 대중교통·도보 경로 (REST 키는 서버에서만 사용).
// 응답 항목은 my-area에서 이미 사용 중인 공식 응답 필드만 읽는다:
//   대중교통 GET /v2/routing/publictraffic → status, routes[].properties.{totalTime(초),transfers,fare.value,type}, routes[].steps[].properties.{type,vehicles[].name}, properties.landingURL
//   도보     GET /v2/routing/walk        → status, route.properties.{totalDistance(m),totalTime(초),landingUrl}
// 결과는 DB에 저장하지 않는다. 브라우저 탭 메모리에서만 잠깐 재사용한다.
export const routeTtl=30*60*1000;
/** TMAP 도보 경로 캐시 유효기간: 24시간. 카카오 도보 결과는 DB에 저장하지 않고 routeTtl(30분) 동안 메모리에서만 재사용한다. */
export const walkTtl=24*60*60*1000;
export class RouteError extends Error{constructor(public code:string,public status:number,message:string){super(message);}}
export type WalkingRoute={provider:'kakao'|'tmap';status:'ok'|'no_route';distanceMeters:number|null;seconds:number|null;fetchedAt:string;expiresAt:string;message?:string};
const transitMessages:Record<string,string>={
  EQUAL_POINTS:'집과 목적지가 같은 위치라서 경로를 찾을 수 없습니다.',
  NO_RESULTS:'대중교통 경로를 찾지 못했습니다. 걸어서 갈 만큼 가깝거나 대중교통으로 가기 어려운 곳일 수 있습니다.',
  STARTNODES_NULL:'출발지 근처에서 탈 수 있는 대중교통을 찾지 못했습니다.',
  ENDNODES_NULL:'목적지 근처에서 내릴 수 있는 대중교통을 찾지 못했습니다.',
  INVALID_REQUEST:'경로를 찾지 못했습니다. 장소를 다시 선택해 주세요.'
};
const walkMessages:Record<string,string>={
  SAME_POINT:'출발지와 같은 위치입니다.',
  TOO_FAR_AWAY:'걸어가기에는 너무 먼 거리입니다.',
  START_LINK_NOT_FOUND:'출발지 근처 보행 길을 찾지 못했습니다.',
  END_LINK_NOT_FOUND:'도착지 근처 보행 길을 찾지 못했습니다.'
};
const number=(v:unknown):number|null=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
const text=(v:unknown):string|null=>typeof v==='string'&&v.trim()?v.trim().slice(0,80):null;
/** Only Kakao map links are passed through to the screen. */
export function kakaoLink(v:unknown):string|null{if(typeof v!=='string')return null;try{const url=new URL(v);return url.protocol==='https:'&&(url.hostname==='kakao.com'||url.hostname.endsWith('.kakao.com'))?url.toString():null;}catch{return null;}}
export function kakaoTransitDirection(body:unknown):TransitDirection{
  const b=body as {status?:unknown;routes?:unknown;properties?:{landingURL?:unknown}};
  const status=String(b?.status??'');
  if(status!=='OK')return {status:'no_route',paths:[],code:status||undefined,message:transitMessages[status]??'카카오에서 이 구간의 대중교통 경로를 찾지 못했습니다.'};
  if(!Array.isArray(b.routes))throw new RouteError('UPSTREAM',502,'카카오 경로 응답 형식을 확인하지 못했습니다.');
  const landingUrl=kakaoLink(b.properties?.landingURL);
  const paths:TransitPath[]=b.routes.flatMap((value,index)=>{
    const route=value as {properties?:{totalTime?:unknown;transfers?:unknown;fare?:{value?:unknown}};steps?:unknown};const p=route?.properties;if(!p)return [];
    const steps=Array.isArray(route.steps)?route.steps:[];
    const legs:TransitLeg[]=steps.flatMap(step=>{const s=(step as {properties?:{type?:unknown;vehicles?:unknown}})?.properties;const type=String(s?.type??'');
      if(type!=='BUS'&&type!=='SUBWAY')return [];
      const lines=(Array.isArray(s?.vehicles)?s!.vehicles as {name?:unknown}[]:[]).map(v=>text(v?.name)).filter((v):v is string=>!!v);
      return [{mode:type==='BUS'?'bus':'subway',minutes:null,lines:[...new Set(lines)],startName:null,endName:null}];});
    const seconds=number(p.totalTime);
    return [{id:'kakao-'+index,minutes:seconds===null?null:Math.max(1,Math.round(seconds/60)),fare:number(p.fare?.value),transfers:number(p.transfers),legs}];
  });
  if(!paths.length)return {status:'no_route',paths:[],message:'조회된 대중교통 경로가 없습니다.'};
  // 가장 빨리 가는 경로가 먼저 보이도록 코드가 정렬한다(시간 정보 없는 경로는 뒤로).
  paths.sort((a,c)=>(a.minutes??Infinity)-(c.minutes??Infinity));
  return {status:'ok',paths,...(landingUrl?{landingUrl}:{})};
}
export function kakaoWalk(body:unknown,fetchedAt:string):WalkingRoute{
  const b=body as {status?:unknown;route?:{properties?:{totalDistance?:unknown;totalTime?:unknown}}};const status=String(b?.status??'');
  const expiresAt=new Date(Date.parse(fetchedAt)+routeTtl).toISOString();
  if(status!=='OK'||!b.route)return {provider:'kakao',status:'no_route',distanceMeters:null,seconds:null,fetchedAt,expiresAt,message:walkMessages[status]??'도보 경로를 찾지 못했습니다.'};
  const p=b.route.properties;if(!p)throw new RouteError('UPSTREAM',502,'카카오 도보 응답 형식을 확인하지 못했습니다.');
  return {provider:'kakao',status:'ok',distanceMeters:number(p.totalDistance),seconds:number(p.totalTime),fetchedAt,expiresAt};
}
/** Maps a non-2xx Kakao routing response to an error. Kakao reports an exhausted quota as HTTP 400 with code -10 ("API limit has been exceeded."), not only 429. */
export function kakaoFailure(status:number,body:unknown):RouteError{
  const b=body as {code?:unknown;msg?:unknown;message?:unknown}|null;const detail=String(b?.msg??b?.message??'');
  if(status===429||b?.code===-10||/limit has been exceeded/i.test(detail))return new RouteError('QUOTA',429,'카카오 경로 호출 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.');
  if(status===401||status===403)return new RouteError('AUTH',503,'카카오 REST 키 또는 길찾기 API 사용 권한을 확인해 주세요.');
  return new RouteError('UPSTREAM',502,'카카오가 경로 요청을 처리하지 못했습니다.');
}
/** True while a route result is inside its short in-memory reuse window. */
export function routeFresh(value:{expiresAt?:string}|null|undefined){return Boolean(value?.expiresAt&&Date.parse(value.expiresAt)>Date.now()&&Date.parse(value.expiresAt)<=Date.now()+routeTtl+60_000);}
/** True while a walking result (Kakao or TMAP) is inside its 24h cache window. */
export function walkFresh(value:{expiresAt?:string}|null|undefined){return Boolean(value?.expiresAt&&Date.parse(value.expiresAt)>Date.now()&&Date.parse(value.expiresAt)<=Date.now()+walkTtl+60_000);}
