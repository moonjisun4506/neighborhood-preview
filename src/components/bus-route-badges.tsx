'use client';
import {useEffect,useState} from 'react';
import {busKindLabels,validArsId,type BusRoutesResult} from '@/lib/bus-routes';
type State={status:'loading'}|{status:'done';result:BusRoutesResult}|{status:'error'};
// One request per stop per page session, shared by the map card and the list row.
const cache=new Map<string,Promise<BusRoutesResult>>();
function load(arsId:string){let task=cache.get(arsId);if(!task){task=fetch('/api/transit/bus-routes?arsId='+arsId).then(r=>r.ok?r.json():Promise.reject(r));task.catch(()=>cache.delete(arsId));cache.set(arsId,task);}return task;}
/** Route numbers at a bus stop; rendered (and fetched) only for the selected stop. */
export function BusRouteBadges({arsId}:{arsId:string|null}){
  const [state,setState]=useState<State>({status:'loading'});
  useEffect(()=>{if(!validArsId(arsId)){setState({status:'error'});return;}let live=true;setState({status:'loading'});load(arsId).then(result=>{if(live)setState({status:'done',result});},()=>{if(live)setState({status:'error'});});return()=>{live=false;};},[arsId]);
  if(state.status==='loading')return <span className="bus-routes" data-status="loading" role="status">경유 노선 확인 중…</span>;
  if(state.status==='error'||!state.result.routes.length)return <span className="bus-routes" data-status="empty">노선 정보 확인 불가</span>;
  const {routes,asOf}=state.result;
  return <span className="bus-routes" data-status="ok" aria-label={`정차 버스 ${routes.length}개 노선`}>
    <span className="bus-route-list">{routes.map(r=><span key={r.name} className="bus-route-badge" data-kind={r.kind} title={busKindLabels[r.kind]+' 버스'}>{r.name}</span>)}</span>
    <small className="bus-routes-note" data-as-of={asOf}>공식 데이터 기준일 {asOf.slice(0,4)}.{asOf.slice(4,6)}.{asOf.slice(6)} · 서울시 버스노선별 정류소 정보 · 종류는 노선번호 체계 기준 · 실시간 도착 정보 아님</small>
  </span>;
}
