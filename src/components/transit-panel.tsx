'use client';
import {useEffect,useRef,useState} from 'react';
import {WalkingLabel,revealInPanel,useWalkingData} from './facility-walking';
import {useApp} from './app-provider';
import {useTransit} from './transit-provider';
import {dailyTransportFare,monthlyFormula,monthlyTransportCost,type TransitDirection,type TransitLeg,type TransitRoutes} from '@/lib/transit';
import {JourneySteps} from './journey-steps';
import {Button} from './ui';
import {Icon} from './shell';
import {BusRouteBadges,busAsOfText,useBusRoutesInfo} from './bus-route-badges';
import {FullInfoPopover} from './full-info-popover';
export function TransitLayerFilters(){const {nearby,showBus,showSubway,setShowBus,setShowSubway}=useTransit();return <div className="facility-list station-layer-filters" aria-label="정류장 지도 필터">{(['bus','subway'] as const).map(kind=>{const on=kind==='bus'?showBus:showSubway,label=kind==='bus'?'버스정류장':'지하철역',source=nearby?.data?.sources?.[kind],count=nearby?.data?.stations.filter(s=>s.kind===kind).length??0,description=!on?'지도에서 숨김':!nearby?'기준 주소 선택 필요':nearby.status==='loading'?'조회 중…':nearby.status==='error'||source&&!['ok','empty','partial'].includes(source.status)?'조회 불가 · 목록에서 상태 확인':`반경 내 확인된 ${count}곳`;return <label key={kind} data-station-kind={kind}><Icon name={kind==='bus'?'directions_bus':'directions_subway'}/><span>{label}<small>{description}</small></span><input type="checkbox" aria-label={label+' 표시'} checked={on} onChange={e=>(kind==='bus'?setShowBus:setShowSubway)(e.target.checked)}/></label>;})}</div>;}
export function TransitSummary(){const {nearby}=useTransit();return <><strong>{!nearby?'주소 선택 필요':nearby.status==='loading'?'정류장 조회 중…':nearby.status==='error'?'조회 불가':`조회된 ${nearby.data?.stations.length??0}곳`}</strong><p>카카오 지하철·서울시 버스정류소 조회</p></>;}
export function RouteSummary(){const {routes,canRoute}=useTransit();return <><strong>{!canRoute?'목적지 등록 필요':!routes?'경로 조회 전':routes.status==='loading'?'경로 조회 중…':routes.status==='error'?'경로 조회 실패':routes.data?.outbound.status==='ok'?'경로 조회 완료':'경로 정보 없음'}</strong></>;}
function NearbySources({sources,showBus,showSubway,retry}:{sources:NonNullable<import('@/lib/transit').TransitNearby['sources']>;showBus:boolean;showSubway:boolean;retry:()=>void}){const visible=Object.entries(sources).filter(([kind])=>kind==='bus'?showBus:showSubway),failed=visible.filter(([,value])=>!['ok','empty'].includes(value.status));if(!failed.length)return null;return <div className="nearby-source-status">{failed.map(([kind,value])=><p role="status" key={kind} data-nearby-kind={kind} data-source-status={value.status}>{kind==='bus'?'버스':'지하철'}: {value.message}</p>)}{failed.some(([,s])=>s.status!=='unsupported')&&<Button onClick={retry}>정류장 다시 조회</Button>}</div>;}
/** 교통 탭의 단일 상세 정보: 출처·기준일·실시간 여부·거리 기준·한계를 한 번만 적는다. */
function NearbyDetails({sources,showBus,showSubway}:{sources?:NonNullable<import('@/lib/transit').TransitNearby['sources']>;showBus:boolean;showSubway:boolean}){
  const routes=useBusRoutesInfo(),visible=Object.entries(sources??{}).filter(([kind])=>kind==='bus'?showBus:showSubway);
  return <details className="ui-details nearby-details"><summary>ⓘ 상세 정보</summary>
    {visible.map(([kind,value])=><p key={kind} data-nearby-source={kind}><a href={value.sourceUrl} target="_blank" rel="noreferrer">{value.source}</a>{value.status==='empty'?' · 반경 내 결과 없음':''}{value.message?` · ${value.message}`:''}</p>)}
    <p className="bus-routes-note" data-as-of={routes?.asOf??''}>버스 노선: <a href={routes?.sourceUrl??'https://data.seoul.go.kr/dataList/OA-1095/F/1/datasetView.do'} target="_blank" rel="noreferrer">{routes?.source??'서울시 버스노선별 정류소 정보'}</a>{routes&&<> · 공식 데이터 기준일 {busAsOfText(routes.asOf)}</>} · 색상은 노선번호 체계(간선·지선 등) 기준</p>
    <p>실시간 도착 정보는 제공하지 않습니다.</p>
    <p>목록은 직선거리 순이며, 도보 시간·거리는 실제 경로가 확인된 곳만 표시합니다. 지하철은 역 대표 위치 기준이라 실제 출입구와 다를 수 있습니다.</p>
    <p>집에서 직선거리 2km 안의 버스정류장·지하철역을 가까운 순으로 보여 줍니다. 지도에는 종류별 가장 가까운 2곳을 표시합니다(생활시설과 같은 기준).</p>
  </details>;
}
export function TransitJourney(){
  const {data,update,selected}=useApp();const {routes,queryRoutes,canRoute,setMonthlyCalculation,selectedRoutes,selectRoutes}=useTransit();
  const [calculator,setCalculator]=useState(Boolean(routes?.data)),[daysDraft,setDaysDraft]=useState(String(data.commuteDays));
  const resultRef=useRef<HTMLDivElement>(null),previousMonthly=useRef<number|null>(null),previousCalculator=useRef(calculator);
  const forward=Math.max(0,routes?.data?.outbound.paths.findIndex(p=>p.id===selectedRoutes.outboundId)??-1),back=Math.max(0,routes?.data?.inbound.paths.findIndex(p=>p.id===selectedRoutes.inboundId)??-1);
  useEffect(()=>{if(routes?.data)setCalculator(true);},[routes?.data]);
  useEffect(()=>{setCalculator(Boolean(routes?.data));},[selected?.id,data.destinationLocation?.id]);
  useEffect(()=>setDaysDraft(String(data.commuteDays)),[data.commuteDays]);
  const out=routes?.data?.outbound.status==='ok'?routes.data.outbound.paths[forward]:undefined,backPath=routes?.data?.inbound.status==='ok'?routes.data.inbound.paths[back]:undefined;
  const days=daysDraft.trim()?Number(daysDraft):NaN,validDays=Number.isInteger(days)&&days>=1&&days<=31;
  const monthly=validDays?monthlyTransportCost(out?.fare,days,data.commuteRoundTrip):null;
  useEffect(()=>{
    if(monthly!==null&&selected&&data.destinationLocation&&out)setMonthlyCalculation({addressId:selected.id,destinationId:data.destinationLocation.id,outboundId:out.id,inboundId:backPath?.id??'',days});
    else if(!validDays||routes?.status!=='loading')setMonthlyCalculation(undefined);
  },[monthly,validDays,days,selected?.id,data.destinationLocation?.id,out?.id,backPath?.id,routes?.status,data.commuteRoundTrip,setMonthlyCalculation]);
  useEffect(()=>{
    let frame=0;
    if(monthly!==null&&(previousMonthly.current===null||(calculator&&!previousCalculator.current)))frame=requestAnimationFrame(()=>{
      const result=resultRef.current?.querySelector<HTMLElement>('.monthly-cost-result'),panel=resultRef.current?.closest<HTMLElement>('.detail-body');
      if(result&&panel){const row=result.getBoundingClientRect(),box=panel.getBoundingClientRect();if(row.bottom>box.bottom-12)panel.scrollBy({top:row.bottom-box.bottom+12,behavior:'smooth'});else if(row.top<box.top+12)panel.scrollBy({top:row.top-box.top-12,behavior:'smooth'});}
    });
    previousMonthly.current=monthly;previousCalculator.current=calculator;
    return()=>cancelAnimationFrame(frame);
  },[monthly,calculator]);
  const reason=!canRoute?'검색 결과에서 집 주소와 주요 장소를 등록해 주세요.':routes?.status==='loading'?'경로·요금을 조회하고 있습니다.':routes?.status==='error'?`경로 조회 실패: ${routes.error}`:!out?'가는 편 경로를 조회해야 합니다.':out.fare==null?'제공사 응답에 선택한 가는 편 경로의 요금이 없어 계산할 수 없습니다.':!validDays?'월 이용 일수를 1~31일로 입력해 주세요.':'교통요금을 확인할 수 없어 계산할 수 없습니다.';
  const perDay=dailyTransportFare(out?.fare,data.commuteRoundTrip),fareMissing=!!out&&perDay===null;
  const outbound=routes?.data?.outbound,inbound=routes?.data?.inbound,inPath=inbound?.status==='ok'?inbound.paths[back]:undefined;
  return <section className="transit-panel journey-panel" aria-label="주요 장소 대중교통 경로">
    <div className="route-card"><h3>대중교통 경로</h3>
    <Button className="selected" disabled={!canRoute||routes?.status==='loading'} onClick={queryRoutes}>{routes?.status==='loading'?'경로 조회 중…':'대중교통 경로 조회'}</Button>
    {!canRoute&&<small>실제 검색 결과에서 집 주소와 주요 장소를 선택해야 합니다.</small>}
    {routes?.status==='error'&&<div className="transit-error" role="alert"><p>{routes.error}</p></div>}
    {routes?.data&&outbound&&inbound&&<>
      <div className="route-sum" data-direction="outbound"><b>가는 편</b>{outbound.status==='ok'&&outbound.paths.length>1?<select aria-label="가는 편 경로 선택" value={forward} onChange={e=>selectRoutes({outboundId:outbound.paths[Number(e.target.value)].id})}>{outbound.paths.map((path,index)=><option key={path.id} value={index}>경로 {index+1} · {path.minutes===null?'시간 정보 없음':`${path.minutes}분`}</option>)}</select>:<span>{out?(out.minutes===null?'시간 정보 없음':`${out.minutes}분`):outbound.message??'경로 정보 없음'}</span>}{out&&out.transfers!==null&&<span>· 환승 {out.transfers}회</span>}{out&&<LegLine legs={out.legs}/>}</div>
      <details className="return-route"><summary><b>오는 편</b> {inPath?`${inPath.minutes===null?'시간 정보 없음':`${inPath.minutes}분`}${inPath.transfers!==null?` · 환승 ${inPath.transfers}회`:''}`:inbound.message??'경로 정보 없음'}</summary><DirectionPaths label="오는 편" direction={inbound} selected={back} onSelect={index=>selectRoutes({inboundId:inbound.paths[index].id})} origin={data.destinationLocation?.address??'등록한 주요 장소'} destination={selected?.address??'선택한 집'} provider={routes.data.inboundProvider??routes.data.provider}/></details>
      <details className="ui-details route-details"><summary>경로 상세 보기</summary><DirectionPaths label="가는 편" direction={outbound} selected={forward} onSelect={index=>selectRoutes({outboundId:outbound.paths[index].id})} origin={selected?.address??'선택한 집'} destination={data.destinationLocation?.address??'등록한 주요 장소'} provider={routes.data.provider} showSelect={false}/><p className="field-help">{new Date(routes.data.fetchedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} 조회 · 제공사 응답 기준 예상 시간·요금입니다. 환승 할인·정기권 혜택은 별도로 적용하지 않습니다.</p></details>
    </>}</div>
    <div className="monthly-cost" ref={resultRef}>
      <strong className="monthly-cost-result" role="status" aria-live="polite">월 예상 교통비: {monthly!==null?`${monthly.toLocaleString()}원`:fareMissing?'요금 확인 불가':'정보 없음'}</strong>
      {monthly!==null?<small className="round-trip-fare">{monthlyFormula(out!.fare!,days,data.commuteRoundTrip)}</small>:<small role="status">{reason}</small>}
      {data.commuteRoundTrip&&monthly!==null&&<small className="round-trip-note">오는 편 경로·환승 할인 등에 따라 실제 왕복 요금은 다를 수 있습니다.</small>}
      {calculator&&<div className="monthly-settings"><label>월 이용 일수<input type="number" min="1" max="31" step="1" value={daysDraft} onChange={e=>{setDaysDraft(e.target.value);const value=e.target.valueAsNumber;if(Number.isInteger(value)&&value>=1&&value<=31)update({commuteDays:value});}}/></label><label><input type="checkbox" checked={data.commuteRoundTrip} onChange={e=>update({commuteRoundTrip:e.target.checked})}/> 왕복으로 계산 <small className="round-trip-basis">(편도 요금 × 2 기준)</small></label></div>}
      <button type="button" className="monthly-settings-toggle" onClick={()=>{setCalculator(v=>!v);if(!calculator&&canRoute&&!routes?.data&&routes?.status!=='loading')queryRoutes();}}>{calculator?'교통비 입력 접기':'1달 교통비 계산하기'}</button>
    </div>
  </section>;
}
/** 한 줄 노선 요약: 🚌 7720 → 🚇 2호선. 제공된 탑승 구간만 쓴다. */
function LegLine({legs}:{legs:TransitLeg[]}){const rides=legs.filter(l=>l.mode!=='walk');return rides.length?<span className="route-legs-line">{rides.map((l,i)=><span key={i}>{i>0&&' → '}{l.mode==='bus'?'🚌':'🚇'} {l.lines.length?l.lines.join('/'):'노선 정보 없음'}</span>)}</span>:null;}
export function TransitNearbyPanel({showFilters=true}:{showFilters?:boolean}){
  const {nearby,allStations:stations,showBus,showSubway,retryNearby,focusStation,focusStationId}=useTransit();const [expanded,setExpanded]=useState(false);const list=useRef<HTMLDivElement>(null);
  const visible=expanded?stations:stations.slice(0,8);useWalkingData(visible.map(s=>s.coordinates));
  // A stop picked on the map may sit beyond the first eight rows; expand so it can be highlighted.
  const hiddenSelection=!expanded&&!!focusStationId&&stations.findIndex(s=>s.id===focusStationId)>=8;
  useEffect(()=>{if(hiddenSelection)setExpanded(true);},[hiddenSelection]);
  useEffect(()=>{if(focusStationId)revealInPanel(list.current?.querySelector<HTMLElement>(`[data-station-id="${CSS.escape(focusStationId)}"]`)??null);},[focusStationId,expanded]);
  return <section className="transit-panel" aria-label="주변 대중교통"><h3>정류장·역</h3>{showFilters&&<TransitLayerFilters/>}{!nearby?<p>카카오에서 집 주소를 선택해 주세요.</p>:nearby.status==='loading'?<p role="status">정류장 조회 중…</p>:nearby.status==='error'?<div className="transit-error" role="alert"><p>{nearby.error}</p><Button onClick={retryNearby}>정류장 다시 조회</Button></div>:<><p className="transit-count">직선거리 순 · {stations.length}곳</p>{nearby.data?.sources&&<NearbySources sources={nearby.data.sources} showBus={showBus} showSubway={showSubway} retry={retryNearby}/>}{!stations.length&&<p>{!showBus&&!showSubway?'표시할 교통수단을 켜 주세요.':nearby.data?.sources&&Object.entries(nearby.data.sources).some(([kind,s])=>(kind==='bus'?showBus:showSubway)&&!['ok','empty'].includes(s.status))?'현재 확인 가능한 정류장·역 자료가 없습니다. 조회 상태를 확인해 주세요.':'이 반경에서 조회된 정류장·역이 없습니다.'}</p>}<div className="transit-station-list" ref={list}>{visible.map(station=><div className="station-row" key={station.id}><button type="button" className="facility-result" data-station-id={station.id} data-kind={station.kind} aria-pressed={station.id===focusStationId} onClick={()=>focusStation(station.id===focusStationId?null:station.id)}><span className="station-text" title={station.name}><strong><span aria-hidden="true">{station.kind==='bus'?'🚌':'🚇'}</span><span className="sr-only">{station.kind==='bus'?'버스':'지하철'} · </span> {station.name}</strong>{station.lineName&&<small>{station.lineName}</small>}{station.kind==='bus'&&station.id===focusStationId&&<BusRouteBadges arsId={station.arsId}/>}</span><WalkingLabel destination={station.coordinates}/></button>{station.kind==='bus'&&station.id===focusStationId&&<FullInfoPopover label={station.name}><strong>{station.name}</strong><BusRouteBadges arsId={station.arsId}/></FullInfoPopover>}</div>)}</div>{stations.length>8&&<Button onClick={()=>setExpanded(!expanded)}>{expanded?'정류장 목록 접기':'정류장 목록 더 보기'}</Button>}<NearbyDetails sources={nearby.data?.sources} showBus={showBus} showSubway={showSubway}/></>}</section>;
}
function KakaoLegs({legs}:{legs:TransitLeg[]}){return <ol className="kakao-legs" aria-label="이용 노선 순서">{legs.length?legs.map((leg,index)=><li key={index} data-mode={leg.mode}><span aria-hidden="true">{leg.mode==='bus'?'🚌':'🚇'}</span>{leg.mode==='bus'?'버스':'지하철'} {leg.lines.length?leg.lines.join(' 또는 '):'노선 정보 없음'}</li>):<li>탑승 구간 정보가 제공되지 않았습니다.</li>}</ol>;}
function DirectionPaths({label,direction,selected,onSelect,origin,destination,provider,showSelect=true}:{label:string;direction:TransitDirection;selected:number;onSelect:(value:number)=>void;origin:string;destination:string;provider:TransitRoutes['provider'];showSelect?:boolean}){
  return <section className="direction-paths"><h4>{label}</h4>{direction.status!=='ok'?<p>{direction.message??'경로 정보 없음'}</p>:<>{showSelect&&<label>{label} 경로 선택 <select aria-label={label+' 경로 선택'} value={selected} onChange={e=>onSelect(Number(e.target.value))}>{direction.paths.map((path,index)=><option key={path.id} value={index}>경로 {index+1} · {path.minutes===null?'시간 정보 없음':`${path.minutes}분`}</option>)}</select></label>}{direction.paths[selected]&&<><div className="route-metrics"><span>총 예상 시간<strong>{direction.paths[selected].minutes===null?'정보 없음':`${direction.paths[selected].minutes}분`}</strong></span><span>환승<strong>{direction.paths[selected].transfers===null?'정보 없음':`${direction.paths[selected].transfers}회`}</strong></span><span>편도 요금<strong>{direction.paths[selected].fare===null?'정보 없음':`${direction.paths[selected].fare.toLocaleString()}원`}</strong></span></div>{provider==='kakao'?<><KakaoLegs legs={direction.paths[selected].legs}/>{direction.landingUrl&&<a className="kakao-route-link" href={direction.landingUrl} target="_blank" rel="noreferrer">카카오맵 길찾기 ↗</a>}</>:<JourneySteps legs={direction.paths[selected].legs} origin={origin} destination={destination}/>}</>}</>}</section>;
}
