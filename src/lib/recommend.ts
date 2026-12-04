import type {Coordinates} from './demo-data';
import {facilityCategories,type FacilityCategory} from './facilities';
// Shared by the recommender UI and server. Only provider-verified values become times; nothing is estimated.
export type TravelMode='transit'|'walk'|'either';
export type FacilityCondition={category:FacilityCategory;maxWalkMinutes:number;required:boolean};
export type Destination={label:string;address:string;coordinates:Coordinates};
/** maxKm: straight-line distance (km) from the destination, checked on coordinates only — never converted to travel time. */
export type Conditions={destination:Destination|null;destinationQuery:string|null;mode:TravelMode|null;maxMinutes:number|null;maxKm?:number|null;destinationRequired:boolean;facilities:FacilityCondition[];count:number;unsupported:string[]};
export const emptyConditions:Conditions={destination:null,destinationQuery:null,mode:null,maxMinutes:null,maxKm:null,destinationRequired:true,facilities:[],count:3,unsupported:[]};
export type AnchorRole='center'|'north'|'east'|'south'|'west';
export const anchorRoleLabels:Record<AnchorRole,string>={center:'중심부',north:'북쪽',east:'동쪽',south:'남쪽',west:'서쪽'};
export type Anchor={id:string;role:AnchorRole;name:string;address:string;coordinates:Coordinates;source:'residential'|'grid'};
export type Zone={code:string;name:string;district:string;cells:Coordinates[];spacing:number;centroid:Coordinates;hull:Coordinates[];anchors:Anchor[];straightKm:number};
export type CheckStatus='ok'|'over'|'none'|'unknown'|'quota'|'skipped';
export type Check={key:'destination'|'distance'|FacilityCategory;required:boolean;limit:number;status:CheckStatus;minutes:number|null;meters:number|null;target:string|null;detail:string|null};
/** OR evaluation: stop at a verified pass; a missing route cannot prove that both failed. */
export async function alternativeCheck(walk:()=>Promise<Check>,transit:()=>Promise<Check>):Promise<Check>{
  const first=await walk();
  if(first.status==='ok'||first.status==='quota')return first;
  const second=await transit();
  if(second.status==='ok')return second;
  if(first.status==='over'&&second.status==='over')return first.minutes!<=second.minutes!?first:second;
  return {...second,status:second.status==='quota'?'quota':'unknown',minutes:null,detail:'도보 또는 대중교통 중 미확인 경로 있음'};
}
export type AnchorResult={anchorId:string;checks:Check[];verdict:'pass'|'fail'|'unknown'};
export type ZoneStatus='met'|'partial'|'unmet'|'unknown';
export type ZoneResult={zone:Zone;anchors:AnchorResult[];status:ZoneStatus;quotaHit:boolean;checkedAt:string;reason?:string};
export const zoneStatusLabels:Record<ZoneStatus,string>={met:'조건 충족',partial:'위치에 따라 충족',unmet:'조건 미충족',unknown:'확인 불가'};
export const categoryLabel=(key:Check['key'])=>key==='destination'?'목적지':key==='distance'?'주요 장소 직선거리':facilityCategories.find(c=>c[0]===key)?.[1]??key;
/** Fail = a required condition was verified as not met (route over the limit, or no facility within the search radius). */
export function anchorVerdict(checks:Check[]):AnchorResult['verdict']{
  const required=checks.filter(c=>c.required);
  if(required.some(c=>c.status==='over'||c.status==='none'))return 'fail';
  return required.every(c=>c.status==='ok')?'pass':'unknown';
}
/** Unverified anchors are never counted as meeting the conditions. */
export function zoneStatus(anchors:AnchorResult[]):ZoneStatus{
  const pass=anchors.filter(a=>a.verdict==='pass').length,fail=anchors.filter(a=>a.verdict==='fail').length;
  if(anchors.length&&pass===anchors.length)return 'met';
  if(pass>0)return 'partial';
  return fail>0?'unmet':'unknown';
}
export const hasTimeCondition=(c:Conditions)=>!!c.mode&&c.maxMinutes!==null;
export const hasDistanceCondition=(c:Conditions)=>typeof c.maxKm==='number'&&c.maxKm>0;
export const kmText=(meters:number)=>`${(Math.round(meters/100)/10).toLocaleString('ko-KR')}km`;
/** Limit as shown to the user: distance limits are metres (shown in km), all others minutes. */
export const limitText=(key:Check['key'],limit:number)=>key==='distance'?kmText(limit):`${limit}분`;
/** Straight-line distance range (km) from the destination over the anchors, computed from coordinates. */
export function distanceRange(anchors:AnchorResult[]){
  const values=anchors.flatMap(a=>a.checks.filter(c=>c.key==='distance'&&c.meters!==null).map(c=>c.meters!));
  if(!values.length)return null;const min=Math.min(...values),max=Math.max(...values);return {min,max,count:values.length,text:kmText(min)===kmText(max)?kmText(min):`${kmText(min)}~${kmText(max)}`};
}
/** min~max over verified values only. */
export function minuteRange(anchors:AnchorResult[],key:Check['key']){
  const values=anchors.flatMap(a=>a.checks.filter(c=>c.key===key&&c.minutes!==null&&(c.status==='ok'||c.status==='over')).map(c=>c.minutes!));
  if(!values.length)return null;const min=Math.min(...values),max=Math.max(...values);return {min,max,count:values.length,text:min===max?`${min}분`:`${min}~${max}분`};
}
export function conditionText(c:Conditions){
  const parts:string[]=[];
  const place=c.destination?.label??c.destinationQuery,pref=c.destinationRequired?'':' (선호)';
  if(place&&hasDistanceCondition(c))parts.push(`${place}에서 직선거리 ${c.maxKm}km 이내${pref}`);
  if(place&&(!hasDistanceCondition(c)||c.mode||c.maxMinutes!==null))parts.push(`${place}까지 ${c.mode==='walk'?'도보':c.mode==='transit'?'대중교통':c.mode==='either'?'도보 또는 대중교통':'이동수단 미정'} ${c.maxMinutes===null?'시간 미정':c.maxMinutes+'분 이내'}${pref}`);
  for(const f of c.facilities)parts.push(`${categoryLabel(f.category)} 도보 ${f.maxWalkMinutes}분${f.required?'':' (선호)'}`);
  return parts;
}
