'use client';
import {createContext,useCallback,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {usePathname} from 'next/navigation';
import {useApp} from './app-provider';
import {searchRadius} from '@/lib/facilities';
import {isWorkspacePath} from '@/lib/workspace';
import {selectedIdFor,stationPrefix,useSelection} from './selection-provider';
import type {SummaryRequest} from '@/lib/ai-summary';
import type {TransitStation,TransitNearby,TransitRoutes} from '@/lib/transit';
import {fetchTransitNearby,fetchTransitRoutes,cachedTransitRoutes,clearTransitNearby} from '@/lib/transit-client';
import {OdsayError} from '@/lib/odsay-data';
import {RouteError} from '@/lib/kakao-route';
type NearbyState={key:string;status:'loading'|'success'|'error';data?:TransitNearby;error?:string;code?:string};
type RouteState={key:string;status:'loading'|'success'|'error';data?:TransitRoutes;error?:string;code?:string};
type SelectedRoutes={outboundId:string|null;inboundId:string|null};
const Context=createContext<{selectedRoutes:SelectedRoutes;selectRoutes:(value:Partial<SelectedRoutes>)=>void;monthlyCalculation:SummaryRequest['monthlyCalculation'];setMonthlyCalculation:(value:SummaryRequest['monthlyCalculation'])=>void;nearby:NearbyState|null;stations:TransitStation[];allStations:TransitStation[];showBus:boolean;showSubway:boolean;setShowBus:(v:boolean)=>void;setShowSubway:(v:boolean)=>void;retryNearby:()=>void;focusStationId:string|null;focusStation:(id:string|null)=>void;routes:RouteState|null;queryRoutes:()=>void;canRoute:boolean}>(null!);
export function TransitProvider({children}:{children:ReactNode}){
  const {data,selected,ready}=useApp();const pathname=usePathname();const [nearbyState,setNearbyState]=useState<NearbyState|null>(null);const [attempt,setAttempt]=useState(0);const [showBus,setShowBus]=useState(true);const [showSubway,setShowSubway]=useState(true);
  const {selectedPlaceId,selectPlace}=useSelection();const focusStationId=selectedIdFor(selectedPlaceId,stationPrefix);
  const focusStation=useCallback((id:string|null)=>selectPlace(current=>id!==null?stationPrefix+id:current?.startsWith(stationPrefix)?null:current),[selectPlace]);
  const [monthlyCalculation,setMonthlyCalculation]=useState<SummaryRequest['monthlyCalculation']>();
  const [routeState,setRouteState]=useState<RouteState|null>(null);const routeController=useRef<AbortController|null>(null);
  const origin=selected?.source==='kakao'?selected.coordinates:null;const destination=data.destinationLocation?.source==='kakao'?data.destinationLocation.coordinates:null;
  const originKey=origin?`${selected!.id}|${origin.lat}|${origin.lng}|${searchRadius}`:'';
  const routeKey=origin&&destination?`${selected!.id}|${origin.lat}|${origin.lng}|${data.destinationLocation!.id}|${destination.lat}|${destination.lng}`:'';
  const [routeChoice,setRouteChoice]=useState<SelectedRoutes&{key:string}>({key:'',outboundId:null,inboundId:null});
  const selectedRoutes=routeChoice.key===routeKey?routeChoice:{outboundId:null,inboundId:null};
  const selectRoutes=useCallback((value:Partial<SelectedRoutes>)=>setRouteChoice(current=>({...current,...(current.key===routeKey?{}:{outboundId:null,inboundId:null}),...value,key:routeKey})),[routeKey]);
  useEffect(()=>setMonthlyCalculation(undefined),[routeKey]);
  const active=isWorkspacePath(pathname);
  useEffect(()=>{
    if(!ready||!origin||!active)return;
    const controller=new AbortController();setNearbyState({key:originKey,status:'loading'});
    fetchTransitNearby(origin,searchRadius,controller.signal).then(result=>{if(!controller.signal.aborted)setNearbyState({key:originKey,status:'success',data:result});})
      .catch(error=>{if(!controller.signal.aborted)setNearbyState({key:originKey,status:'error',error:error instanceof Error?error.message:'정류장을 조회하지 못했습니다.',code:error instanceof OdsayError?error.code:undefined});});
    return()=>controller.abort();
  },[ready,originKey,origin?.lat,origin?.lng,active,attempt]);
  useEffect(()=>{routeController.current?.abort();if(!origin||!destination){setRouteState(null);return;}const hit=cachedTransitRoutes(origin,destination);setRouteState(hit?{key:routeKey,status:'success',data:hit}:null);},[routeKey]);useEffect(()=>()=>routeController.current?.abort(),[]);
  useEffect(()=>{const expires=routeState?.data?.expiresAt;if(!expires)return;const timer=setTimeout(()=>setRouteState(null),Math.max(0,Date.parse(expires)-Date.now()));return()=>clearTimeout(timer);},[routeState]);
  const queryRoutes=()=>{
    if(!origin||!destination)return;routeController.current?.abort();const controller=new AbortController();routeController.current=controller;setRouteState({key:routeKey,status:'loading'});
    fetchTransitRoutes(origin,destination,controller.signal).then(result=>{if(!controller.signal.aborted)setRouteState({key:routeKey,status:'success',data:result});})
      .catch(error=>{if(!controller.signal.aborted)setRouteState({key:routeKey,status:'error',error:error instanceof Error?error.message:'경로를 조회하지 못했습니다.',code:error instanceof OdsayError||error instanceof RouteError?error.code:undefined});});
  };
  const nearby=originKey&&nearbyState?.key===originKey?nearbyState:null;
  // 목록: 켜 둔 종류의 정류장·역을 가까운 순으로 (2km 안, 최대 30곳). 지도: 종류별 가장 가까운 2곳 + 목록에서 고른 곳.
  // 종류별로 가까운 30곳씩 고른다. 합쳐서 30곳만 남기면 버스정류장이 많은 곳에서 지하철역이 잘려 보이지 않는다.
  const allStations=useMemo(()=>{const within=(nearby?.data?.stations.filter(s=>(s.kind==='bus'?showBus:showSubway)&&s.distanceMeters<=data.radius)??[]).slice().sort((a,b)=>a.distanceMeters-b.distanceMeters);return [...within.filter(s=>s.kind==='bus').slice(0,30),...within.filter(s=>s.kind==='subway').slice(0,30)].sort((a,b)=>a.distanceMeters-b.distanceMeters);},[nearby,showBus,showSubway,data.radius]);
  const stations=useMemo(()=>allStations.filter(s=>allStations.filter(x=>x.kind===s.kind).indexOf(s)<2||s.id===focusStationId),[allStations,focusStationId]);
  // Bus/subway filters OFF or a reload hide the stop, so its selection is released.
  useEffect(()=>{if(focusStationId&&!allStations.some(s=>s.id===focusStationId))focusStation(null);},[focusStationId,allStations,focusStation]);
  const routes=routeKey&&routeState?.key===routeKey?routeState:null;
  return <Context.Provider value={{selectedRoutes,selectRoutes,monthlyCalculation:monthlyCalculation?.addressId===selected?.id&&monthlyCalculation?.destinationId===data.destinationLocation?.id?monthlyCalculation:undefined,setMonthlyCalculation,nearby,stations,allStations,showBus,showSubway,setShowBus,setShowSubway,retryNearby:()=>{if(origin)clearTransitNearby(origin,searchRadius);setAttempt(v=>v+1);},focusStationId,focusStation,routes,queryRoutes,canRoute:Boolean(routeKey)}}>{children}</Context.Provider>;
}
export const useTransit=()=>useContext(Context);
