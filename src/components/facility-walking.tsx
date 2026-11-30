'use client';
import {RouteError} from '@/lib/kakao-route';
import {useEffect,useReducer,useState,type ReactNode} from 'react';
import {useApp} from './app-provider';
import type {Coordinates} from '@/lib/demo-data';
import {fetchWalking,subscribeRoutes,walkingStatus,type WalkingStatus} from '@/lib/route-client';
import {facilityCategories,type FacilityCategory} from '@/lib/facilities';
type WalkingPlace={id:string;name:string;coordinates:Coordinates;kind?:'bus'|'subway';category?:FacilityCategory};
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
/** 화면에 보이는 장소의 실제 도보 경로를 누르지 않아도 차례로 조회한다(동시에 3건). 이미 조회했거나 실패한 곳은 다시 부르지 않는다. */
// 자동 도보 조회 제한: 한 번에 최대 autoWalkingLimit곳까지만 자동으로 부르고, 429(호출 한도) 이후에는 잠시 멈춘다.
// 사용자가 직접 장소를 누를 때의 조회는 그대로 시도한다.
export const autoWalkingLimit=24;
let autoPausedUntil=0;const autoPause=10*60*1000;
export function useAutoWalking(destinations:Coordinates[]){
  const origin=useOrigin();const signature=JSON.stringify(destinations.map(d=>[d.lat,d.lng]));
  useEffect(()=>{
    if(!origin||!destinations.length)return;let stopped=false;
    if(Date.now()<autoPausedUntil)return;
    const queue=destinations.filter(d=>walkingStatus(origin,d).state==='idle').slice(0,autoWalkingLimit);
    const work=async()=>{while(queue.length&&!stopped){if(Date.now()<autoPausedUntil){queue.length=0;break;}const d=queue.shift()!;if(walkingStatus(origin,d).state!=='idle')continue;try{await fetchWalking(origin,d);}catch(error){/* 실패한 곳은 '도보 정보 확인 불가'로 보인다 */if(error instanceof RouteError&&error.code==='QUOTA'){autoPausedUntil=Date.now()+autoPause;queue.length=0;}}}};
    const timer=setTimeout(()=>{void Promise.all(Array.from({length:Math.min(3,queue.length)},work));},250);
    return()=>{stopped=true;clearTimeout(timer);};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[origin?.lat,origin?.lng,signature]);
}
/** 실제 도보 시간만 보여 준다. 직선거리를 시간으로 바꾸지 않는다. */
export function WalkTime({destination,compact=false,stacked=false}:{destination:Coordinates;compact?:boolean;stacked?:boolean}){
  const status=useWalkingStatus(destination);
  if(status.state==='ok')return <span className="walk-time" data-walking="ok">도보 {minutes(status.route.seconds)}분{compact?'':<small>{stacked?'걷는 길 ':' · '}{Math.round(status.route.distanceMeters).toLocaleString('ko-KR')}m</small>}</span>;
  return <span className="walk-time walk-pending" data-walking={status.state}>{status.state==='unavailable'?'도보 정보 없음':'도보 확인 중'}</span>;
}
/** List label: actual Kakao walking time and distance only; straight-line distance is never converted. */
export function WalkingLabel({destination}:{destination:Coordinates}){
  const status=useWalkingStatus(destination);
  return <span className="walking-label" data-walking={status.state}>{status.state==='ok'?`도보 약 ${minutes(status.route.seconds)}분 · ${Math.round(status.route.distanceMeters)}m`:status.state==='loading'?'도보 조회 중…':status.state==='unavailable'?'도보 정보 확인 불가':'도보 확인 대기'}</span>;
}
const walkDistance=(meters:number)=>meters<1000?`${Math.round(meters)}m`:`${(meters/1000).toFixed(1)}km`;
const walkDuration=(seconds:number)=>{const total=minutes(seconds),h=Math.floor(total/60),m=total%60;return h?`${h}시간${m?` ${m}분`:''}`:`${m}분`;};
/** 주요 장소까지 걸어서: 상세를 열면 카카오 도보 경로를 한 번 조회한다. 직선거리를 시간으로 바꾸지 않는다. */
export function DestinationWalking({destination}:{destination:Coordinates}){
  const origin=useOrigin();const status=useWalkingStatus(destination);
  useEffect(()=>{
    if(!origin||walkingStatus(origin,destination).state==='ok')return;
    fetchWalking(origin,destination).catch(()=>{});
  },[origin?.lat,origin?.lng,destination.lat,destination.lng]);
  const busy=status.state==='loading'||(status.state==='idle'&&!!origin);
  return <div className="journey-walk" data-walking={status.state} aria-label="주요 장소까지 도보" aria-live="polite"><span className="journey-walk-label">도보</span>
    {status.state==='ok'?<><strong>약 {walkDuration(status.route.seconds)} · {walkDistance(status.route.distanceMeters)}</strong><small>카카오 도보 경로 기준 · 걷는 길 거리</small></>
      :busy?<span>경로 조회 중…</span>:<span>{status.state==='unavailable'&&status.message?status.message:'정보 확인 불가'}</span>}
  </div>;
}
/** Desktop side panel only: bring a selected row into view without moving the page on mobile. */
export function revealInPanel(element:HTMLElement|null){
  if(!element)return;const disclosure=element.closest('details');if(disclosure&&!disclosure.open)disclosure.open=true;
  const panel=element.closest<HTMLElement>('.workspace-side');if(!panel||panel.scrollHeight<=panel.clientHeight+1||getComputedStyle(panel).overflowY==='visible')return;
  const row=element.getBoundingClientRect(),box=panel.getBoundingClientRect();
  if(row.top<box.top+8)panel.scrollBy({top:row.top-box.top-8,behavior:'smooth'});else if(row.bottom>box.bottom-8)panel.scrollBy({top:row.bottom-box.bottom+8,behavior:'smooth'});
}
export function PlaceWalkingDetails({place,onClose,onOpenDetails,children}:{place:WalkingPlace;onClose:()=>void;onOpenDetails?:()=>void;children?:ReactNode}){
  const {selected}=useApp(),station=!!place.kind;
  const typeLabel=place.kind==='bus'?'버스정류장':place.kind==='subway'?'지하철역':facilityCategories.find(([id])=>id===place.category)?.[1]??'시설';
  const requestKey=JSON.stringify([selected?.id,selected?.coordinates,place.id,place.coordinates]);
  return <div className={'facility-popup'+(station?' transit-popup':'')} role="dialog" aria-label={station?'정류장 상세 정보':'시설 상세 정보'}>
    <button type="button" className="facility-popup-close" aria-label={station?'정류장 상세 닫기':'시설 상세 닫기'} onClick={onClose}>×</button>
    <h3>{place.name}</h3><small className="facility-popup-type">{typeLabel}</small><FacilityWalking key={requestKey} place={place}/>
    {onOpenDetails&&<button type="button" className="btn btn-soft btn-small facility-popup-details" onClick={onOpenDetails}>상세 정보 열기</button>}
    {place.kind==='subway'&&<small>역 대표 위치 기준 · 실제 출입구까지의 경로와 다를 수 있습니다.</small>}{children}
  </div>;
}
export function FacilityWalking({place}:{place:Pick<WalkingPlace,'coordinates'>}){
  const origin=useOrigin();const status=useWalkingStatus(place.coordinates);
  // Only the selected place is queried. Tab results and in-flight requests are reused by route-client.
  useEffect(()=>{
    if(!origin||walkingStatus(origin,place.coordinates).state==='ok')return;
    fetchWalking(origin,place.coordinates).catch(()=>{});
  },[origin?.lat,origin?.lng,place.coordinates.lat,place.coordinates.lng]);
  const busy=status.state==='loading'||(status.state==='idle'&&!!origin);
  return <div className="facility-walking" aria-label="실제 도보 경로" aria-live="polite">{busy?<small role="status">도보 경로 조회 중…</small>:status.state==='ok'?<strong>도보 {Math.round(status.route.distanceMeters)}m · 예상 {Math.ceil(status.route.seconds/60)}분</strong>:<small>도보 정보 확인 불가</small>}</div>;
}
