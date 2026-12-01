'use client';
import {useRent} from './rent-provider';
import {housingTypes,rentMonths,rentPeriodLabel,type HousingType} from '@/lib/rent';
const money=(value:number|null|undefined)=>value===null||value===undefined?'정보 없음':`${value.toLocaleString('ko-KR',{maximumFractionDigits:1})}만원`;
/** 월세 상세: 조건 고르기(주택 유형·계약월·보증금) + 결과. 조건은 rent-provider가 들고 있어 동네정보 칸과 같은 값을 본다. */
export function RentPanel(){
  const {conditions,setConditions,state,available,query}=useRent();const result=state?.status==='done'?state.result:undefined;
  const set=(patch:Partial<typeof conditions>)=>setConditions({...conditions,...patch});
  return <section className="rent-panel zip-rent" aria-label="지역 월세 실거래 참고 통계">

    {!available&&<p className="hint">집 주소 선택 필요</p>}
    <div aria-live="polite">
      {!state&&available&&<p className="hint">현재 조건 미조회</p>}
      {state?.status==='error'&&<p role="alert" className="stat-warn">{state.error} 조건을 확인한 후 다시 조회해 주세요.</p>}
      {result&&<div className="rent-detail">
        <p className="rent-basis">{result.region.name} · 조회 기간 {rentPeriodLabel(result.month)} · {housingTypes[result.type]}</p>
        <p className="rent-say">{result.statistics.count===0?'이 조건의 월세 거래가 없어요.':`월세 중앙값 ${money(result.statistics.medianRent)} · 거래 ${result.statistics.count}건`}</p>

        {result.statistics.count>0&&<dl className="rent-grid rent-metrics"><div className="rent-cell"><dt className="kpi-label">월세 중앙값</dt><dd className="kpi-value">{money(result.statistics.medianRent)}</dd></div><div className="rent-cell"><dt className="kpi-label">평균 월세</dt><dd className="kpi-value">{money(result.statistics.meanRent)}</dd></div><div className="rent-cell"><dt className="kpi-label">보증금 중앙값</dt><dd className="kpi-value">{money(result.statistics.medianDeposit)}</dd></div><div className="rent-cell"><dt className="kpi-label">평균 보증금</dt><dd className="kpi-value">{money(result.statistics.meanDeposit)}</dd></div><div className="rent-cell"><dt className="kpi-label">조건에 맞는 거래</dt><dd className="kpi-value">{result.statistics.count}건</dd></div></dl>}
        {result.statistics.smallSample&&<p className="stat-warn rent-warning">표본 부족: 5건 미만입니다. 소수 거래의 참고값이며 지역을 대표하지 않습니다.</p>}

      </div>}
    </div>
    <form className="rent-filter" onSubmit={e=>{e.preventDefault();query();}}>
      <div className="rent-type-seg" role="group" aria-label="주택 유형">{(Object.entries(housingTypes) as [HousingType,string][]).map(([id,label])=><button key={id} type="button" className="mode-btn" aria-pressed={conditions.type===id} onClick={()=>set({type:id})}>{label}</button>)}</div>
      <div className="rent-fields">
        <label>계약월<select aria-label="월세 기준 계약월" value={conditions.month} onChange={e=>set({month:e.target.value})}>{rentMonths().map(m=><option key={m} value={m}>{m.slice(0,4)}년 {m.slice(4)}월</option>)}</select></label>
        <label>최소 보증금 (만원)<input type="number" min="0" step="1" required value={conditions.min} onChange={e=>set({min:e.target.value})}/></label>
        <label>최대 보증금 (만원)<input type="number" min={conditions.min||0} step="1" placeholder="상한 없음" value={conditions.max} onChange={e=>set({max:e.target.value})}/></label>
      </div>
      <button className="btn btn-primary btn-small" type="submit" disabled={!available||state?.status==='loading'}>{state?.status==='loading'?'실거래 조회 중…':'이 조건으로 월세 통계 조회'}</button>
    </form>
    <p className="hint">시·군·구 참고 통계 · 개별 주택 가격 아님</p><details className="ui-details"><summary>ⓘ 상세 정보</summary>{result&&<>        <p className="rent-meta">보증금 {money(result.minDeposit)} 이상{result.maxDeposit===null?' · 상한 없음':` ~ ${money(result.maxDeposit)} 이하`} · 지역코드 {result.region.code}</p>        <p className="hint">전체 전월세 응답 {result.fetchedCount.toLocaleString()}건 중 월세가 0인 전세와 조건 밖 거래를 제외합니다.{result.excludedCount>0&&` 필수 금액·지역·계약일 확인 불가 ${result.excludedCount}건도 제외했습니다.`} 조회 시각: {new Date(result.retrievedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} (한국 시간)</p></>}<p className="hint">출처: 국토교통부 전월세 실거래 자료. 선택 주소가 속한 시·군·구 전체 통계이며 개별 집의 실제 월세나 지도 반경 내 시세가 아닙니다. 금액 단위는 만원이며 보증금을 월세로 환산하지 않습니다. 최근 완료 월 24개월 중 한 달을 조회합니다.</p></details>
  </section>;
}
