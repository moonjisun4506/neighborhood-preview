import type {Coordinates} from './demo-data';
import {straightLineDistance,type FacilityCategory,type FacilityPlace} from './facilities';
import type {TransitStation} from './transit';
import {RouteError,walkFresh,type WalkingRoute} from './kakao-route';

export type ChatPlace={id:string;name:string;coordinates:Coordinates;category?:FacilityCategory;kind?:'bus'|'subway';safety?:'police'|'patrol'};
/** 치안 탭과 같은 경찰서·지구대·파출소 조회 결과(도보 시간은 접근성 정보일 뿐 안전도 근거가 아님). */
export type ChatSafetyPlace={id:string;name:string;kind:'police'|'patrol';coordinates:Coordinates};
export type ChatWalkingSource={id:string;text:string;source:string};
export const walkingErrorText:Record<string,string>={QUOTA:'도보 API 호출 한도 초과',CONFIG:'도보 API 서버 키 설정 필요',AUTH:'도보 API 인증·이용 권한 오류',NETWORK:'도보 API 연결 오류·시간 초과',UPSTREAM:'도보 제공사 응답 오류',BUSY:'동일 도보 경로 조회 중',NO_ROUTE:'제공사가 보행 경로를 찾지 못함',EXPIRED:'도보 결과 유효기간 만료',CACHE_MISS:'확인 가능한 도보 결과 없음'};
export function walkingIntent(text:string){
  if(!/가까|걸어|도보|걸려|거리|몇\s*분|걷|걸리는\s*시간/.test(text))return null;
  const types:[FacilityCategory|'bus'|'subway'|'police'|'patrol',RegExp][]=[['convenience',/편의점/],['cafe',/(?<!스터디|프린트)카페/],['study',/스터디카페/],['print',/프린트카페/],['daiso',/다이소/],['oliveyoung',/올리브영/],['market',/마트|슈퍼/],['laundry',/세탁소/],['park',/공원/],['medical',/병원|약국/],['subway',/지하철|전철/],['bus',/버스\s*정류장|버스정류소/],['police',/경찰서/],['patrol',/지구대|파출소/]];
  const matched=types.filter(([,pattern])=>pattern.test(text));if(matched.length!==1)return null;
  return {type:matched[0][0],label:matched[0][0]==='cafe'?'카페':text.match(matched[0][1])![0],byWalk:/(도보|걸어|걷|걸리는\s*시간).*(가까|빠른|빨리|최단|짧|적게)|(가까|빠른|최단).*(도보\s*기준|걸리는\s*시간|도보\s*시간\s*기준)/.test(text)};
}
/** Only existing list results are candidates; rank by straight distance before querying at most three. */
export async function answerWalkingQuestion(text:string,origin:Coordinates,facilities:FacilityPlace[],stations:TransitStation[],lookup:(destination:Coordinates)=>Promise<WalkingRoute|null>,signal?:AbortSignal,safety:ChatSafetyPlace[]=[]){
  const intent=walkingIntent(text);if(!intent)return null;
  const places:ChatPlace[]=intent.type==='bus'||intent.type==='subway'?stations.filter(p=>p.kind===intent.type):intent.type==='police'||intent.type==='patrol'?safety.filter(p=>p.kind===intent.type).map(p=>({id:p.id,name:p.name,coordinates:p.coordinates,safety:p.kind})):facilities.filter(p=>p.category===intent.type&&(intent.type!=='medical'||(intent.label==='약국'?/약국/:/병원|의원/).test(p.categoryName+' '+p.name)));
  const unique=[...new Map(places.map(p=>[p.id,p])).values()].filter(p=>Number.isFinite(p.coordinates?.lat)&&Number.isFinite(p.coordinates?.lng));
  const candidates=unique.sort((a,b)=>straightLineDistance(origin,a.coordinates)-straightLineDistance(origin,b.coordinates)).slice(0,intent.byWalk?3:1);
  if(!candidates.length)return {reply:`현재 조회된 목록에 ${intent.label} 정보가 없어요. 생활편의·교통 목록의 조회 상태와 표시한 종류를 확인해 주세요.`,places:[] as ChatPlace[],sources:[] as ChatWalkingSource[],walkingRoutes:[] as {destination:Coordinates;route:WalkingRoute}[],errors:[] as {placeId:string;code:string}[]};
  const results=await Promise.all(candidates.map(async place=>{signal?.throwIfAborted();let route:WalkingRoute|null=null,code='CACHE_MISS';try{route=await lookup(place.coordinates);if(route)code=!walkFresh(route)?'EXPIRED':route.status!=='ok'?'NO_ROUTE':'UPSTREAM';}catch(error){signal?.throwIfAborted();code=error instanceof RouteError?error.code:'NETWORK';}return {place,code,route:route&&walkFresh(route)&&route.status==='ok'&&route.seconds!==null&&route.distanceMeters!==null?route:null};}));
  signal?.throwIfAborted();
  const complete=results.every(r=>r.route),ranked=intent.byWalk?[...results].sort((a,b)=>(a.route?.seconds??Infinity)-(b.route?.seconds??Infinity)):results;
  const lines=ranked.map(({place,route,code})=>`${place.name}\n${route?`🚶 도보 ${Math.max(1,Math.ceil(route.seconds!/60))}분 · ${Math.round(route.distanceMeters!)}m\n실제 길찾기 경로 기준이에요.`:`📍 직선거리 약 ${Math.round(straightLineDistance(origin,place.coordinates))}m\n현재 도보 시간은 확인할 수 없어요. (${walkingErrorText[code]??'도보 조회 오류'})`}`);
  const heading=intent.byWalk?(complete?`조회된 가까운 후보 ${results.length}곳 중 실제 도보 시간이 가장 짧은 곳은 ${ranked[0].place.name}이에요.`:'일부 후보의 도보 경로를 확인하지 못해 가장 빠른 곳이라고 단정할 수 없어요.'):`현재 조회된 목록에서 직선거리 기준 가장 가까운 ${intent.label}은 ${ranked[0].place.name}이에요.`;
  const sources=ranked.map(({place,route},i)=>({id:'walk-'+place.id,text:lines[i],source:[place.kind?'공식 정류장 위치':'카카오 장소 검색',route?`${route.provider==='tmap'?'TMAP':'카카오'} 확인된 도보 경로 · ${route.fetchedAt} 조회`:'도보 조회 실패 · 직선거리',...('placeUrl' in place&&typeof place.placeUrl==='string'?[place.placeUrl]:[])].join(' · ')}));
  return {reply:heading+'\n'+lines.join('\n\n'),places:ranked.map(r=>r.place),sources,walkingRoutes:ranked.flatMap(r=>r.route?[{destination:r.place.coordinates,route:r.route}]:[]),errors:ranked.filter(r=>!r.route).map(r=>({placeId:r.place.id,code:r.code}))};
}
