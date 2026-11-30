'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {usePathname,useRouter} from 'next/navigation';
import {useApp} from './app-provider';
import {Button} from './ui';
import {RecommendMap} from './recommend-map';
import {isWorkspacePath} from '@/lib/workspace';
import {openHomeSearch} from './shell';
import {useRecommend,counts,failures,modeLabel} from './recommend-provider';
import {categoryLabel,conditionText,distanceRange,hasDistanceCondition,hasTimeCondition,limitText,minuteRange,zoneStatusLabels,type ZoneResult} from '@/lib/recommend';
/** Conversation UI of the shared recommendation session (used by the tab and the fixed AI chat). */
export function RecommendConversation({inputId='recommend-input',compact=false}:{inputId?:string;compact?:boolean}){
  const {messages,conditions,busy,progress,error,send,act,cancel}=useRecommend();
  const [input,setInput]=useState('');const list=useRef<HTMLDivElement>(null);
  useEffect(()=>{list.current?.scrollTo({top:list.current.scrollHeight,behavior:'smooth'});},[messages,busy]);
  const submit=()=>{if(!input.trim()||busy!=='idle')return;const text=input;setInput('');void send(text);};
  const last=messages.length-1;
  return <>
    {conditionText(conditions).length>0&&<ul className="recommend-conditions" aria-label="현재 조건">{conditionText(conditions).map(t=><li key={t}>{t}</li>)}{conditions.unsupported.map(t=><li key={t} data-unsupported="true">{t} (지원하지 않는 시설)</li>)}</ul>}
    <div className={'recommend-messages'+(compact?' recommend-messages-compact':'')} ref={list} aria-live="polite">{messages.map((m,i)=><div key={i} className="recommend-message" data-role={m.role}><p>{m.text}</p>{m.actions&&i===last&&<div className="recommend-options">{m.actions.map(a=><button key={a.label} type="button" className="ui-button" disabled={busy!=='idle'} onClick={()=>act(a)}>{a.label}</button>)}</div>}</div>)}
      {busy==='thinking'&&<div className="recommend-message" data-role="assistant"><p role="status">조건을 정리하는 중…</p></div>}</div>
    {busy==='searching'&&<div className="recommend-progress" role="status"><span className="recommend-spinner" aria-hidden="true"/><p>{progress}</p><button type="button" className="ui-button" onClick={cancel}>검색 취소</button></div>}
    {error&&<p className="auth-error" role="alert">{error}</p>}
    <form className="recommend-input" onSubmit={(e:FormEvent)=>{e.preventDefault();submit();}}><label htmlFor={inputId} className="sr-only">동네 조건 입력</label><textarea id={inputId} rows={2} maxLength={500} value={input} placeholder="지역·시설 조건" onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();submit();}}}/><button type="submit" className="ui-button selected" disabled={busy!=='idle'||!input.trim()}>보내기</button></form>
  </>;
}
/** Up to 3 verified recommendation cards; "지도에서 보기" shows the zone in the workspace map area (no separate tab). */
export function RecommendResultCards({onShowMap}:{onShowMap?:()=>void}){
  const {shown,conditions,reasons,selected,setSelected,setMapOpen}=useRecommend();const {update}=useApp();const router=useRouter(),path=usePathname();
  // 동네 미리보기: the main window's house search opens with the dong name filled in.
  const preview=(r:ZoneResult)=>{setMapOpen(false);update({search:`서울 ${r.zone.district} ${r.zone.name}`});onShowMap?.();if(!isWorkspacePath(path))router.push('/explore');openHomeSearch();};
  const showOnMap=(r:ZoneResult)=>{setSelected(r.zone.code);setMapOpen(true);onShowMap?.();if(!isWorkspacePath(path))router.push('/explore');else setTimeout(()=>document.querySelector('.map-wrap')?.scrollIntoView({block:'start',behavior:'smooth'}),60);};
  return shown.length>0?<section className="recommend-results" aria-label="추천 동네">{shown.map((r,i)=>{const n=counts(r),dest=minuteRange(r.anchors,'destination'),km=distanceRange(r.anchors),fails=failures(r),alt=r.status!=='met';
    return <article key={r.zone.code} className="workspace-card recommend-card" data-status={r.status} aria-current={selected===r.zone.code}>
      <header><span className="recommend-rank">{alt?'대안 추천':`추천 ${i+1}`}</span><h3>{r.zone.district} {r.zone.name}</h3><span className="recommend-status" data-status={r.status}>{zoneStatusLabels[r.status]}</span></header>
      {conditions.destination&&<p className="recommend-distance">주요 장소({conditions.destination.label})에서 직선거리 약 <strong>{r.zone.straightKm}km</strong> <small>(동네 중심 기준)</small></p>}

      <ul className="recommend-metrics">{hasDistanceCondition(conditions)&&<li><strong>{conditions.destination?.label}에서 직선거리 ({conditions.maxKm}km 이내)</strong><span>{km?`${km.text} (${km.count}곳 확인)`:'확인 불가'}</span></li>}{hasTimeCondition(conditions)&&<li><strong>{conditions.destination?.label}까지 {modeLabel(conditions)}</strong><span>{dest?`${dest.text} (${dest.count}곳 확인)`:'확인 불가'}</span></li>}
        {conditions.facilities.map(f=>{const range=minuteRange(r.anchors,f.category),none=r.anchors.filter(a=>a.checks.some(c=>c.key===f.category&&c.status==='none')).length;return <li key={f.category}><strong>{categoryLabel(f.category)} 도보{f.required?'':' (선호)'}</strong><span>{range?`${range.text} (${range.count}곳 확인)`:none?'반경 내 검색 결과 없음':'확인 불가'}</span></li>;})}</ul>
      <p className="recommend-count"><strong>{n.total}개 기준점 중 {n.pass}개에서 조건 충족</strong>{n.fail?` · 미충족 ${n.fail}곳`:''}{n.unknown?` · 확인 불가 ${n.unknown}곳`:''}</p>
      {fails.length>0&&<p className="recommend-fails">충족하지 못한 조건: {fails.map(f=>`${categoryLabel(f.key)} ${limitText(f.key,f.limit)} 이내 (${f.count}곳)`).join(', ')}</p>}
      {reasons[r.zone.code]&&<p className="recommend-reason">{reasons[r.zone.code]}</p>}
      <p className="field-help">검증한 기준점의 결과이며 동네 전체를 보장하지 않습니다.</p><details className="ui-details"><summary>ⓘ 상세 정보</summary>      <p className="recommend-scope">탐색 범위: 행정동 안 격자 {r.zone.cells.length}칸(약 {r.zone.spacing}m 간격) · 기준점 {n.total}곳</p><small className="recommend-basis">검증 기준: {hasDistanceCondition(conditions)?'좌표 기준 직선거리, ':''}카카오 {!hasTimeCondition(conditions)?'도보':conditions.mode==='walk'?'도보':'대중교통·도보'} 경로, 카카오 장소 검색 · {new Date(r.checkedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} 조회 · 검증하지 않은 위치의 시간은 다를 수 있습니다.</small></details>
      <div className="recommend-actions"><Button className={selected===r.zone.code?'selected':''} onClick={()=>showOnMap(r)}>지도에서 보기</Button><Button onClick={()=>preview(r)}>동네 미리보기</Button></div>
    </article>;})}</section>:null;
}
/** Recommended zone (range + verification points) shown in the workspace map area in place of the house map. */
export function RecommendMapPanel(){
  const {chooseAddress}=useApp();const router=useRouter();const {conditions,current,setMapOpen}=useRecommend();
  const summary=(r:ZoneResult,anchorId:string)=>{const a=r.zone.anchors.find(x=>x.id===anchorId)!;setMapOpen(false);chooseAddress({id:'recommend-'+anchorId,label:a.name,address:a.address,source:'kakao',coordinates:a.coordinates});router.push('/summary');};
  return <div className="recommend-map-panel">
    <div className="recommend-map-banner" role="status"><span><strong>추천 동네 지도 · {current?`${current.zone.district} ${current.zone.name}`:''}</strong><small>검증 기준점 {current?.anchors.length??0}곳</small></span><button type="button" className="ui-button" onClick={()=>setMapOpen(false)}>집 주소 지도로 돌아가기</button></div>
    <RecommendMap result={current} destination={conditions.destination} onSummary={id=>current&&summary(current,id)}/>
  </div>;
}
