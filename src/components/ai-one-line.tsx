'use client';
import {useEffect,useRef,useState} from 'react';
import {useApp} from './app-provider';
import {useTransit} from './transit-provider';
import {rentMonths} from '@/lib/rent';
import type {AiSummary,SummaryRequest} from '@/lib/ai-summary';
export function OneLineContent({summary}:{summary:AiSummary}){
  const sentence=summary.sections[0]?.items[0]?.text;
  return <div className="one-line-content"><p className="one-line-sentence">{sentence}</p><details><summary>근거와 조회 시점</summary><small>{new Date(summary.generatedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} 조회 기준</small>{summary.evidence.length?summary.evidence.map(e=><p key={e.id}>{e.text}<small>{e.source}</small></p>):<p>장단점을 판단할 검증 자료가 부족해 평가를 보류했습니다.</p>}</details></div>;
}
export function AiOneLinePanel(){
  const {data,selected,storageStatus,storageBusy,cloudIds,saveAddress,update}=useApp(),transit=useTransit();
  const [summary,setSummary]=useState<AiSummary|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false),[saving,setSaving]=useState(false);
  const controller=useRef<AbortController|null>(null);
  const signature=JSON.stringify([selected?.id,selected?.coordinates,data.radius,data.destinationLocation,data.commuteDays,data.commuteRoundTrip,transit.monthlyCalculation]);
  useEffect(()=>{controller.current?.abort();setSummary(null);setBusy(false);setError('');setSaved(false);return()=>controller.current?.abort();},[signature]);
  async function generate(){
    if(selected?.source!=='kakao')return;controller.current?.abort();const abort=new AbortController();controller.current=abort;setBusy(true);setError('');setSaved(false);
    const input:SummaryRequest={summaryStyle:'oneLine',addresses:[selected],radius:data.radius,destination:data.destinationLocation,days:data.commuteDays,roundTrip:data.commuteRoundTrip,monthlyCalculation:transit.monthlyCalculation,month:rentMonths()[0],type:'sh',min:0,max:null,transit:[{addressId:selected.id,nearby:transit.nearby?.data??null,routes:transit.routes?.data??null}]};
    try{const response=await fetch('/api/ai/summary',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),signal:abort.signal});const body=await response.json();if(!response.ok)throw Error(body.error??'한줄 요약 생성 실패');if(!abort.signal.aborted)setSummary(body.summary);}catch(e){if(!abort.signal.aborted)setError(e instanceof Error?e.message:'한줄 요약 생성 실패');}finally{if(!abort.signal.aborted)setBusy(false);}
  }
  async function save(){
    if(!selected||!summary)return;setSaving(true);setError('');
    try{if(!cloudIds.includes(selected.id)&&!await saveAddress(selected.id))throw Error('관심 주소를 먼저 저장해 주세요.');const response=await fetch('/api/ai/summary/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:summary.id,addressId:selected.id})});const body=await response.json();if(!response.ok)throw Error(body.error??'요약 저장 실패');update({aiSummaries:{...data.aiSummaries,[selected.id]:body.summary}});setSaved(true);}catch(e){setError(e instanceof Error?e.message:'요약 저장 실패');}finally{setSaving(false);}
  }
  return <section className="one-line-panel" aria-label="AI 한줄 요약"><div aria-live="polite">{summary?<OneLineContent summary={summary}/>:<p className="one-line-sentence">{selected?.source==='kakao'?'현재 선택한 집의 검증된 특징을 한 문장으로 정리해요.':'집 주소를 선택하면 한줄 요약을 만들 수 있어요.'}</p>}{error&&<p role="alert">{error}</p>}</div><div className="one-line-actions"><button type="button" className="ui-button" disabled={busy||saving||storageStatus!=='ready'||selected?.source!=='kakao'} onClick={()=>void generate()}>{busy?'요약 중…':summary?'다시 요약':'AI 한줄 요약하기'}</button>{summary&&<button type="button" className="ui-button" disabled={saving||storageBusy||saved} onClick={()=>void save()}>{saved?'저장됨':saving?'저장 중…':'관심 주소에 저장'}</button>}</div></section>;
}
