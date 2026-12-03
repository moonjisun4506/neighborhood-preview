import {test} from '@playwright/test';
// Opt-in local SDK stand-in: exercises app marker handlers without external map/network access.
export function installMockMap(){test.beforeEach(async({page})=>{if(process.env.WALK_MOCK_MAP!=='1')return;await page.addInitScript(()=>{
 const listeners=new WeakMap<object,Map<string,Set<()=>void>>>();
 const fire=(o:object)=>setTimeout(()=>listeners.get(o)?.get('idle')?.forEach(f=>f()),0);
 class LatLng{constructor(public lat:number,public lng:number){}getLat(){return this.lat;}getLng(){return this.lng;}}
 class Point{constructor(public x:number,public y:number){}}
 class Bounds{points:LatLng[]=[];extend(p:LatLng){this.points.push(p);}}
 class MapView{
  center:LatLng;level:number;layer:HTMLElement;
  constructor(public el:HTMLElement,o:{center:LatLng;level:number}){this.center=o.center;this.level=o.level;this.layer=document.createElement('div');Object.assign(this.layer.style,{position:'absolute',inset:'0px'});el.append(this.layer);}
  getCenter(){return this.center;}setCenter(p:LatLng){this.center=p;fire(this);}panTo(p:LatLng){this.setCenter(p);}getLevel(){return this.level;}setLevel(n:number){this.level=n;fire(this);}relayout(){}setBounds(b:Bounds){if(b.points.length)this.setCenter(b.points[0]);}
  getProjection(){const scale=Math.max(100000,800000/2**(this.level-1));const project=(p:LatLng)=>new Point(this.el.clientWidth/2+(p.lng-this.center.lng)*scale,this.el.clientHeight/2-(p.lat-this.center.lat)*scale);return {pointFromCoords:project,containerPointFromCoords:project,coordsFromContainerPoint:(p:Point)=>new LatLng(this.center.lat-(p.y-this.el.clientHeight/2)/scale,this.center.lng+(p.x-this.el.clientWidth/2)/scale)};}
 }
 class Overlay{
  map:MapView|null=null;el?:HTMLElement;position?:LatLng;
  constructor(o?:{map?:MapView;content?:HTMLElement;position?:LatLng;zIndex?:number}){this.el=o?.content;this.position=o?.position;if(this.el&&o?.zIndex!==undefined)this.el.style.zIndex=String(o.zIndex);if(o?.map)this.setMap(o.map);}
  setMap(m:MapView|null){if(this.map)(this as unknown as {onRemove?:()=>void}).onRemove?.();this.el?.remove();this.map=m;if(m){if(this.el){const p=this.position?m.getProjection().pointFromCoords(this.position):new Point(0,0);Object.assign(this.el.style,{position:'absolute',left:(40+m.layer.childElementCount%5*60)+'px',top:(160+Math.floor(m.layer.childElementCount/5)*60)+'px'});m.layer.append(this.el);}(this as unknown as {onAdd?:()=>void}).onAdd?.();(this as unknown as {draw?:()=>void}).draw?.();}}
  getProjection(){return this.map!.getProjection();}getPanels(){return {overlayLayer:this.map!.layer};}setZIndex(n:number){if(this.el)this.el.style.zIndex=String(n);}getPosition(){return this.position!;}setOptions(){}
 }
 class Polyline{
  svg:SVGSVGElement;path:SVGPathElement;
  constructor(o:{map?:MapView;path:LatLng[];strokeWeight:number;strokeColor:string;strokeOpacity:number}){this.svg=document.createElementNS('http://www.w3.org/2000/svg','svg');this.path=document.createElementNS(this.svg.namespaceURI,'path') as SVGPathElement;this.svg.append(this.path);Object.assign(this.svg.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none'});this.path.setAttribute('d',o.path.map((p,i)=>(i?'L':'M')+(i*10)+','+(i*10)).join(' '));this.setOptions(o);this.setMap(o.map??null);}
  setOptions(o:{strokeWeight?:number;strokeColor?:string;strokeOpacity?:number}){if(o.strokeWeight!==undefined)this.path.style.strokeWidth=o.strokeWeight+'px';if(o.strokeColor)this.path.style.stroke=o.strokeColor;if(o.strokeOpacity!==undefined)this.path.style.strokeOpacity=String(o.strokeOpacity);}
  setMap(m:MapView|null){this.svg.remove();if(m)m.layer.append(this.svg);}
 }
 (window as unknown as {kakao:unknown}).kakao={maps:{load:(f:()=>void)=>f(),LatLng,LatLngBounds:Bounds,Point,Map:MapView,Marker:Overlay,CustomOverlay:Overlay,AbstractOverlay:Overlay,Circle:Overlay,Polyline,Polygon:Overlay,event:{addListener:(o:object,n:string,f:()=>void)=>{if(!listeners.has(o))listeners.set(o,new Map());const events=listeners.get(o)!;if(!events.has(n))events.set(n,new Set());events.get(n)!.add(f);},removeListener:(o:object,n:string,f:()=>void)=>listeners.get(o)?.get(n)?.delete(f)}}};
 });});}
