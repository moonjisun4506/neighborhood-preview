'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {useRouter} from 'next/navigation';
import {loadKakaoMaps} from '@/lib/kakao-maps';
import {useApp} from './app-provider';
import {MemoEditor,SaveButton,Button} from './ui';
import {SummaryContent} from './ai-summary-panel';
import {Icon} from './shell';
export function AddressCard({id}:{id:string}){
  const {data,cloudIds,saveAddress,storageBusy,storageStatus,selectAddress,toggleCompare}=useApp();const router=useRouter();const address=data.addresses.find(a=>a.id===id);if(!address)return null;
  const open=(route:string)=>{selectAddress(id);router.push(route);};
  return <article className="dossier-card" data-testid={'card-'+id}><div className="dossier-visual"><SavedAddressMap coordinates={address.coordinates} label={address.label} onOpen={()=>open('/explore')} fallback={<div className="address-card-map"><Icon name="location_on"/><strong>{address.label}</strong><small>{address.source==='kakao'?'카카오에서 검색한 주소':address.source==='demo'?'UI 예시 주소 · 위치 검증 안 됨':'좌표 미확인'}</small></div>}/><label className="compare-check"><input type="checkbox" checked={data.compare.includes(id)} disabled={!data.compare.includes(id)&&data.compare.length>=3} onChange={()=>toggleCompare(id)}/> 비교함 담기</label></div><div className="dossier-detail"><div className="card-heading"><div><span className="eyebrow">사용자가 저장한 주소</span><h2><button type="button" onClick={()=>open('/explore')}>{address.label}</button></h2><p>{address.address}</p></div><SaveButton id={id}/>{!cloudIds.includes(id)&&<Button disabled={storageBusy||storageStatus!=='ready'} onClick={()=>{void saveAddress(id);}}>DB로 이전</Button>}</div><MemoEditor id={id} compact/>{data.aiSummaries[id]&&<details className="saved-ai-summary"><summary>저장한 AI 생활환경 요약 · 개인 메모와 별개</summary><SummaryContent summary={data.aiSummaries[id]}/></details>}{address.source==='legacy'&&<p className="field-help">기존 동네 보관 기록을 이전했습니다. 상세 주소와 좌표는 확인되지 않았습니다.</p>}<div className="card-actions"><Button onClick={()=>open('/summary')}>AI 주변 환경 요약</Button></div></div></article>;
}
function SavedAddressMap({coordinates,label,onOpen,fallback}:{coordinates:{lat:number;lng:number}|null;label:string;onOpen:()=>void;fallback:ReactNode}){
  const container=useRef<HTMLDivElement>(null);const [failed,setFailed]=useState(false);
  const lat=coordinates?.lat,lng=coordinates?.lng;
  useEffect(()=>{
    if(lat===undefined||lng===undefined)return;let cancelled=false;
    loadKakaoMaps().then(api=>{if(cancelled||!container.current)return;const center=new api.LatLng(lat,lng);const map=new api.Map(container.current,{center,level:4,draggable:false,scrollwheel:false,disableDoubleClickZoom:true,keyboardShortcuts:false});new api.Marker({map,position:center});}).catch(()=>{if(!cancelled)setFailed(true);});
    return()=>{cancelled=true;};
  },[lat,lng]);
  if(!coordinates||failed)return <>{fallback}</>;
  return <button type="button" className="saved-map-thumb" onClick={onOpen} aria-label={label+' 지도에서 확인'}><div ref={container} className="saved-map-canvas"/></button>;
}
