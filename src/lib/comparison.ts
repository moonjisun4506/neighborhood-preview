'use client';
import type {AddressRecord,Coordinates} from './demo-data';
import {facilityCategories,nearestFacilities,searchRadius,type FacilityCategory,type FacilityResponse} from './facilities';
import {fetchTransitNearby,fetchTransitRoutes} from './transit-client';
import {routeFresh} from './kakao-route';
import {monthlyTransportCost,type TransitNearby,type TransitRoutes} from './transit';
import {noiseRadiusMeters,fixedNoiseResult,type NoiseResult} from './noise';
import {rentCacheTtl,type RentResult} from './rent';
import {cachedPublicNearby} from './nearby-stations-client';
import {transitCacheTtl} from './transit-cache';
export type ComparisonData={noise?:NoiseResult;noiseError?:string;facilities:{category?:FacilityCategory;label:string;response?:FacilityResponse;error?:string}[];nearby?:TransitNearby;transitError?:string;routes?:TransitRoutes;routeError?:string;rent?:RentResult;rentError?:string;unavailable?:string};
/** The comparison table and its summary use exactly the same straight-line representatives. */
export function comparisonFacilities(origin:Coordinates,facilities:ComparisonData['facilities']){
  return facilities.map(f=>({...f,place:!f.error&&f.category&&f.response?nearestFacilities(origin,f.response.places,f.category,searchRadius)[0]??null:null}));
}
export function comparisonStations(nearby:TransitNearby|undefined){
  return (['bus','subway'] as const).map(kind=>({kind,station:nearby?.stations.filter(s=>s.kind===kind&&Number.isFinite(s.distanceMeters)&&s.distanceMeters>=0&&s.distanceMeters<=searchRadius).sort((a,b)=>a.distanceMeters-b.distanceMeters)[0]}));
}
export type CompareOptions={radius:number;destination:AddressRecord|null;days:number;roundTrip:boolean;month:string;type:string;min:string;max:string};
export const comparisonParts=['facilities','nearby','routes','rent','noise'] as const;
export type ComparisonPart=typeof comparisonParts[number];
export type ComparisonRecord={identity:string;keys:Record<ComparisonPart,string>;expires:Partial<Record<ComparisonPart,number>>;result:ComparisonData};
export type ComparisonState={scope:string|null;started:boolean;type:string;records:Record<string,ComparisonRecord>};
export const emptyComparisonState=(scope:string|null):ComparisonState=>({scope,started:false,type:'sh',records:{}});
const identity=(address:AddressRecord)=>JSON.stringify([address.id,address.source,address.coordinates]);
export function comparisonKeys(address:AddressRecord,o:CompareOptions):Record<ComparisonPart,string>{
  const house=identity(address),destination=o.destination?.source==='kakao'?o.destination.coordinates:null;
  return {facilities:JSON.stringify([house,o.radius]),nearby:JSON.stringify([house,o.radius]),routes:JSON.stringify([house,destination]),rent:JSON.stringify([house,o.type,o.month,o.min,o.max]),noise:JSON.stringify([house,noiseRadiusMeters])};
}
export function comparisonRecord(state:ComparisonState,scope:string|null,address:AddressRecord){
  const record=state.records[address.id];return scope!==null&&state.scope===scope&&record?.identity===identity(address)?record:undefined;
}
export function comparisonChanges(record:ComparisonRecord|undefined,address:AddressRecord,o:CompareOptions,now=Date.now()):ComparisonPart[]{
  if(!record||record.identity!==identity(address))return [...comparisonParts];
  const keys=comparisonKeys(address,o);return comparisonParts.filter(part=>record.keys[part]!==keys[part]||(record.expires[part]!==undefined&&record.expires[part]!<=now));
}
export function comparisonResult(address:AddressRecord,o:CompareOptions,result:ComparisonData,parts:readonly ComparisonPart[],previous?:ComparisonRecord):ComparisonRecord{
  const currentKeys=comparisonKeys(address,o),keys={...(previous?.keys??currentKeys)},expires={...previous?.expires};
  for(const part of parts){keys[part]=currentKeys[part];delete expires[part];}
  if(parts.includes('nearby')&&result.nearby&&address.coordinates){const hit=cachedPublicNearby(address.coordinates,o.radius);if(hit)expires.nearby=hit.until;}
  if(parts.includes('routes')&&result.routes){const until=result.routes.expiresAt?Date.parse(result.routes.expiresAt):Date.parse(result.routes.fetchedAt)+transitCacheTtl;if(Number.isFinite(until))expires.routes=until;}
  if(parts.includes('rent')&&result.rent){const until=Date.parse(result.rent.retrievedAt)+rentCacheTtl;if(Number.isFinite(until))expires.rent=until;}
  return {identity:identity(address),keys,expires,result};
}
async function json<T>(url:string,signal:AbortSignal):Promise<T>{const response=await fetch(url,{signal});const body=await response.json();if(!response.ok)throw new Error(body.error??'조회 실패');return body;}
export async function compareAddress(address:AddressRecord,options:CompareOptions,signal:AbortSignal,previous?:ComparisonData,parts:readonly ComparisonPart[]=comparisonParts):Promise<ComparisonData>{
  signal.throwIfAborted();
  if(address.source!=='kakao'||!address.coordinates)return {facilities:[],unavailable:'실제 주소 좌표 미확인 · 주소를 다시 검색해 주세요.'};
  const origin=address.coordinates,result:ComparisonData={...previous,facilities:previous?.facilities??[]};
  if(parts.includes('facilities')){
    result.facilities=[];
    for(const [category,label] of facilityCategories){signal.throwIfAborted();try{const response=await json<FacilityResponse>('/api/facilities?'+new URLSearchParams({lat:String(origin.lat),lng:String(origin.lng),radius:String(options.radius),category}),signal);result.facilities.push({category,label,response});}catch(e){signal.throwIfAborted();result.facilities.push({category,label,error:e instanceof Error?e.message:'조회 실패'});}}
  }
  if(parts.includes('nearby')){delete result.nearby;delete result.transitError;signal.throwIfAborted();try{result.nearby=await fetchTransitNearby(origin,options.radius,signal);}catch(e){signal.throwIfAborted();result.transitError=e instanceof Error?e.message:'정류장 조회 실패';}}
  if(parts.includes('routes')){delete result.routes;delete result.routeError;signal.throwIfAborted();if(options.destination?.source==='kakao'&&options.destination.coordinates){try{result.routes=await fetchTransitRoutes(origin,options.destination.coordinates,signal);}catch(e){signal.throwIfAborted();result.routeError=e instanceof Error?e.message:'경로 조회 실패';}}else result.routeError='주요 장소를 먼저 검색·등록해 주세요.';}
  if(parts.includes('rent')){delete result.rent;delete result.rentError;signal.throwIfAborted();try{result.rent=await json<RentResult>('/api/rent?'+new URLSearchParams({lat:String(origin.lat),lng:String(origin.lng),month:options.month,type:options.type,minDeposit:options.min,maxDeposit:options.max}),signal);}catch(e){signal.throwIfAborted();result.rentError=e instanceof Error?e.message:'월세 조회 실패';}}
  if(parts.includes('noise')){delete result.noise;delete result.noiseError;signal.throwIfAborted();try{result.noise=fixedNoiseResult(origin,await json<NoiseResult>('/api/noise?'+new URLSearchParams({lat:String(origin.lat),lng:String(origin.lng),radius:String(noiseRadiusMeters)}),signal));}catch(e){signal.throwIfAborted();result.noiseError=e instanceof Error?e.message:'소음 조회 실패';}}
  signal.throwIfAborted();return result;
}
export function compareJourney(routes:TransitRoutes|undefined,days:number,roundTrip:boolean){if(routes?.expiresAt&&!routeFresh(routes))routes=undefined;const fastest=(paths:TransitRoutes['outbound']['paths'])=>[...paths].filter(p=>p.minutes!==null).sort((a,b)=>a.minutes!-b.minutes!)[0];const outbound=fastest(routes?.outbound.paths??[]),inbound=fastest(routes?.inbound.paths??[]);return {outbound,inbound,monthly:monthlyTransportCost(outbound?.fare,days,roundTrip)};}
