'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {useApp} from './app-provider';
import {MemoIntro} from './memo-intro';
import {AddressMap,type MapLayers} from './address-map';
import {useFacilities} from './facilities-provider';
import {useTransit} from './transit-provider';
import {useNoise} from './noise-provider';
import {useSafety} from './safety-provider';
import {useRent} from './rent-provider';
import {FacilityResults} from './facility-results';
import {TransitJourney,TransitNearbyPanel} from './transit-panel';
import {DestinationSearch} from './destination-search';
import {useWalkingData,WalkTime} from './facility-walking';
import {NoisePanel} from './noise-panel';
import {noiseAvailability} from '@/lib/noise';
import {SafetyPanel} from './safety-panel';
import {RentPanel} from './rent-panel';
import {AiArea,useAi} from './address-chat';
import {BusRouteBadges} from './bus-route-badges';
import {openHomeSearch} from './shell';
import {facilityCategories} from '@/lib/facilities';
import {safetyInfraKinds} from '@/lib/safety-infra';
import {facilityIcon,facilityShort,homeIcon,stationIcon} from '@/lib/zip-icons';
import {housingTypes} from '@/lib/rent';
import {demoNotice} from '@/lib/demo-data';
import {monthlyTransportCost} from '@/lib/transit';
import {placeDisplayName,placeTypeLabel} from '@/lib/places';
import {useRecommend} from './recommend-provider';
import {RecommendMapPanel} from './recommend-screen';
export type DetailView='rent'|'noise'|'life'|'transit'|'safety'|'commute';
const views:{id:DetailView;label:string;title:string}[]=[
  {id:'life',label:'생활편의',title:'🛒 생활편의.zip'},{id:'transit',label:'교통',title:'🚌 교통.zip'},
  {id:'noise',label:'소음',title:'🔊 소음.zip'},{id:'safety',label:'치안',title:'🗺 치안지도.zip'},
  {id:'rent',label:'월세',title:'💰 월세.zip'},{id:'commute',label:'주요 장소',title:'📍 주요장소.zip'}
];
const radiusText=(r:number)=>r>=1000?`${r/1000}km`:`${r}m`;
// '전체'는 '생활'로 통합했다. '생활'은 생활시설만, 버스정류장·지하철역은 '교통'에서만 보여 준다.
type Seg='life'|'transit'|'noise'|'safety';
const segs:{id:Seg;label:string}[]=[{id:'life',label:'생활'},{id:'transit',label:'교통'},{id:'noise',label:'소음'},{id:'safety',label:'치안'}];
const layersFor:Record<Seg,MapLayers>={life:{facilities:true,stations:false,noise:false,safety:false},transit:{facilities:false,stations:true,noise:false,safety:false},noise:{facilities:false,stations:false,noise:true,safety:false},safety:{facilities:false,stations:false,noise:false,safety:true}};
const segForView:Partial<Record<DetailView,Seg>>={life:'life',transit:'transit',noise:'noise',safety:'safety'};
const meters=(m:number)=>m>=1000?(m/1000).toFixed(1)+'km':Math.round(m)+'m';
function WinBar({title,sub,children}:{title:ReactNode;sub?:ReactNode;children?:ReactNode}){return <div className="win-bar"><span className="win-dots" aria-hidden="true"><i/><i/><i/></span><h2 className="win-title">{title}{sub&&<span className="win-sub">{sub}</span>}</h2>{children}</div>;}
/** 메인 한 화면: 로고·메모장 | 지도 | 동네정보·주요장소 (+ 상세 창, 탭으로 전환) — my-area 배치 */
export function MainScreen({initialView=null,focusSummary=false}:{initialView?:DetailView|null;focusSummary?:boolean}){
  const [view,setView]=useState<DetailView|null>(initialView);const [memoOpen,setMemoOpen]=useState(false);const ai=useAi();
  // Legacy summary links open the unified chat.
  useEffect(()=>{if(focusSummary)ai.setOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  // 챗봇 추천의 [지도에서 보기]: 좁은 화면에서는 아래 상세 시트를 닫아 추천 동네 지도를 가리지 않게 한다.
  const recommend=useRecommend();useEffect(()=>{if(recommend.mapOpen&&window.matchMedia('(max-width: 959px)').matches)setView(null);},[recommend.mapOpen,recommend.selected]);const [seg,setSeg]=useState<Seg>(initialView&&segForView[initialView]?segForView[initialView]!:'life');
  const safety=useSafety();const noise=useNoise();const facilitiesState=useFacilities();const transitState=useTransit();
  useEffect(()=>{if(!ai.mapPlace)return;setSeg(ai.mapPlace.kind?'transit':'life');setView(window.matchMedia('(min-width: 1100px)').matches?(ai.mapPlace.kind?'transit':'life'):null);},[ai.mapPlace]);
  // 화면에 보이는 시설·정류장은 저장된 도보 캐시만 확인하고, 새로 조회하는 곳은 가장 가까운 시설·버스정류장·지하철역 1곳씩(최대 3건)뿐이다.
  const nearestPlace=[...facilitiesState.places].sort((a,b)=>a.distanceMeters-b.distanceMeters)[0];const nearestStations=(['bus','subway'] as const).map(kind=>transitState.nearby?.data?.stations.find(s=>s.kind===kind)).filter(s=>!!s);
  useWalkingData([...facilitiesState.places.map(p=>p.coordinates),...transitState.stations.map(s=>s.coordinates)],[...(nearestPlace?[nearestPlace.coordinates]:[]),...nearestStations.map(s=>s.coordinates)]);
  const open=(next:DetailView)=>{setView(next);const s=segForView[next];if(s)setSeg(s);if(next==='safety')safety.activate();if(next==='noise')noise.setVisible(true);};
  // Map ↔ 생활편의/정류장 sync (PC): choosing a marker opens the matching list with that place selected. On phones the map card shows it.
  useEffect(()=>{if(!window.matchMedia('(min-width: 1100px)').matches)return;if(facilitiesState.focusId&&view!=='life')setView('life');else if(transitState.focusStationId&&view!=='transit')setView('transit');else if((safety.infraFocusId||safety.routeFocusId)&&view!=='safety')setView('safety');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[facilitiesState.focusId,transitState.focusStationId,safety.infraFocusId,safety.routeFocusId]);
  useEffect(()=>{if(initialView==='safety')safety.activate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  useEffect(()=>{const mobile=!window.matchMedia('(min-width: 1100px)').matches;document.body.classList.toggle('detail-open',Boolean(view)&&mobile);return()=>document.body.classList.remove('detail-open');},[view]);
  // DOM 순서는 휴대폰 기준(지도 → 동네정보 → 주요장소 → 메모장, 로고는 CSS로 맨 위). 컴퓨터는 CSS 격자로 3단 배치.
  return <div className={'page3'+(memoOpen?' memo-open':'')}>
    <MapWindow onOpen={open} memoOpen={memoOpen} onMemo={()=>setMemoOpen(v=>!v)} seg={seg} setSeg={next=>{setSeg(next);if(next==='safety')safety.activate();if(next==='noise')noise.setVisible(true);}}/>
    <div className="col-mid">
      <InfoWindow onOpen={open}/>
      <PlacesWindow onOpen={open}/>
      <Detail view={view} onView={open} onClose={()=>setView(null)}/>
    </div>
    <LogoColumn/>
    <AiArea/>
    <NoteWindow open={memoOpen} onClose={()=>setMemoOpen(false)}/>
  </div>;
}
function LogoColumn(){const {selected}=useApp();return <header className="col-logo">
  <h1><img src="/icons/logo.png" alt="미리보기.zip" className="big-logo" width={440} height={365}/></h1>
  <div className="logo-text"><p className="logo-hello">자취 전에 동네를 미리 살아 보세요</p><p className="logo-tag">월세 · 생활 · 교통 · 소음 · 치안을 한 화면에서</p>
    {!selected&&<button type="button" className="btn btn-primary btn-small logo-start" onClick={openHomeSearch}>🏠 집 주소 검색하기</button>}</div>
</header>;}
/* ---------- 지도.app ---------- */
function MapWindow({seg,setSeg,memoOpen,onMemo,onOpen}:{onOpen:(v:DetailView)=>void;seg:Seg;setSeg:(s:Seg)=>void;memoOpen:boolean;onMemo:()=>void}){
  const recommend=useRecommend();// 챗봇 추천 결과의 [지도에서 보기]: 같은 지도 창에 추천 동네 범위·검증 기준점을 표시
  const {data,update,selected,toggleSaved,toggleCompare,storageBusy,storageStatus}=useApp();const transit=useTransit();
  const saved=selected?data.saved.includes(selected.id):false;
  return <section className="win sec s02 map-wrap col-map" aria-labelledby="map-title">
    <WinBar title={<span id="map-title">🗺 지도.app{selected&&<> &gt; {selected.label}</>}</span>}><MemoIntro><button type="button" className="map-memo-btn" aria-pressed={memoOpen} aria-controls="memo-panel" onClick={onMemo}>📝 메모</button></MemoIntro></WinBar>
    <div className="win-body s02-body">
      <div className="map-filters" role="group" aria-label="지도에 보일 종류">
        <div className="map-top-row"><div className="map-seg">{segs.map(s=><button key={s.id} type="button" className="map-seg-btn" aria-pressed={seg===s.id} onClick={()=>setSeg(s.id)}>{s.label}</button>)}</div></div>
        {seg==='life'&&<div className="map-subs life-subs" aria-label="생활시설 종류">
          {facilityCategories.map(([id,label])=>{const on=data.layers.includes(id),icon=facilityIcon(id);return <button key={id} type="button" className="map-sub" data-category={id} aria-pressed={on} aria-label={label+(on?' 숨기기':' 보이기')} onClick={()=>update({layers:on?data.layers.filter(x=>x!==id):[...data.layers,id]})}><span className="map-sub-icon">{icon?<img src={icon} alt=""/>:<span className="map-icon-text">{facilityShort(id)}</span>}</span>{label}</button>;})}
        </div>}
        {seg==='safety'&&<SafetyMapSubs/>}
        {seg==='transit'&&<div className="map-subs" aria-label="정류장 종류">
          {(['bus','subway'] as const).map(kind=>{const on=kind==='bus'?transit.showBus:transit.showSubway;return <button key={kind} type="button" className="map-sub" aria-pressed={on} onClick={()=>(kind==='bus'?transit.setShowBus:transit.setShowSubway)(!on)}><span className="map-sub-icon"><img src={stationIcon[kind]} alt=""/></span>{kind==='bus'?'버스정류장':'지하철역'}</button>;})}
        </div>}
      </div>
      {selected&&selected.source!=='kakao'&&<p className="stat-warn legacy-warning" role="status">기존 예시·미확인 기록이에요. 좌표가 확인되지 않아 지도와 주변 정보를 보여 줄 수 없어요. 실제 정보를 보려면 🏠 내 집에서 주소를 다시 검색해 주세요.</p>}
      {recommend.mapOpen&&recommend.current?<RecommendMapPanel/>:<AddressMap layers={layersFor[seg]} onOpenDetails={onOpen}/>}
      {selected&&<div className="map-home-actions" role="group" aria-label="선택한 집 저장과 비교">
        <button type="button" className={'btn btn-soft btn-small'+(saved?' is-saved':'')} disabled={storageBusy||storageStatus!=='ready'} aria-pressed={saved} title={saved?'집 저장 해제':'집 저장'} onClick={()=>toggleSaved(selected.id)}><span aria-hidden="true">{saved?'♥':'♡'}</span><span>{saved?'저장됨':'집 저장'}</span></button>
        <button type="button" className="btn btn-soft btn-small" disabled={!data.compare.includes(selected.id)&&data.compare.length>=3} aria-pressed={data.compare.includes(selected.id)} title={data.compare.includes(selected.id)?'비교함에서 제거':'비교함에 담기'} onClick={()=>toggleCompare(selected.id)}><span aria-hidden="true">⚖</span><span>{data.compare.includes(selected.id)?`비교함에 담김 (${data.compare.length}/3)`:'비교함에 담기'}</span></button>
      </div>}
      <details className="notice-line" role="note"><summary>계약 판단용이 아닌 참고 정보 · <b>출처·조회 한계</b></summary><p>{demoNotice}</p></details>
    </div>
  </section>;
}
/* ---------- 동네정보.zip ---------- */
function StatCard({file,emoji,label,value,line,onClick,id}:{file:string;emoji:string;label:string;value:ReactNode;line:ReactNode;onClick:()=>void;id:string}){
  return <button type="button" className="card stat" data-file={file} id={id} onClick={onClick}><span className="card-label"><span className="card-emoji" aria-hidden="true">{emoji}</span>{label}</span><span className="card-value">{value}</span><span className="card-line">{line}</span></button>;
}
function InfoWindow({onOpen}:{onOpen:(v:DetailView)=>void}){
  const {selected}=useApp();const rent=useRent();const noise=useNoise();const facilities=useFacilities();const transit=useTransit();const safety=useSafety();
  const ready=selected?.source==='kakao';const none='집을 먼저 골라 주세요';
  const r=rent.state?.result;const rentValue=!ready?'–':!rent.state?'조회 전':rent.state.status==='loading'?'조회 중…':rent.state.status==='error'?'자료 없음':r?.statistics.medianRent==null?'자료 없음':`${r.statistics.medianRent.toLocaleString('ko-KR',{maximumFractionDigits:1})}만원`;
  const rentLine=!ready?none:r?`${r.region.name} · ${r.month.slice(0,4)}.${r.month.slice(4)} · 거래 ${r.statistics.count}건 중앙값`:rent.state?.status==='error'?'잠시 뒤 다시 볼 수 있어요':`${housingTypes[rent.conditions.type]} 월세 · 실거래`;
  const point=noise.state?.result?.points[0];const metric=point?.metrics[0];
  const noiseStatus=noise.state?.status==='error'?'error':noise.state?.result?noiseAvailability(noise.state.result):null;
  const noiseValue=!ready?'–':!noise.state||noise.state.status==='loading'?'조회 중…':metric?`${metric.db} dB`:noiseStatus==='error'?'조회 오류':noiseStatus==='unsupported'?'미지원':'자료 없음';
  const noiseLine=!ready?none:metric?`${metric.label} · ${point!.name} 직선 ${meters(point!.distanceMeters)}`:noiseStatus==='error'?'측정자료 유무 확인 실패 · 다시 조회 필요':noiseStatus==='unsupported'?'공식 소음 측정 지원 지역 아님':noiseStatus==='none'?'반경 1km 공식 측정자료 없음':'공식 측정자료 · 반경 1km';
  const nearest=[...facilities.places].sort((a,b)=>a.distanceMeters-b.distanceMeters)[0];const nearestLabel=nearest?facilityCategories.find(c=>c[0]===nearest.category)?.[1]:null;
  const lifeValue=!ready?'–':facilities.loading&&!nearest?'조회 중…':nearest?<>{nearestLabel} <WalkTime destination={nearest.coordinates} compact/></>:'자료 없음';
  const {data}=useApp();const lifeLine=!ready?none:`반경 ${radiusText(data.radius)} 안 · 종류별 가까운 2곳 · ${facilities.places.length}곳`;
  // 치안 카드: 범죄주의구간 대신 확인된 주변 안전시설 수만 보여 준다(점수·등급 없음).
  const infraPlaces=safety.infra?.result?.places,safetyStatus=safety.infra?.status==='loading'?'확인 중…':infraPlaces?(infraPlaces.length?`${infraPlaces.length}곳 확인`:'조회 결과 없음'):safety.infra?.status==='error'?'확인 실패':'눌러서 확인';
  return <section className="win sec s03" aria-labelledby="s03-title">
    <WinBar title={<span id="s03-title">📦 동네정보.zip</span>} sub=" 월세와 생활환경"/>
    <div className="win-body">
      <div className="stat-tiles">
        <StatCard id="card-rent" file="월세.zip" emoji="💰" label={`${housingTypes[rent.conditions.type]} 월세`} value={rentValue} line={rentLine} onClick={()=>onOpen('rent')}/>
        <StatCard id="card-noise" file="소음.zip" emoji="🔊" label="측정 소음" value={noiseValue} line={noiseLine} onClick={()=>onOpen('noise')}/>
        <StatCard id="card-life" file="생활편의.zip" emoji="🛒" label="생활 편의" value={lifeValue} line={lifeLine} onClick={()=>onOpen('life')}/>
        <StatCard id="card-safety" file="치안.zip" emoji="🗺" label="주변 안전시설" value={!ready?'–':safetyStatus} line={!ready?none:'경찰서·지구대·파출소 · 2km · 안전 점수 아님'} onClick={()=>onOpen('safety')}/>
      </div>
      <div className="near-rows">{(['bus','subway'] as const).map(kind=>{const station=transit.nearby?.data?.stations.find(s=>s.kind===kind);const label=kind==='bus'?'가까운 버스정류장':'가까운 지하철역';
        return <button key={kind} type="button" className="near-row" data-kind={kind} onClick={()=>onOpen('transit')}><span className="near-icon"><img src={stationIcon[kind]} alt=""/></span><span className="near-text"><strong>{label}</strong><span>{!ready?none:!transit.nearby||transit.nearby.status==='loading'?'조회 중…':station?station.name:'자료 없음'}</span></span>{station&&<span className="near-time"><WalkTime destination={station.coordinates} compact/></span>}</button>;})}</div>
    </div>
  </section>;
}
/* ---------- 주요장소.zip ---------- */
function PlacesWindow({onOpen}:{onOpen:(v:DetailView)=>void}){
  const {data}=useApp();const {routes,monthlyCalculation}=useTransit();const dest=data.destinationLocation;
  const fastest=monthlyCalculation?routes?.data?.outbound.paths.find(p=>p.id===monthlyCalculation.outboundId):routes?.data?.outbound.paths[0]
  const monthly=monthlyCalculation?.days===data.commuteDays?monthlyTransportCost(fastest?.fare,data.commuteDays,data.commuteRoundTrip):null;
  const summary=!routes?'눌러서 대중교통 경로 보기':routes.status==='loading'?'경로 조회 중…':routes.status==='error'?'경로 조회 실패':fastest?`대중교통 ${fastest.minutes??'–'}분 · 환승 ${fastest.transfers??'–'}회${monthly!==null?` · 한 달 ${monthly.toLocaleString()}원`:''}`:'경로 정보 없음';
  return <section className="win sec s04" aria-labelledby="s04-title">
    <WinBar title={<span id="s04-title">📦 주요장소.zip</span>}><button type="button" className="win-plus" aria-label="주요 장소 등록하기" onClick={()=>onOpen('commute')}>＋</button></WinBar>
    <div className="win-body">
      {dest?<ul className="places-list"><li className="place-row"><button type="button" className="place-main" onClick={()=>onOpen('commute')}><span className="place-icon" aria-hidden="true">{data.destinationType==='work'?'💼':data.destinationType==='place'?'📍':'🏫'}</span><span className="place-text"><strong>{placeTypeLabel(data.destinationType)} · {placeDisplayName(data.destinationName,dest)}</strong><span className="place-sum">{summary}</span></span></button></li></ul>
        :<p className="hint">＋로 학교·직장·자주 가는 곳을 넣으면 걸리는 시간과 한 달 교통비를 볼 수 있어요.</p>}
    </div>
  </section>;
}
/* ---------- 상세 창 (탭으로 전환) ---------- */
function Detail({view,onView,onClose}:{view:DetailView|null;onView:(v:DetailView)=>void;onClose:()=>void}){
  const title=useRef<HTMLHeadingElement>(null);const current=views.find(v=>v.id===view);const [info,setInfo]=useState(false);
  useEffect(()=>{if(view)title.current?.focus({preventScroll:true});setInfo(false);},[view]);
  useEffect(()=>{if(!view)return;const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();};document.addEventListener('keydown',onKey);return()=>document.removeEventListener('keydown',onKey);},[view,onClose]);
  return <aside id="detail" className={'detail'+(view?' is-open':'')} role="dialog" aria-modal="false" aria-labelledby="detail-title" inert={!view} aria-hidden={!view}>
    <div className="detail-grab" aria-hidden="true"/>
    <div className="detail-head win-bar"><span className="win-dots" aria-hidden="true"><i/><i/><i/></span><h2 id="detail-title" className="win-title" tabIndex={-1} ref={title}>{current?.title}</h2>
      <button type="button" className="info-btn" aria-expanded={info} aria-controls="detail-info" aria-label="출처 보기" onClick={()=>setInfo(!info)}>ⓘ</button>
      <button type="button" className="detail-close" aria-label="닫고 메인으로" onClick={onClose}>✕</button></div>
    <div className="detail-tabs" role="tablist" aria-label="동네 정보 탭">{views.map(v=><button key={v.id} type="button" role="tab" className="detail-tab" aria-selected={view===v.id} onClick={()=>onView(v.id)}>{v.label}</button>)}</div>
    {info&&<div id="detail-info" className="info-box"><p>{demoNotice}</p><p>숫자·거리·시간·요금은 조회한 자료로 코드가 계산하며, 자료가 없으면 &lsquo;자료 없음&rsquo;으로 표시합니다.</p></div>}
    <div className="detail-body">
      {view==='rent'&&<RentPanel/>}
      {view==='noise'&&<NoisePanel/>}
      {view==='life'&&<><SelectedFacility/><LifeTiles/><FacilityResults/></>}
      {view==='transit'&&<><SelectedStation/><TransitNearbyPanel/></>}
      {view==='safety'&&<SafetyPanel/>}
      {view==='commute'&&<><DestinationSearch/><TransitJourney/></>}
    </div>
  </aside>;
}
/** 치안 지도 버튼: 안전시설은 기본 표시, 범죄주의구간은 '주의구간 보기'를 켰을 때만 참고로 겹친다. */
function SafetyMapSubs(){const safety=useSafety(),available=safety.state?.result?.status==='available'&&!safety.layerError;
  return <div className="map-subs" role="group" aria-label="치안 지도 표시">{safetyInfraKinds.map(([kind,label,emoji])=>{const on=safety.infraKinds.includes(kind);return <button key={kind} type="button" className="map-sub map-sub-legend" data-safety-kind={kind} aria-pressed={on} aria-label={label+(on?' 숨기기':' 보이기')} onClick={()=>safety.toggleInfraKind(kind)}><span className="map-sub-icon"><span className="map-icon-text">{emoji}</span></span>{label}</button>;})}
    {safety.routesSupported&&<button type="button" className="map-sub map-sub-route" aria-pressed={safety.showRoutes} title="서울시 공식 안심귀갓길 경로(과거 현장조사 자료)" onClick={()=>safety.setShowRoutes(!safety.showRoutes)}><span className="map-sub-icon"><span className="map-icon-text">🛡️</span></span>안심귀갓길 보기</button>}
    <button type="button" className="map-sub" aria-pressed={safety.visible&&available} disabled={!available} title="공식 범죄 밀도분석 참고 지도 · 실제 사건 위치나 집의 위험도가 아닙니다" onClick={()=>safety.setVisible(!safety.visible)}>주의구간 보기</button></div>;}
/** 생활 편의 타일: 종류별 가장 가까운 곳 (직선거리) */
function LifeTiles(){
  const {places,enabled,categories,focus,focusId}=useFacilities();const {data,selected}=useApp();
  // 종류별 상태 문구는 예전 시설 필터와 같다: 조회 중 / 조회 실패 / 결과 없음 / 일부 결과
  return <><div className="tiles life-tiles">{facilityCategories.filter(([id])=>enabled.includes(id)).map(([id,label])=>{const list=places.filter(p=>p.category===id);const picked=list.find(p=>p.id===focusId);const first=picked??list[0];const icon=facilityIcon(id);const state=categories[id];
    const status=!state||state.status==='loading'?'조회 중…':state.status==='error'?'조회 실패 · 다시 조회 가능':!list.length?'검색 결과 없음':`가까운 ${list.length}곳 표시${state.response?.warning?' · 일부 실패':''}`;
    return <div key={id} className={'tile'+(picked?' is-selected':'')} data-category={id} data-status={state?.status??'loading'}><div className="tile-head"><span className="tile-icon">{icon?<img src={icon} alt=""/>:<span className="pt-icon-text">{facilityShort(id)}</span>}</span><span className="tile-type">{label}</span><span className={'tile-time'+(first?'':' tile-none')}>{first?<WalkTime destination={first.coordinates} stacked/>:state?.status==='error'?'실패':!state||state.status==='loading'?'조회 중':'없음'}</span></div>{first&&<button type="button" className="tile-name" aria-pressed={first.id===focusId} onClick={()=>focus(first.id)}>{first.name}</button>}<span className="tile-detail">{status}</span></div>;})}</div>
    {facilityCategories.some(([id])=>!enabled.includes(id))&&<p className="hint">숨긴 종류: {facilityCategories.filter(([id])=>!enabled.includes(id)).map(c=>c[1]).join(', ')} · 지도 위 종류 버튼으로 다시 켤 수 있어요.</p>}
    <details className="origin-note info-box" data-testid="facility-origin" data-origin-id={selected?.id??''} data-origin-lat={selected?.coordinates?.lat??''} data-origin-lng={selected?.coordinates?.lng??''}><summary>ⓘ 상세 정보 · 반경 {radiusText(data.radius)}</summary><p><b>시설 검색 기준 주소</b> {selected?.address??'주소를 먼저 선택해 주세요'} · 직선거리 기준이며 도보 시간과 달라요.</p><p>{selected?.source==='kakao'&&selected.coordinates?`카카오 검색 좌표 ${selected.coordinates.lat.toFixed(6)}, ${selected.coordinates.lng.toFixed(6)} · 지도를 움직여도 기준 주소와 검색 범위는 바뀌지 않아요.`:'좌표 미확인 · 시설 검색 불가'}</p><p>카카오의 등록 분류·명칭으로 구분해요. 편의점의 24시간 영업 여부는 확인하지 않아요. 정류장·역은 종류별 2곳 제한과 별개예요.</p></details></>;
}
/* ---------- 메모장.txt ---------- */
function NoteWindow({open,onClose}:{open:boolean;onClose:()=>void}){
  useEffect(()=>{if(!open)return;const close=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onClose();}};document.addEventListener('keydown',close,true);return()=>document.removeEventListener('keydown',close,true);},[open,onClose]);
  const {selected,cloudIds,storageAccount}=useApp();
  const where=selected&&cloudIds.includes(selected.id)?(storageAccount?'계정 DB 보관함':'익명 DB 보관함'):'이 브라우저';
  // 저장하지 않은 메모 초안은 집을 바꿔도 이 화면에 남겨 둔다(예전 메모 창과 같은 동작).
  const [drafts,setDrafts]=useState<Record<string,string>>({});
  return <section id="memo-panel" className="win notepad col-note" aria-labelledby="note-title">
    <WinBar title="📝 메모장.txt"><button type="button" className="detail-close memo-close" aria-label="메모장 닫기" onClick={onClose}>✕</button></WinBar>
    <div className="win-body note-body">
      <h3 className="note-title" id="note-title">{selected?.label??'메모'}</h3>
      {selected&&<p className="note-address">{selected.address}</p>}
      {!selected?<p className="hint">🏠 내 집에서 주소를 고르면 메모를 남길 수 있어요.</p>:<>
        <NoteMemo key={selected.id} id={selected.id} draft={drafts[selected.id]} onDraft={value=>setDrafts(old=>{const next={...old};if(value===undefined)delete next[selected.id];else next[selected.id]=value;return next;})}/>
      </>}
      {selected&&<p className="hint">메모 저장 위치: {where}</p>}
    </div>
  </section>;
}
function NoteMemo({id,draft:kept,onDraft}:{id:string;draft?:string;onDraft:(value:string|undefined)=>void}){
  const {data,saveMemo,storageBusy}=useApp();const stored=data.notes[id]??'';const draft=kept??stored;
  const setDraft=(value:string)=>onDraft(value===stored?undefined:value);
  return <div className="cand-box cand-memo note-memo memo-editor"><label htmlFor={'note-'+id} className="badge-memo">✏️ 내 메모</label>
    <textarea id={'note-'+id} maxLength={4000} value={draft} onChange={e=>setDraft(e.target.value)} placeholder="예: 대중교통이 잘 되어 있는데 밤에 소음이 있었어요"/>
    <div className="memo-actions"><button type="button" className="btn btn-primary btn-small" disabled={storageBusy||draft===stored} onClick={()=>{void saveMemo(id,draft).then(ok=>{if(ok)onDraft(undefined);});}}>{storageBusy?'저장 중…':'메모 저장'}</button><span role="status" className={draft!==stored?'memo-dirty':'memo-status'}>{draft!==stored?'저장 안 됨':stored?'저장됨':'메모를 적어보세요'}</span></div>
  </div>;
}

/** 선택한 시설: 지도 마커와 목록이 같은 선택을 쓴다 (이름 · 종류 · 실제 도보 시간). */
function SelectedFacility(){
  const {places,focusId,focus}=useFacilities();const place=places.find(p=>p.id===focusId);if(!place)return <p className="hint view-hint">지도 마커나 아래 이름을 누르면 여기에서 선택한 장소를 보여 줘요.</p>;
  const label=facilityCategories.find(c=>c[0]===place.category)?.[1]??'';const icon=facilityIcon(place.category);
  return <div className="picked-place" role="status" data-place-id={place.id}><span className="tile-icon">{icon?<img src={icon} alt=""/>:<span className="pt-icon-text">{facilityShort(place.category)}</span>}</span><span className="picked-text"><small>선택한 장소 · {label}</small><strong>{place.name}</strong><span>직선 {meters(place.distanceMeters)} · <WalkTime destination={place.coordinates} compact/></span></span><button type="button" className="link-btn" onClick={()=>focus(null)}>선택 해제</button></div>;
}
/** 선택한 정류장·역: 버스정류장은 정차 버스 번호도 함께 보여 준다. */
function SelectedStation(){
  const {allStations,focusStationId,focusStation}=useTransit();const station=allStations.find(s=>s.id===focusStationId);if(!station)return null;
  return <div className="picked-place" role="status" data-station-id={station.id}><span className="tile-icon"><img src={stationIcon[station.kind]} alt=""/></span><span className="picked-text"><small>선택한 {station.kind==='bus'?'버스정류장':'지하철역'}</small><strong>{station.name}</strong><span>직선 {meters(station.distanceMeters)} · <WalkTime destination={station.coordinates} compact/></span>{station.kind==='bus'&&<BusRouteBadges arsId={station.arsId}/>}</span><button type="button" className="link-btn" onClick={()=>focusStation(null)}>선택 해제</button></div>;
}
