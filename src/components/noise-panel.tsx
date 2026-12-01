'use client';
import {useNoise} from './noise-provider';
import {useApp} from './app-provider';
import {useFacilities} from './facilities-provider';
import {noiseFactors} from '@/lib/noise-factors';
import {noiseComparisonBasis,noiseMetricComparison,noiseNoComparison,noiseDisclaimer,noiseSourceUrl,noiseEmptyMessage,noiseStandardText,noiseVisitChecks,noiseReferenceText,noiseAvailability,noiseAvailabilityLabel,noiseErrorMessage,noiseUnsupportedMessage,noiseComparisonFor,noiseComparisonSummary,type NoisePoint,type NoiseSourceStatus} from '@/lib/noise';
const sourceLabels:Record<NoiseSourceStatus['status'],string>={ok:'조회 성공',empty:'반경 내 자료 없음',auth_error:'인증·이용 권한 확인 필요',config:'서버 설정 확인 필요',rate_limited:'호출 제한',unavailable:'위치·수치 구분 자료 미제공',error:'조회 오류',partial:'일부 자료만 확인'};
const kindLabel=(point:NoisePoint)=>point.kind==='rail'?'철도소음':point.network==='manual'?'환경소음 수동측정':'환경소음 자동측정';
export function NoisePanel(){
  const {selected,data}=useApp(),{places}=useFacilities(),{state,visible,setVisible,focus,retry}=useNoise();
  const result=state?.status==='success'?state.result:null,origin=selected?.source==='kakao'?selected.coordinates:null;
  const point=result?.points[0],availability=result?noiseAvailability(result):null;
  const day=point?.metrics.find(m=>/주간/.test(m.label)),night=point?.metrics.find(m=>/야간/.test(m.label));
  const same=point?noiseComparisonFor(result,point):null;
  const factors=origin?noiseFactors(origin,result,places,data.radius):[];
  const foundFactors=factors.filter(f=>f.evidence.length),missingFactors=factors.filter(f=>!f.evidence.length);
  const failures=result?.sources?.filter(source=>!['ok','empty'].includes(source.status)&&!(availability==='error'&&source.id==='noise_network'))??[];
  return <section className="noise-panel" aria-label="공식 소음 측정자료">
    <h3 className="sr-only">주변 소음 정보</h3>
    {!state?<p>실제 주소를 검색·선택해 주세요.</p>:state.status==='loading'?<p role="status">공식 소음 자료 조회 중…</p>:state.status==='error'?<div role="alert" className="noise-overview" data-noise-availability="error"><h4>공식 측정값 · {noiseAvailabilityLabel.error}</h4><p>{state.error}</p><button type="button" className="ui-button" onClick={retry}>소음 자료 다시 조회</button></div>:
      point?<div className="noise-overview" data-noise-availability="measured"><h4>공식 측정값</h4><div className="noise-metric-grid">{[['주간',day],['야간',night]].map(([label,metric])=>{const m=typeof metric==='object'?metric:undefined;return <span key={String(label)} data-metric={m?.label??String(label)}><small>{m?.label??String(label)}</small> {m?<><b>{m.db}</b> <small>dB(A)</small><LevelBadge point={point} label={m.label}/></>:<span>측정값 미제공</span>}</span>;})}</div>{!day&&!night&&point.metrics[0]&&<p>{point.metrics[0].label}: <b>{point.metrics[0].db} dB(A)</b> · 주·야간 평균과 달라요.</p>}
        <p className="noise-point-meta">{kindLabel(point)} · {point.name} · 선택 주소에서 직선 약 {Math.round(point.distanceMeters)}m<br/>측정 시기 {point.measuredPeriod}<br/>출처 <a href={point.sourceUrl} target="_blank" rel="noreferrer">{point.source}</a></p>
        <p className="noise-easy-note">{!same?'같은 조건의 비교 자료가 없어 높고 낮음을 판단하지 않습니다.':same.source===point?'같은 분기·지역 유형의 측정지점을 주·야간별로 비교한 값입니다.':`동일 조건 비교(같은 지점 ${same.comparison.period} 환경소음 CSV 값 기준, ${same.comparison.scope} ${same.comparison.area==='도로'?'도로변':'일반'}지역 ${same.comparison.peers}곳): ${noiseComparisonSummary(same.comparison)}. 위 최신 측정값의 순위가 아닙니다.`}</p></div>
      :<div className="noise-overview" data-noise-availability={availability??'none'}><h4>공식 측정값 · {noiseAvailabilityLabel[availability==='measured'||!availability?'none':availability]}</h4>{availability==='error'?<><p>{noiseErrorMessage}</p><button type="button" className="ui-button" onClick={retry}>소음 자료 다시 조회</button></>:availability==='unsupported'?<p>{noiseUnsupportedMessage}</p>:<p>{noiseEmptyMessage}</p>}</div>}
    <section className="noise-factor-summary" aria-label="주변 소음 발생 가능 요인"><h4>주변 소음 가능 요인 <small>(측정값 아님)</small></h4>{factors.length?<>{!!foundFactors.length&&<ul>{foundFactors.map(f=><li key={f.id}><b>{f.icon} {f.title}</b><span>{f.text}</span></li>)}</ul>}{!!missingFactors.length&&<p className="noise-factor-missing">{foundFactors.length?'그 외 ':''}{missingFactors.map(f=>f.title).join(' · ')}: 위치 자료가 없어 인접 여부를 확인할 수 없습니다.</p>}</>:<p>집 주소를 선택하면 주변 환경 정보를 확인할 수 있어요.</p>}</section>
    <p className="field-help">측정지점·시설의 참고 정보이며, 집 내부 소음이나 현재 들리는 소리가 아닙니다.</p>
      {!!failures.length&&<p role="status">일부 출처는 {failures.map(s=>s.name+': '+sourceLabels[s.status]).join(' · ')} 상태입니다. 자료 없음과 다릅니다.</p>}
    <details className="noise-all-details"><summary>ⓘ 상세 정보</summary>
      <p>측정자료: 선택한 집 주소 기준 반경 1km · 고정 범위. 시설 요인은 현재 조회된 생활시설 반경 {data.radius}m 기준입니다.</p>
      {factors.map(f=><section key={f.id} className="noise-factor-evidence"><h4>{f.icon} {f.title}</h4><p>{f.text}</p>{f.evidence.map((e,i)=><p key={i}>{e.text}{e.sourceUrl&&<> · <a href={e.sourceUrl} target="_blank" rel="noreferrer">출처</a></>}</p>)}</section>)}
      {result?.points.map(p=><MeasurementCard key={p.id} point={p} open onFocus={()=>{setVisible(true);focus(p.id);}}/>)}
      <p>{noiseDisclaimer}</p><p className="field-help noise-standard">{noiseStandardText}</p>
      <label><input type="checkbox" checked={visible} onChange={e=>setVisible(e.target.checked)}/> 소음 측정 지점 지도 표시</label>

      {!!result?.historicalPoints?.length&&<details className="noise-historical"><summary>같은 지점의 다른 출처·과거 자료 {result.historicalPoints.length}건</summary><p>과거 자료는 지도·AI 요약의 최신값을 대체하지 않습니다.</p>{result.historicalPoints.map(p=><MeasurementCard key={p.id} point={p}/>)}</details>}
      {!!result?.references?.length&&<details className="noise-reference-details"><summary>주변 소음원 참고 · 공식 관측 위치</summary>{result.references.map(r=><p key={r.id}>{noiseReferenceText(r)}</p>)}</details>}
      <details className="noise-visit-checks"><summary>계약 전 직접 확인</summary><ul>{noiseVisitChecks.map(t=><li key={t}>{t}</li>)}</ul>{origin&&<a href={`https://map.kakao.com/link/roadview/${origin.lat},${origin.lng}`} target="_blank" rel="noreferrer">선택 주소 주변 로드뷰 보기 ↗</a>}<small>로드뷰로 소리는 확인할 수 없습니다.</small></details>
      <details className="noise-source-details"><summary>출처·이용 상태·측정 기준</summary>{result?.sources?.map(s=><div key={s.id} data-source-id={s.id} data-source-status={s.status}><strong>{s.name}: {sourceLabels[s.status]}</strong><p>{s.message}</p><a href={s.sourceUrl} target="_blank" rel="noreferrer">공식 출처 ↗</a></div>)}<p>{result?.period}</p>{result?.warnings.map(w=><p key={w}>{w}</p>)}<p>환경 자동값은 일평균으로 주간 평균이 아닙니다. 철도 야간 22시 값은 야간 전체 평균이 아닙니다. 실측·예측 구분이 확인되지 않는 수치는 제외합니다.</p><a href={noiseSourceUrl} target="_blank" rel="noreferrer">국가소음정보시스템 공개 측정자료 ↗</a></details>
    </details>
  </section>;
}
/** 주간·야간 값 옆의 비교 배지: 기존 비교 결과(point.comparison)만 쓴다. 없으면 표시하지 않는다. */
function LevelBadge({point,label}:{point:NoisePoint;label:string}){const c=noiseMetricComparison(point,label);return c?<em className="noise-level" data-level={c.level}>{c.label}</em>:null;}
/** 시간대별 설명을 수치 아래에 두고, 비교 자료가 없는 시간대도 명시한다. */
function MetricNote({point,label}:{point:NoisePoint;label:string}){const c=noiseMetricComparison(point,label);return <span className="noise-level-note" data-level={c?.level??'none'}>{c?c.text:`${label}은 ${noiseNoComparison}. 높고 낮음을 판단하지 않아요.`}</span>;}
/** 비교 설명·기준과 측정 위치·시점·출처. 집의 실제 소음이나 법적 기준 초과 여부는 말하지 않는다. */
function NoiseComparisonNotes({point}:{point:NoisePoint}){
  return <div className="noise-explain">
    {point.comparison&&<small className="noise-basis">{noiseComparisonBasis(point.comparison)}</small>}
    <dl className="noise-facts"><dt>측정 위치</dt><dd>{point.name} · {point.address} (집에서 직선 약 {Math.round(point.distanceMeters)}m)</dd><dt>측정 시점</dt><dd>{point.measuredPeriod}</dd><dt>출처</dt><dd><a href={point.sourceUrl} target="_blank" rel="noreferrer">{point.source}</a></dd></dl>
    <small>측정지점끼리의 상대 비교이며, 이 집의 실제 소음 수준이나 법적 기준 초과 여부가 아닙니다.</small>
  </div>;
}
export function NoisePointDetails({point}:{point:NoisePoint}){return <><strong>{kindLabel(point)} · {point.name}</strong><ul>{point.metrics.map(m=><li key={m.label}>{m.label}: <b>{m.db} dB(A)</b> <LevelBadge point={point} label={m.label}/><MetricNote point={point} label={m.label}/></li>)}</ul><NoiseComparisonNotes point={point}/></>;}
function MeasurementCard({point,open=false,onFocus}:{point:NoisePoint;open?:boolean;onFocus?:()=>void}){return <details className="noise-measurement" open={open} data-noise-id={point.id}><summary><span>{point.name} · 직선 {Math.round(point.distanceMeters)}m</span><span className="noise-metric-grid">{point.metrics.map(metric=><span key={metric.label} data-metric={metric.label}><small>{metric.label}</small><b>{metric.db}</b> <small>dB(A)</small><LevelBadge point={point} label={metric.label}/><MetricNote point={point} label={metric.label}/></span>)}</span><small>{point.measuredPeriod}</small></summary><NoiseComparisonNotes point={point}/>{onFocus&&<button type="button" className="ui-button" onClick={onFocus}>측정 지점 지도에서 보기</button>}</details>;}
