import type {Coordinates} from './demo-data';
import {straightLineDistance,type FacilityPlace} from './facilities';
import {noisePointsWithinRadius,type NoiseResult} from './noise';
export type NoiseFactor={id:string;icon:string;title:string;text:string;evidence:{text:string;sourceUrl?:string}[]};
/** Location/type facts only. Observation points are not road/rail geometry; no noise level is predicted. */
export function noiseFactors(origin:Coordinates,result:NoiseResult|null|undefined,places:FacilityPlace[],radius:number):NoiseFactor[]{
  const refs=noisePointsWithinRadius(origin,result?.references??[]);
  const unique=[...new Map(places.map(p=>[p.id,p])).values()].filter(p=>Number.isFinite(p.coordinates?.lat)&&Number.isFinite(p.coordinates?.lng)).map(p=>({...p,distanceMeters:straightLineDistance(origin,p.coordinates)})).filter(p=>p.distanceMeters<=radius);
  const hospitals=unique.filter(p=>/종합병원|대학병원|응급의료|응급실/.test(p.categoryName??''));
  const pubs=unique.filter(p=>/주점|유흥|술집/.test(p.categoryName??''));
  const observed=(kind:'roadside'|'rail')=>refs.filter(r=>r.kind===kind).map(r=>({text:`${r.name}${r.lineName?' · '+r.lineName:''}: 관측지점까지 직선 약 ${Math.round(r.distanceMeters)}m (도로·선로까지의 거리가 아님)`,sourceUrl:r.sourceUrl}));
  const facilities=(items:FacilityPlace[])=>items.map(p=>({text:`${p.name} · ${p.categoryName} · 직선 약 ${Math.round(p.distanceMeters)}m`,sourceUrl:p.placeUrl}));
  return [
    {id:'road',icon:'🚗',title:'주요 도로·대로변',text:observed('roadside').length?'도로변 공식 관측지점이 있어요. 실제 도로 인접 여부·영향은 확인할 수 없습니다.':'도로의 실제 위치 자료가 없어 인접 여부를 확인할 수 없습니다.',evidence:observed('roadside')},
    {id:'medical',icon:'🚑',title:'대형병원·응급실',text:hospitals.length?`조회된 시설 분류에서 ${hospitals.length}곳을 확인했어요. 응급실 운영·사이렌 발생 여부는 별도 확인이 필요해요.`:'조회된 시설 정보만으로 대형병원·응급실 인접 여부를 확인할 수 없습니다.',evidence:facilities(hospitals)},
    {id:'pub',icon:'🍺',title:'주점·유흥시설',text:pubs.length?`조회된 주점·유흥시설 ${pubs.length}곳이 있어요. 이 결과만으로 밀집 여부나 소음 발생을 판단할 수 없습니다.`:'주점·유흥시설의 위치·분포 자료가 부족해 밀집 여부를 확인할 수 없습니다.',evidence:facilities(pubs)},
    {id:'rail',icon:'🚆',title:'지상철·철도',text:observed('rail').length?'공식 철도 관측지점이 있어요. 실제 선로 인접 여부·지상 여부는 확인할 수 없습니다.':'실제 선로 위치·지상 여부를 확인할 수 없습니다. 지하철역으로 추정하지 않아요.',evidence:observed('rail')},
  ];
}
