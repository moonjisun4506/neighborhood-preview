import type {Coordinates} from './demo-data';
// 서울시 안심귀갓길 경로(서울 열린데이터광장 OA-21695, WGS84 선형). 파일에 있는 경로·좌표만 쓴다.
// 2022년 현장조사 기준 과거 자료이므로 현재 운영 여부를 확인한 정보처럼 말하지 않는다. 도보 시간은 만들지 않는다.
export type SafeRoute={id:string;name:string;district:string;dong:string;detail:string|null;builtYear:string|null;surveyDate:string|null;lengthMeters:number|null;distanceMeters:number;lines:[number,number][][]};
export type SafeRouteSource={datasetId:string;title:string;provider:string;pageUrl:string;portalDataUpdated:string;surveyRange:[string,string];license:string};
export type SafeRouteResult={status:'ok';origin:Coordinates;radius:number;routes:SafeRoute[];source:SafeRouteSource};
export const safeRouteRadii=[300,500,1000,2000] as const;
/** 안심귀갓길은 생활시설·정류장·경찰시설과 같이 집에서 2km 안을 본다(예전 숨은 반경 설정을 쓰지 않는다). */
export const safeRouteRadius=2000 as const;
/** 안심귀갓길 자료는 서울만 지원한다(주소 문자열 기준). */
export const isSeoulAddress=(address:string|undefined|null)=>/^\s*서울/.test(address??'');
export const safeRouteColor='#1f9d55',safeRouteFocusColor='#0b6b35';
/** 지도 선 모양: 기본은 연한 초록의 얇은 선, 선택한 경로만 진한 초록의 굵은 선. 다른 경로를 고르면 나머지는 더 옅게 둔다. */
export function safeRouteStyle(selected:boolean,anySelected:boolean){
  return selected?{strokeColor:safeRouteFocusColor,strokeWeight:7,strokeOpacity:1,zIndex:6}:{strokeColor:'#5fbf85',strokeWeight:3,strokeOpacity:anySelected?.35:.55,zIndex:3};
}
export const safeRouteSourceText=(s:SafeRouteSource)=>`${s.provider.split(' ')[0]} ${s.title}(${s.datasetId}) · 현장조사 ${s.surveyRange[0]}~${s.surveyRange[1]} · 포털 갱신 ${s.portalDataUpdated}`;
export const safeRouteCaution='과거 현장조사 자료로, 현재 운영·관리 여부를 확인한 정보가 아닙니다. 안심귀갓길이 있다는 것만으로 안전한 동네라고 판단할 수 없습니다.';
export const safeRouteUnsupported='서울 외 지역은 안심귀갓길 공식 데이터를 연동하지 않아 확인하지 않았습니다(데이터 미지원).';
const m=(v:number)=>v>=1000?`${(v/1000).toFixed(1)}km`:`${Math.round(v)}m`;
/** Confirmed-only sentence: straight-line distance to the nearest official route, never a walking time. */
export function safeRouteSummary(input:{supported:boolean;result?:SafeRouteResult|null;radius:number}):string{
  if(!input.supported)return safeRouteUnsupported;
  if(!input.result)return '안심귀갓길 정보를 지금 확인하지 못했습니다. 경로가 없다는 뜻은 아닙니다.';
  const routes=input.result.routes;if(!routes.length)return `집에서 반경 ${m(input.radius)} 안의 서울시 안심귀갓길은 공식 데이터에서 확인되지 않았습니다.`;
  return `집에서 직선거리 약 ${m(routes[0].distanceMeters)} 지점에 서울시 안심귀갓길 경로가 확인됩니다${routes.length>1?`(반경 ${m(input.radius)} 안 ${routes.length}곳)`:''}.`;
}
