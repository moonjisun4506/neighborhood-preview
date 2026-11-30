'use client';
import {useEffect,useRef,useState} from 'react';
import {loadKakaoMaps,type KakaoMap,type KakaoMaps} from '@/lib/kakao-maps';
import {anchorRoleLabels,categoryLabel,kmText,limitText,zoneStatusLabels,type Destination,type ZoneResult} from '@/lib/recommend';
import {Button} from './ui';
const statusText={ok:'충족',over:'초과',none:'반경 내 없음',unknown:'확인 불가',quota:'한도 도달 · 확인 불가',skipped:'조회 생략'} as const;
/** Map for the recommender: zone extent (polygon), verification points coloured by verdict, destination. */
export function RecommendMap({result,destination,onSummary}:{result:ZoneResult|null;destination:Destination|null;onSummary:(anchorId:string)=>void}){
  const container=useRef<HTMLDivElement>(null),map=useRef<KakaoMap|null>(null),sdk=useRef<KakaoMaps|null>(null);
  const [loaded,setLoaded]=useState(false),[error,setError]=useState(''),[anchorId,setAnchorId]=useState<string|null>(null);
  useEffect(()=>{let cancelled=false;loadKakaoMaps().then(api=>{if(cancelled||!container.current)return;sdk.current=api;map.current=new api.Map(container.current,{center:new api.LatLng(37.5665,126.978),level:7});setLoaded(true);}).catch(e=>{if(!cancelled)setError(e instanceof Error?e.message:'지도를 불러오지 못했습니다.');});return()=>{cancelled=true;map.current=null;};},[]);
  useEffect(()=>setAnchorId(null),[result?.zone.code]);
  useEffect(()=>{
    const api=sdk.current,m=map.current;if(!loaded||!api||!m)return;const overlays:{setMap:(m:KakaoMap|null)=>void}[]=[];
    const bounds=api.LatLngBounds?new api.LatLngBounds():null;
    if(destination){const p=new api.LatLng(destination.coordinates.lat,destination.coordinates.lng);bounds?.extend(p);const label=document.createElement('div');label.className='destination-map-label';label.textContent='목적지 · '+destination.label;overlays.push(new api.CustomOverlay({map:m,position:p,content:label,yAnchor:1,zIndex:9}));}
    if(result){
      if(api.Polygon&&result.zone.hull.length>=3)overlays.push(new api.Polygon({map:m,path:result.zone.hull.map(p=>new api.LatLng(p.lat,p.lng)),strokeWeight:2,strokeColor:'#1b4332',strokeOpacity:.85,strokeStyle:'dash',fillColor:'#52b788',fillOpacity:.12}));
      for(const anchor of result.zone.anchors){
        const verdict=result.anchors.find(a=>a.anchorId===anchor.id)?.verdict??'unknown',p=new api.LatLng(anchor.coordinates.lat,anchor.coordinates.lng);bounds?.extend(p);
        const button=document.createElement('button');button.type='button';button.className='anchor-marker';button.dataset.verdict=verdict;button.dataset.anchorId=anchor.id;
        button.setAttribute('aria-label',`기준점 ${anchorRoleLabels[anchor.role]} ${anchor.name}: ${verdict==='pass'?'조건 충족':verdict==='fail'?'조건 미충족':'확인 불가'}`);
        button.textContent=verdict==='pass'?'✓':verdict==='fail'?'✕':'?';button.onclick=()=>setAnchorId(anchor.id);
        overlays.push(new api.CustomOverlay({map:m,position:p,content:button,yAnchor:.5,zIndex:12}));
      }
      for(const p of result.zone.hull)bounds?.extend(new api.LatLng(p.lat,p.lng));
    }
    if(bounds&&(result||destination)&&m.setBounds)m.setBounds(bounds,40);
    return()=>overlays.forEach(o=>o.setMap(null));
  },[loaded,result,destination?.coordinates.lat,destination?.coordinates.lng]);
  const anchor=result?.zone.anchors.find(a=>a.id===anchorId),checks=result?.anchors.find(a=>a.anchorId===anchorId)?.checks??[];
  return <section className="address-map recommend-map" aria-label="추천 동네 지도">
    <div className="map-demo-label">카카오맵 · {result?`${result.zone.district} ${result.zone.name} 탐색 범위와 검증 기준점`:'추천 동네를 선택하면 범위와 기준점이 표시됩니다'}</div>
    <div ref={container} className="kakao-map-canvas" data-testid="recommend-map" data-map-ready={loaded}/>
    {!loaded&&<div className="kakao-map-status" role={error?'alert':'status'}><p>{error||'카카오 지도를 불러오는 중입니다…'}</p></div>}
    {result&&<div className="recommend-map-legend" role="note"><span data-verdict="pass">✓ 충족</span><span data-verdict="fail">✕ 미충족</span><span data-verdict="unknown">? 확인 불가</span><small>{zoneStatusLabels[result.status]} · 점선은 행정동 내 탐색 격자 범위</small></div>}
    {anchor&&<div className="facility-popup anchor-popup" role="dialog" aria-label="기준점 검증 결과"><button type="button" className="facility-popup-close" aria-label="기준점 결과 닫기" onClick={()=>setAnchorId(null)}>×</button>
      <small>{anchorRoleLabels[anchor.role]} 기준점 · {anchor.source==='residential'?'주거시설 위치':'격자 위치(주거시설 검색 결과 없음)'}</small><h3>{anchor.name}</h3><p>{anchor.address}</p>
      <ul className="anchor-checks">{checks.map(c=><li key={c.key} data-status={c.status}><strong>{categoryLabel(c.key)}{c.required?'':' (선호)'}</strong><span>{c.minutes!==null?`${c.key==='destination'?'':'도보 '}${c.minutes}분`:c.key==='distance'&&c.meters!==null?`직선 ${kmText(c.meters)}`:statusText[c.status]} · 기준 {limitText(c.key,c.limit)}</span>{(c.target||c.detail)&&<small>{[c.target,c.detail].filter(Boolean).join(' · ')}</small>}</li>)}</ul>
      <Button onClick={()=>onSummary(anchor.id)}>이 위치로 AI 한줄 요약 보기</Button></div>}
  </section>;
}
