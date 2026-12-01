'use client';
import type {Coordinates} from './demo-data';
import type {TransitDirection,TransitNearby,TransitRoutes} from './transit';
import {OdsayError,parseOdsayBody,normalizeDirection,normalizeStations} from './odsay-data';
import {cachedTransit,readTransitCache} from './transit-cache';
import {cachedRoutes,fetchRoutes} from './route-client';
import {RouteError} from './kakao-route';
import {fetchPublicNearby,clearPublicNearby} from './nearby-stations-client';
export const clearTransitNearby=clearPublicNearby;
export const routeProvider=process.env.NEXT_PUBLIC_TRANSIT_ROUTE_PROVIDER==='odsay'?'odsay':'kakao';
export const transitMode=process.env.NEXT_PUBLIC_TRANSIT_MODE==='web'?'web':'server';
async function webCall(endpoint:'pointSearch'|'searchPubTransPathT',params:Record<string,string>,signal:AbortSignal){return cachedTransit('web:'+endpoint+':'+new URLSearchParams(params),async()=>{
  const key=process.env.NEXT_PUBLIC_ODSAY_WEB_API_KEY?.trim();if(!key)throw new OdsayError('CONFIG',503,'ODsay Web 키 설정이 필요합니다.');
  const url=new URL(`https://api.odsay.com/v1/api/${endpoint}`);url.search=new URLSearchParams({...params,apiKey:key,output:'json',lang:'0'}).toString();
  let response:Response;
  try{response=await fetch(url,{signal:AbortSignal.timeout(15000)});}catch{throw new OdsayError('NETWORK',502,'ODsay 브라우저 호출에 실패했습니다. 네트워크·등록 URI·CORS 설정을 확인해 주세요.');}
  if(!response.ok)throw new OdsayError(response.status===429?'QUOTA':'UPSTREAM',response.status===429?429:502,'대중교통 제공사 요청을 처리하지 못했습니다.');
  let body;try{body=await response.json();}catch{throw new OdsayError('UPSTREAM',502,'대중교통 응답을 읽지 못했습니다.');}return {...parseOdsayBody(body,'web'),fetchedAt:new Date().toISOString()};
},signal);}
async function serverResponse<T>(path:string,options:RequestInit):Promise<T>{const response=await fetch(path,options);const body=await response.json();if(!response.ok)throw new OdsayError(body.code??'UPSTREAM',response.status,body.error??'대중교통 조회에 실패했습니다.');return body;}
const routeCacheKey=(origin:Coordinates,destination:Coordinates)=>'routes:'+transitMode+':'+JSON.stringify([origin.lat,origin.lng,destination.lat,destination.lng]);
export const cachedTransitRoutes=(origin:Coordinates,destination:Coordinates)=>routeProvider==='kakao'?cachedRoutes(origin,destination)??readTransitCache<TransitRoutes>(routeCacheKey(origin,destination)):readTransitCache<TransitRoutes>(routeCacheKey(origin,destination));
export const fetchTransitNearby=fetchPublicNearby;
export async function fetchOdsayNearby(origin:Coordinates,radius:number,signal:AbortSignal):Promise<TransitNearby>{return cachedTransit('nearby:'+transitMode+':'+JSON.stringify([origin.lat,origin.lng,radius]),async()=>{
  if(transitMode==='server')return serverResponse<TransitNearby>('/api/transit/odsay-nearby?'+new URLSearchParams({lat:String(origin.lat),lng:String(origin.lng),radius:String(radius)}),{signal:AbortSignal.timeout(15000)});
  const {result,fetchedAt}=await webCall('pointSearch',{x:String(origin.lng),y:String(origin.lat),radius:String(radius),stationClass:'1:2'},new AbortController().signal);
  return {provider:'odsay',origin,radius,stations:normalizeStations(result,origin,radius),fetchedAt};
},signal);}
/** 카카오 → ODsay 자동 전환. 서버가 카카오를 쓸 수 없고(한도·키/권한) 서버용 ODsay 키도 없다고 알릴 때만, Web 키가 있으면 브라우저에서 ODsay로 대신 조회한다. */
export async function fetchTransitRoutes(origin:Coordinates,destination:Coordinates,signal:AbortSignal):Promise<TransitRoutes>{
  if(routeProvider!=='kakao')return fetchOdsayRoutes(origin,destination,signal);
  try{return await fetchRoutes(origin,destination,signal);}
  catch(error){if(error instanceof RouteError&&error.code==='KAKAO_UNAVAILABLE'&&transitMode==='web'&&process.env.NEXT_PUBLIC_ODSAY_WEB_API_KEY?.trim())return odsayWebFallback(origin,destination,signal);throw error;}
}
async function odsayAllowance(action:'reserve'|'block'){const response=await fetch('/api/routes/transit/odsay-allowance',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(action==='reserve'?{action,calls:2}:{action})}).catch(()=>null);return !!response?.ok&&(await response.json().catch(()=>null))?.allowed===true;}
/** Browser ODsay fallback: shares the tab cache with ODsay mode, reserves 2 calls (가는 편·오는 편) under the server's ODsay daily cap first, and reports an ODsay limit response so nobody calls it again today. */
function odsayWebFallback(origin:Coordinates,destination:Coordinates,signal:AbortSignal){return cachedTransit(routeCacheKey(origin,destination),async()=>{
  if(!await odsayAllowance('reserve'))throw new OdsayError('QUOTA',429,'카카오 대중교통 한도에 도달했고 대체 경로(ODsay)도 오늘 호출 한도에 도달해 새 경로를 조회하지 않습니다.');
  try{return await odsayWebRoutes(origin,destination);}catch(error){if(error instanceof OdsayError&&error.code==='QUOTA')await odsayAllowance('block');throw error;}
},signal);}
export async function fetchOdsayRoutes(origin:Coordinates,destination:Coordinates,signal:AbortSignal):Promise<TransitRoutes>{return cachedTransit(routeCacheKey(origin,destination),async()=>{
  if(transitMode==='server')return serverResponse<TransitRoutes>('/api/transit/routes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({origin,destination}),signal:AbortSignal.timeout(30000)});
  return odsayWebRoutes(origin,destination);
},signal);}
async function odsayWebRoutes(origin:Coordinates,destination:Coordinates):Promise<TransitRoutes>{
  const sharedSignal=new AbortController().signal;
  const observedTimes:string[]=[];
  const direction=async(start:Coordinates,end:Coordinates):Promise<TransitDirection>=>{try{const {result,emptyCode,fetchedAt}=await webCall('searchPubTransPathT',{SX:String(start.lng),SY:String(start.lat),EX:String(end.lng),EY:String(end.lat),OPT:'0',SearchType:'0',SearchPathType:'0'},sharedSignal);observedTimes.push(fetchedAt);return normalizeDirection(result,emptyCode);}catch(error){return {status:'error',paths:[],code:error instanceof OdsayError?error.code:'UPSTREAM',message:error instanceof Error?error.message:'경로를 조회하지 못했습니다.'};}};
  const outbound=await direction(origin,destination);if(outbound.code==='QUOTA')throw new OdsayError('QUOTA',429,outbound.message!);const inbound=await direction(destination,origin);
  if(outbound.status==='error'&&inbound.status==='error')throw new OdsayError(outbound.code??'UPSTREAM',502,outbound.message??'경로를 조회하지 못했습니다.');
  return {provider:'odsay',origin,destination,outbound,inbound,fetchedAt:observedTimes.sort()[0]??new Date().toISOString()};
}
