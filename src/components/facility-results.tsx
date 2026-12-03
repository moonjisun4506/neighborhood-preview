'use client';
import {useEffect,useRef} from 'react';
import {useFacilities} from './facilities-provider';
import {WalkOrStraight,revealInPanel} from './facility-walking';
import {facilityCategories} from '@/lib/facilities';
import {Button} from './ui';
export function FacilitySummary(){
  const {places,loading,available,enabled,categories}=useFacilities();
  const failed=enabled.filter(c=>categories[c]?.status==='error');
  return <><strong>{!available?'기준 주소 필요':!enabled.length?'표시 항목 없음':places.length?`표시된 ${places.length}곳`:loading?'시설 조회 중…':failed.length?'시설 조회 실패':'검색 결과 없음'}</strong><p>{available?'선택 주소 기준 · 직선거리 순':'실제 검색 결과에서 주소를 먼저 선택해 주세요.'}</p>{failed.length>0&&<p>{failed.length}개 종류 조회 실패 · 표시된 결과만 확인할 수 있습니다.</p>}</>;
}
export function FacilityResults(){
  const {places,loading,available,enabled,categories,retry,focus,focusId}=useFacilities();const list=useRef<HTMLDivElement>(null);
  const failed=enabled.filter(c=>categories[c]?.status==='error');const partial=enabled.filter(c=>categories[c]?.response?.warning);
  const limited=enabled.some(c=>categories[c]?.response?.limited);
  const groups=facilityCategories.filter(([category])=>enabled.includes(category)).map(([category,label])=>({category,label,places:places.filter(p=>p.category===category)}));
  useEffect(()=>{if(focusId)revealInPanel(list.current?.querySelector<HTMLElement>(`.facility-result[data-place-id="${CSS.escape(focusId)}"]`)??null);},[focusId]);
  if(!available)return null;
  return <section className="facility-results" aria-label="주변 시설 검색 결과"><div className="facility-results-heading"><h3>생활시설</h3><span>표시된 {places.length}곳</span></div>{loading&&<p role="status">시설 조회 중…</p>}{!enabled.length&&<p>표시할 시설 종류를 켜 주세요.</p>}{!loading&&enabled.length>0&&!places.length&&!failed.length&&<p>이 반경에서 선택한 시설의 검색 결과가 없습니다.</p>}{(failed.length>0||partial.length>0)&&<div className="facility-errors" role="alert">{failed.map(c=><p key={c}>{facilityCategories.find(x=>x[0]===c)?.[1]}: {categories[c]?.error}</p>)}{partial.map(c=><p key={c}>{facilityCategories.find(x=>x[0]===c)?.[1]}: {categories[c]?.response?.warning}</p>)}<Button onClick={retry}>실패한 시설 다시 조회</Button></div>}{limited&&<p className="field-help">일부 결과 · 전체 시설 수가 아닙니다.</p>}
    <div className="facility-result-list" ref={list}>{groups.map(group=><section className="nearest-facility-group" data-category={group.category} key={group.category}><h4>{group.label}</h4>{group.places.map((place,index)=><button type="button" key={place.category+'-'+place.id} className="facility-result" data-category={place.category} data-place-id={place.id} data-distance={Math.round(place.distanceMeters)} aria-pressed={place.id===focusId} onClick={()=>focus(place.id===focusId?null:place.id)}><span><strong>{place.name}</strong></span><WalkOrStraight className="walking-label" destination={place.coordinates} straight={place.distanceMeters} auto={index===0} inline detail/></button>)}{!group.places.length&&categories[group.category]?.status==='success'&&<p>검색 결과 없음</p>}</section>)}</div><p className="field-help">직선거리 순 · 도보는 확인된 경로 기준</p><details className="ui-details"><summary>ⓘ 상세 정보</summary><p>카카오 장소 검색 · 종류별 직선거리 기준 가까운 2곳입니다. 전체 시설 수가 아니며, 지도에도 같은 시설을 표시합니다. 도보 시간·거리는 카카오·TMAP의 실제 경로 결과입니다.</p></details></section>;
}
