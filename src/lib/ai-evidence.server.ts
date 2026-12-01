import {GET as facilitiesGet} from '@/app/api/facilities/route';
import {GET as rentGet} from '@/app/api/rent/route';
import {allowedRadii,facilityCategories,nearestFacilities,radiusLabel,searchRadius,straightLineDistance,type FacilityResponse} from './facilities';
import {walkingRoute} from './walk-route.server';
import type {WalkingRoute} from './kakao-route';
// 시설 거리 안내: 지도·생활편의와 같은 도보 캐시(카카오→TMAP)에서 확인된 도보 시간을 먼저 쓰고, 없으면 직선거리임을 밝힌다. 외부 API는 부르지 않는다.
const cachedWalk=async(origin:{lat:number;lng:number},destination:{lat:number;lng:number}):Promise<WalkingRoute|null>=>{try{const walk=await walkingRoute(origin,destination,{cacheOnly:true});return walk?.status==='ok'&&walk.seconds!==null?walk:null;}catch{return null;}};
const walkPhrase=(walk:WalkingRoute)=>`확인된 도보 경로로 약 ${Math.max(1,Math.ceil(walk.seconds!/60))}분${walk.distanceMeters===null?'':`(${Math.round(walk.distanceMeters)}m)`}`;
import {validCoordinates,type TransitNearby,type TransitRoutes} from './transit';
import {rentMonths,housingTypes,type RentResult} from './rent';
import {validAddress} from './saved.server';
import type {SummaryRequest,Evidence,SectionKey} from './ai-summary';
import {safetyData} from './safety.server';
import {safetyEvidenceText,safetyEvidenceSource} from './safety';
import {safetyInfra} from './safety-infra.server';
import {safetyInfraCaution,safetyInfraKinds,safetyInfraSummary,safetyInfraUnavailable} from './safety-infra';
import {nearbySafeRoutes} from './safe-routes.server';
import {safeRouteRadius} from './safe-routes';
import {isSeoulAddress,safeRouteCaution,safeRouteSourceText,safeRouteSummary} from './safe-routes';
import {nearbyNoise} from './noise.server';
import {practicalEvidence} from './practical-evidence.server';
import {transitRoutes} from './transit-route.server';
import {nearbyStations} from './nearby-stations.server';
import {nearbyKindFact} from './nearby-stations';
import {validWishes} from './wishes';
import {easyFacts,monthlyFor} from './friendly-summary.server';
export function validateSummaryRequest(value:unknown):value is SummaryRequest{
  if(!value||typeof value!=='object')return false;const v=value as SummaryRequest;
  const calculation=v.monthlyCalculation;
  if(v.summaryStyle!==undefined&&(v.summaryStyle!=='oneLine'||!Array.isArray(v.addresses)||v.addresses.length!==1))return false;
  if(calculation!==undefined&&(!calculation||typeof calculation!=='object'||!['addressId','destinationId','outboundId','inboundId'].every(k=>typeof (calculation as Record<string,unknown>)[k]==='string'&&String((calculation as Record<string,unknown>)[k]).length<=200)||!Number.isInteger(calculation.days)||calculation.days!==v.days))return false;
  if(v.wishes!==undefined&&!validWishes(v.wishes))return false;
  return Array.isArray(v.addresses)&&v.addresses.length>=1&&v.addresses.length<=3&&new Set(v.addresses.map(a=>a?.id)).size===v.addresses.length&&v.addresses.every(a=>validAddress(a)&&a.source==='kakao'&&validCoordinates(a.coordinates))&&(allowedRadii as readonly number[]).includes(v.radius)&&(v.destination===null||(validAddress(v.destination)&&v.destination.source==='kakao'&&validCoordinates(v.destination.coordinates)))&&Number.isInteger(v.days)&&v.days>=0&&v.days<=31&&typeof v.roundTrip==='boolean'&&rentMonths().includes(v.month)&&Object.hasOwn(housingTypes,v.type)&&Number.isSafeInteger(v.min)&&v.min>=0&&(v.max===null||(Number.isSafeInteger(v.max)&&v.max>=v.min))&&Array.isArray(v.transit)&&v.transit.length<=3;
}
function same(a:unknown,b:{lat:number;lng:number}){return validCoordinates(a)&&Math.abs(a.lat-b.lat)<1e-7&&Math.abs(a.lng-b.lng)<1e-7;}
function fresh(value:unknown){return typeof value==='string'&&Number.isFinite(Date.parse(value))&&Date.now()-Date.parse(value)>=-60000&&Date.now()-Date.parse(value)<24*60*60*1000;}
function cleanNearby(value:TransitNearby|null,origin:{lat:number;lng:number},radius:number):TransitNearby|null{
  if(!value||value.provider!=='odsay'||!same(value.origin,origin)||value.radius!==radius||!fresh(value.fetchedAt)||!Array.isArray(value.stations)||value.stations.length>500)return null;
  const stations=value.stations.filter(s=>s&&['bus','subway'].includes(s.kind)&&typeof s.name==='string'&&s.name.length<=100&&validCoordinates(s.coordinates)&&straightLineDistance(origin,s.coordinates)<=radius).map(s=>({...s,distanceMeters:straightLineDistance(origin,s.coordinates)})).sort((a,b)=>a.distanceMeters-b.distanceMeters);
  return {...value,stations};
}
function cleanRoutes(value:TransitRoutes|null,origin:{lat:number;lng:number},destination:SummaryRequest['destination']):TransitRoutes|null{
  if(!value||value.provider!=='odsay'||!same(value.origin,origin)||!destination?.coordinates||!same(value.destination,destination.coordinates)||!fresh(value.fetchedAt))return null;
  for(const direction of [value.outbound,value.inbound]){
    if(!direction||!['ok','no_route','error'].includes(direction.status)||!Array.isArray(direction.paths)||direction.paths.length>100)return null;
    for(const p of direction.paths)if(!p||!(p.minutes===null||(Number.isFinite(p.minutes)&&p.minutes>=0&&p.minutes<=1440))||!(p.fare===null||(Number.isFinite(p.fare)&&p.fare>=0&&p.fare<=100000))||!Array.isArray(p.legs)||p.legs.length>30||p.legs.some(l=>!l||!['walk','bus','subway'].includes(l.mode)||!Array.isArray(l.lines)||l.lines.length>30||l.lines.some(name=>typeof name!=='string'||name.length>100)))return null;
  }return value;
}
type PublicData={facilities:{label:string;data?:FacilityResponse;status?:number}[];rent?:RentResult};
const cache=new Map<string,{until:number;data:PublicData}>();
async function publicData(input:SummaryRequest,index:number):Promise<PublicData>{
  const a=input.addresses[index],origin=a.coordinates!,key=JSON.stringify([origin,input.radius,input.month,input.type,input.min,input.max]),hit=cache.get(key);if(hit&&hit.until>Date.now())return hit.data;
  const facilities:PublicData['facilities']=[];
  for(const [category,label] of facilityCategories){try{const response=await facilitiesGet(new Request('http://internal/api/facilities?'+new URLSearchParams({lat:String(origin.lat),lng:String(origin.lng),radius:String(searchRadius),category})));facilities.push({label,...(response.ok?{data:await response.json()}:{status:response.status})});}catch{facilities.push({label});}}
  let rent:RentResult|undefined;try{const response=await rentGet(new Request('http://internal/api/rent?'+new URLSearchParams({lat:String(origin.lat),lng:String(origin.lng),month:input.month,type:input.type,minDeposit:String(input.min),maxDeposit:input.max===null?'':String(input.max)})));if(response.ok)rent=await response.json();}catch{}
  const data={facilities,rent};if(cache.size>=40)cache.delete(cache.keys().next().value!);cache.set(key,{until:Date.now()+3*60*1000,data});return data;
}
export async function collectEvidence(input:SummaryRequest){
  const evidence:Evidence[]=[];const add=(section:SectionKey,text:string,source:string)=>{evidence.push({id:`e${evidence.length+1}`,section,text,source});};
  const all:PublicData[]=[];
  for(let i=0;i<input.addresses.length;i++){
    const address=input.addresses[i],prefix=input.addresses.length===1?'':`${address.address}: `,data=await publicData(input,i);all.push(data);
    const available=data.facilities.filter(f=>f.data?.places.length),missing=data.facilities.filter(f=>!f.data).length;
    add('overview',`${prefix}선택 주소 반경 ${radiusLabel(searchRadius)}에서 ${available.length?available.map(f=>f.label).join('·')+'의 조회 결과를 확인했습니다.':'확인 가능한 생활시설 결과가 부족합니다.'} 미조회 정보는 추가 확인이 필요합니다.`,'카카오 조회 결과·선택 조건');
    add('facilities',`${prefix}기준 주소는 ${address.address}이며, 시설 검색 반경은 ${radiusLabel(searchRadius)}이며 종류별로 가장 가까운 곳을 봅니다. 지도 화면 중심과 별개입니다.`,'선택 주소·검색 조건');
    for(const f of data.facilities){if(!f.data){add('facilities',`${prefix}${f.label} 정보 없음 · ${f.status===429?'시설 검색 호출 한도 초과로':'조회에 실패해'} 개수와 거리를 알 수 없습니다. 시설이 없다는 뜻은 아닙니다.`,'카카오 조회 실패');continue;}
      const nearest=nearestFacilities(address.coordinates!,f.data.places,f.data.category,searchRadius)[0]??f.data.places[0],walk=nearest?await cachedWalk(address.coordinates!,nearest.coordinates):null;
      const distance=nearest?(walk?walkPhrase(walk):`직선 약 ${Math.round(nearest.distanceMeters)}m(직선거리 · 도보 시간 미확인)`):'';
      add('facilities',`${prefix}${f.label} 조회 ${f.data.places.length}곳${f.data.limited||f.data.warning?'(일부 결과)':''}.${nearest?` 가장 가까운 조회 장소는 ${nearest.name}, ${distance}입니다.`:' 검색 반경 내 반환된 장소가 없습니다.'} 전체 시설 수·영업 여부를 보장하지 않습니다.`,walk?`카카오 실제 시설 조회 · ${walk.provider==='tmap'?'TMAP':'카카오'} 확인된 도보 경로`:'카카오 실제 시설 조회');
      if(nearest)add('benefits',`${prefix}조회된 ${f.label} 위치(${nearest.name}, ${distance})는 일상 동선을 확인할 때 참고할 수 있습니다. 실제 보행 경로와 운영시간은 별도 확인이 필요합니다.`,'카카오 실제 시설 조회·확인 안내');
    }
    const submitted=input.transit.find(t=>t?.addressId===address.id),nearby=submitted?.nearby?.provider==='public'&&same(submitted.nearby.origin,address.coordinates!)&&submitted.nearby.radius===searchRadius?await nearbyStations(address.coordinates!,searchRadius):cleanNearby(submitted?.nearby??null,address.coordinates!,searchRadius),routes=submitted?.routes&&input.destination?.coordinates?(await transitRoutes(address.coordinates!,input.destination.coordinates).catch(()=>null))??cleanRoutes(submitted.routes,address.coordinates!,input.destination):cleanRoutes(submitted?.routes??null,address.coordinates!,input.destination);// 패널과 같은 조회(캐시→카카오→ODsay); 서버에서 못 쓰면 검증한 화면 결과(브라우저 ODsay)만 사용
    if(nearby)for(const kind of ['bus','subway'] as const){const fact=nearbyKindFact(nearby,kind);add('transit',prefix+fact.text,fact.source);}else add('transit',`${prefix}주변 버스정류장·지하철역 정보 없음. 조회 실패·미조회 또는 오래된 자료이므로 추가 확인이 필요합니다.`,'교통 자료 미확인');
    const fastest=(paths:TransitRoutes['outbound']['paths'])=>[...paths].filter(p=>p.minutes!==null).sort((a,b)=>a.minutes!-b.minutes!)[0],out=fastest(routes?.outbound.paths??[]);
    if(out){add('transit',`${prefix}등록한 주요 장소 ${input.destination!.address}까지 제공된 가는 편 경로 중 최단 ${out.minutes}분입니다. 실제 운행·대기 시간은 달라질 수 있습니다.`,`${routes?.provider==='kakao'?'카카오':'ODsay'} 경로 응답·조회 자료`);const cost=monthlyFor(input,address.id,routes)?.cost??null;add('transit',`${prefix}월 ${input.days}일 ${input.roundTrip?'왕복':'편도'} 예상 교통비: ${cost===null?'정보 없음 · 필요한 실제 요금이 제공되지 않았습니다':cost.toLocaleString('ko-KR')+'원(제공된 요금 기준)'}.`,`${routes?.provider==='kakao'?'카카오':'ODsay'} 실제 요금·입력 일수 계산`);}
    else add('transit',`${prefix}주요 장소 이동 시간과 교통비는 정보 없음. 등록한 주요 장소와 실제 경로·요금 조회를 추가로 확인해 주세요.`,'경로·요금 자료 미확인');
    if(data.rent){const r=data.rent,s=r.statistics;add('rent',`${prefix}${r.region.name}의 ${r.month.slice(0,4)}년 ${r.month.slice(4)}월 ${housingTypes[r.type]} 월세 거래 ${s.count}건. 월세 중앙값 ${s.medianRent===null?'정보 없음':s.medianRent.toLocaleString('ko-KR')+'만원'}, 평균 월세 ${s.meanRent===null||s.meanRent===undefined?'정보 없음':s.meanRent.toLocaleString('ko-KR',{maximumFractionDigits:1})+'만원'}, 보증금 중앙값 ${s.medianDeposit===null?'정보 없음':s.medianDeposit.toLocaleString('ko-KR')+'만원'}. ${s.smallSample?'표본 부족(5건 미만). ':''}보증금 ${input.min}만원 이상${input.max===null?'(상한 없음)':`, ${input.max}만원 이하`} 조건의 지역 참고 통계이며 개별 집 월세가 아닙니다.`,'국토교통부 실제 월세 통계');}
    else add('rent',`${prefix}지역 월세 정보 없음. 실거래 조회 자료가 없어 월세·보증금·거래 건수를 추정하지 않습니다.`,'월세 자료 미확인');
    if(!available.length)add('benefits',`${prefix}생활 편의성을 설명할 시설 근거가 부족합니다. 추가 조회와 현장 확인이 필요합니다.`,'근거 부족 안내');
    if(missing)add('checks',`${prefix}생활시설 ${missing}개 종류의 조회에 실패했습니다. 미조회 항목은 다시 확인해 주세요.`,'조회 상태');
    let noisePoint:import('./noise').NoisePoint|undefined,noiseResult:import('./noise').NoiseResult|undefined;
    try{const noise=await nearbyNoise(address.coordinates!);noiseResult=noise;noisePoint=noise.points[0];for(const point of noise.points.slice(0,2))add('checks',`${prefix}반경 1km 이내 공식 소음 측정 지점 ${point.name}(선택 주소에서 직선 약 ${Math.round(point.distanceMeters)}m)의 ${point.measuredPeriod} 자료: ${point.metrics.map(m=>`${m.label} ${m.db} dB(A)`).join(', ')}. 출처: ${point.source} (${point.sourceUrl}). 측정 지점의 과거 참고값으로, 이 집의 실제 소음·위험 등급이 아닙니다.`,'국가소음정보시스템 공식 측정자료');}catch{/* Missing or failed noise observations never become inferred noise values. */}
    if(input.addresses.length===1)for(const fact of await practicalEvidence(input,address,data.facilities,nearby,routes,noiseResult,data.rent)){add(fact.section,fact.text,fact.source);if(fact.expiresAt)evidence[evidence.length-1].expiresAt=fact.expiresAt;if(fact.summaryFacts)evidence[evidence.length-1].summaryFacts=fact.summaryFacts;}
    // 쉬운 말투 요약에 쓰는 생활 감각 숫자(조건과의 차이, 1년 환산, 하루 교통비, 소음 크기 예시)도 코드가 계산해 근거로 넘긴다.
    if(input.addresses.length===1)for(const text of easyFacts({wishes:input.wishes,rent:data.rent,noise:noiseResult,origin:address.coordinates!,routes,monthly:monthlyFor(input,address.id,routes)}))add('easy',text,'쉬운 설명 · 코드 계산');
    let safetyConfirmed=false;
    try{
      const {result}=await safetyData(address.coordinates!),text=safetyEvidenceText(result);
      if(text){
        safetyConfirmed=true;
        if(input.addresses.length===1)add('safety',`선택 주소 반경 1km 기준으로 생활안전지도 공식 범죄주의구간 참고 지도를 확인할 수 있습니다(${result.catalog.period}). 개별 사건 위치나 집의 안전·위험을 뜻하지 않으며 이미지 색상으로 구간 유무·위험도를 판독하지 않았습니다.`,'주소 카드 · '+safetyEvidenceSource+' · '+result.sourceUrl);
        else add('checks',prefix+text,safetyEvidenceSource);
      }
    }catch{/* Unavailable imagery cannot support a safety claim. */}
    if(input.addresses.length===1&&!safetyConfirmed)add('safety','현재 확인 가능한 주변 범죄주의구간 자료가 없습니다.','주소 카드 · 치안 미확인');
    // 주변 안전 인프라: 실제 위치가 확인된 경찰서·지구대·파출소만, 직선거리와(캐시에 있으면) 확인된 도보 시간. 점수·등급·안전 판단 없음.
    if(input.addresses.length===1){
      const infra=await safetyInfra(address.coordinates!).catch(()=>null);
      // 서울시 안심귀갓길(공식 정적 자료): 직선 최단거리만. 도보 시간·현재 운영 여부·안전 판단은 말하지 않는다.
      const seoul=isSeoulAddress(address.address),routes=seoul?nearbySafeRoutes(address.coordinates!,safeRouteRadius):null;
      add('safety',safetyInfraSummary(infra,''),'주소 카드 · 카카오 장소 검색(경찰서·지구대·파출소)');
      add('safety',safeRouteSummary({supported:seoul,result:routes,radius:input.radius})+(routes?.routes[0]?` 가장 가까운 경로는 ${routes.routes[0].name}${routes.routes[0].detail?`(${routes.routes[0].detail})`:''}입니다. ${safeRouteCaution}`:''),seoul&&routes?'주소 카드 · '+safeRouteSourceText(routes.source):'주소 카드 · 안심귀갓길 데이터 미지원 지역');
      if(infra?.status==='ok')for(const [kind,label] of safetyInfraKinds){const place=infra.places.find(p=>p.kind===kind);if(!place)continue;const walk=await cachedWalk(address.coordinates!,place.coordinates);
        add('safety',`가장 가까운 ${label}은 ${place.name}이며, ${walk?walkPhrase(walk):`직선 약 ${Math.round(place.distanceMeters)}m(직선거리 · 도보 시간 미확인)`}입니다.`,'주소 카드 · 카카오 장소 검색'+(walk?` · ${walk.provider==='tmap'?'TMAP':'카카오'} 확인된 도보 경로`:''));}
      add('safety',safetyInfraUnavailable[0].text+' '+safetyInfraCaution,'주소 카드 · 안전시설 자료 한계');
    }
  }
  if(input.addresses.length>1){add('overview','선택한 주소들의 같은 조건에서 조회된 시설·교통·월세 정보를 비교했습니다. 주소의 순위나 거주 적합성은 판단하지 않습니다.','공통 비교 조건');
    for(let c=0;c<facilityCategories.length;c++){if(all.every(d=>d.facilities[c].data))add('facilities',`${facilityCategories[c][1]}의 같은 반경 내 조회 건수는 ${input.addresses.map((a,i)=>`${a.address} ${all[i].facilities[c].data!.places.length}곳`).join(', ')}입니다. 검색에 반환된 건수 차이이며 지역의 우열을 의미하지 않습니다.`,'카카오 동일 조건 비교');}}
  add('checks','시설 종류나 개수만으로 소음·범죄·치안·안전 수준을 판단할 수 없습니다. 소음·채광·관리 상태·보행 동선은 현장에서 직접 확인해 주세요.','계약 전 확인 안내 · 실제 환경 판정 아님');
  add('checks','시설 운영시간, 실제 통학 시간대의 배차·환승, 관리비·보증금·계약 조건은 운영기관·중개인·계약서에서 추가 확인해 주세요.','계약 전 확인 안내');
  // 카카오 경로·도보는 저장 기한이 정해진 캐시가 아니라 요약할 때 실시간으로 확인한 값이다.
  // 요약에 유효기간을 붙이면 저장한 요약이 숨겨지거나 정리 작업에서 지워지므로, 대신 생성 시각(generatedAt)을 조회 기준으로 표시한다.
  return evidence.map(e=>{const {expiresAt,...fact}=e;void expiresAt;return fact;});
}
