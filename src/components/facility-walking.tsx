'use client';
import {RouteError} from '@/lib/kakao-route';
import {useEffect,useReducer,useState,type ReactNode} from 'react';
import {useApp} from './app-provider';
import type {Coordinates} from '@/lib/demo-data';
import {fetchWalking,peekWalking,subscribeRoutes,walkingStatus,type WalkingStatus} from '@/lib/route-client';
import {facilityCategories,type FacilityCategory} from '@/lib/facilities';
type WalkingPlace={id:string;name:string;coordinates:Coordinates;kind?:'bus'|'subway';category?:FacilityCategory;typeLabel?:string;lineName?:string|null};
function useOrigin(){const {selected}=useApp();return selected?.source==='kakao'?selected.coordinates??null:null;}
/** Live view of this tab's Kakao walking results for the selected house → destination. */
export function useWalkingStatus(destination:Coordinates):WalkingStatus{
  const origin=useOrigin();const [mounted,setMounted]=useState(false);const [,refresh]=useReducer((v:number)=>v+1,0);
  useEffect(()=>{setMounted(true);return subscribeRoutes(refresh);},[]);
  const status:WalkingStatus=mounted&&origin?walkingStatus(origin,destination):{state:'idle'};
  const expiresAt=status.state==='ok'?status.route.expiresAt:null;
  useEffect(()=>{if(!expiresAt)return;const timer=setTimeout(refresh,Math.max(0,Date.parse(expiresAt)-Date.now())+50);return()=>clearTimeout(timer);},[expiresAt]);
  return status;
}
const minutes=(seconds:number)=>Math.max(1,Math.ceil(seconds/60));
// 도보 조회 규칙(카카오·TMAP 공통):
// - 화면에 보이는 장소는 저장된 캐시만 한 번에 확인한다(외부 API 호출 없음).
// - 캐시에 없으면 꼭 필요한 곳(가장 가까운 시설 1곳·버스정류장 1곳·지하철역 1곳)만 자동 조회한다.
// - 나머지는 사용자가 장소를 선택할 때 조회한다. 같은 출발지·목적지는 route-client가 한 번만 부른다.
export const autoWalkingLimit=3;
export function useWalkingData(visible:Coordinates[],auto:Coordinates[]=[]){
  const origin=useOrigin();const signature=JSON.stringify([visible.map(d=>[d.lat,d.lng]),auto.map(d=>[d.lat,d.lng])]);
  useEffect(()=>{
    if(!origin||(!visible.length&&!auto.length))return;let stopped=false;
    const timer=setTimeout(()=>{void (async()=>{
      await peekWalking(origin,[...auto,...visible]);
      for(const d of auto.slice(0,autoWalkingLimit)){if(stopped)break;if(walkingStatus(origin,d).state!=='idle')continue;try{await fetchWalking(origin,d);}catch(error){if(error instanceof RouteError&&(error.code==='QUOTA'||error.code==='CONFIG'))break;}}
    })();},250);
    return()=>{stopped=true;clearTimeout(timer);};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[origin?.lat,origin?.lng,signature]);
}
/** One short label for every place that shows walking time (map icon, tiles, 생활편의 list): only cached/verified routes become minutes. */
export function walkShortText(status:WalkingStatus){return status.state==='ok'?`도보 ${minutes(status.route.seconds)}분`:status.state==='loading'?'도보 확인 중':status.state==='unavailable'?'도보 확인 불가':'선택 시 확인';}
const unavailableText=(status:WalkingStatus)=>'도보 확인 불가'+(status.state==='unavailable'&&status.reason?` · ${status.reason}`:'');
/** 실제 도보 시간만 보여 준다. 직선거리를 시간으로 바꾸지 않는다. */
export function WalkTime({destination,compact=false,stacked=false}:{destination:Coordinates;compact?:boolean;stacked?:boolean}){
  const status=useWalkingStatus(destination);
  if(status.state==='ok')return <span className="walk-time" data-walking="ok">도보 {minutes(status.route.seconds)}분{compact?'':<small>{stacked?'걷는 길 ':' · '}{Math.round(status.route.distanceMeters).toLocaleString('ko-KR')}m</small>}</span>;
  return <span className="walk-time walk-pending" data-walking={status.state}>{walkShortText(status)}</span>;
}
/** List label: actual walking time and distance only; straight-line distance is never converted. */
export function WalkingLabel({destination}:{destination:Coordinates}){
  const status=useWalkingStatus(destination);
  return <span className="walking-label" data-walking={status.state}>{walkShortText(status)}{status.state==='ok'?` · ${Math.round(status.route.distanceMeters)}m`:''}</span>;
}
const walkDistance=(meters:number)=>meters<1000?`${Math.round(meters)}m`:`${(meters/1000).toFixed(1)}km`;
const walkDuration=(seconds:number)=>{const total=minutes(seconds),h=Math.floor(total/60),m=total%60;return h?`${h}시간${m?` ${m}분`:''}`:`${m}분`;};
/** 주요 장소까지 걸어서: 상세를 열면 저장된 도보 경로를 먼저 보고, 없으면 한 번 조회한다. 직선거리를 시간으로 바꾸지 않는다. */
export function DestinationWalking({destination}:{destination:Coordinates}){
  const origin=useOrigin();const status=useWalkingStatus(destination);
  useEffect(()=>{
    if(!origin||walkingStatus(origin,destination).state==='ok')return;
    void peekWalking(origin,[destination]).then(()=>{if(walkingStatus(origin,destination).state==='idle')return fetchWalking(origin,destination);}).catch(()=>{});
  },[origin?.lat,origin?.lng,destination.lat,destination.lng]);
  const busy=status.state==='loading'||(status.state==='idle'&&!!origin);
  return <div className="journey-walk" data-walking={status.state} aria-label="주요 장소까지 도보" aria-live="polite"><span className="journey-walk-label">도보</span>
    {status.state==='ok'?<><strong>약 {walkDuration(status.route.seconds)} · {walkDistance(status.route.distanceMeters)}</strong><small>실제 도보 경로 기준 · 걷는 길 거리</small></>
      :busy?<span>경로 조회 중…</span>:<span>{status.state==='unavailable'&&status.reason?status.reason:'정보 확인 불가'}</span>}
  </div>;
}
/** Desktop side panel only: bring a selected row into view without moving the page on mobile. */
export function revealInPanel(element:HTMLElement|null){
  if(!element)return;const disclosure=element.closest('details');if(disclosure&&!disclosure.open)disclosure.open=true;
  const panel=element.closest<HTMLElement>('.workspace-side');if(!panel||panel.scrollHeight<=panel.clientHeight+1||getComputedStyle(panel).overflowY==='visible')return;
  const row=element.getBoundingClientRect(),box=panel.getBoundingClientRect();
  if(row.top<box.top+8)panel.scrollBy({top:row.top-box.top-8,behavior:'smooth'});else if(row.bottom>box.bottom-8)panel.scrollBy({top:row.bottom-box.bottom+8,behavior:'smooth'});
}
export function PlaceWalkingDetails({place,onClose,children}:{place:WalkingPlace;onClose:()=>void;children?:ReactNode}){
  const {selected}=useApp(),station=!!place.kind;
  const typeLabel=place.typeLabel??(place.kind==='bus'?'버스정류장':place.kind==='subway'?'지하철역':facilityCategories.find(([id])=>id===place.category)?.[1]??'시설');
  const requestKey=JSON.stringify([selected?.id,selected?.coordinates,place.id,place.coordinates]);
  return <div className={'facility-popup'+(station?' transit-popup':'')} role="dialog" aria-label={station?'정류장 상세 정보':'시설 상세 정보'}>
    <button type="button" className="facility-popup-close" aria-label={station?'정류장 상세 닫기':'시설 상세 닫기'} onClick={onClose}>×</button>
    <h3>{place.name}</h3><small className="facility-popup-type">{typeLabel}</small>{place.lineName&&<small className="facility-popup-line">{place.lineName}</small>}<FacilityWalking key={requestKey} place={place}/>
    {place.kind==='subway'&&<small className="facility-popup-basis">역 대표 위치 기준</small>}{children}
  </div>;
}
export function FacilityWalking({place}:{place:Pick<WalkingPlace,'coordinates'>}){
  const origin=useOrigin();const status=useWalkingStatus(place.coordinates);
  // Only the selected place is queried. Cached results, in-flight requests and the quota pause are handled by route-client.
  useEffect(()=>{
    if(!origin)return;const state=walkingStatus(origin,place.coordinates).state;if(state==='ok'||state==='loading')return;
    fetchWalking(origin,place.coordinates).catch(()=>{});
  },[origin?.lat,origin?.lng,place.coordinates.lat,place.coordinates.lng]);
  const busy=status.state==='loading'||(status.state==='idle'&&!!origin);
  return <div className="facility-walking" aria-label="실제 도보 경로" aria-live="polite">{busy?<small role="status">도보 확인 중</small>:status.state==='ok'?<strong>도보 {minutes(status.route.seconds)}분 · {Math.round(status.route.distanceMeters)}m</strong>:<small>{unavailableText(status)}</small>}</div>;
}
