import {facilityCategories,isFacilityCategory,type FacilityCategory} from './facilities';
// 사용자가 원하는 동네 조건. 자유 문장은 저장하지 않고 이 정리된 모양만 쓴다.
export type Wishes={quiet:boolean;rentMax:number|null;facilities:FacilityCategory[];nearStation:boolean;shortCommute:boolean};
export const emptyWishes:Wishes={quiet:false,rentMax:null,facilities:[],nearStation:false,shortCommute:false};
export function validWishes(value:unknown):value is Wishes{
  if(!value||typeof value!=='object')return false;const w=value as Wishes;
  return typeof w.quiet==='boolean'&&typeof w.nearStation==='boolean'&&typeof w.shortCommute==='boolean'
    &&(w.rentMax===null||(typeof w.rentMax==='number'&&Number.isFinite(w.rentMax)&&w.rentMax>0&&w.rentMax<=1000))
    &&Array.isArray(w.facilities)&&w.facilities.length<=facilityCategories.length&&w.facilities.every(c=>typeof c==='string'&&isFacilityCategory(c))&&new Set(w.facilities).size===w.facilities.length;
}
export function hasWishes(w:Wishes){return w.quiet||w.nearStation||w.shortCommute||w.rentMax!==null||w.facilities.length>0;}
/** 화면 칩과 AI 입력에 쓰는 짧은 이름 (코드가 만든다) */
export function wishChips(w:Wishes):string[]{
  const label=(c:FacilityCategory)=>facilityCategories.find(x=>x[0]===c)![1];
  return [...(w.quiet?['조용한 곳']:[]),...(w.rentMax!==null?[`월세 ${w.rentMax.toLocaleString('ko-KR')}만원 이하`]:[]),...w.facilities.map(c=>`${label(c)} 가까이`),...(w.nearStation?['역·정류장 가까이']:[]),...(w.shortCommute?['학교·직장 가까이']:[])];
}
