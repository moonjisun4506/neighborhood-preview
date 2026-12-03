'use client';
import {searchRadius} from '@/lib/facilities';
import {useEffect,useReducer,useRef,useState} from 'react';
import {housingTypes,rentMonths} from '@/lib/rent';
import {compareAddress,compareJourney,comparisonFacilities,comparisonStations,comparisonKeys,comparisonRecord,comparisonChanges,comparisonResult,comparisonParts,emptyComparisonState,type CompareOptions,type ComparisonPart,type ComparisonData} from '@/lib/comparison';
import type {AddressRecord,Coordinates} from '@/lib/demo-data';
import {fetchWalking,peekWalking,subscribeRoutes,walkingStatus} from '@/lib/route-client';
import {monthlyFormula} from '@/lib/transit';
import {noiseAvailability,noiseMetricComparison,noiseComparisonBasis,type NoiseResult} from '@/lib/noise';
import {useApp} from './app-provider';
import {costFact,houseFacts,compareSummary} from '@/lib/compare-summary';
import {useAutoWalk} from './facility-walking';
import {formatComparisonText} from '@/lib/compare-summary-format';
export function useComparison(items:AddressRecord[]){
  // 비교 조건은 주택 유형만 고른다. 월세는 가장 최근 계약월·보증금 제한 없음, 교통비는 주요 장소 화면의 월 이용 일수·왕복 설정을 쓴다.
  const {data,ready,comparisonState,setComparisonState,comparisonScope}=useApp();const [info,setInfo]=useState(false);
  const state=comparisonState.scope===comparisonScope?comparisonState:emptyComparisonState(comparisonScope);
  const type=state.type,[month]=useState(()=>rentMonths()[0]),min='0',max='';
  const [loading,setLoading]=useState(false),[revision,setRevision]=useState(0),[expiry,setExpiry]=useState(0),handledRevision=useRef(0);
  const options:CompareOptions={radius:searchRadius,destination:data.destinationLocation,days:data.commuteDays,roundTrip:data.commuteRoundTrip,type,month,min,max};
  // Days/round-trip only change local calculations, not the fetched facts.
  const signature=JSON.stringify([comparisonScope,items.map(a=>comparisonKeys(a,options))]);
  const live=useRef({signature,scope:comparisonScope});live.current={signature,scope:comparisonScope};
  const results:Record<string,ComparisonData>={};for(const item of items){const record=comparisonRecord(state,comparisonScope,item);if(record)results[item.id]=record.result;}
  const setType=(value:string)=>setComparisonState(old=>({...old,type:value}));
  useEffect(()=>{setComparisonState(old=>{
    if(old.scope!==comparisonScope)return old;
    const records=Object.fromEntries(items.flatMap(a=>{const record=comparisonRecord(old,comparisonScope,a);return record?[[a.id,record]]:[];}));
    return Object.keys(records).length===Object.keys(old.records).length?old:{...old,records};
  });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[signature,setComparisonState]);
  useEffect(()=>{
    const times=items.flatMap(a=>Object.values(comparisonRecord(state,comparisonScope,a)?.expires??{})).filter((t):t is number=>typeof t==='number'&&t>Date.now());
    if(!times.length)return;const timer=setTimeout(()=>setExpiry(v=>v+1),Math.max(0,Math.min(...times)-Date.now())+1);return()=>clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[state.records,signature]);
  useEffect(()=>{
    if(!ready||comparisonScope===null||!state.started||items.length<2){setLoading(false);return;}
    const controller=new AbortController(),force=revision!==handledRevision.current;
    const tasks=items.map(address=>{const previous=comparisonRecord(state,comparisonScope,address);return {address,previous,parts:force?[...comparisonParts]:comparisonChanges(previous,address,options)};}).filter(t=>t.parts.length);
    if(!tasks.length){setLoading(false);return;}
    setLoading(true);
    // Scheduling avoids duplicate work during StrictMode's effect setup/cleanup probe.
    const timer=setTimeout(()=>{handledRevision.current=revision;void (async()=>{
      try{for(const {address,previous,parts} of tasks){
        const result=await compareAddress(address,options,controller.signal,previous?.result,parts);
        if(controller.signal.aborted||live.current.signature!==signature||live.current.scope!==comparisonScope)return;
        const record=comparisonResult(address,options,result,parts,previous);
        setComparisonState(old=>old.scope===comparisonScope?{...old,records:{...old.records,[address.id]:record}}:old);
      }}catch{/* Aborted or obsolete requests never publish results. */}finally{if(!controller.signal.aborted)setLoading(false);}
    })();},0);
    return()=>{clearTimeout(timer);controller.abort();};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[ready,comparisonScope,state.started,signature,revision,expiry,setComparisonState]);
  function run(event:React.FormEvent){event.preventDefault();setComparisonState(old=>({...old,started:true}));setRevision(v=>v+1);}
  const controls=<section className="comparison-controls white-panel"><div className="comparison-head"><h2>비교 조건</h2><button type="button" className="info-btn" aria-expanded={info} aria-controls="compare-info" aria-label="비교 기준 보기" onClick={()=>setInfo(v=>!v)}>ⓘ</button></div>{info&&<div id="compare-info" className="info-box"><p><b>월세</b> 선택한 주택 유형의 지난달({`${month.slice(0,4)}년 ${Number(month.slice(4))}월`}) 계약 거래 · 보증금 제한 없음 · 시·군·구 중간값 (국토교통부 실거래가)</p><p><b>월 교통비</b> 가는 편 요금 × 2(왕복일 때) × 월 이용 일수 · 이용 일수와 왕복 여부는 주요 장소 화면 설정을 따름</p><p><b>주요 장소까지</b> 대중교통 경로 중 가장 빠른 것, 없으면 실제 도보 경로</p><p><b>시설·정류장</b> 각 주소에서 2km 안, 직선거리 가까운 순 (카카오 장소 검색) · 도보 시간은 실제 경로가 확인된 곳만</p><p><b>소음</b> 각 주소 반경 1km 공식 측정지점 값 · 집 내부 소음이 아님</p></div>}<form onSubmit={run}><div className="rent-fields"><label>주택 유형<select value={type} onChange={e=>setType(e.target.value)}>{Object.entries(housingTypes).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label></div><button className="ui-button selected" disabled={loading||items.length<2||!ready||comparisonScope===null} type="submit">{loading?'같은 조건으로 조회 중…':'같은 조건으로 비교 조회'}</button></form></section>;
  function cell(key:string,id:string){const result=results[id];if(!result)return <><strong>정보 없음</strong><p>{loading?'실제 자료 조회 중…':'주택 유형을 고르고 비교 조회를 눌러 주세요.'}</p></>;if(result.unavailable)return <p>{result.unavailable}</p>;
    const address=items.find(a=>a.id===id)!;const part=({facilities:'facilities',transit:'nearby',route:'routes',cost:'routes',rent:'rent',noise:'noise'} as Record<string,ComparisonPart>)[key];
    if(part&&comparisonChanges(comparisonRecord(state,comparisonScope,address),address,options).includes(part))return <p role="status">실제 자료 조회 중…</p>;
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
  const done=state.started&&!loading&&items.length>=2&&items.every(a=>Boolean(results[a.id])&&!results[a.id].unavailable&&!comparisonChanges(comparisonRecord(state,comparisonScope,a),a,options).length);
  const ai=done?<CompareSummaryPanel houses={items.map((a,i)=>({name:'집 '+'ABC'[i],result:results[a.id],origin:a.coordinates??null}))} destination={data.destinationLocation?.source==='kakao'?data.destinationLocation.coordinates:null} destinationName={data.destination||data.destinationLocation?.label||null} days={data.commuteDays} roundTrip={data.commuteRoundTrip}/>:<section className="white-panel ai-panel cmp-summary"><h2>✨ AI 집 비교 요약</h2><p>{loading?'비교 조회가 끝나면 요약이 표시돼요.':'같은 조건으로 비교 조회를 완료하면 요약이 표시돼요.'}</p></section>;
  return {controls,cell,ai};
}

const walkMinutes=(seconds:number)=>Math.max(1,Math.ceil(seconds/60));
function useRouteTick(){const [,tick]=useReducer((v:number)=>v+1,0);useEffect(()=>subscribeRoutes(tick),[]);}
/** Only the displayed representative auto-fetches when visible, using the shared route queue and cache. */
function PlaceWalk({origin,place}:{origin:Coordinates;place:{coordinates:Coordinates;distanceMeters:number}}){
  useRouteTick();const status=walkingStatus(origin,place.coordinates),ref=useRef<HTMLElement>(null);useAutoWalk(ref,place.coordinates,true,origin);
  if(status.state==='ok')return <b ref={ref} className="cmp-walk">도보 {walkMinutes(status.route.seconds)}분</b>;
  return <span ref={ref} className="cmp-walk">직선거리 {Math.round(place.distanceMeters)}m{status.state==='idle'&&<button type="button" className="cmp-walk-btn" onClick={()=>{fetchWalking(origin,place.coordinates).catch(()=>{});}}>도보 확인</button>}{status.state==='loading'&&<small> · 도보 확인 중</small>}</span>;
}
function FacilitiesCell({origin,facilities}:{origin:Coordinates;facilities:ComparisonData['facilities']}){
  const groups=comparisonFacilities(origin,facilities);
  const signature=JSON.stringify(groups.map(g=>g.place?.coordinates??null));
  // Cache-only reads include representatives only. Off-screen places never trigger a live lookup here.
  useEffect(()=>{void peekWalking(origin,groups.flatMap(g=>g.place?[g.place.coordinates]:[]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[origin.lat,origin.lng,signature]);
  return <div className="cmp-facilities">{groups.map(g=><p key={g.label}><b className="cmp-cat">{g.label}</b> {g.error?<span>조회 실패</span>:!g.place?<span>조회 결과 없음</span>:<span className="cmp-place">{g.place.name} · <PlaceWalk origin={origin} place={g.place}/></span>}</p>)}</div>;
}
/** One nearest bus stop and subway station; the same cache and visibility rule as facilities. */
function TransitCell({origin,nearby}:{origin:Coordinates;nearby:NonNullable<ComparisonData['nearby']>}){
  const stations=comparisonStations(nearby),signature=JSON.stringify(stations.map(s=>s.station?.coordinates??null));
  useEffect(()=>{void peekWalking(origin,stations.flatMap(s=>s.station?[s.station.coordinates]:[]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    <h3>한눈에 보는 결론</h3><p className="cmp-summary-conclusion" style={{fontWeight:400}}>{summary.conclusionRows.length?<>{summary.conclusionNotice&&<span style={{display:'block'}}>{summary.conclusionNotice}</span>}{summary.conclusionRows.map(row=><span key={row.name} style={{display:'block'}}><strong>{row.name}</strong>{row.text}</span>)}</>:summary.conclusion}</p>
    {summary.sections.map(s=><div key={s.key} className="cmp-summary-item" data-summary-key={s.key}><h3>{s.title}</h3>{formatComparisonText(s.text,s.key!=='noise').map((line,i)=><p key={i} className="cmp-summary-line" style={{margin:0,marginTop:i?(s.key==='noise'?(line.label?6:2):8):0,fontWeight:400}}>{line.before}{line.label&&<strong>{line.label}</strong>}{line.after}</p>)}</div>)}
    <h3>추가 확인 사항</h3><ul>{summary.checks.map(c=><li key={c}>{c}</li>)}</ul>
    <details className="ui-details"><summary>ⓘ 요약 근거 보기</summary><ul>{summary.basis.map(b=><li key={b}>{b}</li>)}</ul></details>
  </section>;
}
