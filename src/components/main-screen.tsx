'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import Link from 'next/link';
import {useApp} from './app-provider';
import {useAuth} from './auth-provider';
import {AddressMap,type MapLayers} from './address-map';
import {useFacilities} from './facilities-provider';
import {useTransit} from './transit-provider';
import {useNoise} from './noise-provider';
import {useSafety} from './safety-provider';
import {useRent} from './rent-provider';
import {FacilityResults} from './facility-results';
import {TransitJourney,TransitNearbyPanel} from './transit-panel';
import {DestinationSearch} from './destination-search';
import {useAutoWalking,WalkTime} from './facility-walking';
import {NoisePanel} from './noise-panel';
import {SafetyPanel} from './safety-panel';
import {RentPanel} from './rent-panel';
import {AiSummaryPanel} from './ai-summary-panel';
import {openHomeSearch} from './shell';
import {useWishes,WishesEditor,WishChips} from './wishes-provider';
import {hasWishes} from '@/lib/wishes';
import {facilityCategories} from '@/lib/facilities';
import {facilityIcon,facilityShort,homeIcon,stationIcon} from '@/lib/zip-icons';
import {housingTypes} from '@/lib/rent';
import {demoNotice} from '@/lib/demo-data';
import {monthlyTransportCost} from '@/lib/transit';
import {placeDisplayName,placeTypeLabel} from '@/lib/places';
import {useRecommend} from './recommend-provider';
import {RecommendMapPanel} from './recommend-screen';
export type DetailView='rent'|'noise'|'life'|'transit'|'safety'|'commute'|'ai';
const views:{id:DetailView;label:string;title:string}[]=[
  {id:'rent',label:'월세',title:'💰 월세.zip'},{id:'noise',label:'소음',title:'🔊 소음.zip'},{id:'life',label:'생활편의',title:'🛒 생활편의.zip'},
  {id:'transit',label:'정류장',title:'🚌 정류장.zip'},{id:'safety',label:'치안',title:'🗺 치안지도.zip'},{id:'commute',label:'주요 장소',title:'📍 주요장소.zip'},{id:'ai',label:'AI 요약',title:'✨ AI요약.txt'}
];
type Seg='all'|'life'|'transit'|'noise'|'safety';
const segs:{id:Seg;label:string}[]=[{id:'all',label:'전체'},{id:'life',label:'생활'},{id:'transit',label:'교통'},{id:'noise',label:'소음'},{id:'safety',label:'치안'}];
const layersFor:Record<Seg,MapLayers>={all:{facilities:true,stations:true,noise:false,safety:false},life:{facilities:true,stations:false,noise:false,safety:false},transit:{facilities:false,stations:true,noise:false,safety:false},noise:{facilities:false,stations:false,noise:true,safety:false},safety:{facilities:false,stations:false,noise:false,safety:true}};
const segForView:Partial<Record<DetailView,Seg>>={life:'life',transit:'transit',noise:'noise',safety:'safety'};
const meters=(m:number)=>m>=1000?(m/1000).toFixed(1)+'km':Math.round(m)+'m';
function WinBar({title,sub,children}:{title:ReactNode;sub?:ReactNode;children?:ReactNode}){return <div className="win-bar"><span className="win-dots" aria-hidden="true"><i/><i/><i/></span><h2 className="win-title">{title}{sub&&<span className="win-sub">{sub}</span>}</h2>{children}</div>;}
/** 메인 한 화면: 로고·메모장 | 지도 | 동네정보·주요장소 (+ 상세 창, 탭으로 전환) — my-area 배치 */
export function MainScreen({initialView=null}:{initialView?:DetailView|null}){
  const [view,setView]=useState<DetailView|null>(initialView);
  // 챗봇 추천의 [지도에서 보기]: 좁은 화면에서는 아래 상세 시트를 닫아 추천 동네 지도를 가리지 않게 한다.
  const recommend=useRecommend();useEffect(()=>{if(recommend.mapOpen&&window.matchMedia('(max-width: 959px)').matches)setView(null);},[recommend.mapOpen,recommend.selected]);const [seg,setSeg]=useState<Seg>(initialView&&segForView[initialView]?segForView[initialView]!:'all');
  const safety=useSafety();const noise=useNoise();const facilitiesState=useFacilities();const transitState=useTransit();
  // 화면에 보이는 시설(종류별 2곳)과 정류장·역(종류별 가장 가까운 2곳)은 실제 도보 경로를 바로 조회한다.
  useAutoWalking([...facilitiesState.places.map(p=>p.coordinates),...transitState.stations.map(s=>s.coordinates)]);
  const open=(next:DetailView)=>{setView(next);const s=segForView[next];if(s)setSeg(s);if(next==='safety'){safety.activate();safety.setVisible(true);}if(next==='noise')noise.setVisible(true);};
  useEffect(()=>{if(initialView==='safety')safety.activate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  useEffect(()=>{const mobile=!window.matchMedia('(min-width: 1100px)').matches;document.body.classList.toggle('detail-open',Boolean(view)&&mobile);return()=>document.body.classList.remove('detail-open');},[view]);
  // DOM 순서는 휴대폰 기준(지도 → 동네정보 → 주요장소 → 메모장, 로고는 CSS로 맨 위). 컴퓨터는 CSS 격자로 3단 배치.
  return <div className="page3">
    <MapWindow seg={seg} setSeg={next=>{setSeg(next);if(next==='safety'){safety.activate();safety.setVisible(true);}if(next==='noise')noise.setVisible(true);}}/>
    <div className="col-mid">
      <InfoWindow onOpen={open}/>
      <PlacesWindow onOpen={open}/>
      <Detail view={view} onView={open} onClose={()=>setView(null)}/>
    </div>
    <LogoColumn/>
    <NoteWindow onOpen={open}/>
  </div>;
}
function LogoColumn(){const {selected}=useApp();return <header className="col-logo">
  <h1><img src="/icons/logo.png" alt="미리보기.zip" className="big-logo" width={440} height={365}/></h1>
  <div className="logo-text"><p className="logo-hello">자취 전에 동네를 미리 살아 보세요</p><p className="logo-tag">월세 · 생활 · 교통 · 소음 · 치안을 한 화면에서</p>
    {!selected&&<button type="button" className="btn btn-primary btn-small logo-start" onClick={openHomeSearch}>🏠 집 주소 검색하기</button>}</div>
</header>;}
/* ---------- 지도.app ---------- */
function MapWindow({seg,setSeg}:{seg:Seg;setSeg:(s:Seg)=>void}){
  const recommend=useRecommend();// 챗봇 추천 결과의 [지도에서 보기]: 같은 지도 창에 추천 동네 범위·검증 기준점을 표시
  const {data,update,selected}=useApp();const transit=useTransit();
  return <section className="win sec s02 map-wrap col-map" aria-labelledby="map-title">
    <WinBar title={<span id="map-title">🗺 지도.app{selected&&<> &gt; {selected.label}</>}</span>}/>
    <div className="win-body s02-body">
      <div className="map-filters" role="group" aria-label="지도에 보일 종류">
        <div className="map-seg">{segs.map(s=><button key={s.id} type="button" className="map-seg-btn" aria-pressed={seg===s.id} onClick={()=>setSeg(s.id)}>{s.label}</button>)}</div>
        {(seg==='all'||seg==='life')&&<div className="map-subs" aria-label="생활시설 종류">
          {facilityCategories.map(([id,label])=>{const on=data.layers.includes(id),icon=facilityIcon(id);return <button key={id} type="button" className="map-sub" data-category={id} aria-pressed={on} aria-label={label+(on?' 숨기기':' 보이기')} onClick={()=>update({layers:on?data.layers.filter(x=>x!==id):[...data.layers,id]})}><span className="map-sub-icon">{icon?<img src={icon} alt=""/>:<span className="map-icon-text">{facilityShort(id)}</span>}</span>{label}</button>;})}
        </div>}
        {(seg==='all'||seg==='transit')&&<div className="map-subs" aria-label="정류장 종류">
          {(['bus','subway'] as const).map(kind=>{const on=kind==='bus'?transit.showBus:transit.showSubway;return <button key={kind} type="button" className="map-sub" aria-pressed={on} onClick={()=>(kind==='bus'?transit.setShowBus:transit.setShowSubway)(!on)}><span className="map-sub-icon"><img src={stationIcon[kind]} alt=""/></span>{kind==='bus'?'버스정류장':'지하철역'}</button>;})}
        </div>}
      </div>
      {selected&&selected.source!=='kakao'&&<p className="stat-warn legacy-warning" role="status">기존 예시·미확인 기록이에요. 좌표가 확인되지 않아 지도와 주변 정보를 보여 줄 수 없어요. 실제 정보를 보려면 🏠 내 집에서 주소를 다시 검색해 주세요.</p>}
      {recommend.mapOpen&&recommend.current?<RecommendMapPanel/>:<AddressMap layers={layersFor[seg]}/>}
      <details className="notice-line" role="note"><summary>참고용 정보이며 계약 판단을 대신하지 않습니다 · <b>데이터 출처·조회 한계</b></summary><p>{demoNotice}</p></details>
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
  const noiseValue=!ready?'–':!noise.state||noise.state.status==='loading'?'조회 중…':noise.state.status==='error'?'자료 없음':metric?`${metric.db} dB`:'자료 없음';
  const noiseLine=!ready?none:metric?`${metric.label} · ${point!.name} 직선 ${meters(point!.distanceMeters)}`:noise.state?.status==='success'?'반경 1km 공식 측정자료 없음':'공식 측정자료 · 반경 1km';
  const nearest=[...facilities.places].sort((a,b)=>a.distanceMeters-b.distanceMeters)[0];const nearestLabel=nearest?facilityCategories.find(c=>c[0]===nearest.category)?.[1]:null;
  const lifeValue=!ready?'–':facilities.loading&&!nearest?'조회 중…':nearest?<>{nearestLabel} <WalkTime destination={nearest.coordinates} compact/></>:'자료 없음';
  const lifeLine=!ready?none:`2km 안 종류별 가장 가까운 2곳 · ${facilities.places.length}곳 · 실제 도보 경로`;
  const safetyStatus=safety.state?.status==='loading'?'확인 중…':safety.state?.result?.status==='available'?'지도 보기':safety.state?.result?'자료 없음':'눌러서 확인';
  return <section className="win sec s03" aria-labelledby="s03-title">
    <WinBar title={<span id="s03-title">📦 동네정보.zip</span>} sub=" 월세와 생활환경"/>
    <div className="win-body">
      <div className="stat-tiles">
        <StatCard id="card-rent" file="월세.zip" emoji="💰" label={`${housingTypes[rent.conditions.type]} 월세`} value={rentValue} line={rentLine} onClick={()=>onOpen('rent')}/>
        <StatCard id="card-noise" file="소음.zip" emoji="🔊" label="측정 소음" value={noiseValue} line={noiseLine} onClick={()=>onOpen('noise')}/>
        <StatCard id="card-life" file="생활편의.zip" emoji="🛒" label="생활 편의" value={lifeValue} line={lifeLine} onClick={()=>onOpen('life')}/>
        <StatCard id="card-safety" file="치안.zip" emoji="🗺" label="범죄주의구간 지도" value={!ready?'–':safetyStatus} line={!ready?none:'생활안전지도 · 1km · 개별 사건 아님'} onClick={()=>onOpen('safety')}/>
      </div>
      <div className="near-rows">{(['bus','subway'] as const).map(kind=>{const station=transit.nearby?.data?.stations.find(s=>s.kind===kind);const label=kind==='bus'?'가까운 버스정류장':'가까운 지하철역';
        return <button key={kind} type="button" className="near-row" data-kind={kind} onClick={()=>onOpen('transit')}><span className="near-icon"><img src={stationIcon[kind]} alt=""/></span><span className="near-text"><strong>{label}</strong><span>{!ready?none:!transit.nearby||transit.nearby.status==='loading'?'조회 중…':station?station.name:'자료 없음'}</span></span>{station&&<span className="near-time"><WalkTime destination={station.coordinates} compact/></span>}</button>;})}</div>
    </div>
  </section>;
}
/* ---------- 주요장소.zip ---------- */
function PlacesWindow({onOpen}:{onOpen:(v:DetailView)=>void}){
  const {data}=useApp();const {routes,monthlyCalculation}=useTransit();const dest=data.destinationLocation;
  const fastest=routes?.data?.outbound.paths[0];const back=routes?.data?.inbound.paths[0];
  const monthly=monthlyCalculation?monthlyTransportCost(fastest?.fare??null,back?.fare??null,data.commuteDays,true):null;
  const summary=!routes?'눌러서 대중교통 경로 보기':routes.status==='loading'?'경로 조회 중…':routes.status==='error'?'경로 조회 실패':fastest?`대중교통 ${fastest.minutes??'–'}분 · 환승 ${fastest.transfers??'–'}회${monthly!==null?` · 한 달 ${monthly.toLocaleString()}원`:''}`:'경로 정보 없음';
  return <section className="win sec s04" aria-labelledby="s04-title">
    <WinBar title={<span id="s04-title">📦 주요장소.zip</span>}><button type="button" className="win-plus" aria-label="주요 장소 등록하기" onClick={()=>onOpen('commute')}>＋</button></WinBar>
    <div className="win-body">
      {dest?<ul className="places-list"><li className="place-row"><button type="button" className="place-main" onClick={()=>onOpen('commute')}><span className="place-icon" aria-hidden="true">{data.destinationType==='work'?'💼':data.destinationType==='place'?'📍':'🏫'}</span><span className="place-text"><strong>{placeTypeLabel(data.destinationType)} · {placeDisplayName(data.destinationName,dest)}</strong><span className="place-sum">{summary}</span></span></button></li></ul>
        :<p className="hint">＋로 학교·직장·자주 가는 곳을 넣으면 걸리는 시간과 한 달 교통비를 볼 수 있어요.</p>}
      <p className="hint">경로는 카카오 대중교통 길찾기 결과이며 저장하지 않아요. 월 교통비는 실제 왕복 요금 × 일수로 코드가 계산해요.</p>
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
      {view==='life'&&<><p className="hint view-hint">지도 위 종류 버튼으로 보이는 시설을 고를 수 있어요. 이름을 누르면 지도에서 위치와 도보 경로를 보여 줘요.</p><LifeTiles/><FacilityResults/></>}
      {view==='transit'&&<TransitNearbyPanel/>}
      {view==='safety'&&<SafetyPanel/>}
      {view==='commute'&&<><DestinationSearch/><TransitJourney/></>}
      {view==='ai'&&<AiSummaryPanel/>}
    </div>
  </aside>;
}
/** 생활 편의 타일: 종류별 가장 가까운 곳 (직선거리) */
function LifeTiles(){
  const {places,enabled,categories,focus}=useFacilities();const {data,selected}=useApp();
  // 종류별 상태 문구는 예전 시설 필터와 같다: 조회 중 / 조회 실패 / 결과 없음 / 일부 결과
  return <><div className="tiles life-tiles">{facilityCategories.filter(([id])=>enabled.includes(id)).map(([id,label])=>{const list=places.filter(p=>p.category===id);const first=list[0];const icon=facilityIcon(id);const state=categories[id];
    const status=!state||state.status==='loading'?'조회 중…':state.status==='error'?'조회 실패 · 다시 조회 가능':!list.length?'검색 결과 없음':`가까운 ${list.length}곳 표시${state.response?.warning?' · 일부 실패':''}`;
    return <div key={id} className="tile" data-category={id} data-status={state?.status??'loading'}><div className="tile-head"><span className="tile-icon">{icon?<img src={icon} alt=""/>:<span className="pt-icon-text">{facilityShort(id)}</span>}</span><span className="tile-type">{label}</span><span className={'tile-time'+(first?'':' tile-none')}>{first?<WalkTime destination={first.coordinates} stacked/>:state?.status==='error'?'실패':!state||state.status==='loading'?'조회 중':'없음'}</span></div>{first&&<button type="button" className="tile-name" onClick={()=>focus(first.id)}>{first.name}</button>}<span className="tile-detail">{status}</span></div>;})}</div>
    {facilityCategories.some(([id])=>!enabled.includes(id))&&<p className="hint">숨긴 종류: {facilityCategories.filter(([id])=>!enabled.includes(id)).map(c=>c[1]).join(', ')} · 지도 위 종류 버튼으로 다시 켤 수 있어요.</p>}
    <div className="origin-note info-box" data-testid="facility-origin" data-origin-id={selected?.id??''} data-origin-lat={selected?.coordinates?.lat??''} data-origin-lng={selected?.coordinates?.lng??''}><p><b>시설 검색 기준 주소</b> {selected?.address??'주소를 먼저 선택해 주세요'} · 2km 안에서 종류별 가장 가까운 2곳</p><p>{selected?.source==='kakao'&&selected.coordinates?`카카오 검색 좌표 ${selected.coordinates.lat.toFixed(6)}, ${selected.coordinates.lng.toFixed(6)} · 지도를 움직여도 기준 주소와 검색 범위는 바뀌지 않아요.`:'좌표 미확인 · 시설 검색 불가'}</p><p>카카오의 등록 분류·명칭으로 구분해요. 편의점의 24시간 영업 여부는 확인하지 않아요. 정류장·역은 종류별 2곳 제한과 별개예요.</p></div></>;
}
/* ---------- 메모장.txt ---------- */
function NoteWindow({onOpen}:{onOpen:(v:DetailView)=>void}){
  const {data,selected,selectAddress,toggleSaved,toggleCompare,storageBusy,storageStatus,cloudIds,storageAccount}=useApp();const {auth}=useAuth();
  const tabs=[...data.saved.map(id=>data.addresses.find(a=>a.id===id)).filter((a):a is NonNullable<typeof a>=>Boolean(a))];if(selected&&!data.saved.includes(selected.id))tabs.push(selected);
  const saved=selected?data.saved.includes(selected.id):false;const summary=selected?data.aiSummaries[selected.id]:undefined;const firstLine=summary?.sections.flatMap(s=>s.items)[0]?.text;
  const where=selected&&cloudIds.includes(selected.id)?(storageAccount?'계정 DB 보관함':'익명 DB 보관함'):'이 브라우저';
  // 저장하지 않은 메모 초안은 집을 바꿔도 이 화면에 남겨 둔다(예전 메모 창과 같은 동작).
  const [drafts,setDrafts]=useState<Record<string,string>>({});
  return <section className="win notepad col-note" aria-labelledby="note-title">
    <WinBar title="📝 메모장.txt"/>
    <div className="note-tabs" role="tablist" aria-label="집 고르기">{tabs.map(a=><button key={a.id} type="button" role="tab" className={'note-tab'+(a.id===selected?.id?' is-current':'')+(data.saved.includes(a.id)?'':' is-draft')} aria-selected={a.id===selected?.id} onClick={()=>selectAddress(a.id)}><span className="note-tab-name">📄 {a.label}.txt</span><span className="note-tab-line">{data.saved.includes(a.id)?'저장됨':'저장 전'}</span></button>)}</div>
    <div className="win-body note-body">
      <h3 className="note-title" id="note-title">{selected?`${selected.label} · ${saved?'저장됨':'저장 전'}`:'메모'}</h3>
      {!selected?<p className="hint">🏠 내 집을 고르면 집마다 메모와 AI 요약을 남길 수 있어요.</p>:<>
        <button type="button" className={'btn btn-primary btn-save'+(saved?' is-saved':'')} disabled={storageBusy||storageStatus!=='ready'} onClick={()=>toggleSaved(selected.id)}>{saved?'♥ 저장한 집 (누르면 저장 해제)':'♡ 이 집 후보로 저장'}</button>
        <button type="button" className="btn btn-soft btn-small" disabled={!data.compare.includes(selected.id)&&data.compare.length>=3} aria-pressed={data.compare.includes(selected.id)} onClick={()=>toggleCompare(selected.id)}>{data.compare.includes(selected.id)?'⚖ 비교함에 담김':'⚖ 비교함 담기'} ({data.compare.length}/3)</button>
        <WishBox onOpen={onOpen}/>
        <div className="cand-box cand-ai"><div className="cand-box-head"><span className="badge-ai">✨ AI가 만든 요약</span><button type="button" className="btn btn-soft btn-small" onClick={()=>onOpen('ai')}>{summary?'요약 보기':'요약 만들기'}</button></div>{firstLine?<p className="cand-ai-text">{firstLine}</p>:<p className="cand-ai-empty">내 조건을 기준으로 월세·생활·통학·소음을 쉬운 말로 정리해요. 숫자는 조회한 자료로 코드가 계산해요.</p>}</div>
        <NoteMemo key={selected.id} id={selected.id} draft={drafts[selected.id]} onDraft={value=>setDrafts(old=>{const next={...old};if(value===undefined)delete next[selected.id];else next[selected.id]=value;return next;})}/>
      </>}
      <p className="hint">메모는 {where}에 저장돼요{auth.status==='user'?'':' · 로그인하면 다른 기기에서도 보여요'}. 내 메모는 AI에 보내지 않아요. <Link href="/saved">저장한 집 전체 보기 →</Link></p>
    </div>
  </section>;
}
/** 내 조건: 처음엔 한 문장으로 적게 하고, 정한 뒤에는 칩으로 보여 준다. */
function WishBox({onOpen}:{onOpen:(v:DetailView)=>void}){
  const {wishes,ready}=useWishes();if(!ready)return null;
  return <div className="cand-box wish-box"><div className="cand-box-head"><span className="badge-memo">🎯 내 조건</span>{hasWishes(wishes)&&<button type="button" className="link-btn" onClick={()=>onOpen('ai')}>고치기</button>}</div>{hasWishes(wishes)?<p className="wish-line"><WishChips wishes={wishes}/></p>:<><p className="cand-ai-empty">어떤 동네를 찾으세요? 한 문장으로 적으면 AI 요약이 그 기준으로 써져요.</p><WishesEditor compact/></>}</div>;
}
function NoteMemo({id,draft:kept,onDraft}:{id:string;draft?:string;onDraft:(value:string|undefined)=>void}){
  const {data,saveMemo,storageBusy}=useApp();const stored=data.notes[id]??'';const draft=kept??stored;
  const setDraft=(value:string)=>onDraft(value===stored?undefined:value);
  return <div className="cand-box cand-memo note-memo memo-editor"><label htmlFor={'note-'+id} className="badge-memo">✏️ 내 메모</label>
    <textarea id={'note-'+id} maxLength={4000} value={draft} onChange={e=>setDraft(e.target.value)} placeholder="예: 대중교통이 잘 되어 있는데 밤에 소음이 있었어요"/>
    <div className="memo-actions"><button type="button" className="btn btn-primary btn-small" disabled={storageBusy||draft===stored} onClick={()=>{void saveMemo(id,draft).then(ok=>{if(ok)onDraft(undefined);});}}>메모 저장</button><button type="button" className="link-btn" disabled={storageBusy||!stored} onClick={()=>{void saveMemo(id,'').then(ok=>{if(ok)onDraft(undefined);});}}>메모 삭제</button>{draft!==stored&&<span className="memo-dirty">저장 안 됨</span>}</div>
  </div>;
}
