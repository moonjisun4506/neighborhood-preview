import type {Coordinates} from './demo-data';
import {nearestFacilities,searchRadius} from './facilities';
import {monthlyFormula} from './transit';
import {compareJourney,type ComparisonData} from './comparison';
import {noiseAvailability,noiseMetricComparison} from './noise';
import {housingTypes} from './rent';
import type {WalkingStatus} from './route-client';

/** 비교표와 요약이 같은 함수로 값을 만든다(월 교통비·경로·시설·소음·월세). 새 조회는 하지 않는다. */
export type WalkLookup=(origin:Coordinates,destination:Coordinates)=>WalkingStatus;
const minutes=(seconds:number)=>Math.max(1,Math.ceil(seconds/60));

export type CostFact={status:'ok';won:number;formula:string}|{status:'nofare'}|{status:'days'}|{status:'none'};
/** 월 교통비: 가는 편 요금 × (왕복 2) × 일수. 도보 대체 경로는 요금이 아니다. */
export function costFact(journey:ReturnType<typeof compareJourney>,days:number,roundTrip:boolean):CostFact{
  const out=journey.outbound;if(!out)return {status:'none'};if(out.fare==null)return {status:'nofare'};
  if(journey.monthly===null)return {status:'days'};return {status:'ok',won:journey.monthly,formula:monthlyFormula(out.fare,days,roundTrip)};
}
export type RouteFact={kind:'transit';minutes:number;transfers:number|null}|{kind:'walk';minutes:number;meters:number}|{kind:'none'};
export function routeFact(journey:ReturnType<typeof compareJourney>,origin:Coordinates|null,destination:Coordinates|null,walk:WalkLookup):RouteFact{
  const out=journey.outbound;if(out&&out.minutes!==null)return {kind:'transit',minutes:out.minutes,transfers:out.transfers};
  if(origin&&destination){const s=walk(origin,destination);if(s.state==='ok')return {kind:'walk',minutes:minutes(s.route.seconds),meters:Math.round(s.route.distanceMeters)};}
  return {kind:'none'};
}
export type PlaceFact={category:string;name:string;meters:number;walkMinutes:number|null};
export type HouseFacts={name:string;route:RouteFact;cost:CostFact;places:(PlaceFact|null)[];rent:{median:number|null;region:string;type:string;small:boolean}|null;noise:{status:'measured'|'none'|'error'|'unsupported';parts:{label:string;db:number;level:string|null}[];meters:number|null}};

export function houseFacts(name:string,result:ComparisonData|undefined,origin:Coordinates|null,o:{destination:Coordinates|null;days:number;roundTrip:boolean;walk:WalkLookup}):HouseFacts{
  const journey=compareJourney(result?.routes,o.days,o.roundTrip);
  const places=(result?.facilities??[]).map(f=>{if(!origin||!f.category||!f.response)return null;const p=nearestFacilities(origin,f.response.places,f.category,searchRadius)[0];if(!p)return null;const s=o.walk(origin,p.coordinates);return {category:f.label,name:p.name,meters:Math.round(p.distanceMeters),walkMinutes:s.state==='ok'?minutes(s.route.seconds):null};});
  const rent=result?.rent?{median:result.rent.statistics.medianRent,region:result.rent.region.name,type:housingTypes[result.rent.type as keyof typeof housingTypes]??result.rent.type,small:!!result.rent.statistics.smallSample}:null;
  let noise:HouseFacts['noise']={status:'none',parts:[],meters:null};
  if(result?.noise){const status=noiseAvailability(result.noise),point=result.noise.points[0];noise={status,parts:[],meters:null};
    if(status==='measured'&&point){for(const re of [/주간/,/야간/]){const m=point.metrics.find(x=>re.test(x.label));if(m)noise.parts.push({label:re.source,db:m.db,level:noiseMetricComparison(point,m.label)?.label??null});}noise.meters=Math.round(point.distanceMeters);}}
  else if(result?.noiseError)noise={status:'error',parts:[],meters:null};
  return {name,route:routeFact(journey,origin,o.destination,o.walk),cost:costFact(journey,o.days,o.roundTrip),places,rent,noise};
}

const won=(n:number)=>n.toLocaleString('ko-KR')+'원';
const man=(n:number)=>n.toLocaleString('ko-KR',{maximumFractionDigits:1})+'만원';
const routeText=(r:RouteFact)=>r.kind==='transit'?`대중교통 ${r.minutes}분${r.transfers!==null?`(환승 ${r.transfers}회)`:''}`:r.kind==='walk'?`도보 ${r.minutes}분`:'경로 정보 없음';
const placeText=(p:PlaceFact)=>`${p.walkMinutes!==null?`도보 ${p.walkMinutes}분`:`직선 ${p.meters}m`}`;
/** 값이 2개 이상이고 최솟값이 하나뿐일 때만 그 집을 반환한다(자료 없는 집은 비교에서 빼되 불리하게 평가하지 않는다). */
function uniqueMin<T>(items:T[],value:(item:T)=>number|null):{best:T;others:T[];diff:number}|null{
  const known=items.filter(i=>value(i)!==null);if(known.length<2)return null;const sorted=[...known].sort((a,b)=>value(a)!-value(b)!);
  if(value(sorted[0])===value(sorted[1]))return null;return {best:sorted[0],others:sorted.slice(1),diff:value(sorted[1])!-value(sorted[0])!};
}
const more=(n:number)=>n>2?'가장':'더';
/** 통학 이동 시간: 확인된 대중교통 또는 실제 도보 경로 시간(수단이 달라도 예상 소요 시간끼리 비교). */
const routeMinutes=(h:HouseFacts)=>h.route.kind==='none'?null:h.route.minutes;
/** 통학비 비교용 값: 대중교통 요금 계산 결과, 또는 도보 통학 가정 시 0원. 표의 대중교통 요금 상태는 바꾸지 않는다. */
const commuteWon=(h:HouseFacts)=>h.cost.status==='ok'?h.cost.won:h.route.kind==='walk'?0:null;

export type CompareSummary={conclusion:string;sections:{key:'commute'|'facilities'|'rent'|'noise';title:string;text:string}[];checks:string[];basis:string[]};
export function compareSummary(houses:HouseFacts[],o:{destination:string|null;days:number;roundTrip:boolean}):CompareSummary{
  const wins=new Map<string,string[]>(),win=(h:HouseFacts,what:string)=>wins.set(h.name,[...(wins.get(h.name)??[]),what]);
  const sections:CompareSummary['sections']=[],checks:string[]=[];
  // 통학·교통
  if(o.destination){
    const dest=o.destination,routes=houses.map(h=>`${h.name} ${routeText(h.route)}`).join(', ');const fastest=uniqueMin(houses,routeMinutes);
    if(fastest)win(fastest.best,`${dest}까지 이동 시간`);
    const fare=(h:HouseFacts)=>h.cost.status==='ok'?won(h.cost.won):h.route.kind==='walk'?`도보 통학 시 교통비 0원(대중교통 요금 ${h.cost.status==='nofare'?'확인 불가':'정보 없음'})`:h.cost.status==='nofare'?'요금 확인 불가':'정보 없음';
    const cheapest=uniqueMin(houses,commuteWon);
    if(cheapest)win(cheapest.best,cheapest.best.route.kind==='walk'&&cheapest.best.cost.status!=='ok'?'도보 통학 교통비':'월 교통비');
    sections.push({key:'commute',title:'통학·교통',text:`${dest}까지 예상 ${routes}.${fastest?` ${fastest.best.name}가 ${houses.length>2?'가장 짧아요':`${fastest.diff}분 더 짧아요`}.`:''} 월 통학비(${o.roundTrip?'왕복':'편도'} ${o.days}일): ${houses.map(h=>`${h.name} ${fare(h)}`).join(', ')}.`});
    const noRoute=houses.filter(h=>h.route.kind==='none');if(noRoute.length)checks.push(`${noRoute.map(h=>h.name).join('·')}의 주요 장소 경로는 확인되지 않았어요. 실제 통학 경로를 따로 확인해 보세요.`);
  }else checks.push('주요 장소가 등록되지 않아 통학 시간과 교통비는 비교하지 않았어요.');
  // 생활편의: 모든 집에 결과가 있는 종류 중 직선거리 차이가 큰 2개만
  const count=Math.max(0,...houses.map(h=>h.places.length));const picks:{index:number;diff:number}[]=[];
  for(let i=0;i<count;i++){const ps=houses.map(h=>h.places[i]);if(ps.some(p=>!p))continue;const ms=ps.map(p=>p!.meters);const diff=Math.max(...ms)-Math.min(...ms);if(diff>0)picks.push({index:i,diff});}
  const chosen=picks.sort((a,b)=>b.diff-a.diff).slice(0,2);
  if(chosen.length){const closer=new Map<string,number>();
    const lines=chosen.map(({index})=>{const ps=houses.map(h=>({h,p:h.places[index]!}));const best=uniqueMin(ps,x=>x.p.meters)!;closer.set(best.best.h.name,(closer.get(best.best.h.name)??0)+1);
      return `${ps[0].p.category}: ${ps.map(x=>`${x.h.name} ${placeText(x.p)}`).join(', ')}. ${best.best.h.name}가 ${more(houses.length)} 가까워요`;});
    const top=uniqueMin([...closer.entries()],([,n])=>-n);const lead=top?top.best[0]:closer.size===1?[...closer.keys()][0]:null;if(lead){const h=houses.find(x=>x.name===lead);if(h)win(h,'가까운 생활시설');}
    sections.push({key:'facilities',title:'생활편의',text:lines.join('. ')+'. 직선거리는 실제 걷는 거리와 다를 수 있어요.'});
  }else sections.push({key:'facilities',title:'생활편의',text:'가까운 시설 거리에서 집 사이의 뚜렷한 차이를 확인하지 못했어요.'});
  // 월세(같은 비교 조건으로 조회한 지역 통계)
  const rents=houses.filter(h=>h.rent&&h.rent.median!==null);
  if(rents.length){const sameRegion=rents.length===houses.length&&new Set(rents.map(h=>h.rent!.region)).size===1;const cheap=sameRegion?null:uniqueMin(rents,h=>h.rent!.median);
    if(cheap&&!cheap.best.rent!.small)win(cheap.best,'지역 월세 통계');
    const missing=houses.filter(h=>!rents.includes(h));
    sections.push({key:'rent',title:'월세',text:sameRegion?`모두 같은 지역(${rents[0].rent!.region})이라 지역 월세 통계 중위값이 ${man(rents[0].rent!.median!)}으로 같아요.`:`지역 월세 통계 중위값: ${rents.map(h=>`${h.name} 지역(${h.rent!.region}) ${man(h.rent!.median!)}${h.rent!.small?'(거래 적음)':''}`).join(', ')}.${cheap&&rents.length===2?` ${man(cheap.diff)} 차이가 나요.`:''}${missing.length?` ${missing.map(h=>h.name).join('·')} 지역은 해당 조건의 거래 통계가 없어요.`:''} 개별 집의 실제 월세는 아니에요.`});
  }else{sections.push({key:'rent',title:'월세',text:'같은 조건의 지역 월세 통계가 확인되지 않았어요.'});}
  // 지역 통계 기반 참고 합계: 모든 집의 월세 중위값(같은 주택 유형·조건)과 통학비(대중교통 요금 또는 도보 가정 0원)가 확인될 때만.
  const rentSection=sections.find(x=>x.key==='rent');
  if(o.destination&&rentSection&&houses.every(h=>h.rent&&h.rent.median!==null&&commuteWon(h)!==null)&&new Set(houses.map(h=>h.rent!.type)).size===1)
    rentSection.text+=` 지역 통계 기반 참고 합계(월세 중위값+월 통학비): ${houses.map(h=>`${h.name} ${won(Math.round(h.rent!.median!*10000)+commuteWon(h)!)}`).join(', ')}.`;
  // 소음(측정 자료가 있는 집이 있을 때만). 집 사이 우열은 단정하지 않는다.
  if(houses.some(h=>h.noise.status==='measured'&&h.noise.parts.length)){
    const part=(h:HouseFacts)=>h.noise.status!=='measured'||!h.noise.parts.length?`${h.name} ${h.noise.status==='error'?'조회 실패':'측정자료 없음'}`:`${h.name} ${h.noise.parts.map(p=>`${p.label} ${p.db}dB${p.level?`(${p.level})`:''}`).join('·')}`;
    sections.push({key:'noise',title:'소음',text:`가까운 공식 측정지점 기준: ${houses.map(part).join(', ')}. 측정지점 값이라 집 안 소음과는 달라요.`});
  }
  // 결론: 객관적으로 앞선 항목만, 점수·순위·추천 없이
  const parts=houses.filter(h=>wins.get(h.name)?.length).map(h=>`${h.name}는 ${wins.get(h.name)!.join('·')} 면에서`);
  const unknown=houses.filter(h=>h.route.kind==='none'&&o.destination).map(h=>h.name);
  const conclusion=parts.length?parts.join(', ')+' 유리해요.'+(unknown.length?` ${unknown.join('·')}의 통학 경로처럼 확인되지 않은 항목은 비교에서 빼고 판단했어요.`:''):'현재 자료로는 집 사이의 뚜렷한 차이를 확인하기 어려워요. 아래 항목별 내용을 참고해 주세요.';
  if(checks.length<2&&houses.some(h=>h.noise.status!=='measured'))checks.push('측정자료가 없는 집은 출퇴근·야간 시간에 직접 방문해 소음을 확인해 보세요.');
  if(checks.length<2)checks.push('치안은 집별로 비교할 수 있는 공식 수치가 없어 주변 환경을 직접 확인해 보세요.');
  const basis=[
    '비교표와 같은 조회 결과로 만든 요약이며, 별도 조회나 AI 추정 값을 쓰지 않았어요.',
    `통학: 제공된 대중교통 경로 중 가는 편 최단 시간, 대중교통 경로가 없을 때만 확인된 실제 도보 경로 시간. 수단이 달라도 예상 소요 시간끼리 비교하며 출발·대기 시간은 반영하지 않아요.`,
    '도보 통학 교통비 0원은 걸어서 다닐 때의 가정이며 대중교통 요금이 0원이라는 뜻이 아니에요. 참고 합계는 지역 월세 통계 중위값과 월 통학비를 더한 값으로 개별 집의 실제 주거비가 아니에요.',
    `월 교통비: 가는 편 요금${o.roundTrip?' × 2':''} × ${o.days}일 (비교표와 동일).`,
    '생활편의: 2km 안 종류별 가장 가까운 시설(직선거리 순). 도보 시간은 실제 경로가 확인된 경우만 표시했어요.',
    '월세: 같은 계약월·주택 유형·보증금 조건의 시·군·구 실거래 통계(국토교통부).',
    '소음: 각 집 반경 1km 공식 측정지점 값. 수준은 같은 분기·같은 지역 유형 측정지점과의 상대 비교예요.',
    '치안: 집별로 비교할 수 있는 공식 수치가 없어 요약에서 제외했어요.',
  ];
  return {conclusion,sections,checks:checks.slice(0,2),basis};
}
