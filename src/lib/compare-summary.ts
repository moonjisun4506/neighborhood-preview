import type {Coordinates} from './demo-data';
import {monthlyFormula} from './transit';
import {compareJourney,comparisonFacilities,comparisonStations,type ComparisonData} from './comparison';
import {noiseAvailability,noiseMetricComparison} from './noise';
import {housingTypes} from './rent';
import type {WalkingStatus} from './route-client';

/** Table facts and summary facts read the same verified results; no requests or separate cache. */
export type WalkLookup=(origin:Coordinates,destination:Coordinates)=>WalkingStatus;
const minutes=(seconds:number)=>Math.max(1,Math.ceil(seconds/60));
const known=(value:number|null|undefined):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
export type CostFact={status:'ok';won:number;formula:string}|{status:'nofare'}|{status:'days'}|{status:'none'};
export function costFact(journey:ReturnType<typeof compareJourney>,days:number,roundTrip:boolean):CostFact{
  const out=journey.outbound;if(!out)return {status:'none'};if(out.fare==null)return {status:'nofare'};
  if(journey.monthly===null)return {status:'days'};return {status:'ok',won:journey.monthly,formula:monthlyFormula(out.fare,days,roundTrip)};
}
export type RouteFact={kind:'transit';minutes:number;transfers:number|null}|{kind:'walk';minutes:number;meters:number}|{kind:'none';pending?:boolean};
export function routeFact(journey:ReturnType<typeof compareJourney>,origin:Coordinates|null,destination:Coordinates|null,walk:WalkLookup):RouteFact{
  const out=journey.outbound;if(out&&known(out.minutes))return {kind:'transit',minutes:out.minutes,transfers:out.transfers};
  if(origin&&destination){const s=walk(origin,destination);if(s.state==='ok')return {kind:'walk',minutes:minutes(s.route.seconds),meters:Math.round(s.route.distanceMeters)};if(s.state==='idle'||s.state==='loading')return {kind:'none',pending:true};}
  return {kind:'none'};
}
export type PlaceFact={category:string;name:string;meters:number;walkMinutes:number|null;walkState:WalkingStatus['state']};
export type HouseFacts={name:string;route:RouteFact;cost:CostFact;places:(PlaceFact|null)[];nearby:(PlaceFact|null)[];rent:{median:number|null;region:string;type:string;small:boolean;basis:string}|null;noise:{status:'measured'|'none'|'error'|'unsupported';parts:{label:string;db:number;level:string|null}[];meters:number|null}};
export function houseFacts(name:string,result:ComparisonData|undefined,origin:Coordinates|null,o:{destination:Coordinates|null;days:number;roundTrip:boolean;walk:WalkLookup}):HouseFacts{
  const journey=compareJourney(result?.routes,o.days,o.roundTrip);
  const placeFact=(category:string,p:{name:string;coordinates:Coordinates;distanceMeters:number}|null|undefined):PlaceFact|null=>{
    if(!origin||!p)return null;const s=o.walk(origin,p.coordinates);
    return {category,name:p.name,meters:Math.round(p.distanceMeters),walkMinutes:s.state==='ok'?minutes(s.route.seconds):null,walkState:s.state};
  };
  const places=origin?comparisonFacilities(origin,result?.facilities??[]).map(f=>placeFact(f.label,f.place)):[];
  const nearby=comparisonStations(result?.nearby).map(s=>placeFact(s.kind==='bus'?'버스':'지하철',s.station));
  const r=result?.rent,rent=r?{median:known(r.statistics.medianRent)?r.statistics.medianRent:null,region:r.region.name,type:housingTypes[r.type]??r.type,small:!!r.statistics.smallSample||r.statistics.count<5,basis:JSON.stringify([r.month,r.type,r.minDeposit??0,r.maxDeposit??null])}:null;
  let noise:HouseFacts['noise']={status:'none',parts:[],meters:null};
  if(result?.noise){const status=noiseAvailability(result.noise),point=result.noise.points[0];noise={status,parts:[],meters:null};
    if(status==='measured'&&point){for(const re of [/주간/,/야간/]){const m=point.metrics.find(x=>re.test(x.label));if(m)noise.parts.push({label:re.source,db:m.db,level:noiseMetricComparison(point,m.label)?.label??null});}noise.meters=Math.round(point.distanceMeters);}}
  else if(result?.noiseError)noise={status:'error',parts:[],meters:null};
  return {name,route:routeFact(journey,origin,o.destination,o.walk),cost:costFact(journey,o.days,o.roundTrip),places,nearby,rent,noise};
}
const won=(n:number)=>n.toLocaleString('ko-KR')+'원';
const man=(n:number)=>n.toLocaleString('ko-KR',{maximumFractionDigits:1})+'만원';
const names=(items:{name:string}[])=>items.map(h=>h.name).join('와 ');
const routeText=(r:RouteFact)=>r.kind==='transit'?`대중교통 ${r.minutes}분${r.transfers!==null?`(환승 ${r.transfers}회)`:''}`:r.kind==='walk'?`도보 ${r.minutes}분`:r.pending?'도보 경로 확인 중':'경로 정보 없음';
const placeText=(p:PlaceFact)=>p.walkMinutes!==null?`도보 ${p.walkMinutes}분`:`직선 ${p.meters}m${p.walkState==='loading'?'(도보 확인 중)':''}`;
/** Only comparable, confirmed values for ALL candidates can establish a lead; ties stay together. */
function minimum<T>(items:T[],value:(item:T)=>number|null){
  if(items.length<2||items.some(i=>!known(value(i))))return null;
  const min=Math.min(...items.map(i=>value(i)!)),best=items.filter(i=>value(i)===min),others=items.filter(i=>value(i)!>min);
  return {best,others,value:min,diff:others.length?Math.min(...others.map(i=>value(i)!))-min:0};
}
const routeMinutes=(h:HouseFacts)=>h.route.kind==='none'?null:h.route.minutes;
const commuteWon=(h:HouseFacts)=>h.cost.status==='ok'?h.cost.won:h.route.kind==='walk'?0:null;
const pending=(p:PlaceFact|null)=>p?.walkState==='idle'||p?.walkState==='loading';
type PlaceComparison={category:string;pairs:{h:HouseFacts;p:PlaceFact|null}[];mode:'walk'|'straight'|null;rank:ReturnType<typeof minimum<HouseFacts>>};
function placeComparisons(houses:HouseFacts[],field:'places'|'nearby'):PlaceComparison[]{
  const categories=[...new Set(houses.flatMap(h=>h[field].flatMap(p=>p?[p.category]:[])))];
  return categories.map(category=>{
    const pairs=houses.map(h=>({h,p:h[field].find(p=>p?.category===category)??null}));
    const mode=pairs.every(x=>x.p&&known(x.p.walkMinutes))?'walk':pairs.every(x=>x.p&&x.p.walkMinutes===null&&!pending(x.p)&&known(x.p.meters))?'straight':null;
    const rank=mode?minimum(houses,h=>{const p=pairs.find(x=>x.h===h)!.p!;return mode==='walk'?p.walkMinutes:p.meters;}):null;
    return {category,pairs,mode,rank};
  });
}
export type CompareSummary={conclusion:string;conclusionRows:{name:string;text:string}[];conclusionNotice:string|null;sections:{key:'commute'|'facilities'|'rent'|'noise';title:string;text:string}[];checks:string[];basis:string[]};
export function compareSummary(houses:HouseFacts[],o:{destination:string|null;days:number;roundTrip:boolean}):CompareSummary{
  const wins=new Map<string,{houses:HouseFacts[];labels:string[]}>();
  const win=(best:HouseFacts[],label:string)=>{const key=best.map(h=>h.name).join('|'),entry=wins.get(key)??{houses:best,labels:[]};if(!entry.labels.includes(label))entry.labels.push(label);wins.set(key,entry);};
  const sections:CompareSummary['sections']=[],checks:string[]=[];
  const accessibility=(field:'places'|'nearby',label:string)=>{
    const comparisons=placeComparisons(houses,field),groups=new Map<string,{best:HouseFacts[];mode:string;categories:string[]}>();
    for(const c of comparisons){if(!c.rank?.others.length)continue;const key=c.rank.best.map(h=>h.name).join('|')+'|'+c.mode,group=groups.get(key)??{best:c.rank.best,mode:c.mode!,categories:[]};group.categories.push(c.category);groups.set(key,group);}
    for(const g of groups.values())win(g.best,`${label}${groups.size>1?'('+g.categories.join('·')+')':''}${g.mode==='walk'?' 접근성':' 직선거리'}`);
    // Keep a representative line for each distinct advantage, including tied leaders, rather than dropping another house's strengths.
    const selected:PlaceComparison[]=[],seen=new Set<string>();
    for(const c of comparisons){if(!c.rank?.others.length)continue;const key=c.rank.best.map(h=>h.name).join('|')+'|'+c.mode;if(!seen.has(key)){seen.add(key);selected.push(c);}}
    for(const c of comparisons)if(selected.length<2&&!selected.includes(c))selected.push(c);
    const lines=selected.map(c=>{const values=c.pairs.map(x=>`${x.h.name} ${x.p?placeText(x.p):'자료 없음'}`).join(', '),rank=c.rank;
      return `${c.category}: ${values}.${rank?.others.length?` ${names(rank.best)}${rank.best.length>1?'가 공동으로':'가'} ${houses.length>2?'가장':'더'} 가까워요.`:rank?' 확인된 수치가 모두 같아요.':''}`;});
    if(comparisons.some(c=>c.pairs.some(x=>pending(x.p))))lines.push('도보 경로는 화면에 표시되는 항목부터 확인 중이며, 미조회·조회 중인 항목의 우위는 아직 판단하지 않았어요.');
    if(comparisons.some(c=>c.mode===null&&c.pairs.some(x=>x.p?.walkMinutes!==null&&x.p!==null)))lines.push('도보 시간과 직선거리처럼 단위가 다른 값이나 누락된 값은 우열을 비교하지 않았어요.');
    if(comparisons.some(c=>c.mode==='straight'))lines.push('직선거리 비교는 실제 걷는 길의 접근성을 뜻하지 않아요.');
    return lines.join(' ')||'같은 기준으로 비교할 수 있는 자료가 부족해요.';
  };
  const nearby=accessibility('nearby','주변 대중교통');
  if(o.destination){
    const dest=o.destination,fastest=minimum(houses,routeMinutes),cheapest=minimum(houses,commuteWon);
    if(fastest?.others.length){const kinds=new Set(fastest.best.map(h=>h.route.kind)),mode=kinds.size===1&&kinds.has('walk')?'도보 ':kinds.size===1&&kinds.has('transit')?'대중교통 ':'예상 ';win(fastest.best,`${dest}까지 이동 시간(${mode}${fastest.value}분)`);}
    if(cheapest?.others.length)win(cheapest.best,cheapest.best.every(h=>h.route.kind==='walk')?'도보 통학 교통비(0원)':`월 예상 교통비(${won(cheapest.value)})`);
    const fare=(h:HouseFacts)=>h.cost.status==='ok'?won(h.cost.won):h.route.kind==='walk'?`도보 통학 시 교통비 0원(대중교통 요금 ${h.cost.status==='nofare'?'확인 불가':'정보 없음'})`:h.cost.status==='nofare'?'요금 확인 불가':'정보 없음';
    const lead=fastest?.others.length?` ${names(fastest.best)}${fastest.best.length>1?'가 공동으로 가장 짧아요':houses.length>2?'가 가장 짧아요':`가 ${fastest.diff}분 더 짧아요`}.`:fastest?' 예상 소요 시간이 모두 같아요.':'';
    sections.push({key:'commute',title:'통학·교통',text:`${dest}까지 예상 ${houses.map(h=>`${h.name} ${routeText(h.route)}`).join(', ')}.${lead} 월 통학비(${o.roundTrip?'왕복':'편도'} ${o.days}일): ${houses.map(h=>`${h.name} ${fare(h)}`).join(', ')}.${cheapest&&cheapest.best.length>1?cheapest.others.length?` ${names(cheapest.best)}의 월 통학비가 공동으로 가장 적어요.`:' 월 통학비가 모두 같아요.':''} 주변 대중교통: ${nearby}`});
    const noRoute=houses.filter(h=>h.route.kind==='none'&&!h.route.pending);if(noRoute.length)checks.push(`${names(noRoute)}의 주요 장소 경로는 확인되지 않았어요. 실제 통학 경로를 따로 확인해 보세요.`);
  }else{checks.push('주요 장소가 등록되지 않아 통학 시간과 교통비는 비교하지 않았어요.');sections.push({key:'commute',title:'통학·교통',text:`주요 장소 미등록으로 통학 시간·교통비는 비교하지 않았어요. 주변 대중교통: ${nearby}`});}
  sections.push({key:'facilities',title:'생활편의',text:accessibility('places','주변 생활시설')});
  const rents=houses.filter(h=>h.rent&&known(h.rent.median)),sameBasis=houses.every(h=>h.rent)&&new Set(houses.map(h=>h.rent!.basis)).size===1;
  if(rents.length){
    const sameRegion=sameBasis&&rents.length===houses.length&&new Set(rents.map(h=>h.rent!.region)).size===1&&new Set(rents.map(h=>h.rent!.median)).size===1;
    const cheap=sameBasis&&!houses.some(h=>h.rent!.small)?minimum(houses,h=>h.rent?.median??null):null;
    if(cheap?.others.length)win(cheap.best,'지역 월세 통계');
    let text=sameRegion?`모두 같은 지역(${rents[0].rent!.region})이라 지역 월세 통계 중위값이 ${man(rents[0].rent!.median!)}으로 같아요.`:`지역 월세 통계 중위값: ${rents.map(h=>`${h.name} 지역(${h.rent!.region}) ${man(h.rent!.median!)}${h.rent!.small?'(거래 적음)':''}`).join(', ')}.${cheap?.others.length&&houses.length===2?` ${man(cheap.diff)} 차이가 나요.`:''}`;
    if(cheap&&cheap.best.length>1&&cheap.others.length)text+=` ${names(cheap.best)} 지역이 공동으로 가장 낮아요.`;
    else if(cheap&&!cheap.others.length&&!sameRegion)text+=' 지역 월세 통계 중위값이 모두 같아요.';
    const missing=houses.filter(h=>!rents.includes(h));if(missing.length)text+=` ${names(missing)} 지역은 해당 조건의 거래 통계가 없어요.`;
    if(!sameBasis)text+=' 계약월·주택 유형·보증금 조건이 같지 않거나 자료가 부족해 우위를 판단하지 않았어요.';
    text+=' 개별 집의 실제 월세는 아니에요.';
    if(o.destination&&sameBasis&&houses.every(h=>h.rent&&known(h.rent.median)&&commuteWon(h)!==null))text+=` 지역 통계 기반 참고 합계(월세 중위값+월 통학비): ${houses.map(h=>`${h.name} ${won(Math.round(h.rent!.median!*10000)+commuteWon(h)!)}`).join(', ')}.`;
    sections.push({key:'rent',title:'월세',text});
  }else sections.push({key:'rent',title:'월세',text:'같은 조건의 지역 월세 통계가 확인되지 않았어요.'});
  if(houses.some(h=>h.noise.status==='measured'&&h.noise.parts.length)){
    const part=(h:HouseFacts)=>h.noise.status!=='measured'||!h.noise.parts.length?`${h.name} ${h.noise.status==='error'?'조회 실패':'측정자료 없음'}`:`${h.name} ${h.noise.parts.map(p=>`${p.label} ${p.db}dB${p.level?`(${p.level})`:''}`).join('·')}`;
    sections.push({key:'noise',title:'소음',text:`가까운 공식 측정지점 기준: ${houses.map(part).join(', ')}. 측정지점 값이라 집 안 소음과는 달라요.`});
  }
  const waiting=houses.some(h=>h.route.kind==='none'&&h.route.pending||[...h.places,...h.nearby].some(pending));
  const entries=[...wins.values()],sentences:string[]=[];
  if(waiting)sentences.push('도보 경로는 표시되는 항목부터 확인 중이라 아래 내용은 확인된 자료 기준의 잠정 비교예요.');
  if(entries.length){
    const size=Math.ceil(entries.length/2);
    for(let i=0;i<entries.length;i+=size)sentences.push(entries.slice(i,i+size).map(e=>`${names(e.houses)}는 ${e.labels.join('·')} 면에서`).join(', ')+' 유리해요.');
    if(sentences.length<2)sentences.push(rents.length?'지역 월세 통계는 실제 매물의 월세가 아닌 참고값이에요.':'확인되지 않은 자료로 우위를 판단하지 않았어요.');
  }else if(waiting)sentences.push('필요한 도보 결과가 확인되면 각 집의 장점을 다시 정리할게요.');
  else sentences.push('현재 확인된 자료에서는 집 사이의 뚜렷한 우위를 확인하기 어려워요.','같은 수치인 항목과 자료가 부족한 항목은 아래 비교 내용을 참고해 주세요.');
  if(checks.length<2&&houses.some(h=>h.noise.status!=='measured'))checks.push('측정자료가 없는 집은 출퇴근·야간 시간에 직접 방문해 소음을 확인해 보세요.');
  if(checks.length<2)checks.push('치안은 집별로 비교할 수 있는 공식 수치가 없어 주변 환경을 직접 확인해 보세요.');
  const basis=[
    '비교표와 같은 조회 결과로 만든 규칙 기반 요약이며, 별도 조회나 AI 추정 값을 쓰지 않았어요.',
    '통학: 대중교통 가는 편 최단 시간 또는 대중교통 경로가 없을 때 확인된 실제 도보 시간. 이동 수단이 달라도 예상 소요 시간끼리 비교해요.',
    '도보 통학 교통비 0원은 걸어서 다닐 때의 가정이며 대중교통 요금이 0원이라는 뜻이 아니에요. 참고 합계는 지역 통계와 통학비를 더한 값으로 실제 주거비가 아니에요.',
    `월 교통비: 가는 편 요금${o.roundTrip?' × 2':''} × ${o.days}일 (비교표와 동일).`,
    '생활편의·주변 대중교통: 2km 안 종류별 직선거리로 가장 가까운 대표 한 곳. 모든 후보지의 도보 시간이 확인되면 도보 시간끼리, 모두 직선거리만 남으면 직선거리끼리 비교해요.',
    '공동 최솟값은 후보지를 함께 언급하며, 자료 누락·조회 중·서로 다른 단위는 우열을 판단하지 않아요. 항목별 장점만 설명하며 종합 점수나 순위를 만들지 않아요.',
    '월세: 같은 계약월·주택 유형·보증금 조건의 시·군·구 실거래 통계. 거래가 적으면 우위를 판단하지 않으며 실제 매물의 월세가 아니에요.',
    '소음: 각 집 반경 1km 공식 측정지점 값. 집 내부 소음이나 후보지 간 우열이 아니에요. 치안도 비교 가능한 집별 수치가 없어 우열에서 제외했어요.',
  ];
  const conclusionRows=houses.flatMap(h=>{const labels=[...new Set(entries.filter(e=>e.houses.includes(h)).flatMap(e=>e.labels))];return labels.length?[{name:h.name,text:`는 ${labels.join('·')} 면에서 유리해요.`}]:[];});
  return {conclusion:sentences.join(' '),conclusionRows,conclusionNotice:waiting?sentences[0]:null,sections,checks:checks.slice(0,2),basis};
}
