import type {Coordinates} from './demo-data';
import {straightLineDistance} from './facilities';
import {classifyPolice,safetyInfraRadius,safetyInfraSource,type SafetyInfraPlace,type SafetyInfraResult} from './safety-infra';
// 카카오 키워드 검색 3건(경찰서·지구대·파출소, 첫 페이지 15곳·거리순)만 부른다. 결과는 이 서버 메모리에 1시간만 두고 DB에 저장하지 않는다.
type Document={id:string;place_name:string;address_name:string;road_address_name:string;x:string;y:string;category_name:string;place_url?:string};
const queries=['경찰서','지구대','파출소'];
const cache=new Map<string,{until:number;value:SafetyInfraResult}>(),pending=new Map<string,Promise<SafetyInfraResult>>();
/** Pure: Kakao documents → confirmed police offices within the radius, nearest first. */
export function policePlaces(origin:Coordinates,documents:Document[]):SafetyInfraPlace[]{
  const seen=new Set<string>(),places:SafetyInfraPlace[]=[];
  for(const doc of documents){
    if(!doc?.id||seen.has(doc.id)||!doc.place_name)continue;const kind=classifyPolice(doc.place_name,doc.category_name??'');if(!kind)continue;
    const coordinates={lat:Number(doc.y),lng:Number(doc.x)};if(!Number.isFinite(coordinates.lat)||!Number.isFinite(coordinates.lng)||Math.abs(coordinates.lat)>90||Math.abs(coordinates.lng)>180)continue;
    const distanceMeters=straightLineDistance(origin,coordinates);if(distanceMeters>safetyInfraRadius)continue;
    const address=doc.road_address_name||doc.address_name;if(!address)continue;seen.add(doc.id);
    places.push({id:doc.id,name:doc.place_name,kind,address,coordinates,distanceMeters,...(doc.place_url&&/^https?:\/\/place\.map\.kakao\.com\/[0-9]+$/.test(doc.place_url)?{placeUrl:doc.place_url.replace(/^http:/,'https:')}:{})});
  }
  return places.sort((a,b)=>a.distanceMeters-b.distanceMeters||a.id.localeCompare(b.id));
}
export async function safetyInfra(origin:Coordinates):Promise<SafetyInfraResult>{
  const id=origin.lat+':'+origin.lng,hit=cache.get(id);if(hit&&hit.until>Date.now())return hit.value;
  const existing=pending.get(id);if(existing)return existing;
  const task=(async()=>{
    const base={origin,radius:safetyInfraRadius,fetchedAt:new Date().toISOString(),source:safetyInfraSource,limited:false};
    const key=process.env.KAKAO_REST_API_KEY?.trim();if(!key)return {...base,status:'error' as const,places:[],message:'시설 검색 서버 설정이 필요합니다.'};
    const results=await Promise.allSettled(queries.map(async query=>{
      const url=new URL('https://dapi.kakao.com/v2/local/search/keyword.json');
      url.search=new URLSearchParams({query,x:String(origin.lng),y:String(origin.lat),radius:String(safetyInfraRadius),sort:'distance',size:'15',page:'1'}).toString();
      const response=await fetch(url,{headers:{Authorization:`KakaoAK ${key}`},cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw new Error(String(response.status));const body=await response.json();if(!Array.isArray(body.documents))throw new Error('format');
      return {documents:body.documents as Document[],limited:body.meta?.is_end===false};
    }));
    const ok=results.filter((r):r is PromiseFulfilledResult<{documents:Document[];limited:boolean}>=>r.status==='fulfilled');
    const value:SafetyInfraResult=!ok.length?{...base,status:'error',places:[],message:'경찰서·지구대·파출소 정보를 조회하지 못했습니다.'}
      :{...base,status:'ok',places:policePlaces(origin,ok.flatMap(r=>r.value.documents)),limited:ok.some(r=>r.value.limited),...(ok.length<results.length?{message:'일부 검색이 실패해 성공한 검색 결과만 표시합니다.'}:{})};
    if(cache.size>=100)cache.delete(cache.keys().next().value!);cache.set(id,{until:Date.now()+(value.status==='ok'?60*60*1000:60*1000),value});return value;
  })().finally(()=>pending.delete(id));
  pending.set(id,task);return task;
}
