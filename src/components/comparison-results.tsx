'use client';
import {searchRadius,nearestFacilities} from '@/lib/facilities';
import {useEffect,useReducer,useRef,useState} from 'react';
import {housingTypes,rentMonths} from '@/lib/rent';
import {compareAddress,compareJourney,type ComparisonData} from '@/lib/comparison';
import type {AddressRecord,Coordinates} from '@/lib/demo-data';
import {fetchWalking,peekWalking,subscribeRoutes,walkingStatus} from '@/lib/route-client';
import {monthlyFormula} from '@/lib/transit';
import {noiseAvailability,noiseMetricComparison,noiseComparisonBasis,type NoiseResult} from '@/lib/noise';
import {useApp} from './app-provider';
import {costFact,houseFacts,compareSummary} from '@/lib/compare-summary';
export function useComparison(items:AddressRecord[]){
  const {data,update}=useApp();const [type,setType]=useState('sh'),[month,setMonth]=useState(()=>rentMonths()[0]),[min,setMin]=useState('0'),[max,setMax]=useState('');
  const [results,setResults]=useState<Record<string,ComparisonData>>({}),[loading,setLoading]=useState(false),[queried,setQueried]=useState(''),[revision,setRevision]=useState(0);const abort=useRef<AbortController|null>(null);
  useEffect(()=>{const times=Object.values(results).flatMap(r=>r.routes?.expiresAt?[Date.parse(r.routes.expiresAt)]:[]);if(!times.length)return;const timer=setTimeout(()=>setResults(old=>Object.fromEntries(Object.entries(old).map(([id,r])=>[id,r.routes?.expiresAt&&Date.parse(r.routes.expiresAt)<=Date.now()?{...r,routes:undefined,routeError:'경로 자료 유효기간 만료 · 교통 탭에서 다시 조회해 주세요.'}:r]))),Math.max(0,Math.min(...times)-Date.now()));return()=>clearTimeout(timer);},[results]);
  const signature=JSON.stringify({items:items.map(a=>[a.id,a.coordinates]),radius:searchRadius,destination:data.destinationLocation,days:data.commuteDays,roundTrip:data.commuteRoundTrip,type,month,min,max});
  useEffect(()=>{abort.current?.abort();setLoading(false);setResults({});setQueried('');return()=>abort.current?.abort();},[signature]);
  async function run(event:React.FormEvent){event.preventDefault();abort.current?.abort();const controller=new AbortController();abort.current=controller;setResults({});setQueried(signature);setRevision(v=>v+1);setLoading(true);
    try{for(const item of items){if(controller.signal.aborted)break;const result=await compareAddress(item,{radius:searchRadius,destination:data.destinationLocation,days:data.commuteDays,roundTrip:data.commuteRoundTrip,type,month,min,max},controller.signal);if(!controller.signal.aborted)setResults(old=>({...old,[item.id]:result}));}}catch{/* Cancellation hides stale results. */}finally{if(!controller.signal.aborted)setLoading(false);}
  }
  const controls=<section className="comparison-controls white-panel"><h2>모든 주소에 공통으로 적용할 비교 조건</h2><form onSubmit={run}><div className="rent-fields"><label>비교 주택 유형<select value={type} onChange={e=>setType(e.target.value)}>{Object.entries(housingTypes).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><label>비교 계약월<select value={month} onChange={e=>setMonth(e.target.value)}>{rentMonths().map(m=><option key={m} value={m}>{m.slice(0,4)}년 {m.slice(4)}월</option>)}</select></label><label>비교 최소 보증금 (만원)<input required type="number" min="0" step="1" value={min} onChange={e=>setMin(e.target.value)}/></label><label>비교 최대 보증금 (만원)<input type="number" min={min||0} step="1" placeholder="상한 없음" value={max} onChange={e=>setMax(e.target.value)}/></label><label>월 이용 일수<input type="number" min="0" max="31" step="1" required value={data.commuteDays} onChange={e=>update({commuteDays:Number(e.target.value)})}/></label></div><label><input type="checkbox" checked={data.commuteRoundTrip} onChange={e=>update({commuteRoundTrip:e.target.checked})}/> 왕복 비용으로 비교</label><p>공통 목적지: {data.destinationLocation?.address??'미등록 · 주소 미리보기에서 주요 장소를 검색해 등록하세요.'}</p><details className="ui-details"><summary>ⓘ 데이터 출처 및 한계</summary><p className="field-help">시설·정류장: 모든 주소에서 2km 안 직선거리 순(카카오 장소 검색). 도보 시간은 실제 경로가 확인된 경우만 표시합니다. 경로: 제공된 대중교통 경로 중 최단 시간, 없으면 실제 도보 경로. 월 교통비: 가는 편 요금 × (왕복이면 2) × 월 이용 일수. 월세: 같은 계약월·주택 유형·보증금 범위의 시·군·구 통계(국토교통부). 소음: 각 주소 반경 1km 공식 측정지점 값이며 집 내부 소음이 아닙니다.</p></details><button className="ui-button selected" disabled={loading||items.length<2} type="submit">{loading?'같은 조건으로 조회 중…':'같은 조건으로 비교 조회'}</button></form></section>;
  function cell(key:string,id:string){const result=queried===signature?results[id]:undefined;if(!result)return <><strong>정보 없음</strong><p>{loading&&queried===signature?'실제 자료 조회 중…':'공통 조건을 선택하고 비교 조회를 눌러 주세요.'}</p></>;if(result.unavailable)return <p>{result.unavailable}</p>;
    const origin=items.find(a=>a.id===id)?.coordinates??null;
    if(key==='facilities')return origin?<FacilitiesCell origin={origin} facilities={result.facilities}/>:<p>정보 없음</p>;
    if(key==='transit')return result.nearby?(origin?<TransitCell origin={origin} nearby={result.nearby}/>:<p>정보 없음</p>):<p>정보 없음 · {result.transitError}</p>;
    if(key==='noise')return result.noise?<NoiseCell noise={result.noise}/>:<p>조회 실패 · {result.noiseError}</p>;
    const journey=compareJourney(result.routes,data.commuteDays,data.commuteRoundTrip);
    if(key==='route')return <RouteCell origin={origin} destination={data.destinationLocation?.source==='kakao'?data.destinationLocation.coordinates:null} journey={journey} error={result.routeError??result.routes?.outbound.message}/>;
    // 도보 대체 결과는 요금이 아니다: 대중교통 경로가 있을 때만 요금으로 계산한다.
    if(key==='cost'){const cost=costFact(journey,data.commuteDays,data.commuteRoundTrip);return cost.status==='ok'?<><strong className="cmp-key">월 {cost.won.toLocaleString()}원</strong><small>편도 {cost.formula}</small></>:cost.status==='nofare'?<strong className="cmp-key">요금 확인 불가</strong>:cost.status==='days'?<><strong className="cmp-key">정보 없음</strong><small>월 이용 일수 확인 필요</small></>:<><strong className="cmp-key">정보 없음</strong><small>대중교통 경로·요금 없음</small></>;}
    if(key==='rent'){const rent=result.rent;return rent?<><strong className="cmp-key">{rent.statistics.medianRent===null?'정보 없음':`월세 중위값 ${rent.statistics.medianRent.toLocaleString()}만원`}</strong><small>{rent.region.name} · {housingTypes[rent.type]} · 지역 통계</small><details className="cmp-more"><summary>자세히 보기</summary><p>{rent.month.slice(0,4)}년 {rent.month.slice(4)}월 · 거래 {rent.statistics.count}건 · 보증금 중위값 {rent.statistics.medianDeposit===null?'정보 없음':`${rent.statistics.medianDeposit.toLocaleString()}만원`}</p>{rent.statistics.smallSample&&<p>표본 부족 · 5건 미만</p>}<p>개별 집의 계약 월세가 아닌 시·군·구 참고 통계입니다.</p></details></>:<p>정보 없음 · {result.rentError}</p>;}
    return <strong>정보 없음</strong>;
  }
  const done=queried===signature&&!loading&&items.length>=2&&items.every(a=>Boolean(results[a.id])&&!results[a.id].unavailable);
  const ai=done?<CompareSummaryPanel houses={items.map((a,i)=>({name:'집 '+'ABC'[i],result:results[a.id],origin:a.coordinates??null}))} destination={data.destinationLocation?.source==='kakao'?data.destinationLocation.coordinates:null} destinationName={data.destination||data.destinationLocation?.label||null} days={data.commuteDays} roundTrip={data.commuteRoundTrip}/>:<section className="white-panel ai-panel cmp-summary"><h2>✨ AI 집 비교 요약</h2><p>{loading?'비교 조회가 끝나면 요약이 표시돼요.':'같은 조건으로 비교 조회를 완료하면 요약이 표시돼요.'}</p></section>;
  return {controls,cell,ai};
}

const walkMinutes=(seconds:number)=>Math.max(1,Math.ceil(seconds/60));
function useRouteTick(){const [,tick]=useReducer((v:number)=>v+1,0);useEffect(()=>subscribeRoutes(tick),[]);}
/** 실제 도보 경로(캐시)만 시간으로 표시. 없으면 직선거리만 보여 주고, 사용자가 누를 때만 기존 카카오→TMAP 경로로 조회한다. */
function PlaceWalk({origin,place}:{origin:Coordinates;place:{coordinates:Coordinates;distanceMeters:number}}){
  useRouteTick();const status=walkingStatus(origin,place.coordinates);
  if(status.state==='ok')return <b className="cmp-walk">도보 {walkMinutes(status.route.seconds)}분</b>;
  return <span className="cmp-walk">직선거리 {Math.round(place.distanceMeters)}m{status.state==='idle'&&<button type="button" className="cmp-walk-btn" onClick={()=>{fetchWalking(origin,place.coordinates).catch(()=>{});}}>도보 확인</button>}{status.state==='loading'&&<small> · 도보 확인 중</small>}</span>;
}
function FacilitiesCell({origin,facilities}:{origin:Coordinates;facilities:ComparisonData['facilities']}){
  const groups=facilities.map(f=>({...f,places:f.response&&f.category?nearestFacilities(origin,f.response.places,f.category,searchRadius):[]}));
  const signature=JSON.stringify(groups.flatMap(g=>g.places.map(p=>p.id)));
  // 저장된 도보 캐시만 확인한다(외부 도보 API 호출 없음).
  useEffect(()=>{void peekWalking(origin,groups.flatMap(g=>g.places.map(p=>p.coordinates)));// eslint-disable-next-line react-hooks/exhaustive-deps
  },[origin.lat,origin.lng,signature]);
  const line=(g:typeof groups[number],count:number)=>g.error?<span>조회 실패</span>:!g.places.length?<span>조회 결과 없음</span>:g.places.slice(0,count).map(p=><span key={p.id} className="cmp-place">{p.name} · <PlaceWalk origin={origin} place={p}/></span>);
  return <div className="cmp-facilities">{groups.map(g=><p key={g.label}><b className="cmp-cat">{g.label}</b> {line(g,1)}</p>)}<details className="cmp-more"><summary>자세히 보기</summary>{groups.map(g=><div key={g.label}><b className="cmp-cat">{g.label}</b>{line(g,2)}</div>)}</details></div>;
}
/** 버스·지하철도 생활시설과 같은 기준: 캐시된 실제 도보 시간, 없으면 직선거리 + '도보 확인'(사용자 선택 시에만 조회). */
function TransitCell({origin,nearby}:{origin:Coordinates;nearby:NonNullable<ComparisonData['nearby']>}){
  const stations=(['bus','subway'] as const).map(kind=>({kind,station:nearby.stations.find(s=>s.kind===kind)}));
  const signature=JSON.stringify(stations.map(s=>s.station?.id??null));
  // 저장된 도보 캐시만 확인한다(외부 도보 API 호출 없음).
  useEffect(()=>{void peekWalking(origin,stations.flatMap(s=>s.station?[s.station.coordinates]:[]));// eslint-disable-next-line react-hooks/exhaustive-deps
  },[origin.lat,origin.lng,signature]);
  return <div className="cmp-facilities">{stations.map(({kind,station})=><p key={kind}><b className="cmp-cat">{kind==='bus'?'버스':'지하철'}</b> {station?<span className="cmp-place">{station.name} · <PlaceWalk origin={origin} place={station}/></span>:<span>검색 반경 내 조회 결과 없음</span>}</p>)}</div>;
}
/** 우선순위: 대중교통 → (대중교통 없음) 실제 도보 경로 → 경로 확인 불가. 도보는 한 번만 조회하고 캐시·중복 방지·한도 처리는 route-client가 맡는다. */
function RouteCell({origin,destination,journey,error}:{origin:Coordinates|null;destination:Coordinates|null;journey:ReturnType<typeof compareJourney>;error?:string}){
  useRouteTick();const out=journey.outbound,tried=useRef(false);
  const walkable=!out&&origin&&destination?{origin,destination}:null,status=walkable?walkingStatus(walkable.origin,walkable.destination):null;
  useEffect(()=>{if(!walkable||tried.current)return;tried.current=true;void (async()=>{await peekWalking(walkable.origin,[walkable.destination]);if(walkingStatus(walkable.origin,walkable.destination).state==='idle')await fetchWalking(walkable.origin,walkable.destination).catch(()=>{});})();// eslint-disable-next-line react-hooks/exhaustive-deps
  },[walkable?.origin.lat,walkable?.origin.lng,walkable?.destination.lat,walkable?.destination.lng]);
  if(out)return <><strong className="cmp-key">대중교통 {out.minutes}분{out.transfers!==null?` · 환승 ${out.transfers}회`:''}</strong><details className="cmp-more"><summary>경로 자세히 보기</summary><p>{out.legs.filter(l=>l.mode!=='walk').map(l=>`${l.mode==='bus'?'🚌':'🚇'} ${l.lines.join('/')||'노선 정보 없음'}`).join(' → ')||'탑승 구간 정보 없음'}</p><p>가는 편 최단 시간 · 실제 운행 시간 보장 아님</p></details></>;
  if(!destination)return <p>주요 장소 미등록</p>;
  if(status?.state==='ok')return <><strong className="cmp-key">도보 {walkMinutes(status.route.seconds)}분</strong><small>대중교통 경로 없음 · 실제 도보 경로 {Math.round(status.route.distanceMeters).toLocaleString('ko-KR')}m</small></>;
  if(status?.state==='loading')return <p role="status">도보 경로 확인 중…</p>;
  return <><strong className="cmp-key">경로 확인 불가</strong>{error&&<small>{error}</small>}</>;
}
/** 소음.zip과 같은 비교 결과(point.comparison: 같은 분기·같은 지역 유형)만 수준으로 표시한다. 없으면 '수준 비교 자료 부족'. */
function NoiseCell({noise}:{noise:NoiseResult}){
  const availability=noiseAvailability(noise),point=noise.points[0];
  if(availability!=='measured'||!point)return <p>{availability==='error'?'조회 실패 · 자료 유무 미확인':availability==='unsupported'?'지원 지역 아님':'자료 없음'}</p>;
  const metrics=[point.metrics.find(m=>/주간/.test(m.label)),point.metrics.find(m=>/야간/.test(m.label))].filter(m=>!!m);const shown=metrics.length?metrics:point.metrics.slice(0,1);
  return <div className="cmp-noise">{shown.map(m=>{const c=noiseMetricComparison(point,m.label);return <p key={m.label}><b>{/주간/.test(m.label)?'주간':/야간/.test(m.label)?'야간':m.label} {m.db} dB</b> · {c?c.label:'수준 비교 자료 부족'}</p>;})}<small>측정지점 {Math.round(point.distanceMeters)}m{point.comparison?' · 같은 조건의 측정지점 대비':''}</small>
    <details className="cmp-more"><summary>자세히 보기</summary><p>{point.name} · {point.measuredPeriod}</p><p>{shown.map(m=>m.label+' '+m.db+' dB').join(' · ')}</p>{point.comparison&&<p>{noiseComparisonBasis(point.comparison)}</p>}<p><a href={point.sourceUrl} target="_blank" rel="noreferrer">{point.source}</a></p><p>측정지점 값이며 집 내부 소음이 아닙니다. 집마다 측정 위치·시기가 달라 수치만으로 더 조용한 집을 판단할 수 없습니다.</p></details></div>;
}

/** 비교표와 같은 조회 결과·계산 함수로 만든 짧은 비교 요약. 도보 캐시가 갱신되면 함께 갱신된다. 새 API 호출 없음. */
function CompareSummaryPanel({houses,destination,destinationName,days,roundTrip}:{houses:{name:string;result:ComparisonData;origin:Coordinates|null}[];destination:Coordinates|null;destinationName:string|null;days:number;roundTrip:boolean}){
  useRouteTick();
  const facts=houses.map(h=>houseFacts(h.name,h.result,h.origin,{destination,days,roundTrip,walk:walkingStatus}));
  const summary=compareSummary(facts,{destination:destination?destinationName??'주요 장소':null,days,roundTrip});
  return <section className="white-panel ai-panel cmp-summary" aria-label="AI 집 비교 요약"><h2>✨ AI 집 비교 요약</h2>
    <h3>한눈에 보는 결론</h3><p className="cmp-summary-conclusion">{summary.conclusion}</p>
    {summary.sections.map(s=><div key={s.key} className="cmp-summary-item" data-summary-key={s.key}><h3>{s.title}</h3><p>{s.text}</p></div>)}
    <h3>추가 확인 사항</h3><ul>{summary.checks.map(c=><li key={c}>{c}</li>)}</ul>
    <details className="ui-details"><summary>ⓘ 요약 근거 보기</summary><ul>{summary.basis.map(b=><li key={b}>{b}</li>)}</ul></details>
  </section>;
}
