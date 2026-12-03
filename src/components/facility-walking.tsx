'use client';
import {RouteError} from '@/lib/kakao-route';
import {useEffect,useReducer,useRef,useState,type ReactNode,type RefObject} from 'react';
import {useApp} from './app-provider';
import type {Coordinates} from '@/lib/demo-data';
import {fetchWalking,peekWalking,subscribeRoutes,walkDisplay,walkingStatus,type WalkingStatus} from '@/lib/route-client';
import {facilityCategories,type FacilityCategory} from '@/lib/facilities';
type WalkingPlace={id:string;name:string;coordinates:Coordinates;kind?:'bus'|'subway';category?:FacilityCategory;typeLabel?:string;lineName?:string|null};
function useOrigin(){const {selected}=useApp();return selected?.source==='kakao'?selected.coordinates??null:null;}
/** Live view of this tab's Kakao walking results for the selected house → destination. */
export function useWalkingStatus(destination:Coordinates|null|undefined):WalkingStatus{
  const origin=useOrigin();const [mounted,setMounted]=useState(false);const [,refresh]=useReducer((v:number)=>v+1,0);
  useEffect(()=>{setMounted(true);return subscribeRoutes(refresh);},[]);
  const status:WalkingStatus=mounted&&origin&&destination?walkingStatus(origin,destination):{state:'idle'};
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
/** 자동 조회 대상인지: 아직 한 번도 확인하지 않은 경로만(캐시 적중·조회 중·실패·한도 초과는 다시 부르지 않는다). */
export const shouldAutoWalk=(status:WalkingStatus)=>status.state==='idle';
/** 치안 탭: 켜 둔 종류(경찰서 / 지구대·파출소)에서 가까운 1곳만 자동 조회 대상. */
export function safetyAutoWalkIds(places:{id:string;kind:string;distanceMeters:number}[],enabledKinds:readonly string[],perKind=1){
  return new Set(enabledKinds.flatMap(kind=>places.filter(p=>p.kind===kind).sort((a,b)=>a.distanceMeters-b.distanceMeters).slice(0,perKind).map(p=>p.id)));
}
/**
 * 화면에 보이는 카드만 도보 경로를 자동 조회한다(스크롤로 새로 보이는 카드 포함).
 * 탭 캐시 → 서버 캐시(/api/routes/walk가 먼저 확인) → 카카오 → TMAP 순서이고, 같은 경로는 한 번만, 동시에는 2건까지(route-client).
 * 출발지(선택한 집)가 바뀌면 관찰을 새로 시작하고, 결과는 출발지·목적지 좌표별로 따로 저장되어 이전 집 결과가 섞이지 않는다.
 */
export function useAutoWalk(ref:RefObject<Element|null>,destination:Coordinates,enabled=true,originOverride?:Coordinates|null){
  const selectedOrigin=useOrigin(),origin=originOverride===undefined?selectedOrigin:originOverride;
  useEffect(()=>{
    const element=ref.current;if(!enabled||!origin||!element||typeof IntersectionObserver==='undefined')return;
    let visible=false,cacheReady=false,stopped=false;
    const request=()=>{if(!stopped&&visible&&cacheReady&&shouldAutoWalk(walkingStatus(origin,destination)))fetchWalking(origin,destination).catch(()=>{});};
    // The batched cache read may already be in flight. Listen for its completion before deciding to request a route.
    const unsubscribe=subscribeRoutes(request);
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(entry=>entry.isIntersecting))return;observer.disconnect();visible=true;
      void peekWalking(origin,[destination]).then(()=>{cacheReady=true;request();});
    },{rootMargin:'0px 0px 80px 0px'});
    observer.observe(element);return()=>{stopped=true;observer.disconnect();unsubscribe();};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[enabled,origin?.lat,origin?.lng,destination.lat,destination.lng]);
}
const meterText=(m:number)=>m>=1000?(m/1000).toFixed(1)+'km':Math.round(m)+'m';
/** One short label for every place that shows walking time (map icon, tiles, 생활편의 list): only cached/verified routes become minutes. */
export function walkShortText(status:WalkingStatus){return status.state==='ok'?`도보 ${minutes(status.route.seconds)}분`:status.state==='loading'?'도보 확인 중':status.state==='unavailable'?'도보 확인 불가':'선택 시 확인';}
const unavailableText=(status:WalkingStatus)=>'도보 확인 불가'+(status.state==='unavailable'&&status.reason?` · ${status.reason}`:'');
/** 실제 도보 시간만 보여 준다. 직선거리를 시간으로 바꾸지 않는다. */
export function WalkTime({destination,compact=false,stacked=false,auto=false,straight}:{destination:Coordinates;compact?:boolean;stacked?:boolean;auto?:boolean;straight?:number}){
  const status=useWalkingStatus(destination);const ref=useRef<HTMLSpanElement>(null);useAutoWalk(ref,destination,auto);
  // 결과 없음·실패면 확인된 직선거리로 표시한다(시간으로 바꾸지 않음).
  if(status.state==='unavailable'&&straight!==undefined)return <span ref={ref} className="walk-time walk-pending" data-walking="straight">직선 {meterText(straight)}</span>;
  if(status.state==='ok')return <span ref={ref} className="walk-time" data-walking="ok">도보 {minutes(status.route.seconds)}분{compact?'':<small>{stacked?'걷는 길 ':' · '}{Math.round(status.route.distanceMeters).toLocaleString('ko-KR')}m</small>}</span>;
  return <span ref={ref} className="walk-time walk-pending" data-walking={status.state}>{walkShortText(status)}</span>;
}
const noTarget={lat:0,lng:0};
/**
 * 생활편의 카드·동네정보.zip 요약(대표 시설·가까운 버스정류장·지하철역) 공통 표시(walkDisplay 규칙).
 * auto면 화면에 보일 때 useAutoWalk로 이 목적지 1곳만 조회한다(캐시·진행 중 요청·동시 2건·한도는 route-client).
 * '도보 확인 중' 자리는 항상 비워 두어 조회 전후 크기가 같다. detail이면 확인된 실제 걷는 거리도 보여 준다.
 */
export function WalkOrStraight({destination,straight,auto=false,inline=false,detail=false,className=''}:{destination:Coordinates|null|undefined;straight?:number|null;auto?:boolean;inline?:boolean;detail?:boolean;className?:string}){
  const status=useWalkingStatus(destination);const ref=useRef<HTMLSpanElement>(null);useAutoWalk(ref,destination??noTarget,auto&&!!destination);
  const view=walkDisplay(status,straight,!!destination);
  const route=detail&&status.state==='ok'?Math.round(status.route.distanceMeters).toLocaleString('ko-KR')+'m':null;
  const note=!auto&&status.state==='idle'?'선택 시 확인':view.checking?'도보 확인 중':route&&!inline?'걷는 길 '+route:' ';
  return <span ref={ref} className={'walk-dist'+(inline?' walk-dist-inline':'')+(className?' '+className:'')} data-walking={status.state} data-display={view.state}><span className="walk-main">{view.text}{route&&inline?` · ${route}`:''}</span><small className="walk-note" aria-hidden={!view.checking&&!(status.state==='idle'&&!auto)}>{note}</small></span>;
}
/** List label: actual walking time and distance only; straight-line distance is never converted. */
export function WalkingLabel({destination,auto=false}:{destination:Coordinates;auto?:boolean}){
  const status=useWalkingStatus(destination);const ref=useRef<HTMLSpanElement>(null);useAutoWalk(ref,destination,auto);
  return <span ref={ref} className="walking-label" data-walking={status.state}>{walkShortText(status)}{status.state==='ok'?` · ${Math.round(status.route.distanceMeters)}m`:''}</span>;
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
    if(!origin)return;let attempted=false;
    const request=()=>{const state=walkingStatus(origin,place.coordinates).state;if(attempted||state!=='idle')return;attempted=true;fetchWalking(origin,place.coordinates).catch(()=>{});};
    // A selected uncached place must still be fetched after an in-flight cache-only read finishes.
    const unsubscribe=subscribeRoutes(request);request();return unsubscribe;
  },[origin?.lat,origin?.lng,place.coordinates.lat,place.coordinates.lng]);
  const busy=status.state==='loading'||(status.state==='idle'&&!!origin);
  return <div className="facility-walking" aria-label="실제 도보 경로" aria-live="polite">{busy?<small role="status">도보 확인 중</small>:status.state==='ok'?<strong>도보 {minutes(status.route.seconds)}분 · {Math.round(status.route.distanceMeters)}m</strong>:<small>{unavailableText(status)}</small>}</div>;
}
