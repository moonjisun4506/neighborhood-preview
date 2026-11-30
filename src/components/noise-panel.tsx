'use client';
import {useNoise} from './noise-provider';
import {useApp} from './app-provider';
import {noiseComparisonBasis,noiseMetricComparison,noiseNoComparison,noiseDisclaimer,noiseSourceUrl,noiseEmptyMessage,noiseStandardText,noiseVisitChecks,noiseReferenceText,type NoisePoint,type NoiseSourceStatus} from '@/lib/noise';
const sourceLabels:Record<NoiseSourceStatus['status'],string>={ok:'조회 성공',empty:'반경 내 자료 없음',auth_error:'인증·이용 권한 확인 필요',config:'서버 설정 확인 필요',rate_limited:'호출 제한',unavailable:'위치·수치 구분 자료 미제공',error:'조회 오류',partial:'일부 자료만 확인'};
const kindLabel=(point:NoisePoint)=>point.kind==='rail'?'철도소음':point.network==='manual'?'환경소음 수동측정':'환경소음 자동측정';
/** 주간·야간 값 옆의 비교 배지: 기존 비교 결과(point.comparison)만 쓴다. 없으면 표시하지 않는다. */
function LevelBadge({point,label}:{point:NoisePoint;label:string}){const c=noiseMetricComparison(point,label);return c?<em className="noise-level" data-level={c.level}>{c.label}</em>:null;}
/** 비교 설명·기준과 측정 위치·시점·출처. 집의 실제 소음이나 법적 기준 초과 여부는 말하지 않는다. */
function NoiseComparisonNotes({point}:{point:NoisePoint}){
  const notes=point.metrics.map(m=>({m,c:noiseMetricComparison(point,m.label)})).filter(x=>x.c);
  return <div className="noise-explain">
    {notes.length?notes.map(({m,c})=><p key={m.label} className="noise-level-note" data-level={c!.level}><b>{m.label} · {c!.label}</b> {c!.text}</p>):<p className="noise-level-note" data-level="none"><b>{noiseNoComparison}</b> {kindLabel(point)} 자료는 같은 기준으로 비교할 공식 측정지점이 충분하지 않아 높고 낮음을 판단하지 않습니다.</p>}
    {point.comparison&&<small className="noise-basis">{noiseComparisonBasis(point.comparison)}</small>}
    <dl className="noise-facts"><dt>측정 위치</dt><dd>{point.name} · {point.address} (집에서 직선 약 {Math.round(point.distanceMeters)}m)</dd><dt>측정 시점</dt><dd>{point.measuredPeriod}</dd><dt>출처</dt><dd><a href={point.sourceUrl} target="_blank" rel="noreferrer">{point.source}</a></dd></dl>
    <small>측정지점끼리의 상대 비교이며, 이 집의 실제 소음 수준이나 법적 기준 초과 여부가 아닙니다.</small>
  </div>;
}
export function NoisePointDetails({point}:{point:NoisePoint}){return <><strong>{kindLabel(point)} · {point.name}</strong><ul>{point.metrics.map(m=><li key={m.label}>{m.label}: <b>{m.db} dB(A)</b> <LevelBadge point={point} label={m.label}/></li>)}</ul><NoiseComparisonNotes point={point}/></>;}
function MeasurementCard({point,open=false,onFocus}:{point:NoisePoint;open?:boolean;onFocus?:()=>void}){return <details className="noise-measurement" open={open} data-noise-id={point.id}><summary><span>{point.name} · 직선 {Math.round(point.distanceMeters)}m</span><span className="noise-metric-grid">{point.metrics.map(metric=><span key={metric.label} data-metric={metric.label}><small>{metric.label}</small><b>{metric.db}</b> <small>dB(A)</small><LevelBadge point={point} label={metric.label}/></span>)}</span><small>{point.measuredPeriod}</small></summary><NoiseComparisonNotes point={point}/>{onFocus&&<button type="button" className="ui-button" onClick={onFocus}>측정 지점 지도에서 보기</button>}</details>;}
export function NoisePanel(){
 const {selected}=useApp(),{state,visible,setVisible,focus,retry}=useNoise(),result=state?.status==='success'?state.result:null,hasPoints=Boolean(result?.points.length),origin=selected?.source==='kakao'?selected.coordinates:null;
 const failures=result?.sources?.filter(source=>!['ok','empty'].includes(source.status))??[];
 return <section className="noise-panel" aria-label="공식 소음 측정자료"><h3 className="sr-only">주변 소음 정보</h3><p className="field-help">선택한 집 주소 기준 반경 1km · 고정 범위</p>
 {!state?<p>실제 주소를 검색·선택해 주세요.</p>:state.status==='loading'?<p role="status">공식 소음 자료 조회 중…</p>:state.status==='error'?<div role="alert"><p>{state.error}</p><button type="button" className="ui-button" onClick={retry}>소음 자료 다시 조회</button></div>:<>
 {hasPoints?<>{[...new Set(result!.points.map(point=>point.kind))].map(kind=>{const points=result!.points.filter(point=>point.kind===kind);return points.length?<div key={kind}><h4>{kind==='rail'?'철도소음 측정값':'환경소음 측정값'}</h4>{points.map(point=><MeasurementCard key={point.id} point={point} open={point.id===result!.points[0]?.id} onFocus={()=>{setVisible(true);focus(point.id);}}/>)}</div>:null;})}<p>{noiseDisclaimer}</p><p className="field-help noise-standard">{noiseStandardText}</p><label><input type="checkbox" checked={visible} onChange={e=>setVisible(e.target.checked)}/> 소음 측정 지점 지도 표시</label></>:<p>{noiseEmptyMessage}</p>}
 {!!failures.length&&<p role="status" className="field-help">일부 출처는 {failures.map(source=>source.name+': '+sourceLabels[source.status]).join(' · ')} 상태입니다. 자료 없음과 구분해 출처별 상태를 확인해 주세요.</p>}
 {!!result?.historicalPoints?.length&&<details className="noise-historical"><summary>같은 지점의 다른 출처·과거 자료 {result.historicalPoints.length}건</summary><p>최신 자료와 별도로 표시하며 서로 평균을 합치지 않습니다. 이 자료는 지도·AI 요약의 최신값을 대체하지 않습니다.</p>{result.historicalPoints.map(point=><MeasurementCard key={point.id} point={point}/>)}</details>}
 {!!result?.references?.length&&<details className="noise-reference-details"><summary>주변 소음원 참고 · 공식 관측 위치</summary>{result.references.map(reference=><p key={reference.id}>{noiseReferenceText(reference)}</p>)}</details>}
 <details className="noise-visit-checks"><summary>계약 전 직접 확인</summary><ul>{noiseVisitChecks.map(text=><li key={text}>{text}</li>)}</ul>{origin&&<a href={`https://map.kakao.com/link/roadview/${origin.lat},${origin.lng}`} target="_blank" rel="noreferrer">선택 주소 주변 로드뷰 보기 ↗</a>}<small>로드뷰는 촬영 시점이 다를 수 있으며 소리는 확인할 수 없습니다.</small></details>
 <details className="noise-source-details"><summary>출처·이용 상태·측정 기준</summary>{result?.sources?.map(source=><div key={source.id} data-source-id={source.id} data-source-status={source.status}><strong>{source.name}: {sourceLabels[source.status]}</strong><p>{source.message}</p><a href={source.sourceUrl} target="_blank" rel="noreferrer">공식 출처 ↗</a></div>)}<p>선택 주소 반경 1km 안에서 공식 좌표가 확인되는 지점만 표시합니다. 범위를 자동 확대하지 않습니다.</p><p>{result?.period}</p>{result?.warnings.map(warning=><p key={warning}>{warning}</p>)}<p>환경 자동값은 일평균으로 주간 평균이 아닙니다. 수동 주·야간 평균은 분기별 조사 자료입니다. 철도 야간 22시 값은 야간 전체 평균이 아니며 ‘최고소음도 예상층’은 측정 위치 명칭입니다.</p><p>환경영향평가는 사업 조사 자료로 상시 측정망과 다릅니다. API에서 실측·예측 구분이 확인되지 않는 수치는 제외합니다. 예측 소음지도·임의 등급은 제공하지 않습니다.</p><a href={noiseSourceUrl} target="_blank" rel="noreferrer">국가소음정보시스템 공개 측정자료 ↗</a></details>
 </>}
 </section>;
}
