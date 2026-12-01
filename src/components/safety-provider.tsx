'use client';
import {createContext,useContext,useEffect,useMemo,useState,type ReactNode} from 'react';
import {usePathname} from 'next/navigation';
import {useApp} from './app-provider';
import {isWorkspacePath} from '@/lib/workspace';
import type {SafetyResult} from '@/lib/safety';
import type {SafetyRaster} from '@/lib/safety-raster';
import type {SafetyInfraKind,SafetyInfraResult} from '@/lib/safety-infra';
import {isSeoulAddress,type SafeRouteResult} from '@/lib/safe-routes';
type InfraState={key:string;status:'loading'|'done'|'error';result?:SafetyInfraResult};
type RouteState={key:string;status:'loading'|'done'|'error';result?:SafeRouteResult};
const routeCache=new Map<string,SafeRouteResult>();
// 안심귀갓길(서울 공식 정적 자료): 치안 탭을 열 때, 서울 주소일 때만 반경별로 한 번 조회한다. 외부 API 호출 없음.
function queryRoutes(key:string,lat:number,lng:number,radius:number){const hit=routeCache.get(key);if(hit)return Promise.resolve(hit);return fetch('/api/safety/routes?'+new URLSearchParams({lat:String(lat),lng:String(lng),radius:String(radius)})).then(async r=>{if(!r.ok)throw new Error('routes');const data=await r.json() as SafeRouteResult;if(routeCache.size>=50)routeCache.delete(routeCache.keys().next().value!);routeCache.set(key,data);return data;});}
const infraCache=new Map<string,{until:number;data:SafetyInfraResult}>(),infraPending=new Map<string,Promise<SafetyInfraResult>>();
// 주변 안전 인프라는 치안 탭을 열 때 한 번만 조회하고, 이 탭 메모리에 1시간 재사용한다.
function queryInfra(key:string,lat:number,lng:number){const hit=infraCache.get(key);if(hit&&hit.until>Date.now())return Promise.resolve(hit.data);if(infraPending.has(key))return infraPending.get(key)!;const task=fetch('/api/safety/infra?'+new URLSearchParams({lat:String(lat),lng:String(lng)})).then(async r=>{const data=await r.json();if(!r.ok||data.status!=='ok')throw new Error('infra');if(infraCache.size>=50)infraCache.delete(infraCache.keys().next().value!);infraCache.set(key,{until:Date.now()+60*60*1000,data});return data as SafetyInfraResult;}).finally(()=>infraPending.delete(key));infraPending.set(key,task);return task;}
type State={key:string;status:'loading'|'done'|'error';result?:SafetyResult};
const cache=new Map<string,{until:number;data:SafetyResult}>(),pending=new Map<string,Promise<SafetyResult>>();
function query(key:string,lat:number,lng:number){const hit=cache.get(key);if(hit&&hit.until>Date.now())return Promise.resolve(hit.data);if(pending.has(key))return pending.get(key)!;const task=fetch('/api/safety?'+new URLSearchParams({lat:String(lat),lng:String(lng)})).then(async r=>{if(!r.ok)throw new Error('query');const data:SafetyResult=await r.json();if(cache.size>=50)cache.delete(cache.keys().next().value!);cache.set(key,{until:Date.now()+(data.status==='available'?60*60*1000:60000),data});return data;}).finally(()=>pending.delete(key));pending.set(key,task);return task;}
const Context=createContext<{routes:RouteState|null;routesSupported:boolean;routeFocusId:string|null;focusRoute:(id:string|null)=>void;showRoutes:boolean;setShowRoutes:(value:boolean)=>void;infra:InfraState|null;infraFocusId:string|null;focusInfra:(id:string|null)=>void;infraKinds:SafetyInfraKind[];toggleInfraKind:(kind:SafetyInfraKind)=>void;state:State|null;visible:boolean;setVisible:(value:boolean)=>void;layerError:boolean;setLayerError:(value:boolean)=>void;raster:SafetyRaster|null;setRaster:(value:SafetyRaster|null)=>void;activate:()=>void;retry:()=>void}>(null!);
export function SafetyProvider({children}:{children:ReactNode}){
  const {selected,ready,data}=useApp(),path=usePathname();const origin=selected?.source==='kakao'?selected.coordinates:null,key=origin?`${selected!.id}|${origin.lat}|${origin.lng}|1000`:'';
  const routesSupported=isSeoulAddress(selected?.address),routeKey=key&&routesSupported?`${key}|${data.radius}`:'';
  const [routes,setRoutes]=useState<RouteState|null>(null),[routeFocusId,focusRoute]=useState<string|null>(null),[showRoutes,setShowRoutes]=useState(true);
  const [infra,setInfra]=useState<InfraState|null>(null),[infraFocusId,focusInfra]=useState<string|null>(null),[infraKinds,setInfraKinds]=useState<SafetyInfraKind[]>(['police','patrol']);
  const [state,setState]=useState<State|null>(null),[visible,setVisible]=useState(false),[layerError,setLayerError]=useState(false),[raster,setRaster]=useState<SafetyRaster|null>(null),[requested,setRequested]=useState(false),[attempt,setAttempt]=useState(0);const active=isWorkspacePath(path);
  useEffect(()=>{setVisible(false);setLayerError(false);setRaster(null);focusInfra(null);focusRoute(null);},[key]);
  useEffect(()=>{focusRoute(null);},[data.radius]);
  useEffect(()=>{if(!ready||!origin||!active||!requested||!routeKey)return;let live=true;setRoutes({key:routeKey,status:'loading'});queryRoutes(routeKey,origin.lat,origin.lng,data.radius).then(result=>{if(live)setRoutes({key:routeKey,status:'done',result});}).catch(()=>{if(live)setRoutes({key:routeKey,status:'error'});});return()=>{live=false;};},[ready,routeKey,active,requested,attempt]);
  useEffect(()=>{if(!ready||!origin||!active||!requested)return;let live=true;setInfra({key,status:'loading'});queryInfra(key,origin.lat,origin.lng).then(result=>{if(live)setInfra({key,status:'done',result});}).catch(()=>{if(live)setInfra({key,status:'error'});});return()=>{live=false;};},[ready,key,active,requested,attempt]);
  useEffect(()=>{if(!ready||!origin||!active||!requested)return;let live=true;setState({key,status:'loading'});query(key,origin.lat,origin.lng).then(result=>{if(live)setState({key,status:'done',result});}).catch(()=>{if(live)setState({key,status:'error'});});return()=>{live=false;};},[ready,key,active,requested,attempt]);
  const current=useMemo(()=>key&&state?.key===key?state:null,[key,state]),currentInfra=useMemo(()=>key&&infra?.key===key?infra:null,[key,infra]),currentRoutes=useMemo(()=>routeKey&&routes?.key===routeKey?routes:null,[routeKey,routes]);
  return <Context.Provider value={{routes:currentRoutes,routesSupported,routeFocusId,focusRoute,showRoutes,setShowRoutes,infra:currentInfra,infraFocusId,focusInfra,infraKinds,toggleInfraKind:kind=>{const on=infraKinds.includes(kind);if(on&&currentInfra?.result?.places.find(p=>p.id===infraFocusId)?.kind===kind)focusInfra(null);setInfraKinds(on?infraKinds.filter(k=>k!==kind):[...infraKinds,kind]);},state:current,visible,setVisible,layerError,setLayerError,raster,setRaster,activate:()=>setRequested(true),retry:()=>{cache.delete(key);infraCache.delete(key);setLayerError(false);setRaster(null);setAttempt(n=>n+1);}}}>{children}</Context.Provider>;
}
export const useSafety=()=>useContext(Context);
