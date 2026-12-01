import type {Coordinates} from './demo-data';
import {validCoordinates,type TransitDirection,type TransitRoutes} from './transit';
import {RouteError,kakaoFailure,kakaoTransitDirection,kakaoWalk,routeTtl,type WalkingRoute} from './kakao-route';
// 카카오 경로는 요청할 때마다 실시간으로 부르고 DB·파일·로그에 저장하지 않는다.
// 같은 요청이 동시에 들어오면 한 번만 부르도록 진행 중인 요청만 공유한다.
const pending=new Map<string,Promise<unknown>>();
// 호출 한도 초과 응답을 받으면 그 API는 잠시 카카오를 다시 부르지 않는다(한도를 더 소모하지 않도록).
const quotaUntil=new Map<string,number>(),quotaPause=10*60*1000;
async function call(path:'publictraffic'|'walk',start:Coordinates,end:Coordinates):Promise<unknown>{
  const key=process.env.KAKAO_REST_API_KEY?.trim();if(!key)throw new RouteError('CONFIG',503,'서버의 카카오 REST 키 설정이 필요합니다.');
  if(Date.now()<(quotaUntil.get(path)??0))throw kakaoFailure(429,null);
  const id=JSON.stringify([path,start.lat,start.lng,end.lat,end.lng]);const existing=pending.get(id);if(existing)return existing;
  const task=(async()=>{
    const url=`https://dapi.kakao.com/v2/routing/${path}?`+new URLSearchParams({start_x:String(start.lng),start_y:String(start.lat),end_x:String(end.lng),end_y:String(end.lat)});
    let response:Response;
    try{response=await fetch(url,{headers:{Authorization:`KakaoAK ${key}`},cache:'no-store',signal:AbortSignal.timeout(10000)});}
    catch{throw new RouteError('NETWORK',502,'카카오 경로 연결이 지연되거나 실패했습니다. 잠시 후 다시 시도해 주세요.');}
    if(!response.ok){const failure=kakaoFailure(response.status,await response.json().catch(()=>null));if(failure.code==='QUOTA')quotaUntil.set(path,Date.now()+quotaPause);throw failure;}
    try{return await response.json();}catch{throw new RouteError('UPSTREAM',502,'카카오 경로 응답을 읽지 못했습니다.');}
  })().finally(()=>pending.delete(id));
  pending.set(id,task);return task;
}
export async function kakaoDirection(start:Coordinates,end:Coordinates):Promise<TransitDirection>{return kakaoTransitDirection(await call('publictraffic',start,end));}
export async function kakaoWalking(start:Coordinates,end:Coordinates):Promise<WalkingRoute>{return kakaoWalk(await call('walk',start,end),new Date().toISOString());}
/** 가는 편·오는 편을 따로 조회한다. 오는 편 요금이 가는 편과 같다고 가정하지 않는다. */
export async function kakaoRoutes(origin:Coordinates,destination:Coordinates):Promise<TransitRoutes>{
  const fetchedAt=new Date().toISOString();
  const outbound=await kakaoDirection(origin,destination);
  let inbound:TransitDirection;
  try{inbound=await kakaoDirection(destination,origin);}
  catch(error){inbound={status:'error',paths:[],code:error instanceof RouteError?error.code:'UPSTREAM',message:error instanceof Error?error.message:'오는 편 경로 조회 실패'};}
  return {provider:'kakao',origin,destination,outbound,inbound,fetchedAt,expiresAt:new Date(Date.parse(fetchedAt)+routeTtl).toISOString()};
}
export async function routeInput(request:Request){
  if(request.headers.get('origin')!==new URL(request.url).origin)throw new RouteError('ORIGIN',403,'같은 사이트에서만 경로를 요청할 수 있습니다.');
  let body;try{body=await request.json();}catch{throw new RouteError('INPUT',400,'출발지와 목적지 JSON을 확인해 주세요.');}
  const inKorea=(p:Coordinates)=>p.lat>=33&&p.lat<=39&&p.lng>=124&&p.lng<=132;
  if(!validCoordinates(body?.origin)||!validCoordinates(body?.destination)||!inKorea(body.origin)||!inKorea(body.destination))throw new RouteError('INPUT',400,'실제 출발지·목적지 좌표를 선택해 주세요.');
  return body as {origin:Coordinates;destination:Coordinates};
}
export function routeResponse(body:unknown,status=200){return Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});}
export function routeFailure(error:unknown){return routeResponse({code:error instanceof RouteError?error.code:'UPSTREAM',error:error instanceof RouteError?error.message:'경로 요청을 처리하지 못했습니다.'},error instanceof RouteError?error.status:502);}
