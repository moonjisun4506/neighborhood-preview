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
export type NoiseSourceStatus={id:'rail_api'|'assessment_api'|'environment_csv';name:string;status:'ok'|'empty'|'auth_error'|'config'|'rate_limited'|'unavailable'|'error'|'partial';message:string;sourceUrl:string;checkedAt:string};
export type NoiseReference={id:string;kind:'roadside'|'rail';name:string;coordinates:Coordinates;distanceMeters:number;lineName?:string;sourceUrl:string};
export type NoiseResult={origin:Coordinates;radius:number;points:NoisePoint[];historicalPoints?:NoisePoint[];sources?:NoiseSourceStatus[];references?:NoiseReference[];warnings:string[];fetchedAt:string;period:string;limited:boolean};
export function fixedNoiseResult(origin:Coordinates,result:NoiseResult):NoiseResult{return {...result,origin,radius:noiseRadiusMeters,points:noisePointsWithinRadius(origin,result.points),historicalPoints:noisePointsWithinRadius(origin,result.historicalPoints??[]),references:noisePointsWithinRadius(origin,result.references??[])};}
export const noiseVisitChecks=['평일 출퇴근·야간에 방문해 창문을 열고 닫았을 때의 차이를 확인하세요.','큰 도로·지상 철도와 창문 방향, 방음 상태를 현장에서 확인하세요.'];
export function noiseReferenceText(reference:NoiseReference){return `${reference.kind==='rail'?'철도':'도로변'} 공식 측정지점 ${reference.name}${reference.lineName?' ('+reference.lineName+')':''}, 선택 주소에서 직선 약 ${Math.round(reference.distanceMeters)}m. 측정지점까지의 거리이며 도로·선로까지의 거리가 아닙니다. 소음 크기나 지상·지하 여부는 판단하지 않습니다. 출처: ${reference.sourceUrl}`;}
export const noiseDisclaimer='측정 지점의 참고값이며 선택한 집의 실제 소음이 아닙니다. 실시간 자료가 아니며 소음·위험 등급을 추정하지 않습니다.';
export const levelText={low:'낮은 편',mid:'중간 수준',high:'높은 편'} as const;
export const noiseNoComparison='비교할 수 있는 자료가 부족합니다';
/** Reuses point.comparison (same quarter · same 지역 type · city if 10+ points, else 전국) for one metric; null when the metric has no comparable data. */
export function noiseMetricComparison(point:NoisePoint,metricLabel:string){
  const c=point.comparison,period=/주간/.test(metricLabel)?'day':/야간/.test(metricLabel)?'night':null,v=c&&period?c[period]:undefined;
  if(!c||!period||!v)return null;
  const where=c.scope==='전국'?'같은 분기 전국':`같은 지역(${c.scope})`,type=c.area==='도로'?'도로변지역':'일반지역';
  return {level:v.level,percent:v.percent,label:levelText[v.level],text:`${where}의 동일 유형(${type}) 측정 지점과 비교했을 때 ${period==='day'?'주간':'야간'} 값이 상대적으로 ${v.level==='mid'?'중간 수준입니다':levelText[v.level]+'입니다'}.`};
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
