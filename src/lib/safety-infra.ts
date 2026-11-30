import type {Coordinates} from './demo-data';
// 주변 안전 인프라: 실제 위치가 확인된 시설만 다룬다. 안전 점수·위험 등급은 만들지 않는다.
// - 경찰서, 지구대·파출소: 카카오 장소 검색(전국). 카카오 분류에 '경찰'이 있고 이름이 경찰서/지구대/파출소로 끝나는 곳만 쓴다.
// - 안심귀갓길: 서울시 경로 SHP(data.go.kr 15112099)가 있으나 선형 좌표를 아직 검증·연결하지 않아 표시하지 않는다.
// - 안심지킴이집: 공개 자료(서울시 data.go.kr 15071453 등)가 주소만 제공해 위치를 확인할 수 없어 표시하지 않는다.
export type SafetyInfraKind='police'|'patrol';
export const safetyInfraKinds:[SafetyInfraKind,string,string][]=[['police','경찰서','🚓'],['patrol','지구대·파출소','👮']];
export const safetyInfraRadius=2000 as const;
export const safetyInfraSource='카카오 장소 검색(경찰서·지구대·파출소)';
export type SafetyInfraPlace={id:string;name:string;kind:SafetyInfraKind;address:string;coordinates:Coordinates;distanceMeters:number;placeUrl?:string};
export type SafetyInfraResult={status:'ok'|'error';origin:Coordinates;radius:typeof safetyInfraRadius;places:SafetyInfraPlace[];limited:boolean;fetchedAt:string;source:string;message?:string};
/** Facilities that are not shown, with the reason (no invented locations). */
export const safetyInfraUnavailable=[
  {id:'safe-route',emoji:'🛡️',label:'안심귀갓길',text:'안심귀갓길 정보는 현재 확인되지 않았습니다. 공식 경로 좌표를 연결하지 않아 지도에 노선을 표시하지 않습니다(서울시 공개 경로 자료는 확인 후 연결 예정).'},
  {id:'safe-house',emoji:'💡',label:'안심지킴이집 등 공식 안심시설',text:'안심지킴이집 등 공식 지정 안심시설은 현재 확인되지 않았습니다. 공개 자료가 주소만 제공해 실제 위치를 확인할 수 없어 표시하지 않습니다.'},
] as const;
export const safetyInfraCaution='안전시설이 가깝다는 것만으로 안전한 동네라고 판단할 수 없고, 조회되지 않은 시설이 실제로 없다는 뜻도 아닙니다. 안전 점수나 위험 등급은 만들지 않습니다.';
export const safetyZoneMeaning='범죄주의구간은 최근 범죄 발생을 밀도분석해 도로 위에 표시한 공식 참고 지도입니다. 실제 사건 위치나 건수, 이 집의 위험도를 뜻하지 않으며 기본으로는 지도에 표시하지 않습니다.';
export const safetyKindLabel=(kind:SafetyInfraKind)=>safetyInfraKinds.find(k=>k[0]===kind)![1];
/** Kakao result → kind, or null when it is not a police office (e.g. 민원실·주차장·치안센터·상호명). */
export function classifyPolice(name:string,taxonomy:string):SafetyInfraKind|null{
  const n=name.replace(/\s+/g,'');if(!/경찰/.test(taxonomy)||/주차|민원|별관|입구|출구|치안센터|기동대|교통과|정류장/.test(n))return null;
  if(/(지구대|파출소)$/.test(n))return 'patrol';
  if(/경찰서$/.test(n))return 'police';
  return null;
}
/** Plain, confirmed-only sentence for the 치안 tab and AI evidence. */
export function safetyInfraSummary(result:SafetyInfraResult|null):string{
  if(!result||result.status!=='ok')return '주변 경찰서·지구대·파출소 정보를 지금 확인하지 못했습니다. 시설이 없다는 뜻은 아닙니다.';
  const counts=safetyInfraKinds.map(([kind,label])=>[label,result.places.filter(p=>p.kind===kind).length] as const);
  const found=counts.filter(([,n])=>n>0).map(([label,n])=>`${label} ${n}곳`);
  return `${found.length?`집에서 ${result.radius/1000}km 안에 ${found.join(', ')}이 확인됩니다.`:`집에서 ${result.radius/1000}km 안에서 경찰서·지구대·파출소가 조회되지 않았습니다. 실제로 없다는 뜻은 아닙니다.`} 안심귀갓길 정보는 현재 확인되지 않았습니다.`;
}
