'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {useApp} from './app-provider';
import {loadKakaoMaps,type KakaoMaps,type KakaoMap,type Overlay} from '@/lib/kakao-maps';
import type {Coordinates} from '@/lib/demo-data';
import {useFacilities} from './facilities-provider';
import type {FacilityPlace} from '@/lib/facilities';
import {useTransit} from './transit-provider';
import {useNoise} from './noise-provider';
import {NoisePointDetails} from './noise-panel';
import {noiseDisclaimer} from '@/lib/noise';
import {useSafety} from './safety-provider';
import {inspectSafetyRaster} from '@/lib/safety-raster';
import {PlaceWalkingDetails} from './facility-walking';
import {safetyInfraKinds,safetyKindLabel} from '@/lib/safety-infra';
import {safeRouteStyle} from '@/lib/safe-routes';
import {BusRouteBadges} from './bus-route-badges';
import {facilityIcon,facilityShort,homeIcon,iconNode,noiseIcon,stationIcon} from '@/lib/zip-icons';
const fitNearMeters=1000,fitFarMeters=2000,fitMaxLevel=7;
export type MapLayers={facilities:boolean;stations:boolean;noise:boolean;safety:boolean};
export function AddressMap({layers,onOpenDetails}:{layers:MapLayers;onOpenDetails?:(view:'life'|'transit'|'noise')=>void}){
  const {data,selected,update,ready}=useApp();const container=useRef<HTMLDivElement>(null);const originLabel=useRef<()=>void>(()=>{});
  const {places:allPlaces,focusId,focus,loading:facilitiesLoading,enabled:enabledCategories}=useFacilities();
  const {stations:allStations,focusStationId,focusStation}=useTransit();
  const places=useMemo(()=>layers.facilities?allPlaces:[],[layers.facilities,allPlaces]);
  const stations=useMemo(()=>layers.stations?allStations:[],[layers.stations,allStations]);
  const noise=useNoise();const noisePoints=useMemo(()=>layers.noise&&noise.visible?noise.state?.result?.points??[]:[],[layers.noise,noise.visible,noise.state?.result]);const focusedNoise=noisePoints.find(p=>p.id===noise.focusId);
  const safety=useSafety();const safetyResult=safety.state?.result;
  const live=useRef({data,update,selected});live.current={data,update,selected};
  const map=useRef<KakaoMap|null>(null);const sdk=useRef<KakaoMaps|null>(null);const marker=useRef<Overlay|null>(null);
  const [loaded,setLoaded]=useState(false);const [idleTick,setIdleTick]=useState(0);const [error,setError]=useState('');const [attempt,setAttempt]=useState(0);const [level,setLevel]=useState(4);
  const [markerPosition,setMarkerPosition]=useState<Coordinates|null>(null);
  const viewportCenter=useRef<Coordinates|null>(null);
  const coordinate=selected?.source==='kakao'?selected.coordinates:null;
  useEffect(()=>{
    if(!ready||!container.current)return;
    let cancelled=false;let observer:ResizeObserver|undefined;let onIdle:(()=>void)|undefined;let currentMap:KakaoMap|undefined;let maps:KakaoMaps|undefined;let resizeFrame=0;
    setLoaded(false);setError('');
    loadKakaoMaps().then(api=>{
      if(cancelled||!container.current)return;
      maps=api;sdk.current=api;const state=live.current;
      const position=state.selected?.source==='kakao'?(state.data.mapCenter??state.selected.coordinates):null;
      currentMap=new api.Map(container.current,{center:new api.LatLng(position?.lat??37.5665,position?.lng??126.9780),level:4});map.current=currentMap;
      const activeMap=currentMap;
      const initialCenter=activeMap.getCenter();viewportCenter.current={lat:initialCenter.getLat(),lng:initialCenter.getLng()};
      let dimensions={width:container.current.clientWidth,height:container.current.clientHeight};let resizing=false;
      onIdle=()=>{
        if(cancelled||resizing||!container.current||container.current.clientWidth!==dimensions.width||container.current.clientHeight!==dimensions.height)return;
        const center=activeMap.getCenter();const next={lat:center.getLat(),lng:center.getLng()};viewportCenter.current=next;const previous=live.current.data.mapCenter;
        if(!previous||Math.abs(previous.lat-next.lat)>1e-8||Math.abs(previous.lng-next.lng)>1e-8)live.current.update({mapCenter:next});
        setLevel(activeMap.getLevel());setIdleTick(v=>v+1);
      };
      api.event.addListener(activeMap,'idle',onIdle);
      observer=new ResizeObserver(()=>{
        resizing=true;
        const relayout=()=>{if(!container.current||cancelled||!viewportCenter.current)return;const target=viewportCenter.current;activeMap.relayout();activeMap.setCenter(new api.LatLng(target.lat,target.lng));dimensions={width:container.current.clientWidth,height:container.current.clientHeight};};
        relayout();cancelAnimationFrame(resizeFrame);resizeFrame=requestAnimationFrame(()=>{relayout();resizing=false;onIdle?.();});
      });observer.observe(container.current);
      onIdle();setLoaded(true);
    }).catch(reason=>{if(!cancelled)setError(reason instanceof Error?reason.message:'지도를 불러오지 못했습니다.');});
    return()=>{cancelled=true;observer?.disconnect();cancelAnimationFrame(resizeFrame);if(currentMap&&maps&&onIdle)maps.event.removeListener(currentMap,'idle',onIdle);marker.current?.setMap(null);marker.current=null;map.current=null;sdk.current=null;};
  },[ready,attempt]);
  // Only selection changes move the viewport. Map idle events never write selectedId.
  useEffect(()=>{
    const api=sdk.current,activeMap=map.current;if(!loaded||!api||!activeMap)return;
    if(!coordinate){setMarkerPosition(null);return;}
    viewportCenter.current={lat:coordinate.lat,lng:coordinate.lng};const position=new api.LatLng(coordinate.lat,coordinate.lng);activeMap.setCenter(position);
    // 집은 my-area처럼 3D 집 아이콘으로 표시한다. 눌림은 아래 시설 아이콘으로 통과시킨다.
    const home=document.createElement('div');home.className='map-pin map-home';home.title='선택한 기준 주소';home.appendChild(iconNode(homeIcon,'집','map-icon map-icon-home'));
    const pin=new api.CustomOverlay({position,content:home,map:activeMap,yAnchor:.5,zIndex:10});marker.current=pin;
    setMarkerPosition({lat:coordinate.lat,lng:coordinate.lng});
    const label=document.createElement('div');label.className='kakao-origin-label';label.textContent=selected?.label??'선택한 기준 주소';
    const overlay=new api.CustomOverlay({position,content:label,map:activeMap,yAnchor:-1.3,zIndex:11});
    // 이름표는 처음(주소를 고르거나 화면에 돌아왔을 때)·⌂를 눌렀을 때 양옆으로 펼쳐졌다가 다시 말리며 사라진다.
    // 집 근처에 커서를 올리면(휴대폰은 집 근처를 탭하면) 다시 펼쳐진다. 집은 눌림을 통과시키므로 지도 이벤트로 거리를 잰다.
    let hideTimer=0,hovering=false;
    const show=(holdMs:number|null)=>{clearTimeout(hideTimer);label.classList.add('is-shown');if(holdMs!==null)hideTimer=window.setTimeout(()=>{if(!hovering)label.classList.remove('is-shown');},holdMs);};
    const nearHome=(point:{x:number;y:number})=>{const p=activeMap.getProjection().containerPointFromCoords(position);return Math.hypot(point.x-p.x,point.y-p.y)<=30;};
    const onMove=(e:{point:{x:number;y:number}})=>{const near=nearHome(e.point);if(near&&!hovering){hovering=true;show(null);}else if(!near&&hovering){hovering=false;show(300);}};
    const onTap=(e:{point:{x:number;y:number}})=>{if(nearHome(e.point))show(3000);};
    api.event.addListener(activeMap,'mousemove',onMove);api.event.addListener(activeMap,'click',onTap);
    const intro=requestAnimationFrame(()=>show(3000));originLabel.current=()=>show(3000);
    return()=>{cancelAnimationFrame(intro);clearTimeout(hideTimer);api.event.removeListener(activeMap,'mousemove',onMove);api.event.removeListener(activeMap,'click',onTap);originLabel.current=()=>{};pin.setMap(null);overlay.setMap(null);if(marker.current===pin)marker.current=null;};
  },[loaded,selected?.id,selected?.label,coordinate?.lat,coordinate?.lng]);
  /* ---------- 겹친 아이콘 처리: my-area(map.js)와 같은 방식 ----------
   * 화면에서 가까운 아이콘은 하나로 묶고(귀퉁이에 개수), 누르면 그 자리로 확대해 펼친다.
   * 더 확대할 수 없으면 그 자리에서 동그랗게 둘러 펼친다. 확대·이동이 끝날 때마다 다시 묶는다. */
  type Pin={key:string;kind:'facility'|'station';id:string;category?:FacilityPlace['category'];stationKind?:'bus'|'subway';name:string;distance:number;lat:number;lng:number;px?:number;py?:number;shown?:{lat:number;lng:number}};
  const pins=useMemo<Pin[]>(()=>[...places.map(p=>({key:'f:'+p.id,kind:'facility' as const,id:p.id,category:p.category,name:p.name,distance:p.distanceMeters,lat:p.coordinates.lat,lng:p.coordinates.lng})),...stations.map(s=>({key:'s:'+s.id,kind:'station' as const,id:s.id,stationKind:s.kind,name:s.name,distance:s.distanceMeters,lat:s.coordinates.lat,lng:s.coordinates.lng}))].sort((a,b)=>a.distance-b.distance),[places,stations]);
  const expanded=useRef<{keys:Set<string>;level:number|null;pending:boolean}>({keys:new Set(),level:null,pending:false});const [expandTick,setExpandTick]=useState(0);
  useEffect(()=>{expanded.current={keys:new Set(),level:null,pending:false};},[selected?.id]);
  // 새로 나타난 아이콘만 서서히 나타나게 한다(지도를 움직일 때마다 다시 그려도 이미 보이던 아이콘은 그대로).
  const seenKeys=useRef<Set<string>>(new Set());useEffect(()=>{seenKeys.current=new Set();},[selected?.id]);
  // 확대·축소 뒤 묶음이 풀리거나 합쳐져 모양이 바뀐 아이콘은 짧게 겹쳐 보이며 바뀐다(한순간에 바뀌어 끊겨 보이지 않게).
  const shownShapes=useRef<Set<string>>(new Set());
  // 소음 측정 지점·치안 시설 아이콘도 처음 보일 때만 같은 효과로 나타난다(선택만 바뀔 때는 다시 하지 않는다).
  const noiseSeen=useRef<Set<string>>(new Set()),infraSeen=useRef<Set<string>>(new Set());
  const appear=(seen:Set<string>,button:HTMLElement,id:string,index:number)=>{if(seen.has(id))return;button.classList.add('map-pin-enter');button.style.animationDelay=Math.min(index*40,400)+'ms';};
  useEffect(()=>{noiseSeen.current=new Set();infraSeen.current=new Set();},[selected?.id]);
  const selectedKey=focusId?'f:'+focusId:focusStationId?'s:'+focusStationId:null;
  useEffect(()=>{
    const api=sdk.current,activeMap=map.current,box=container.current;if(!loaded||!api||!activeMap||!box)return;
    const projection=activeMap.getProjection(),zoom=activeMap.getLevel(),ex=expanded.current,gap=46;
    if(!ex.pending&&ex.level!==null&&zoom>ex.level)expanded.current={keys:new Set(),level:null,pending:false};   // 다시 축소하면 원래대로 묶기
    const cluster=(items:Pin[])=>{const groups:{x:number;y:number;items:Pin[]}[]=[];for(const it of items){const p=projection.containerPointFromCoords(new api.LatLng(it.lat,it.lng));const hit=groups.find(g=>(g.x-p.x)**2+(g.y-p.y)**2<gap*gap);const item={...it,px:p.x,py:p.y};if(hit)hit.items.push(item);else groups.push({x:p.x,y:p.y,items:[item]});}return groups;};
    const overlays:Overlay[]=[];let entering=0;
    const shapes=new Set<string>();
    const enter=(button:HTMLElement,keys:string[])=>{const shape=[...keys].sort().join('|');shapes.add(shape);if(keys.some(k=>seenKeys.current.has(k))){if(!shownShapes.current.has(shape))button.classList.add('map-pin-regroup');return;}button.classList.add('map-pin-enter');button.style.animationDelay=Math.min(entering++*30,300)+'ms';};
    const icon=(it:Pin)=>it.kind==='facility'?iconNode(facilityIcon(it.category!),facilityShort(it.category!)):iconNode(stationIcon[it.stationKind!],it.stationKind==='bus'?'버스':'역');
    const single=(it:Pin)=>{
      const button=document.createElement('button');button.type='button';const on=it.key===selectedKey;
      if(it.kind==='facility'){button.className='facility-map-marker map-pin';Object.assign(button.dataset,{category:it.category!,placeId:it.id,placeIds:it.id,count:'1',lat:String(it.lat),lng:String(it.lng),distance:String(it.distance)});button.setAttribute('aria-label','시설: '+it.name);}
      else{button.className='transit-map-marker facility-station-marker map-pin';Object.assign(button.dataset,{kind:it.stationKind!,stationId:it.id});button.setAttribute('aria-label',`${it.stationKind==='bus'?'버스정류장':'지하철역'}: ${it.name}`);}
      button.title=it.name;button.appendChild(icon(it));enter(button,[it.key]);
      button.classList.toggle('is-selected',on);button.setAttribute('aria-pressed',String(on));
      button.onclick=event=>{event.stopPropagation();if(it.kind==='facility')focus(it.id);else focusStation(it.id);};
      overlays.push(new api.CustomOverlay({map:activeMap,position:new api.LatLng(it.shown?.lat??it.lat,it.shown?.lng??it.lng),content:button,yAnchor:.5,zIndex:on?40:it.kind==='facility'?15:6}));
    };
    const group=(g:{x:number;y:number;items:Pin[]})=>{
      const counts=new Map<string,{n:number;it:Pin}>();for(const it of g.items){const k=it.kind==='facility'?it.category!:it.stationKind!;const c=counts.get(k);counts.set(k,{n:(c?.n??0)+1,it:c?.it??it});}
      const kinds=[...counts.values()].sort((a,b)=>b.n-a.n);
      const button=document.createElement('button');button.type='button';button.className='map-pin map-cluster';button.dataset.count=String(g.items.length);button.dataset.members=JSON.stringify(g.items.map(({key,id,kind,category,stationKind})=>({key,id,kind,category,stationKind})));
      const circle=document.createElement('span');circle.className='map-icon map-cluster-icons map-cluster-'+Math.min(kinds.length,4);
      for(const k of kinds.slice(0,4)){const mini=document.createElement('span');mini.className='map-mini';const inner=icon(k.it);mini.append(...Array.from(inner.childNodes));circle.appendChild(mini);}
      const badge=document.createElement('span');badge.className='map-badge';badge.textContent=String(g.items.length);button.append(circle,badge);enter(button,g.items.map(it=>it.key));
      button.setAttribute('aria-label',`${g.items.slice(0,3).map(it=>it.name).join('·')}${g.items.length>3?' 등':''} ${g.items.length}곳, 눌러서 펼치기`);
      button.onclick=event=>{event.stopPropagation();expandGroup(g);};
      overlays.push(new api.CustomOverlay({map:activeMap,position:new api.LatLng(g.items[0].lat,g.items[0].lng),content:button,yAnchor:.5,zIndex:7}));
    };
    // 묶음: 묶음 전체가 화면에 꽉 차게 확대하고, 그래도 겹치는 것은 동그랗게 둘러 놓는다.
    const expandGroup=(g:{x:number;y:number;items:Pin[]})=>{
      const cur=expanded.current;g.items.forEach(it=>cur.keys.add(it.key));
      const xs=g.items.map(it=>it.px!),ys=g.items.map(it=>it.py!),span=Math.max(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys));
      const avail=Math.min(box.clientWidth,box.clientHeight)-120,level=activeMap.getLevel();
      const steps=span>0?Math.floor(Math.log2(Math.max(avail,1)/span)):level-1,target=Math.max(1,level-Math.max(1,steps));
      cur.level=target;if(target===level){setExpandTick(t=>t+1);return;}
      const lat=g.items.reduce((s,it)=>s+it.lat,0)/g.items.length,lng=g.items.reduce((s,it)=>s+it.lng,0)/g.items.length;
      cur.pending=true;activeMap.setLevel(target,{anchor:new api.LatLng(lat,lng),animate:true});
      setTimeout(()=>{cur.pending=false;setExpandTick(t=>t+1);},450);
    };
    const spread=(g:{x:number;y:number;items:Pin[]})=>{const n=g.items.length,r=Math.max(gap+8,(gap+14)*n/(2*Math.PI));g.items.forEach((it,i)=>{const a=-Math.PI/2+2*Math.PI*i/n;const ll=projection.coordsFromContainerPoint(new api.Point(g.x+r*Math.cos(a),g.y+r*Math.sin(a)));it.shown={lat:ll.getLat(),lng:ll.getLng()};});};
    const keys=expanded.current.keys;
    cluster(pins.filter(it=>!keys.has(it.key)&&it.key!==selectedKey)).forEach(g=>g.items.length>1?group(g):single(g.items[0]));
    cluster(pins.filter(it=>keys.has(it.key)||it.key===selectedKey)).forEach(g=>{if(g.items.length>1)spread(g);g.items.forEach(single);});
    seenKeys.current=new Set(pins.map(it=>it.key));shownShapes.current=shapes;
    return()=>overlays.forEach(o=>o.setMap(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[loaded,pins,idleTick,expandTick,selectedKey,focus,focusStation]);
  const focused=places.find(place=>place.id===focusId);
  const focusedStation=stations.find(station=>station.id===focusStationId);
  useEffect(()=>{if(noise.focusId){focus(null);focusStation(null);safety.focusInfra(null);}},[noise.focusId,focus,focusStation,safety.focusInfra]);
  useEffect(()=>{if(focusId||focusStationId){noise.focus(null);safety.focusInfra(null);}},[focusId,focusStationId,noise.focus,safety.focusInfra]);
  useEffect(()=>{if(safety.infraFocusId){focus(null);focusStation(null);noise.focus(null);safety.focusRoute(null);}},[safety.infraFocusId,focus,focusStation,noise.focus,safety.focusRoute]);
  useEffect(()=>{if(safety.routeFocusId){focus(null);focusStation(null);noise.focus(null);safety.focusInfra(null);}},[safety.routeFocusId,focus,focusStation,noise.focus,safety.focusInfra]);
  useEffect(()=>{if(focusId||focusStationId||noise.focusId)safety.focusRoute(null);},[focusId,focusStationId,noise.focusId,safety.focusRoute]);
  // 서울시 안심귀갓길(OA-21695): 공식 선형 좌표를 그대로 초록 선으로 그린다(자르거나 단순화하지 않음). 선택한 경로는 진하게 강조한다.
  const safeRoutes=useMemo(()=>layers.safety&&safety.showRoutes&&safety.routesSupported?safety.routes?.result?.routes??[]:[],[layers.safety,safety.showRoutes,safety.routesSupported,safety.routes?.result]);const focusedRoute=safeRoutes.find(r=>r.id===safety.routeFocusId);
  useEffect(()=>{const api=sdk.current,activeMap=map.current;if(!loaded||!api?.Polyline||!activeMap)return;const Polyline=api.Polyline;
    const lines=safeRoutes.flatMap(route=>route.lines.map(line=>{const on=route.id===safety.routeFocusId,polyline=new Polyline({map:activeMap,path:line.map(([lng,lat])=>new api.LatLng(lat,lng)),...safeRouteStyle(on,!!safety.routeFocusId),strokeStyle:'solid'});api.event.addListener(polyline,'click',()=>safety.focusRoute(route.id));return polyline;}));
    return()=>lines.forEach(l=>l.setMap(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[loaded,safeRoutes,safety.routeFocusId]);
  useEffect(()=>{const api=sdk.current,activeMap=map.current;if(!focusedRoute||!loaded||!api||!activeMap)return;const bounds=new api.LatLngBounds();for(const [lng,lat] of focusedRoute.lines.flat())bounds.extend(new api.LatLng(lat,lng));activeMap.setBounds(bounds,80,40,80,40);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[focusedRoute?.id,loaded]);
  // 주변 안전 인프라(경찰서·지구대·파출소): 치안 지도에서만, 실제 위치가 확인된 곳만 표시한다.
  // 지도에는 켜 둔 종류마다 가장 가까운 2곳(목록에서 고른 곳은 추가로)만 보인다. 목록은 2km 안 전부.
  const infraPlaces=useMemo(()=>{if(!layers.safety)return [];const all=(safety.infra?.result?.places??[]).filter(p=>safety.infraKinds.includes(p.kind));return all.filter(p=>all.filter(x=>x.kind===p.kind).indexOf(p)<2||p.id===safety.infraFocusId);},[layers.safety,safety.infra?.result,safety.infraKinds,safety.infraFocusId]);const focusedInfra=infraPlaces.find(p=>p.id===safety.infraFocusId);
  useEffect(()=>{const api=sdk.current,activeMap=map.current;if(!loaded||!api||!activeMap)return;const overlays=infraPlaces.map((place,index)=>{const on=place.id===safety.infraFocusId,button=document.createElement('button');button.type='button';button.className='safety-infra-marker map-pin safety-kind-'+place.kind;Object.assign(button.dataset,{infraId:place.id,kind:place.kind});button.setAttribute('aria-label',`${safetyKindLabel(place.kind)}: ${place.name}`);button.title=place.name;button.appendChild(iconNode(null,safetyInfraKinds.find(k=>k[0]===place.kind)![2]));appear(infraSeen.current,button,place.id,index);button.classList.toggle('is-selected',on);button.setAttribute('aria-pressed',String(on));button.onclick=event=>{event.stopPropagation();safety.focusInfra(place.id);};return new api.CustomOverlay({map:activeMap,position:new api.LatLng(place.coordinates.lat,place.coordinates.lng),content:button,yAnchor:.5,zIndex:on?40:12});});infraSeen.current=new Set(infraPlaces.map(p=>p.id));return()=>overlays.forEach(o=>o.setMap(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[loaded,infraPlaces,safety.infraFocusId]);
  useEffect(()=>{if(focusedInfra&&loaded&&sdk.current)map.current?.panTo(new sdk.current.LatLng(focusedInfra.coordinates.lat,focusedInfra.coordinates.lng));},[focusedInfra?.id,loaded]);
  useEffect(()=>{const api=sdk.current,activeMap=map.current;if(!loaded||!api||!activeMap)return;const overlays=noisePoints.map((point,index)=>{const button=document.createElement('button');button.type='button';button.className='noise-map-marker map-pin';button.dataset.noiseId=point.id;button.setAttribute('aria-label',`소음 측정 지점: ${point.name}`);button.appendChild(iconNode(noiseIcon,'소음'));appear(noiseSeen.current,button,point.id,index);button.onclick=()=>noise.focus(point.id);return new api.CustomOverlay({map:activeMap,position:new api.LatLng(point.coordinates.lat,point.coordinates.lng),content:button,yAnchor:1,zIndex:7});});noiseSeen.current=new Set(noisePoints.map(p=>p.id));return()=>overlays.forEach(o=>o.setMap(null));},[loaded,noisePoints,noise.focus]);
  useEffect(()=>{if(focusedNoise&&loaded&&sdk.current)map.current?.panTo(new sdk.current.LatLng(focusedNoise.coordinates.lat,focusedNoise.coordinates.lng));},[focusedNoise?.id,loaded]);
  useEffect(()=>{if(focusedStation&&loaded&&sdk.current)map.current?.panTo(new sdk.current.LatLng(focusedStation.coordinates.lat,focusedStation.coordinates.lng));},[focusedStation?.id,loaded]);
  useEffect(()=>{
    const api=sdk.current,activeMap=map.current;const destination=live.current.data.destinationLocation;if(!loaded||!api||!activeMap||!destination?.coordinates)return;
    const label=document.createElement('div');label.className='destination-map-label';label.textContent='목적지 · '+destination.label;
    const overlay=new api.CustomOverlay({map:activeMap,position:new api.LatLng(destination.coordinates.lat,destination.coordinates.lng),content:label,yAnchor:1,zIndex:9});return()=>overlay.setMap(null);
  },[loaded,data.destinationLocation?.id,data.destinationLocation?.coordinates?.lat,data.destinationLocation?.coordinates?.lng]);
  const nearbyStations=focusedStation?.kind==='bus'&&loaded&&sdk.current&&map.current?stations.filter(station=>{
    if(station.kind!=='bus')return false;
    const api=sdk.current!,projection=map.current!.getProjection(),a=projection.pointFromCoords(new api.LatLng(focusedStation.coordinates.lat,focusedStation.coordinates.lng)),b=projection.pointFromCoords(new api.LatLng(station.coordinates.lat,station.coordinates.lng));
    return Math.hypot(a.x-b.x,a.y-b.y)<44;
  }):[];
  const coLocated=focused?places.filter(p=>p.category===focused.category&&p.coordinates.lat.toFixed(5)===focused.coordinates.lat.toFixed(5)&&p.coordinates.lng.toFixed(5)===focused.coordinates.lng.toFixed(5)):[];
  useEffect(()=>{
    if(focused&&loaded&&sdk.current)map.current?.panTo(new sdk.current.LatLng(focused.coordinates.lat,focused.coordinates.lng));
  },[focused?.id,loaded]);
  // 지도 확대·축소 기준: 집 + 종류마다 가장 가까운 1곳.
  // - 전체·생활: 1km(걸어서 15분쯤) 안에 있는 곳만 넣는다. 1km 밖의 가장 가까운 곳은 동네정보·목록에 글로 보여 주고 지도는 넓히지 않는다.
  // - 교통만 볼 때: 가장 가까운 버스정류장·지하철역 1곳씩을 2km까지 넣는다.
  // - 시설 종류를 1~2개만 켰을 때: 사용자가 골라 보는 종류라 2km까지 넣는다.
  // - 기준 안에 아무것도 없으면 가장 가까운 3곳에 맞춘다. 소음·치안은 측정소·치안 지도 범위에 맞춘다.
  // 보이는 장소가 바뀔 때만 다시 맞추므로, 사용자가 직접 확대·축소한 뒤에는 그대로 둔다.
  const fitTargets=useMemo(()=>{
    type Item={id:string;group:string;distance:number;lat:number;lng:number};
    const facilityReach=enabledCategories.length<=2?fitFarMeters:fitNearMeters;
    const stationReach=layers.facilities?fitNearMeters:fitFarMeters;
    const items:Item[]=[...places.map(p=>({id:'f:'+p.id,group:'f:'+p.category,distance:p.distanceMeters,lat:p.coordinates.lat,lng:p.coordinates.lng})),...stations.map(s=>({id:'s:'+s.id,group:'s:'+s.kind,distance:s.distanceMeters,lat:s.coordinates.lat,lng:s.coordinates.lng}))];
    const nearest=new Map<string,Item>();for(const item of items){const cur=nearest.get(item.group);if(!cur||item.distance<cur.distance)nearest.set(item.group,item);}
    let near=[...nearest.values()].filter(item=>item.distance<=(item.group.startsWith('s:')?stationReach:facilityReach));
    if(!near.length)near=[...items].sort((a,b)=>a.distance-b.distance).slice(0,3);
    const noise=noisePoints.map(p=>({id:'n:'+p.id,group:'noise',distance:p.distanceMeters,lat:p.coordinates.lat,lng:p.coordinates.lng}));
    const safetyBox=layers.safety&&safety.visible&&safetyResult?.status==='available'?[{id:'safety-n',group:'safety',distance:0,lat:safetyResult.bounds.north,lng:safetyResult.bounds.west},{id:'safety-s',group:'safety',distance:0,lat:safetyResult.bounds.south,lng:safetyResult.bounds.east}]:[];
    // The fixed search radius (no circle is drawn) is always fully in view, so every place inside it is on screen.
    const dLat=data.radius/111320,dLng=coordinate?data.radius/(111320*Math.cos(coordinate.lat*Math.PI/180)):0;
    const radiusBox=coordinate?[[dLat,0],[-dLat,0],[0,dLng],[0,-dLng]].map(([a,b],i)=>({id:`r:${data.radius}:${i}`,group:'radius',distance:data.radius,lat:coordinate.lat+a,lng:coordinate.lng+b})):[];
    return [...near,...noise,...safetyBox,...radiusBox].sort((a,b)=>a.id.localeCompare(b.id));
  },[places,stations,noisePoints,layers.facilities,layers.safety,safety.visible,safetyResult,enabledCategories.length,data.radius,coordinate?.lat,coordinate?.lng]);
  const fitSignature=JSON.stringify([coordinate?.lat,coordinate?.lng,fitTargets.map(t=>t.id)]);
  // 자동 맞춤은 주소를 처음 열 때(시설 조회가 끝날 때까지)와 지도 탭(생활·교통·소음·치안)을 바꿀 때만 한다.
  // 생활시설 종류를 켜고 끌 때는 지도를 움직이지 않는다.
  const fitScope=JSON.stringify([coordinate?.lat,coordinate?.lng,layers.facilities,layers.stations,layers.noise,layers.safety,safety.visible]);const fitDone=useRef('');
  // 결과가 다 왔다고 볼 때만 맞춤을 끝낸다(아직 아무것도 안 왔을 때 끝내 버리면 나중에 온 결과에 맞추지 못한다).
  const settled=!facilitiesLoading&&(!layers.facilities||!enabledCategories.length||places.length>0)&&(!layers.stations||stations.length>0);
  // ⌂(선택 주소로 복귀)도 같은 맞춤을 쓴다: 위치만 옮기고 확대 정도는 그대로 두면 너무 확대된 채로 남기 때문이다.
  const fitView=useRef<()=>void>(()=>{});
  useEffect(()=>{
    const api=sdk.current,activeMap=map.current;if(!loaded||!api||!activeMap||!coordinate)return;
    const fit=()=>{
      const home=new api.LatLng(coordinate.lat,coordinate.lng);
      if(!fitTargets.length){activeMap.panTo(home);return;}
      const bounds=new api.LatLngBounds();bounds.extend(home);for(const t of fitTargets)bounds.extend(new api.LatLng(t.lat,t.lng));
      activeMap.setBounds(bounds,48,48,48,48);
      if(activeMap.getLevel()>fitMaxLevel)activeMap.setLevel(fitMaxLevel,{anchor:home});   // 2km 범위가 다 들어오는 정도까지만 축소
    };
    fitView.current=fit;
    if(fitDone.current===fitScope)return;
    // 시설이 종류별로 차례차례 도착하므로 잠깐 기다렸다가 한 번에 맞춘다. 조회가 끝난 뒤 맞추면 이 범위는 끝이다.
    const timer=setTimeout(()=>{fit();if(settled)fitDone.current=fitScope;},350);
    return()=>clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[loaded,fitSignature,fitScope,settled]);
  const center=data.mapCenter;
  useEffect(()=>{
    const api=sdk.current,activeMap=map.current,result=safetyResult;if(!loaded||!api||!activeMap||!layers.safety||!safety.visible||safety.layerError||result?.status!=='available'||!result.imageUrl)return;
    const bounds=result.bounds,wrapper=document.createElement('div');wrapper.className='safety-overlay';wrapper.dataset.radius='1000';wrapper.dataset.originLat=String(result.origin.lat);wrapper.dataset.originLng=String(result.origin.lng);const img=document.createElement('img');img.className='safety-wms-image';img.alt='공식 범죄주의구간 밀도분석 지도 · 개별 사건 위치 아님';img.width=512;img.height=512;wrapper.appendChild(img);let live=true;
    img.onerror=()=>{if(live)safety.setLayerError(true);};img.onload=()=>{if(!live)return;try{const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;const context=canvas.getContext('2d');if(!context)throw new Error('canvas');context.drawImage(img,0,0);safety.setRaster(inspectSafetyRaster(context.getImageData(0,0,canvas.width,canvas.height).data,result.legend??[]));}catch{if(live)safety.setLayerError(true);}};img.src=result.imageUrl;
    const nw=new api.LatLng(bounds.north,bounds.west),ne=new api.LatLng(bounds.north,bounds.east),sw=new api.LatLng(bounds.south,bounds.west),se=new api.LatLng(bounds.south,bounds.east);
    class SafetyOverlay extends api.AbstractOverlay{
      onAdd(){this.getPanels().overlayLayer.appendChild(wrapper);}
      draw(){const projection=this.getProjection(),a=projection.pointFromCoords(nw),b=projection.pointFromCoords(ne),c=projection.pointFromCoords(sw),d=projection.pointFromCoords(se);const sx=(b.x-a.x)/512,sy=(b.y-a.y)/512,tx=(c.x-a.x)/512,ty=(c.y-a.y)/512;img.style.transform=`matrix(${sx},${sy},${tx},${ty},${a.x},${a.y})`;wrapper.dataset.projectionError=String(Math.hypot(b.x+c.x-a.x-d.x,b.y+c.y-a.y-d.y)/Math.max(.0001,Math.sqrt(Math.abs(sx*ty-sy*tx))));}
      onRemove(){wrapper.remove();}
    }
    const overlay=new SafetyOverlay();overlay.setMap(activeMap);
    return()=>{live=false;overlay.setMap(null);img.removeAttribute('src');};
  },[loaded,layers.safety,safety.visible,safety.layerError,safetyResult,safety.setLayerError,safety.setRaster]);
  return <section className="address-map map-box" aria-label="선택 주소 카카오 지도"><div ref={container} className="kakao-map-canvas map-canvas" data-testid="map-canvas" data-map-ready={loaded} data-marker-lat={markerPosition?.lat??''} data-marker-lng={markerPosition?.lng??''} data-map-level={level}/>
    {layers.safety&&safety.visible&&!safety.layerError&&safetyResult?.status==='available'&&<a className="safety-map-credit" href={safetyResult.sourceUrl} target="_blank" rel="noreferrer">출처: 생활안전지도·경찰청</a>}
    {layers.safety&&safety.visible&&!safety.layerError&&safetyResult?.status==='available'&&Boolean(safetyResult.legend?.length)&&<div className="safety-map-legend" role="group" aria-label="범죄주의구간 공식 범례"><strong>공식 밀도분석 범례</strong><div style={{gridTemplateColumns:`repeat(${safetyResult.legend!.length},minmax(0,1fr))`}}>{safetyResult.legend!.map(item=><i key={item.label} title={item.label} style={{background:item.color}}/>)}</div><small>{safetyResult.legend![0].label} ~ {safetyResult.legend!.at(-1)!.label} · 집의 위험 등급 아님</small></div>}
    {focusedNoise&&<div className="facility-popup noise-popup" role="dialog" aria-label="소음 측정 지점 상세"><button type="button" className="facility-popup-close" aria-label="소음 상세 닫기" onClick={()=>noise.focus(null)}>×</button><NoisePointDetails point={focusedNoise}/>{onOpenDetails&&<button type="button" className="btn btn-soft btn-small" onClick={()=>onOpenDetails('noise')}>상세 정보 열기</button>}<small>{noiseDisclaimer}</small></div>}
    {!loaded&&<div className="kakao-map-status map-status" role={error?'alert':'status'}>{error?<><p>{error}</p><button type="button" className="btn btn-soft btn-small" onClick={()=>setAttempt(v=>v+1)}>지도 다시 불러오기</button></>:<p>카카오 지도를 불러오는 중입니다…</p>}</div>}
    <div className="map-controls zip-map-controls"><button type="button" aria-label="지도 확대" disabled={!loaded||level<=1} onClick={()=>map.current?.setLevel(Math.max(1,(map.current?.getLevel()??4)-1),{animate:{duration:300}})}>＋</button><button type="button" aria-label="지도 축소" disabled={!loaded||level>=14} onClick={()=>map.current?.setLevel(Math.min(14,(map.current?.getLevel()??4)+1),{animate:{duration:300}})}>−</button><button type="button" aria-label="선택 주소로 복귀" title="선택 주소로 복귀" disabled={!loaded||!coordinate} onClick={()=>{fitView.current();originLabel.current();}}>⌂</button></div>
    {focused&&<PlaceWalkingDetails place={focused} onClose={()=>focus(null)}>{coLocated.length>1&&<div className="co-located-places"><small>같은 위치의 {coLocated.length}개 장소</small>{coLocated.map(place=><button type="button" key={place.id} aria-pressed={place.id===focusId} onClick={()=>focus(place.id)}>{place.name}</button>)}</div>}</PlaceWalkingDetails>}
    {focusedRoute&&safety.routes?.result&&<div className="facility-popup safe-route-popup" role="dialog" aria-label="안심귀갓길 상세 정보"><button type="button" className="facility-popup-close" aria-label="안심귀갓길 상세 닫기" onClick={()=>safety.focusRoute(null)}>×</button><h3>{focusedRoute.name}</h3><small className="facility-popup-type">서울시 안심귀갓길</small><p>{focusedRoute.district.replace(/^서울특별시\s*/,'')} {focusedRoute.dong}{focusedRoute.detail?` · ${focusedRoute.detail}`:''}</p><p>집에서 경로까지 직선 최단거리 약 {focusedRoute.distanceMeters.toLocaleString('ko-KR')}m</p><small>{focusedRoute.surveyDate?`조사일 ${focusedRoute.surveyDate} · `:''}현재 운영 여부 미확인</small></div>}
    {focusedInfra&&<PlaceWalkingDetails place={{id:focusedInfra.id,name:focusedInfra.name,coordinates:focusedInfra.coordinates,typeLabel:safetyKindLabel(focusedInfra.kind)}} onClose={()=>safety.focusInfra(null)}><small>직선 {Math.round(focusedInfra.distanceMeters)}m</small></PlaceWalkingDetails>}
    {focusedStation&&<PlaceWalkingDetails place={focusedStation} onClose={()=>focusStation(null)}>{nearbyStations.length>1&&<div className="co-located-places" role="group" aria-label="겹친 버스정류장 선택"><small>가까이 겹친 정류장 {nearbyStations.length}곳</small>{nearbyStations.map(station=><button type="button" key={station.id} aria-pressed={station.id===focusStationId} onClick={()=>focusStation(station.id)}>{station.name}{station.arsId&&nearbyStations.some(other=>other.id!==station.id&&other.name===station.name)?` · ${station.arsId}`:''}</button>)}</div>}{focusedStation.kind==='bus'&&<BusRouteBadges arsId={focusedStation.arsId}/>}</PlaceWalkingDetails>}
    {loaded&&coordinate&&<div className="facility-map-status" role="status">{[layers.facilities&&`시설 ${places.length}곳${facilitiesLoading?' · 조회 중…':''}`,layers.stations&&`정류장 ${stations.length}곳`,layers.noise&&`소음 지점 ${noisePoints.length}곳`,layers.safety&&`안전시설 ${infraPlaces.length}곳${safety.infra?.status==='loading'?' · 조회 중…':''}`,layers.safety&&safeRoutes.length&&`안심귀갓길 ${safeRoutes.length}곳`].filter(Boolean).join(' · ')||'선택한 집 위치'}</div>}
    {layers.safety&&<div className="safety-symbol-legend" role="group" aria-label="치안 지도 범례"><span data-legend="police"><i className="legend-dot legend-police" aria-hidden="true">🚓</i>경찰서</span><span data-legend="patrol"><i className="legend-dot legend-patrol" aria-hidden="true">👮</i>지구대·파출소</span>{safety.routesSupported&&<span data-legend="safe-route"><i className="legend-line" aria-hidden="true"/>안심귀갓길</span>}</div>}
    <div className="map-state sr-only"><div data-testid="safe-routes" data-count={safeRoutes.length} data-lines={safeRoutes.reduce((n,r)=>n+r.lines.length,0)} data-focused={safety.routeFocusId??''}/><div data-testid="selected-address" data-address-id={selected?.id??''}><strong>기준 주소</strong><span>{selected?.address??'선택 안 됨'}</span></div><div data-testid="map-center"><strong>지도 화면 중심</strong><span>{loaded&&center?`${center.lat.toFixed(6)}, ${center.lng.toFixed(6)}`:'지도 로딩 대기'}</span></div>{selected&&selected.source!=='kakao'&&<small>기존 미확인·예시 기록에는 기준 마커를 표시하지 않습니다. 주소를 다시 검색해 주세요.</small>}<small>지도를 드래그해도 선택한 기준 주소와 마커는 변경되지 않습니다.</small></div>
  </section>;
}
