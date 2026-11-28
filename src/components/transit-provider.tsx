'use client';
import {createContext,useCallback,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {usePathname} from 'next/navigation';
import {useApp} from './app-provider';
import {selectedIdFor,stationPrefix,useSelection} from './selection-provider';
import type {SummaryRequest} from '@/lib/ai-summary';
import {sortPaths,type RouteSort,type TransitStation,type TransitNearby,type TransitRoutes} from '@/lib/transit';
import {fetchTransitNearby,fetchTransitRoutes,cachedTransitRoutes,clearTransitNearby} from '@/lib/transit-client';
import {OdsayError} from '@/lib/odsay-data';
import {TmapError} from '@/lib/tmap';
type NearbyState={key:string;status:'loading'|'success'|'error';data?:TransitNearby;error?:string;code?:string};
type RouteState={key:string;status:'loading'|'success'|'error';data?:TransitRoutes;error?:string;code?:string};
const Context=createContext<{monthlyCalculation:SummaryRequest['monthlyCalculation'];setMonthlyCalculation:(value:SummaryRequest['monthlyCalculation'])=>void;nearby:NearbyState|null;stations:TransitStation[];showBus:boolean;showSubway:boolean;setShowBus:(v:boolean)=>void;setShowSubway:(v:boolean)=>void;retryNearby:()=>void;focusStationId:string|null;focusStation:(id:string|null)=>void;routes:RouteState|null;queryRoutes:()=>void;canRoute:boolean;routeSort:RouteSort;setRouteSort:(sort:RouteSort)=>void;selectedRoute:SelectedRoute|null;selectRoute:(direction:'outbound'|'inbound',id:string)=>void}>(null!);
// The route shown, used for the monthly fare and sent to the AI summary. Ids are the provider's own path ids.
export type SelectedRoute={addressId:string;destinationId:string;outboundId:string|null;inboundId:string|null};
export function TransitProvider({children}:{children:ReactNode}){
  const {data,selected,ready}=useApp();const pathname=usePathname();const [nearbyState,setNearbyState]=useState<NearbyState|null>(null);const [attempt,setAttempt]=useState(0);const [showBus,setShowBus]=useState(true);const [showSubway,setShowSubway]=useState(true);
  const {selectedPlaceId,selectPlace}=useSelection();const focusStationId=selectedIdFor(selectedPlaceId,stationPrefix);
  const focusStation=useCallback((id:string|null)=>selectPlace(current=>id!==null?stationPrefix+id:current?.startsWith(stationPrefix)?null:current),[selectPlace]);
  const [monthlyCalculation,setMonthlyCalculation]=useState<SummaryRequest['monthlyCalculation']>();
  const [routeState,setRouteState]=useState<RouteState|null>(null);const routeController=useRef<AbortController|null>(null);
  const origin=selected?.source==='kakao'?selected.coordinates:null;const destination=data.destinationLocation?.source==='kakao'?data.destinationLocation.coordinates:null;
  const originKey=origin?`${selected!.id}|${origin.lat}|${origin.lng}|${data.radius}`:'';
  const routeKey=origin&&destination?`${selected!.id}|${origin.lat}|${origin.lng}|${data.destinationLocation!.id}|${destination.lat}|${destination.lng}`:'';
  const active=pathname==='/'||pathname==='/explore';
  useEffect(()=>{
    if(!ready||!origin||!active)return;
    const controller=new AbortController();setNearbyState({key:originKey,status:'loading'});
    fetchTransitNearby(origin,data.radius,controller.signal).then(result=>{if(!controller.signal.aborted)setNearbyState({key:originKey,status:'success',data:result});})
      .catch(error=>{if(!controller.signal.aborted)setNearbyState({key:originKey,status:'error',error:error instanceof Error?error.message:'정류장을 조회하지 못했습니다.',code:error instanceof OdsayError?error.code:undefined});});
    return()=>controller.abort();
  },[ready,originKey,origin?.lat,origin?.lng,data.radius,active,attempt]);
  useEffect(()=>{routeController.current?.abort();if(!origin||!destination){setRouteState(null);return;}const hit=cachedTransitRoutes(origin,destination);setRouteState(hit?{key:routeKey,status:'success',data:hit}:null);},[routeKey]);useEffect(()=>()=>routeController.current?.abort(),[]);
  useEffect(()=>{const expires=routeState?.data?.expiresAt;if(!expires)return;const timer=setTimeout(()=>setRouteState(null),Math.max(0,Date.parse(expires)-Date.now()));return()=>clearTimeout(timer);},[routeState]);
  const queryRoutes=()=>{
    if(!origin||!destination)return;routeController.current?.abort();const controller=new AbortController();routeController.current=controller;setRouteState({key:routeKey,status:'loading'});
    fetchTransitRoutes(origin,destination,controller.signal).then(result=>{if(!controller.signal.aborted)setRouteState({key:routeKey,status:'success',data:result});})
      .catch(error=>{if(!controller.signal.aborted)setRouteState({key:routeKey,status:'error',error:error instanceof Error?error.message:'경로를 조회하지 못했습니다.',code:error instanceof OdsayError||error instanceof TmapError?error.code:undefined});});
  };
  const nearby=originKey&&nearbyState?.key===originKey?nearbyState:null;
  const stations=useMemo(()=>nearby?.data?.stations.filter(s=>s.kind==='bus'?showBus:showSubway)??[],[nearby,showBus,showSubway]);
  // Bus/subway filters OFF or a reload hide the stop, so its selection is released.
  useEffect(()=>{if(focusStationId&&!stations.some(s=>s.id===focusStationId))focusStation(null);},[focusStationId,stations,focusStation]);
  const routes=routeKey&&routeState?.key===routeKey?routeState:null;
  // Sorting only reorders the cached response; it never triggers another provider call.
  const [routeSort,setSort]=useState<RouteSort>('time');const [picked,setPicked]=useState<{key:string;outboundId:string|null;inboundId:string|null}|null>(null);
  const top=(sort:RouteSort)=>({outboundId:sortPaths(routes?.data?.outbound.paths??[],sort)[0]?.id??null,inboundId:sortPaths(routes?.data?.inbound.paths??[],sort)[0]?.id??null});
  const dataKey=routes?.data?routeKey+'|'+routes.data.fetchedAt:'';
  const current=picked?.key===dataKey?picked:dataKey?{key:dataKey,...top(routeSort)}:null;
  const setRouteSort=useCallback((sort:RouteSort)=>{setSort(sort);setPicked(dataKey?{key:dataKey,...top(sort)}:null);},[dataKey,routes?.data]);
  const selectRoute=useCallback((direction:'outbound'|'inbound',id:string)=>setPicked(p=>{const base=p?.key===dataKey?p:{key:dataKey,...top(routeSort)};return {...base,[direction==='outbound'?'outboundId':'inboundId']:id};}),[dataKey,routeSort,routes?.data]);
  const selectedRoute=useMemo(()=>current&&selected&&data.destinationLocation?{addressId:selected.id,destinationId:data.destinationLocation.id,outboundId:current.outboundId,inboundId:current.inboundId}:null,[current?.key,current?.outboundId,current?.inboundId,selected?.id,data.destinationLocation?.id]);
  return <Context.Provider value={{monthlyCalculation:monthlyCalculation?.addressId===selected?.id&&monthlyCalculation?.destinationId===data.destinationLocation?.id?monthlyCalculation:undefined,setMonthlyCalculation,nearby,stations,showBus,showSubway,setShowBus,setShowSubway,retryNearby:()=>{if(origin)clearTransitNearby(origin,data.radius);setAttempt(v=>v+1);},focusStationId,focusStation,routes,queryRoutes,canRoute:Boolean(routeKey),routeSort,setRouteSort,selectedRoute,selectRoute}}>{children}</Context.Provider>;
}
export const useTransit=()=>useContext(Context);
