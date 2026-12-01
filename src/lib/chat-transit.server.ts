import {searchRadius} from './facilities';
import snapshot from '@/data/seoul-bus-routes.json';
import type {Evidence,SummaryRequest} from './ai-summary';
import type {TransitDirection,TransitNearby,TransitStation} from './transit';
import {RouteError} from './kakao-route';
import {nearbyStations} from './nearby-stations.server';
import {cachedTransitDirection,transitBlocked,transitDirection,type TransitProvider} from './transit-route.server';
import {busKind,sortRoutes,validArsId} from './bus-routes';
import {matchDestination,transitIntent} from './chat-transit';

// 챗봇 대중교통 조회: 새 외부 API 없이 기존 조회 함수만 쓴다.
// - 주변 정류장·역: nearbyStations(카카오 SW8 + 서울시 공식 정류소 자료, 1분 캐시·중복 요청 공유)
// - 경로: transitDirection(30분 메모리 캐시 → 카카오 → ODsay, 진행 중 요청 공유, 하루 호출 한도) · 가는 편만
// - 버스 노선 번호: 서울시 노선별 정류소 공식 스냅숏(외부 호출 없음)
export type TransitChatContext={evidence:Evidence[];nearby:TransitNearby|null;routeChecked:boolean;clarify?:string};
/** 경로를 이 모듈이 확인했을 때 지워도 되는 기존 '경로 미확인' 근거(같은 내용을 중복·모순되게 주지 않도록). */
export const routeUnknownSources=new Set(['경로·요금 자료 미확인','주소 카드 · 목적지 경로 미확인']);
const routeOnly=()=>process.env.NEXT_PUBLIC_TRANSIT_ROUTE_PROVIDER==='odsay'?'odsay' as const:undefined;// 교통 탭과 같은 캐시 키
const providerName=(p:TransitProvider)=>p==='kakao'?'카카오':'ODsay';
const stops=snapshot.stops as Record<string,number[]>;
const asOf=`${snapshot.source.asOf.slice(0,4)}.${snapshot.source.asOf.slice(4,6)}.${snapshot.source.asOf.slice(6)}`;

function stationFacts(nearby:TransitNearby,radius:number):string[]{
  const facts:string[]=[];
  for(const kind of ['subway','bus'] as const){
    const label=kind==='bus'?'버스정류장':'지하철역',state=nearby.sources?.[kind],list=nearby.stations.filter(s=>s.kind===kind).slice(0,2);
    if(state&&!['ok','empty','partial'].includes(state.status)){facts.push(`${label} 조회 상태: ${state.status==='rate_limited'?'API 호출 한도 초과':state.status==='unsupported'?'이 지역 미지원':'조회 실패'} · ${state.message} 정류장·역이 없다는 뜻은 아닙니다.`);continue;}
    if(!list.length){facts.push(`선택한 집 반경 ${radius}m 안에서 조회된 ${label}이 없습니다(조회 결과 없음). 반경 밖 정류장·역은 포함하지 않았습니다.`);continue;}
    for(const s of list)facts.push(kind==='bus'?busFact(s):`지하철역 ${s.name}${s.lineName?`(${s.lineName})`:''}: 선택한 집에서 직선 약 ${Math.round(s.distanceMeters)}m(역 대표 위치 기준 직선거리이며 도보 거리·출입구까지 거리가 아님).`);
  }
  return facts;
}
function busFact(s:TransitStation){
  const ids=validArsId(s.arsId)?stops[s.arsId]??[]:[],routes=sortRoutes(ids.map(i=>{const name=snapshot.routes[i];return {name,kind:busKind(name)};})).map(r=>r.name);
  const shown=routes.slice(0,10),more=routes.length-shown.length;
  return `버스정류장 ${s.name}: 선택한 집에서 직선 약 ${Math.round(s.distanceMeters)}m(직선거리이며 도보 거리 아님).${routes.length?` 정차 노선 ${shown.join(', ')}${more>0?` 외 ${more}개`:''}(서울시 버스노선별 정류소 정보 기준일 ${asOf} · 실시간 운행 정보 아님).`:' 정차 노선 정보는 확인되지 않았습니다.'}`;
}
function routeFact(destination:string,provider:TransitProvider,direction:TransitDirection):string{
  if(direction.status==='no_route')return `${destination}까지 대중교통 경로 조회 결과 없음(${providerName(provider)}): ${direction.message??'제공사가 경로를 찾지 못했습니다.'} 경로가 없다고 단정하지 않으며 교통 탭에서 다시 확인할 수 있습니다.`;
  if(direction.status!=='ok'||!direction.paths.length)return `${destination}까지 대중교통 경로 조회 실패: ${direction.message??'경로 응답을 확인하지 못했습니다.'} 임의 경로를 만들지 않습니다. 교통 탭의 주요 장소 경로에서 확인해 주세요.`;
  const path=[...direction.paths].sort((a,b)=>(a.minutes??Infinity)-(b.minutes??Infinity))[0];
  const rides=path.legs.filter(l=>l.mode!=='walk'),modes=[...new Set(rides.map(l=>l.mode==='bus'?'버스':'지하철'))];
  const steps=rides.map(l=>`${l.mode==='bus'?'버스':'지하철'} ${l.lines.length?l.lines.join(' 또는 '):'노선 정보 없음'}`);
  return `대중교통 경로 조회 결과(가는 편 · ${providerName(provider)} 경로 응답): 선택한 집 → ${destination}. 조회된 경로 ${direction.paths.length}개 중 가장 짧은 경로의 예상 소요 시간 ${path.minutes===null?'정보 없음':path.minutes+'분'}, 환승 ${path.transfers===null?'정보 없음':path.transfers+'회'}, 편도 요금 ${path.fare===null?'정보 없음':path.fare.toLocaleString('ko-KR')+'원'}. 이동 수단: ${modes.length?modes.join(' + '):'정보 없음'}.${steps.length?` 경로: ${steps.join(' → ')}.`:''} 실시간 교통·배차 상황을 반영하지 않은 조회 결과이며 실제 시간은 달라질 수 있습니다.`;
}
function routeErrorFact(destination:string,error:unknown,kakaoQuota:boolean){
  // 카카오가 한도 초과이고 대체(ODsay) 키가 없으면 KAKAO_UNAVAILABLE로 오므로, 그날 카카오 차단 여부로 한도 초과를 구분한다.
  const code=error instanceof RouteError?(error.code==='KAKAO_UNAVAILABLE'&&kakaoQuota?'QUOTA':error.code):'';
  if(code==='QUOTA')return `${destination}까지 대중교통 경로: API 호출 한도 초과로 이번에는 조회하지 않았습니다. 자동으로 다시 시도하지 않습니다. 나중에 교통 탭의 주요 장소 경로에서 확인해 주세요.`;
  if(['KAKAO_UNAVAILABLE','CONFIG','AUTH'].includes(code))return `${destination}까지 대중교통 경로: 현재 서버에서 대중교통 경로 API를 사용할 수 없어 경로 미지원 상태입니다(설정·권한). 임의 경로를 만들지 않습니다.`;
  return `${destination}까지 대중교통 경로: API 오류로 조회에 실패했습니다. 임의 경로를 만들지 않습니다. 교통 탭의 주요 장소 경로에서 다시 확인해 주세요.`;
}

/** 교통 질문일 때만 필요한 조회를 한다. 교통 질문이 아니면 null(외부 호출 없음). */
export async function transitChatContext(input:SummaryRequest,question:string):Promise<TransitChatContext|null>{
  const ask=transitIntent(question);if(!ask)return null;
  const address=input.addresses[0],origin=address.coordinates!,destination=input.destination,evidence:Evidence[]=[];
  const add=(section:Evidence['section'],text:string,source:string)=>evidence.push({id:'tr'+(evidence.length+1),section,text,source});
  let nearby:TransitNearby|null=null,routeChecked=false;
  if(ask.route){
    const match=matchDestination(question,ask.target,destination?{label:destination.label,address:destination.address}:null);
    if(match==='ambiguous')return {evidence:[],nearby:null,routeChecked:false,clarify:`${ask.target?`‘${ask.target}’은(는) 등록된 주요 장소와 같은 곳인지 확인할 수 없어 경로를 조회하지 않았어요.`:'어느 곳까지의 경로인지 확인할 수 없어 조회하지 않았어요.'} 등록된 ‘${destination!.label}’까지의 대중교통 경로를 알려 드릴까요? 다른 장소라면 교통 탭에서 주요 장소로 등록해 주세요.`};
    routeChecked=true;
    if(match==='none')add('commute','등록된 주요 장소가 없어 대중교통 경로는 아직 조회하지 않았습니다. 교통 탭에서 학교·직장 같은 주요 장소를 등록하면 경로·환승·요금을 확인할 수 있습니다.','경로 조회 안 함 · 주요 장소 미등록');
    else{const label=destination!.label;
      try{const {provider,direction}=await transitDirection(origin,destination!.coordinates!,{only:routeOnly()});add('commute',routeFact(label,provider,direction),`${providerName(provider)} 대중교통 경로(가는 편 · 30분 캐시 포함)`);}
      catch(error){add('commute',routeErrorFact(label,error,await transitBlocked('kakao').catch(()=>false)),'대중교통 경로 조회 상태');}
    }
  }else if(ask.overview&&destination?.coordinates){
    // 종합 질문은 경로를 새로 부르지 않는다: 이미 조회해 둔 결과(캐시)만 쓴다.
    const hit=cachedTransitDirection(origin,destination.coordinates,{only:routeOnly()});
    if(hit){routeChecked=true;add('commute',routeFact(destination.label,hit.provider,hit.direction),`${providerName(hit.provider)} 대중교통 경로(가는 편 · 캐시)`);}
  }
  if(ask.stations){
    nearby=await nearbyStations(origin,searchRadius);  // 교통 탭과 같은 2km
    if(!ask.overview)for(const text of stationFacts(nearby,searchRadius))add('accessibility',text,'카카오 지하철역 검색·서울시 공식 정류소 위치');
  }
  return {evidence,nearby,routeChecked};
}
