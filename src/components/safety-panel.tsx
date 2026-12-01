'use client';
import {useSafety} from './safety-provider';
import {safetyNoData,safetySourceUrl,safetyCatalog} from '@/lib/safety';
import {safetyInfraCaution,safetyInfraKinds,safetyInfraSummary,safetyInfraUnavailable} from '@/lib/safety-infra';
import {WalkingLabel,useWalkingData,revealInPanel,safetyAutoWalkIds} from './facility-walking';
import {useEffect,useRef} from 'react';
import {radiusLabel} from '@/lib/facilities';
import {safeRouteCaution,safeRouteSourceText,safeRouteSummary,safeRouteRadius} from '@/lib/safe-routes';
const meters=(m:number)=>m>=1000?(m/1000).toFixed(1)+'km':Math.round(m)+'m';
/** 🛡️ 서울시 안심귀갓길(공식 정적 자료): 경찰서 조회 성공 여부와 상관없이 표시한다. 거리는 직선 최단거리만. */
function SafeRouteGroup({routeSentence}:{routeSentence:string}){
  const {routes,routesSupported,routeFocusId,focusRoute,showRoutes,setShowRoutes}=useSafety();
  return <section className="nearest-facility-group safe-route-group" data-safety-kind="safe-route"><h4>🛡️ 안심귀갓길 · {radiusLabel(safeRouteRadius)}</h4>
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
  const {infra,infraFocusId,focusInfra,retry,routes,routesSupported,routeFocusId,infraKinds}=useSafety(),result=infra?.result,list=useRef<HTMLElement>(null);
  // 켜 둔 종류의 가까운 2곳만 화면에 보일 때 자동 조회한다(꺼 둔 종류·안심귀갓길·범죄주의구간은 도보 API를 부르지 않는다). 나머지는 선택할 때 조회.
  const routeSentence=routesSupported&&routes?.status!=='done'&&routes?.status!=='error'?'안심귀갓길 확인 중…':safeRouteSummary({supported:routesSupported,result:routes?.result??null,radius:safeRouteRadius});
  const shown=safetyInfraKinds.flatMap(([kind])=>(result?.places??[]).filter(p=>p.kind===kind));
  useWalkingData(shown.map(p=>p.coordinates));const autoIds=safetyAutoWalkIds(result?.places??[],infraKinds);
  useEffect(()=>{if(routeFocusId)revealInPanel(list.current?.querySelector<HTMLElement>(`[data-route-id="${CSS.escape(routeFocusId)}"]`)??null);},[routeFocusId]);
  useEffect(()=>{if(infraFocusId)revealInPanel(list.current?.querySelector<HTMLElement>(`[data-infra-id="${CSS.escape(infraFocusId)}"]`)??null);},[infraFocusId]);
  return <section className="safety-infra" aria-label="주변 안전 인프라" ref={list}><h3>경찰시설</h3>
    {!infra?<p>실제 집 주소를 검색·선택해 주세요.</p>:infra.status==='loading'?<p role="status">주변 안전시설 확인 중…</p>:infra.status==='error'||!result?<div role="alert"><p>{safetyInfraSummary(null)}</p><button type="button" className="ui-button" onClick={retry}>다시 확인</button></div>:<>
      <p className="safety-infra-summary">{safetyInfraSummary(result,'')}</p>
      <div className="facility-result-list safety-infra-list">{safetyInfraKinds.map(([kind,label,emoji])=>{const places=result.places.filter(p=>p.kind===kind);return <section key={kind} className="nearest-facility-group" data-safety-kind={kind}><h4>{emoji} {label}</h4>
        {places.map(place=><button type="button" key={place.id} className="facility-result" data-infra-id={place.id} aria-pressed={place.id===infraFocusId} onClick={()=>focusInfra(place.id)}><span><strong>{place.name}</strong><small>직선 {meters(place.distanceMeters)}</small></span><WalkingLabel destination={place.coordinates} auto={autoIds.has(place.id)}/></button>)}
        {!places.length&&<p>{result.radius/1000}km 안에서 조회되지 않았습니다(실제로 없다는 뜻은 아님).</p>}</section>;})}
</div>
      {result.message&&<p className="field-help" role="status">{result.message}</p>}
    </>}
    <div className="facility-result-list safety-infra-list">{infra&&<SafeRouteGroup routeSentence={routeSentence}/>}</div>
    <ul className="safety-infra-missing">{safetyInfraUnavailable.map(item=><li key={item.id} data-infra-missing={item.id}>{item.emoji} {item.label}: 위치 자료 미지원</li>)}</ul>
    <p className="field-help">시설 유무로 안전·위험을 판단하지 않습니다. 직선거리와 실제 도보 경로는 다릅니다.</p><details className="ui-details"><summary>ⓘ 상세 정보</summary><p><b>표시 기준</b> 경찰서·지구대·파출소 모두 집에서 직선거리 2km 안. 지도에는 종류별 가장 가까운 2곳(선택한 곳은 추가로 표시), 이 목록에는 2km 안 전부를 가까운 순으로 보여 줘요. 안심귀갓길도 집에서 2km 안 경로를 모두 보여 줘요. 범죄주의구간 지도는 공식 자료 범위인 1km예요.</p><p>카카오 장소 검색(경찰서·지구대·파출소)</p>{safetyInfraUnavailable.map(item=><p key={item.id}>{item.text}</p>)}<p>{safetyInfraCaution} 도보 시간은 실제 경로가 확인된 경우에만 표시합니다.</p></details>
  </section>;
}
/** 범죄주의구간: 기본 화면은 핵심 결과·토글·범위·공식 범례만. 출처·WMS·사각 영상 범위·통계 미지원은 하나의 상세 정보에 둔다. 지도·범위·데이터는 그대로. */
export function SafetyPanel(){const {state,visible,setVisible,layerError,raster,retry}=useSafety(),result=state?.result,available=result?.status==='available'&&!layerError;
  // Only states that change how the map should be read get a line; the normal "colors shown" state needs none.
  const rasterNote=!visible||!raster?.status?null:raster.status==='transparent'?'이 범위의 공식 영상에는 표시된 주의구간이 없습니다. 안전하다는 뜻은 아닙니다.':raster.status==='legend_colors'?(raster.visiblePixels<32?'표시가 매우 작아 지도에서 잘 보이지 않을 수 있습니다.':null):'공식 범례 색상을 확인하지 못했습니다. 자료 없음이나 안전으로 단정하지 않습니다.';
  return <section className="safety-panel" aria-label="주변 치안 정보"><SafetyInfraList/><h3>범죄주의구간</h3><p className="safety-zone-meaning">실제 사건 위치나 이 집의 위험 등급이 아닌 공식 참고 지도입니다.</p><p className="safety-zone-range">조회 범위: 주변 1km</p><label className="safety-zone-toggle"><input type="checkbox" aria-label="주의구간 보기" checked={available&&visible} disabled={!available} onChange={e=>setVisible(e.target.checked)}/> 지도 표시 <strong>{available&&visible?'ON':'OFF'}</strong></label>
    {available&&<p className="safety-display-status" role="status" data-raster-status={!visible?'off':raster?.status??'loading'}>{visible&&!raster?'공식 영상을 불러오는 중…':rasterNote}</p>}
    {!state?<p>실제 집 주소를 검색·선택해 주세요.</p>:state.status==='loading'?<p role="status">공식 치안 자료 확인 중…</p>:!available&&<><p>{safetyNoData}</p><p role={result?.status==='empty'?'status':'alert'} data-safety-status={layerError?'layer_error':result?.status??'unavailable'}>{layerError?'지도 이미지 표시 실패 · 안전 여부로 해석하지 않습니다.':result?.message??'서비스 연결 오류 · 자료가 없다고 확정하지 않습니다.'}{result?.code&&` (코드 ${result.code})`}</p>{['auth_error','permission_error','config_error'].includes(result?.status??'')?<p className="field-help">운영자: 해당 WMS 데이터의 사용신청·승인·키 등록 상태를 확인해 주세요.</p>:<button type="button" className="ui-button" onClick={retry}>치안 자료 다시 확인</button>}</>}
    {available&&result?.legend?.length&&<div className="safety-legend"><small>공식 밀도분석 범례</small><div>{result.legend.map(item=><span key={item.label}><i style={{background:item.color}}/>{item.label}</span>)}</div></div>}
    <details className="ui-details safety-zone-details"><summary>ⓘ 상세 정보</summary>
      <p>출처: <a href={safetySourceUrl} target="_blank" rel="noreferrer">행정안전부 생활안전지도 · 경찰청</a> · 공공누리 4유형(출처표시·상업적 이용금지·변경금지)</p>
      <p>{safetyCatalog.period} · 자료 안내 수정일 {safetyCatalog.updated} · 갱신주기 {safetyCatalog.cycle}</p>
      <p>최근 1년 범죄 밀도분석을 도로상에 가공한 WMS 영상입니다. 개별 사건 좌표·건수는 제공되지 않으며 범죄 유형별 원자료를 추정하지 않습니다.</p>
      <p>반경 1km 원을 둘러싼 사각 영상을 그대로 겹치므로 모서리에는 집에서 약 1.42km까지의 자료가 포함될 수 있습니다. 픽셀 해상도는 사건 위치의 정밀도가 아닙니다.</p>
      <p>범례의 색상·등급은 공식 분류이며 안전 점수가 아닙니다. 지도에 표시가 없어도 안전한 지역이라는 뜻은 아닙니다.</p>
      <p className="safety-stats-status">공식 범죄 통계는 집 주변 1km와 단위가 맞지 않아 연동하지 않았습니다: 경찰청 범죄 통계(시·도·경찰관서, 연 단위), 서울시 5대 범죄 통계(자치구, 연 단위), 행정안전부 지역안전지수(시·군·구, 연 1회 1~5등급). 근거 있는 산식이 없어 자체 위험 점수는 만들지 않습니다.</p>
    </details></section>;
}
