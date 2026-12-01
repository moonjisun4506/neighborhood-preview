import type {Coordinates} from './demo-data';
import {straightLineDistance} from './facilities';
export const noiseRadiusMeters=1000;
export const noiseEmptyMessage='선택한 주소 반경 1km 이내에 확인 가능한 공식 소음 측정자료가 없습니다.';
export function noisePointsWithinRadius<T extends {coordinates:Coordinates;distanceMeters:number}>(origin:Coordinates,points:T[]):T[]{
 return points.filter(point=>point.coordinates&&Number.isFinite(point.coordinates.lat)&&Number.isFinite(point.coordinates.lng)&&Math.abs(point.coordinates.lat)<=90&&Math.abs(point.coordinates.lng)<=180).map(point=>({...point,distanceMeters:straightLineDistance(origin,point.coordinates)})).filter(point=>point.distanceMeters<=noiseRadiusMeters).sort((a,b)=>a.distanceMeters-b.distanceMeters);
}
export const noiseSourceUrl='https://www.noiseinfo.or.kr/noise/data.do';
export type NoiseMetric={label:string;db:number};
/** Same-quarter comparison against official CSV points of the same 지역 type ('일반'/'도로'). level: lower/upper quarter or middle. */
export type NoiseComparison={area:'일반'|'도로';scope:string;peers:number;period:string;day?:{level:'low'|'mid'|'high';percent:number};night?:{level:'low'|'mid'|'high';percent:number}};
export type NoisePoint={id:string;kind:'environment'|'rail';network?:'automatic'|'manual';canonicalId?:string;periodSort?:number;comparison?:NoiseComparison;name:string;address:string;coordinates:Coordinates;distanceMeters:number;measuredPeriod:string;metrics:NoiseMetric[];source:string;sourceUrl:string};
export type NoiseSourceStatus={id:'noise_network'|'rail_api'|'assessment_api'|'environment_csv';name:string;status:'ok'|'empty'|'auth_error'|'config'|'rate_limited'|'unavailable'|'error'|'partial';message:string;sourceUrl:string;checkedAt:string};
export type NoiseReference={id:string;kind:'roadside'|'rail';name:string;coordinates:Coordinates;distanceMeters:number;lineName?:string;sourceUrl:string};
/** measured: official values within 1km · none: every measurement source answered and none is within 1km · error: a measurement source failed, so absence is unknown · unsupported: outside the area the official networks cover. */
export type NoiseAvailability='measured'|'none'|'error'|'unsupported';
export type NoiseResult={origin:Coordinates;radius:number;points:NoisePoint[];historicalPoints?:NoisePoint[];sources?:NoiseSourceStatus[];references?:NoiseReference[];warnings:string[];fetchedAt:string;period:string;limited:boolean;availability?:NoiseAvailability};
/** 국가소음정보시스템·환경소음 측정망은 국내 지점만 제공한다. 이 범위 밖은 조회하지 않고 '해당 지역 미지원'으로 표시한다. */
export const noiseSupported=(c:Coordinates)=>Number.isFinite(c.lat)&&Number.isFinite(c.lng)&&c.lat>=33&&c.lat<=39&&c.lng>=124&&c.lng<=132;
export const noiseAvailabilityLabel:Record<NoiseAvailability,string>={measured:'공식 측정값 있음',none:'실제 측정자료 없음',error:'데이터 조회 오류',unsupported:'해당 지역 미지원'};
export const noiseErrorMessage='일부 공식 소음 측정망 조회에 실패해 반경 1km 측정값 유무를 확인하지 못했습니다. 자료 없음으로 판단하지 않았습니다.';
export const noiseUnsupportedMessage='공식 소음 측정자료는 국내 주소만 조회할 수 있어 이 위치는 지원하지 않습니다.';
/** Status shown to the user. Values within 1km always win; otherwise a failed measurement network means "unknown", never "none". */
export function noiseAvailability(result:NoiseResult):NoiseAvailability{
  if(result.points.length)return 'measured';
  if(result.availability&&result.availability!=='measured')return result.availability;
  if(!noiseSupported(result.origin))return 'unsupported';
  return result.sources?.some(s=>s.id==='noise_network'&&!['ok','empty'].includes(s.status))?'error':'none';
}
export const noiseUnsupportedResult=(origin:Coordinates):NoiseResult=>({origin,radius:noiseRadiusMeters,points:[],warnings:[],fetchedAt:new Date().toISOString(),period:'',limited:false,availability:'unsupported'});
export function fixedNoiseResult(origin:Coordinates,result:NoiseResult):NoiseResult{return {...result,origin,radius:noiseRadiusMeters,points:noisePointsWithinRadius(origin,result.points),historicalPoints:noisePointsWithinRadius(origin,result.historicalPoints??[]),references:noisePointsWithinRadius(origin,result.references??[])};}
export const noiseVisitChecks=['평일 출퇴근·야간에 방문해 창문을 열고 닫았을 때의 차이를 확인하세요.','큰 도로·지상 철도와 창문 방향, 방음 상태를 현장에서 확인하세요.'];
export function noiseReferenceText(reference:NoiseReference){return `${reference.kind==='rail'?'철도':'도로변'} 공식 측정지점 ${reference.name}${reference.lineName?' ('+reference.lineName+')':''}, 선택 주소에서 직선 약 ${Math.round(reference.distanceMeters)}m. 측정지점까지의 거리이며 도로·선로까지의 거리가 아닙니다. 소음 크기나 지상·지하 여부는 판단하지 않습니다. 출처: ${reference.sourceUrl}`;}
export const noiseDisclaimer='측정 지점의 참고값이며 선택한 집의 실제 소음이 아닙니다. 실시간 자료가 아니며 소음·위험 등급을 추정하지 않습니다.';
export const levelText={low:'비교적 낮은 편',mid:'중간 수준',high:'비교적 높은 편'} as const;
export const noiseNoComparison='비교할 수 있는 자료가 부족합니다';
/** Same-condition comparison for the displayed point: its own, or the official CSV value of the same spot (same quarter peers) labelled with that CSV period. Never re-ranks a value against another period. */
export function noiseComparisonFor(result:NoiseResult|null|undefined,point:NoisePoint):{comparison:NoiseComparison;source:NoisePoint}|null{
  if(point.comparison)return {comparison:point.comparison,source:point};
  const id=point.canonicalId??point.id,same=result?.historicalPoints?.filter(p=>(p.canonicalId??p.id)===id&&p.comparison).sort((a,b)=>(b.periodSort??0)-(a.periodSort??0))[0];
  return same?.comparison?{comparison:same.comparison,source:same}:null;
}
export function noiseComparisonSummary(c:NoiseComparison){return [c.day&&`주간 ${levelText[c.day.level]}`,c.night&&`야간 ${levelText[c.night.level]}`].filter(Boolean).join(' · ');}
/** Reuses point.comparison (same quarter · same 지역 type · city if 10+ points, else 전국) for one metric; null when the metric has no comparable data. */
export function noiseMetricComparison(point:NoisePoint,metricLabel:string){
  const c=point.comparison,period=/주간/.test(metricLabel)?'day':/야간/.test(metricLabel)?'night':null,v=c&&period?c[period]:undefined;
  if(!c||!period||!v)return null;
  const where=c.scope==='전국'?'전국':`같은 지역(${c.scope})`,type=c.area==='도로'?'도로변지역':'일반지역';
  return {level:v.level,percent:v.percent,label:levelText[v.level],text:`같은 분기 ${where}의 비슷한 환경(${type})에 있는 측정 지점과 비교하면 ${period==='day'?'주간':'야간'} 소음이 ${levelText[v.level]}이에요.`};
}
/** Comparison basis line: period, region, 지역 type and sample size. */
export const noiseComparisonBasis=(c:NoiseComparison)=>`비교 기준: ${c.period} · ${c.scope==='전국'?'전국(같은 도시 표본이 10곳 미만)':c.scope} · ${c.area==='도로'?'도로변':'일반'}지역 공식 측정지점 ${c.peers}곳 · 낮은 쪽부터 순위`;
/** Plain explanation of one point's values. Relative level only when comparable official data exists; never the house's own noise. */
export function noiseComparisonText(point:NoisePoint):string{
  const c=point.comparison;
  if(!c)return `${point.kind==='rail'?'철도소음':point.network==='automatic'?'환경소음 자동측정':'이 측정'} 자료는 ${noiseNoComparison}. 같은 기준의 공식 비교 자료가 없어 높고 낮음을 판단하지 않습니다.`;
  const part=(label:string,v?:{level:'low'|'mid'|'high';percent:number})=>v?`${label}은 ${levelText[v.level]}(낮은 쪽부터 ${v.percent}% 위치)`:null;
  const parts=[part('주간',c.day),part('야간',c.night)].filter(Boolean).join(', ');
  return `${c.period} ${c.scope}의 ${c.area==='도로'?'도로변':'일반'}지역 공식 측정지점 ${c.peers}곳과 비교하면 ${parts}입니다. 측정지점끼리의 상대 비교이며 이 집의 실제 소음 수준이 아닙니다.`;
}
/** 환경정책기본법 시행령 별표 1 소음 환경기준(Leq dB(A)). 측정지점의 용도지역(가~라)이 자료에 없어 기준 초과 여부는 판단하지 않는다. */
export const noiseStandardText='참고 기준(환경정책기본법 시행령 별표 1, Leq dB(A)): 낮 06~22시·밤 22~06시로 나누며, 일반지역은 용도지역에 따라 낮 50~70·밤 40~65, 도로변지역은 낮 65~75·밤 55~70입니다. 측정지점의 용도지역 구분이 자료에 없어 기준 초과 여부는 판단하지 않습니다.';
export function noiseDb(value:unknown):number|null{if(typeof value!=='number'&&(typeof value!=='string'||!/^\d+(\.\d+)?$/.test(value.trim())))return null;const n=Number(value);return Number.isFinite(n)&&n>=0&&n<=200?n:null;}
