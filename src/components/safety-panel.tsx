'use client';
import {useSafety} from './safety-provider';
import {safetyNoData,safetySourceUrl,safetyCatalog} from '@/lib/safety';
import {safetyInfraCaution,safetyInfraKinds,safetyInfraSummary,safetyInfraUnavailable} from '@/lib/safety-infra';
import {WalkingLabel,useWalkingData,revealInPanel} from './facility-walking';
import {useEffect,useRef} from 'react';
import {useApp} from './app-provider';
import {mapRadius,radiusLabel} from '@/lib/facilities';
import {safeRouteCaution,safeRouteSourceText,safeRouteSummary} from '@/lib/safe-routes';
const meters=(m:number)=>m>=1000?(m/1000).toFixed(1)+'km':Math.round(m)+'m';
/** 🛡️ 서울시 안심귀갓길(공식 정적 자료): 경찰서 조회 성공 여부와 상관없이 표시한다. 거리는 직선 최단거리만. */
function SafeRouteGroup({routeSentence}:{routeSentence:string}){
  const {routes,routesSupported,routeFocusId,focusRoute,showRoutes,setShowRoutes}=useSafety();
  return <section className="nearest-facility-group safe-route-group" data-safety-kind="safe-route"><h4>🛡️ 안심귀갓길 · {radiusLabel(mapRadius)}</h4>
          {!routesSupported?<p data-route-status="unsupported">{routeSentence}</p>:routes?.status==='error'?<p role="alert" data-route-status="error">{routeSentence}</p>:routes?.status!=='done'?<p role="status">안심귀갓길 확인 중…</p>:<>
            <label className="safe-route-toggle"><input type="checkbox" checked={showRoutes} onChange={e=>setShowRoutes(e.target.checked)}/> 안심귀갓길 보기 (지도 초록 선)</label>
            {routes.result!.routes.map(route=><button type="button" key={route.id} className="facility-result" data-route-id={route.id} aria-pressed={route.id===routeFocusId} onClick={()=>{setShowRoutes(true);focusRoute(route.id);}}><span><strong>{route.name}</strong><small>{route.district.replace(/^서울특별시\s*/,'')} {route.dong}{route.detail?` · ${route.detail}`:''} · 조사일 {route.surveyDate??'미표기'}</small></span><span className="walking-label" data-walking="straight">직선 최단 {route.distanceMeters.toLocaleString('ko-KR')}m</span></button>)}
            {!routes.result!.routes.length&&<p data-route-status="none">{routeSentence}</p>}
            <p className="field-help">직선 최단거리 · 현재 운영·안전을 보장하지 않습니다.</p><details className="ui-details"><summary>ⓘ 상세 정보</summary><p className="field-help">출처: {safeRouteSourceText(routes.result!.source)} · {routes.result!.source.license}. 거리는 집에서 경로까지의 직선 최단거리이며 도보 시간은 확인하지 않았습니다. {safeRouteCaution}</p></details>
          </>}
        </section>;
}
/** 주변 안전 인프라: 실제 위치가 확인된 경찰서·지구대·파출소만. 도보 시간은 기존 도보 캐시만 읽고, 선택할 때 팝업에서 조회한다. */
function SafetyInfraList(){
  const {infra,infraFocusId,focusInfra,retry,routes,routesSupported,routeFocusId}=useSafety(),{data}=useApp(),result=infra?.result,list=useRef<HTMLElement>(null);
  const routeSentence=routesSupported&&routes?.status!=='done'&&routes?.status!=='error'?'안심귀갓길 확인 중…':safeRouteSummary({supported:routesSupported,result:routes?.result??null,radius:data.radius});
  const shown=safetyInfraKinds.flatMap(([kind])=>(result?.places??[]).filter(p=>p.kind===kind).slice(0,3));
  useWalkingData(shown.map(p=>p.coordinates));
  useEffect(()=>{if(routeFocusId)revealInPanel(list.current?.querySelector<HTMLElement>(`[data-route-id="${CSS.escape(routeFocusId)}"]`)??null);},[routeFocusId]);
  useEffect(()=>{if(infraFocusId)revealInPanel(list.current?.querySelector<HTMLElement>(`[data-infra-id="${CSS.escape(infraFocusId)}"]`)??null);},[infraFocusId]);
  return <section className="safety-infra" aria-label="주변 안전 인프라" ref={list}><h3>경찰시설</h3>
    {!infra?<p>실제 집 주소를 검색·선택해 주세요.</p>:infra.status==='loading'?<p role="status">주변 안전시설 확인 중…</p>:infra.status==='error'||!result?<div role="alert"><p>{safetyInfraSummary(null)}</p><button type="button" className="ui-button" onClick={retry}>다시 확인</button></div>:<>
      <p className="safety-infra-summary">{safetyInfraSummary(result,'')}</p>
      <div className="facility-result-list safety-infra-list">{safetyInfraKinds.map(([kind,label,emoji])=>{const places=result.places.filter(p=>p.kind===kind).slice(0,3);return <section key={kind} className="nearest-facility-group" data-safety-kind={kind}><h4>{emoji} {label}</h4>
        {places.map(place=><button type="button" key={place.id} className="facility-result" data-infra-id={place.id} aria-pressed={place.id===infraFocusId} onClick={()=>focusInfra(place.id)}><span><strong>{place.name}</strong><small>직선 {meters(place.distanceMeters)}</small></span><WalkingLabel destination={place.coordinates}/></button>)}
        {!places.length&&<p>{result.radius/1000}km 안에서 조회되지 않았습니다(실제로 없다는 뜻은 아님).</p>}</section>;})}
</div>
      {result.message&&<p className="field-help" role="status">{result.message}</p>}
    </>}
    <div className="facility-result-list safety-infra-list">{infra&&<SafeRouteGroup routeSentence={routeSentence}/>}</div>
    <ul className="safety-infra-missing">{safetyInfraUnavailable.map(item=><li key={item.id} data-infra-missing={item.id}>{item.emoji} {item.label}: 위치 자료 미지원</li>)}</ul>
    <p className="field-help">시설 유무로 안전·위험을 판단하지 않습니다. 직선거리와 실제 도보 경로는 다릅니다.</p><details className="ui-details"><summary>ⓘ 상세 정보</summary><p>카카오 장소 검색 · 종류별 가까운 최대 3곳</p>{safetyInfraUnavailable.map(item=><p key={item.id}>{item.text}</p>)}<p>{safetyInfraCaution} 도보 시간은 실제 경로가 확인된 경우에만 표시합니다.</p></details>
  </section>;
}
export function SafetyPanel(){const {state,visible,setVisible,layerError,raster,retry}=useSafety(),result=state?.result,available=result?.status==='available'&&!layerError;
  return <section className="safety-panel" aria-label="주변 치안 정보"><SafetyInfraList/><h3>범죄주의구간 (참고)</h3><p className="safety-zone-meaning">공식 참고 지도이며, 실제 사건 위치·건수나 이 집의 위험도를 뜻하지 않습니다.</p><p>검색 주소 기준 반경 1km · 고정 범위</p><label><input type="checkbox" aria-label="주의구간 보기" checked={available&&visible} disabled={!available} onChange={e=>setVisible(e.target.checked)}/> 주의구간 보기 <strong>{available&&visible?'ON':'OFF'}</strong></label>
    {available&&visible&&<p className="safety-display-status" role="status" data-raster-status={!visible?'off':raster?.status??'loading'}>{!visible?'기본으로는 표시하지 않습니다. 필요할 때만 ‘주의구간 보기’를 켜서 참고하세요.':!raster?'공식 영상을 지도에 불러오는 중…':raster.status==='transparent'?'공식 PNG가 완전 투명하여 이 요청 영상에는 보이는 주의구간 표시가 없습니다. 범죄 0건·안전한 지역이라는 뜻은 아닙니다.':raster.status==='legend_colors'?(raster.visiblePixels<32?'표시 픽셀이 매우 적어 지도에서 작게 보일 수 있습니다. 안전 여부로 해석하지 마세요.':'공식 범례 색상이 있는 WMS 영상이 표시 중입니다. 개별 범죄 사건 위치가 아닙니다.'):'영상은 수신됐지만 공식 범례 색상을 확인하지 못했습니다. 자료 없음이나 안전으로 단정하지 않습니다.'}</p>}
    {!state?<p>실제 집 주소를 검색·선택해 주세요.</p>:state.status==='loading'?<p role="status">공식 치안 자료 확인 중…</p>:!available?<><p>{safetyNoData}</p><p role={result?.status==='empty'?'status':'alert'} data-safety-status={layerError?'layer_error':result?.status??'unavailable'}>{layerError?'지도 이미지 표시 실패 · 안전 여부로 해석하지 않습니다.':result?.message??'서비스 연결 오류 · 자료가 없다고 확정하지 않습니다.'}{result?.code&&` (코드 ${result.code})`}</p>{['auth_error','permission_error','config_error'].includes(result?.status??'')?<p className="field-help">운영자: 해당 WMS 데이터의 사용신청·승인·키 등록 상태를 확인해 주세요.</p>:<button type="button" className="ui-button" onClick={retry}>치안 자료 다시 확인</button>}</>:<><p>공식 범죄주의구간 이미지입니다. 개별 범죄 사건 위치나 1km 내 발생 건수는 알 수 없습니다.</p><p className="safety-range-note">원형 1km를 둘러싼 사각 지도 영상으로, 모서리에는 집에서 약 1.42km까지의 자료가 포함될 수 있습니다. 영상의 색상·공식 등급은 이 집의 안전 점수가 아닙니다.</p></>}
    {available&&result?.legend?.length&&<div className="safety-legend"><small>공식 밀도분석 분류 · 집의 위험 등급 아님</small><div>{result.legend.map(item=><span key={item.label}><i style={{background:item.color}}/>{item.label}</span>)}</div></div>}
    <details className="safety-stats-status"><summary>공식 통계 미지원 안내</summary><p>지역별 공식 범죄 통계는 공간·기간 단위가 집 주변 1km와 맞지 않아 이 화면에 수치로 연동하지 않았습니다.</p><ul><li>경찰청 범죄 통계: 시·도 또는 경찰관서 단위, 연 단위 공개 · 집 주변 반경 건수가 아닙니다.</li><li>서울시 5대 범죄 발생 통계: 자치구(경찰관서 소재지 기준), 연 단위 · 현재 미연동입니다.</li><li>행정안전부 지역안전지수(범죄 분야): 시·군·구별 연 1회 1~5등급 공식 지표 · 현재 미연동입니다.</li></ul><p>근거 있는 산식과 비교 기준이 확보되지 않아 자체 위험 점수는 만들지 않습니다. 위 생활안전지도 자료만 공식 참고정보로 표시합니다.</p></details><details><summary>ⓘ 상세 정보</summary><p><a href={safetySourceUrl} target="_blank" rel="noreferrer">행정안전부 생활안전지도 · 경찰청</a></p><p>{safetyCatalog.period}<br/>자료 안내 수정일 {safetyCatalog.updated} · 갱신주기 {safetyCatalog.cycle}</p><p>최근 1년의 범죄 밀도분석을 도로상에 가공한 WMS이며 원본 사건 좌표·건수는 제공되지 않습니다. 범죄 유형별 원자료를 추정하지 않습니다.</p><p>EPSG:4326 경위도 영상을 카카오 지도 좌표로 중첩합니다. 원형에 맞춰 영상 자체를 자르지 않으며 원 밖 사각 모서리 자료가 함께 보입니다. 픽셀 해상도는 사건 위치의 정밀도를 뜻하지 않습니다.</p><p>출처표시·상업적 이용금지·변경금지(공공누리 4유형) 조건입니다. 지도 표시가 없거나 자료가 없어도 안전한 지역이라는 뜻은 아닙니다.</p></details></section>;
}
