'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import {useApp} from './app-provider';
import {Button} from './ui';
import {RecommendMap} from './recommend-map';
import {categoryLabel,conditionText,emptyConditions,minuteRange,zoneStatusLabels,type Check,type Conditions,type Zone,type ZoneResult} from '@/lib/recommend';
type Action={label:string;kind:'send'|'relax'|'keep';relax?:{key:Check['key'];to:number}};
type Message={role:'user'|'assistant';text:string;actions?:Action[]};
type Saved={messages:Message[];conditions:Conditions;results:ZoneResult[];reasons:Record<string,string>;selected:string|null};
const storageKey='np-recommend-v1',intro:Message={role:'assistant',text:'원하는 동네 조건을 편하게 적어 주세요. 예: "연세대학교까지 대중교통 30분 이내, 편의점·세탁소는 도보 5분, 올리브영·다이소는 도보 10분 이내인 동네 3곳"'};
async function post<T>(path:string,body:unknown,signal?:AbortSignal):Promise<T>{const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});const b=await r.json().catch(()=>({}));if(!r.ok)throw new Error(b.error??'요청을 처리하지 못했습니다.');return b as T;}
const modeLabel=(c:Conditions)=>c.mode==='walk'?'도보':'대중교통';
/** Required conditions that failed at verified anchors, with how many anchors. */
function failures(r:ZoneResult){const map=new Map<string,{key:Check['key'];limit:number;count:number}>();for(const a of r.anchors)for(const c of a.checks)if(c.required&&(c.status==='over'||c.status==='none')){const k=String(c.key),v=map.get(k)??{key:c.key,limit:c.limit,count:0};v.count++;map.set(k,v);}return [...map.values()];}
function counts(r:ZoneResult){return {total:r.anchors.length,pass:r.anchors.filter(a=>a.verdict==='pass').length,fail:r.anchors.filter(a=>a.verdict==='fail').length,unknown:r.anchors.filter(a=>a.verdict==='unknown').length};}
function facts(r:ZoneResult,c:Conditions){
  const n=counts(r),out=[`${r.zone.district} ${r.zone.name}: 기준점 ${n.total}곳 중 ${n.pass}곳 조건 충족, ${n.fail}곳 미충족, ${n.unknown}곳 확인 불가`];
  const d=minuteRange(r.anchors,'destination');if(d)out.push(`${c.destination!.label}까지 ${modeLabel(c)} ${d.text} (검증 ${d.count}곳)`);
  for(const f of c.facilities){const range=minuteRange(r.anchors,f.category);if(range)out.push(`${categoryLabel(f.category)} 도보 ${range.text} (검증 ${range.count}곳)`);}
  for(const f of failures(r))out.push(`${categoryLabel(f.key)} ${f.limit}분 조건 미충족 ${f.count}곳`);return out;
}
/** Up to 3: fully met first, then alternatives (partial → unknown → unmet), each by number of passing anchors. */
function ranked(results:ZoneResult[],count:number){const order={met:0,partial:1,unknown:2,unmet:3};return [...results].sort((a,b)=>order[a.status]-order[b.status]||counts(b).pass-counts(a).pass||a.zone.straightKm-b.zone.straightKm).slice(0,Math.max(count,3)).slice(0,3);}
/** Suggests relaxing the most frequently failing required condition (+5 min). Applied only when the user clicks. */
function relaxSuggestion(results:ZoneResult[]):Action[]|null{
  const tally=new Map<string,{key:Check['key'];limit:number;count:number}>();for(const r of results)for(const f of failures(r)){const v=tally.get(String(f.key))??{...f,count:0};v.count+=f.count;tally.set(String(f.key),v);}
  const top=[...tally.values()].sort((a,b)=>b.count-a.count)[0];if(!top)return null;const to=top.limit+5;
  return [{label:`네, ${categoryLabel(top.key)} ${to}분으로 다시 찾기`,kind:'relax',relax:{key:top.key,to}},{label:'아니요, 지금 조건 유지',kind:'keep'}];
}
export function RecommendWorkspace(){
  const {data,chooseAddress,update}=useApp();const router=useRouter();
  const [messages,setMessages]=useState<Message[]>([intro]),[conditions,setConditions]=useState<Conditions>(emptyConditions),[results,setResults]=useState<ZoneResult[]>([]),[reasons,setReasons]=useState<Record<string,string>>({}),[selected,setSelected]=useState<string|null>(null);
  const [input,setInput]=useState(''),[busy,setBusy]=useState<'idle'|'thinking'|'searching'>('idle'),[progress,setProgress]=useState(''),[error,setError]=useState('');const controller=useRef<AbortController|null>(null),list=useRef<HTMLDivElement>(null);const [restored,setRestored]=useState(false);
  useEffect(()=>{try{const v:Saved=JSON.parse(sessionStorage.getItem(storageKey)??'null');if(v?.messages?.length){setMessages(v.messages);setConditions(v.conditions);setResults(v.results);setReasons(v.reasons);setSelected(v.selected);}}catch{}setRestored(true);return()=>controller.current?.abort();},[]);
  // Saved only after the restore has been applied, so the first render never overwrites the stored conversation.
  useEffect(()=>{if(restored)try{sessionStorage.setItem(storageKey,JSON.stringify({messages,conditions,results,reasons,selected}));}catch{}},[restored,messages,conditions,results,reasons,selected]);
  useEffect(()=>{list.current?.scrollTo({top:list.current.scrollHeight,behavior:'smooth'});},[messages,busy]);
  const say=(m:Message)=>setMessages(v=>[...v,m]);
  async function runSearch(c:Conditions){
    const abort=new AbortController();controller.current=abort;setBusy('searching');setError('');setResults([]);setReasons({});setSelected(null);
    const done:ZoneResult[]=[];let quota=false;
    try{
      setProgress('후보 동네를 찾는 중… (카카오 지도 데이터로 서울 행정동·시설 좌표 확인)');
      const {zones,scanned,excluded}=await post<{zones:Zone[];scanned:number;excluded:number}>('/api/recommend/candidates',{conditions:c},abort.signal);
      if(!zones.length){say({role:'assistant',text:`목적지 주변 서울 행정동 ${scanned}곳 중 필수 시설 좌표가 모두 있는 후보가 없습니다${excluded?` (${excluded}곳 제외)`:''}. 시설 조건을 조정해 볼까요?`});return;}
      for(const [i,zone] of zones.entries()){
        setProgress(`${i+1}/${zones.length} · ${zone.district} ${zone.name} 기준점 ${zone.anchors.length}곳의 실제 도보·${modeLabel(c)} 경로 확인 중…`);
        const r=await post<ZoneResult>('/api/recommend/verify',{zone,conditions:c},abort.signal);done.push(r);setResults([...done]);
        if(r.quotaHit){quota=true;break;}
        if(done.filter(x=>x.status==='met').length>=c.count)break;
      }
      const shown=ranked(done,c.count);setSelected(shown[0]?.zone.code??null);
      if(shown.length){setProgress('검증 결과로 추천 이유를 정리하는 중…');const {reasons}=await post<{reasons:Record<string,string>}>('/api/recommend/explain',{zones:shown.map(r=>({code:r.zone.code,facts:facts(r,c)}))},abort.signal).catch(()=>({reasons:{}}));setReasons(reasons);}
      const met=done.filter(r=>r.status==='met').length;
      if(quota)say({role:'assistant',text:`오늘 TMAP 경로 조회 한도에 도달해 검색을 멈췄습니다. 지금까지 확인한 ${done.length}개 동네의 결과만 보여 드리며, 확인하지 못한 항목은 '확인 불가'로 표시했습니다.`});
      else if(met>=c.count)say({role:'assistant',text:`조건을 모두 충족한 동네 ${met}곳을 찾았습니다. 카드를 눌러 지도에서 범위와 기준점을 확인해 보세요.`});
      else{const relax=relaxSuggestion(done),failing=relax?.[0].relax;
        say({role:'assistant',text:`조건을 모두 충족하는 동네가 ${met}곳${met<c.count?'으로 부족합니다':''}. 일부 위치에서만 충족한 곳은 '대안 추천'으로 표시했습니다.${failing?` ${categoryLabel(failing.key)} 조건을 ${failing.to-5}분에서 ${failing.to}분으로 늘려볼까요?`:''}`,actions:relax??undefined});}
    }catch(e){if(abort.signal.aborted){say({role:'assistant',text:`검색을 취소했습니다.${done.length?` 그때까지 확인한 ${done.length}개 동네 결과만 표시합니다.`:''}`});const shown=ranked(done,c.count);setSelected(shown[0]?.zone.code??null);}else setError(e instanceof Error?e.message:'검색에 실패했습니다.');}
    finally{setBusy('idle');setProgress('');if(controller.current===abort)controller.current=null;}
  }
  async function send(text:string){
    const value=text.trim();if(!value||busy!=='idle')return;const next=[...messages,{role:'user' as const,text:value}];setMessages(next);setInput('');setBusy('thinking');setError('');
    try{
      const turn=await post<{action:'ask'|'search';reply:string;options:string[];conditions:Conditions}>('/api/recommend/chat',{messages:next.map(m=>({role:m.role,text:m.text})),conditions,savedDestination:data.destinationLocation});
      setConditions(turn.conditions);say({role:'assistant',text:turn.reply||(turn.action==='search'?'조건을 정리했습니다. 동네를 찾아볼게요.':'조금만 더 알려 주세요.'),actions:turn.action==='ask'?turn.options.map(label=>({label,kind:'send'})):undefined});
      setBusy('idle');if(turn.action==='search')await runSearch(turn.conditions);
    }catch(e){setError(e instanceof Error?e.message:'답변을 받지 못했습니다.');setBusy('idle');}
  }
  function act(action:Action){
    if(busy!=='idle')return;
    if(action.kind==='send'){void send(action.label);return;}
    say({role:'user',text:action.label});
    if(action.kind==='keep'){say({role:'assistant',text:'현재 조건을 그대로 유지합니다. 조건을 바꾸고 싶으면 언제든 입력해 주세요.'});return;}
    const {key,to}=action.relax!;const c:Conditions=key==='destination'?{...conditions,maxMinutes:to}:{...conditions,facilities:conditions.facilities.map(f=>f.category===key?{...f,maxWalkMinutes:to}:f)};
    setConditions(c);void runSearch(c);
  }
  const reset=()=>{controller.current?.abort();setMessages([intro]);setConditions(emptyConditions);setResults([]);setReasons({});setSelected(null);setError('');};
  const shown=ranked(results,conditions.count),current=results.find(r=>r.zone.code===selected)??null;
  const preview=(r:ZoneResult)=>{update({search:`서울 ${r.zone.district} ${r.zone.name}`});router.push('/explore');};
  const summary=(r:ZoneResult,anchorId:string)=>{const a=r.zone.anchors.find(x=>x.id===anchorId)!;chooseAddress({id:'recommend-'+anchorId,label:a.name,address:a.address,source:'kakao',coordinates:a.coordinates});router.push('/summary');};
  const last=messages.length-1;
  return <>
    <div className="workspace-map"><RecommendMap result={current} destination={conditions.destination} onSummary={id=>current&&summary(current,id)}/></div>
    <aside className="workspace-side" aria-label="AI 동네 추천 도구">
      <section className="workspace-card recommend-chat" aria-label="AI 동네 추천 대화">
        <div className="recommend-chat-head"><h2>AI 동네 추천</h2><button type="button" className="ui-button" onClick={reset} disabled={busy==='thinking'}>새 대화</button></div>
        <p className="field-help">실제 매물이 아니라 조건에 맞는 서울 동네(행정동)를 찾습니다. 시간은 TMAP 경로로 확인한 값만 표시합니다.</p>
        {conditionText(conditions).length>0&&<ul className="recommend-conditions" aria-label="현재 조건">{conditionText(conditions).map(t=><li key={t}>{t}</li>)}{conditions.unsupported.map(t=><li key={t} data-unsupported="true">{t} (지원하지 않는 시설)</li>)}</ul>}
        <div className="recommend-messages" ref={list} aria-live="polite">{messages.map((m,i)=><div key={i} className="recommend-message" data-role={m.role}><p>{m.text}</p>{m.actions&&i===last&&<div className="recommend-options">{m.actions.map(a=><button key={a.label} type="button" className="ui-button" disabled={busy!=='idle'} onClick={()=>act(a)}>{a.label}</button>)}</div>}</div>)}
          {busy==='thinking'&&<div className="recommend-message" data-role="assistant"><p role="status">조건을 정리하는 중…</p></div>}</div>
        {busy==='searching'&&<div className="recommend-progress" role="status"><span className="recommend-spinner" aria-hidden="true"/><p>{progress}</p><button type="button" className="ui-button" onClick={()=>controller.current?.abort()}>검색 취소</button></div>}
        {error&&<p className="auth-error" role="alert">{error}</p>}
        <form className="recommend-input" onSubmit={(e:FormEvent)=>{e.preventDefault();void send(input);}}><label htmlFor="recommend-input" className="sr-only">동네 조건 입력</label><textarea id="recommend-input" rows={2} maxLength={500} value={input} placeholder="조건을 입력하거나 위 버튼으로 답해 주세요" onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send(input);}}}/><button type="submit" className="ui-button selected" disabled={busy!=='idle'||!input.trim()}>보내기</button></form>
      </section>
      {shown.length>0&&<section className="recommend-results" aria-label="추천 동네">{shown.map((r,i)=>{const n=counts(r),dest=minuteRange(r.anchors,'destination'),fails=failures(r),alt=r.status!=='met';
        return <article key={r.zone.code} className="workspace-card recommend-card" data-status={r.status} aria-current={selected===r.zone.code}>
          <header><span className="recommend-rank">{alt?'대안 추천':`추천 ${i+1}`}</span><h3>{r.zone.district} {r.zone.name}</h3><span className="recommend-status" data-status={r.status}>{zoneStatusLabels[r.status]}</span></header>
          <p className="recommend-scope">탐색 범위: 행정동 안 격자 {r.zone.cells.length}칸(약 {r.zone.spacing}m 간격) · 기준점 {n.total}곳</p>
          <ul className="recommend-metrics"><li><strong>{conditions.destination?.label}까지 {modeLabel(conditions)}</strong><span>{dest?`${dest.text} (${dest.count}곳 확인)`:'확인 불가'}</span></li>
            {conditions.facilities.map(f=>{const range=minuteRange(r.anchors,f.category),none=r.anchors.filter(a=>a.checks.some(c=>c.key===f.category&&c.status==='none')).length;return <li key={f.category}><strong>{categoryLabel(f.category)} 도보{f.required?'':' (선호)'}</strong><span>{range?`${range.text} (${range.count}곳 확인)`:none?'반경 내 검색 결과 없음':'확인 불가'}</span></li>;})}</ul>
          <p className="recommend-count"><strong>{n.total}개 기준점 중 {n.pass}개에서 조건 충족</strong>{n.fail?` · 미충족 ${n.fail}곳`:''}{n.unknown?` · 확인 불가 ${n.unknown}곳`:''}</p>
          {fails.length>0&&<p className="recommend-fails">충족하지 못한 조건: {fails.map(f=>`${categoryLabel(f.key)} ${f.limit}분 이내 (${f.count}곳)`).join(', ')}</p>}
          {reasons[r.zone.code]&&<p className="recommend-reason">{reasons[r.zone.code]}</p>}
          <small className="recommend-basis">검증 기준: TMAP {conditions.mode==='walk'?'보행자':'대중교통·보행자'} 경로, 카카오 장소 검색 · {new Date(r.checkedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} 조회 · 검증하지 않은 위치의 시간은 다를 수 있습니다.</small>
          <div className="recommend-actions"><Button className={selected===r.zone.code?'selected':''} onClick={()=>setSelected(r.zone.code)}>지도에서 보기</Button><Button onClick={()=>preview(r)}>동네 미리보기</Button></div>
        </article>;})}</section>}
    </aside>
  </>;
}
