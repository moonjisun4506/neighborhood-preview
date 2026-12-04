'use client';
import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {reuseVerification} from '@/lib/recommend-context';
import {useApp} from './app-provider';
import {categoryLabel,distanceRange,emptyConditions,hasDistanceCondition,hasTimeCondition,limitText,minuteRange,type Check,type Conditions,type Zone,type ZoneResult} from '@/lib/recommend';
export type Action={label:string;kind:'send'|'relax'|'keep';relax?:{key:Check['key'];to:number}};
export type ResultSnapshot={conditions:Conditions;shown:ZoneResult[];reasons:Record<string,string>};
export type Message={role:'user'|'assistant';text:string;actions?:Action[];result?:ResultSnapshot};
type Saved={messages:Message[];conditions:Conditions;results:ZoneResult[];reasons:Record<string,string>;selected:string|null};
const storageKey='np-recommend-v1',intro:Message={role:'assistant',text:'원하는 동네 조건을 편하게 적어 주세요. 예: "연세대학교까지 대중교통 30분 이내, 편의점·세탁소는 도보 5분, 올리브영·다이소는 도보 10분 이내인 동네 3곳"'};
async function post<T>(path:string,body:unknown,signal?:AbortSignal):Promise<T>{const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});const b=await r.json().catch(()=>({}));if(!r.ok)throw new Error(b.error??'요청을 처리하지 못했습니다.');return b as T;}
export const modeLabel=(c:Conditions)=>c.mode==='walk'?'도보':c.mode==='either'?'도보 또는 대중교통':'대중교통';
/** Required conditions that failed at verified anchors, with how many anchors. */
export function failures(r:ZoneResult){const map=new Map<string,{key:Check['key'];limit:number;count:number}>();for(const a of r.anchors)for(const c of a.checks)if(c.required&&(c.status==='over'||c.status==='none')){const k=String(c.key),v=map.get(k)??{key:c.key,limit:c.limit,count:0};v.count++;map.set(k,v);}return [...map.values()];}
export function counts(r:ZoneResult){return {total:r.anchors.length,pass:r.anchors.filter(a=>a.verdict==='pass').length,fail:r.anchors.filter(a=>a.verdict==='fail').length,unknown:r.anchors.filter(a=>a.verdict==='unknown').length};}
function facts(r:ZoneResult,c:Conditions){
  const n=counts(r),out=[`${r.zone.district} ${r.zone.name}: 기준점 ${n.total}곳 중 ${n.pass}곳 조건 충족, ${n.fail}곳 미충족, ${n.unknown}곳 확인 불가`];
  out.push(`주요 장소 ${c.destination!.label}에서 동네 중심까지 직선거리 약 ${r.zone.straightKm}km`);
  const k=distanceRange(r.anchors);if(hasDistanceCondition(c)&&k)out.push(`기준점 직선거리 ${k.text} (기준 ${c.maxKm}km 이내)`);
  const d=minuteRange(r.anchors,'destination');if(hasTimeCondition(c)&&d)out.push(`${c.destination!.label}까지 ${modeLabel(c)} ${d.text} (검증 ${d.count}곳)`);
  for(const f of c.facilities){const range=minuteRange(r.anchors,f.category);if(range)out.push(`${categoryLabel(f.category)} 도보 ${range.text} (검증 ${range.count}곳)`);}
  for(const f of failures(r))out.push(`${categoryLabel(f.key)} ${limitText(f.key,f.limit)} 조건 미충족 ${f.count}곳`);return out;
}
/** Up to 3: fully met first, then alternatives (partial → unknown → unmet), each by number of passing anchors. */
function ranked(results:ZoneResult[],count:number){const order={met:0,partial:1,unknown:2,unmet:3};return [...results].sort((a,b)=>order[a.status]-order[b.status]||counts(b).pass-counts(a).pass||a.zone.straightKm-b.zone.straightKm).slice(0,Math.max(count,3)).slice(0,3);}
/** Distance relaxes by 1km (limits are metres), time limits by 5 minutes. */
const relaxStep=(key:Check['key'])=>key==='distance'?1000:5;
/** '10분으로', '6km로' */
const toText=(key:Check['key'],limit:number)=>limitText(key,limit)+(key==='distance'?'로':'으로');
/** Suggests relaxing the most frequently failing required condition (+5 min / +1km). Applied only when the user clicks. */
function relaxSuggestion(results:ZoneResult[]):Action[]|null{
  const tally=new Map<string,{key:Check['key'];limit:number;count:number}>();for(const r of results)for(const f of failures(r)){const v=tally.get(String(f.key))??{...f,count:0};v.count+=f.count;tally.set(String(f.key),v);}
  const top=[...tally.values()].sort((a,b)=>b.count-a.count)[0];if(!top)return null;const to=top.limit+relaxStep(top.key);
  return [{label:`네, ${categoryLabel(top.key)} ${toText(top.key,to)} 다시 찾기`,kind:'relax',relax:{key:top.key,to}},{label:'아니요, 지금 조건 유지',kind:'keep'}];
}
type Busy='idle'|'thinking'|'searching';
type Value={mapDestination:Conditions['destination'];activate:(snapshot:ResultSnapshot)=>void;mapOpen:boolean;setMapOpen:(open:boolean)=>void;messages:Message[];conditions:Conditions;results:ZoneResult[];reasons:Record<string,string>;selected:string|null;setSelected:(code:string|null)=>void;busy:Busy;progress:string;error:string;send:(text:string)=>Promise<void>;act:(action:Action)=>void;reset:()=>void;cancel:()=>void;shown:ZoneResult[];current:ZoneResult|null};
const Context=createContext<Value|null>(null);
export function useRecommend(){const v=useContext(Context);if(!v)throw new Error('RecommendProvider missing');return v;}
// One recommendation session shared by the AI 동네 추천 tab and the fixed chat; lives in the root layout so it survives tab changes.
export function RecommendProvider({children}:{children:ReactNode}){
  const {data}=useApp();
  const [messages,setMessages]=useState<Message[]>([intro]),[conditions,setConditions]=useState<Conditions>(emptyConditions),[results,setResults]=useState<ZoneResult[]>([]),[reasons,setReasons]=useState<Record<string,string>>({}),[selected,setSelected]=useState<string|null>(null);
  const [mapSnapshot,setMapSnapshot]=useState<ResultSnapshot|null>(null);
  const [mapOpen,setMapOpen]=useState(false);// recommended zone shown in the workspace map area
  const [busy,setBusy]=useState<Busy>('idle'),[progress,setProgress]=useState(''),[error,setError]=useState('');const controller=useRef<AbortController|null>(null);const [restored,setRestored]=useState(false);
  useEffect(()=>{try{const v:Saved=JSON.parse(sessionStorage.getItem(storageKey)??'null');if(v?.messages?.length){setMessages(v.messages.some(m=>m.result)||!v.results?.length?v.messages:[...v.messages,{role:'assistant',text:'',result:{conditions:v.conditions,shown:ranked(v.results,v.conditions.count),reasons:v.reasons}}]);setConditions(v.conditions);setResults(v.results);setReasons(v.reasons);setSelected(v.selected);}}catch{}setRestored(true);return()=>controller.current?.abort();},[]);
  // Saved only after the restore has been applied, so the first render never overwrites the stored conversation.
  useEffect(()=>{if(restored)try{sessionStorage.setItem(storageKey,JSON.stringify({messages,conditions,results,reasons,selected}));}catch{}},[restored,messages,conditions,results,reasons,selected]);
  const generation=useRef(0);
  const searchCache=useRef(new Map<string,{zones:Zone[];scanned:number;excluded:number;verified:Map<string,ZoneResult>;reasons:Record<string,string>}>());
  const say=(m:Message)=>setMessages(v=>[...v,m]);
  async function runSearch(c:Conditions,more=false){
    const version=generation.current;
    const searchKey=JSON.stringify(c);
    const used=new Set(more?messages.filter(m=>m.result&&JSON.stringify(m.result.conditions)===searchKey).flatMap(m=>m.result!.shown.map(r=>r.zone.code)):[]);
    let explanation:Record<string,string>={};
    const abort=new AbortController();controller.current=abort;setBusy('searching');setMapSnapshot(null);setError('');setResults([]);setReasons({});setSelected(null);
    const done:ZoneResult[]=[];let quota=false;
    try{
      setProgress('후보 동네를 찾는 중… (카카오 지도 데이터로 서울 행정동·시설 좌표 확인)');
      let cached=searchCache.current.get(searchKey);
      if(!cached){const candidates=await post<{zones:Zone[];scanned:number;excluded:number}>('/api/recommend/candidates',{conditions:c},abort.signal);abort.signal.throwIfAborted();cached={...candidates,verified:new Map(),reasons:{}};searchCache.current.set(searchKey,cached);}
      let zones=cached.zones.filter(z=>!used.has(z.code));
      if(more&&!zones.length){const extra=await post<{zones:Zone[];scanned:number;excluded:number}>('/api/recommend/candidates',{conditions:c,exclude:[...used]},abort.signal);abort.signal.throwIfAborted();cached.zones.push(...extra.zones.filter(z=>!cached!.zones.some(old=>old.code===z.code)));zones=cached.zones.filter(z=>!used.has(z.code));}
      const {scanned,excluded}=cached;
      if(!zones.length){say({role:'assistant',text:more?'현재 탐색 범위에서 이전에 추천한 동네를 제외한 추가 후보를 찾지 못했습니다. 기존 조건은 유지합니다.':`목적지 주변 서울 행정동 ${scanned}곳 중 필수 시설 좌표가 모두 있는 후보가 없습니다${excluded?` (${excluded}곳 제외)`:''}. 시설 조건을 조정해 볼까요?`});return;}
      for(const [i,zone] of zones.entries()){
        setProgress(`${i+1}/${zones.length} · ${zone.district} ${zone.name} 기준점 ${zone.anchors.length}곳의 실제 도보·${modeLabel(c)} 경로 확인 중…`);
        const reused=messages.flatMap(m=>m.result?m.result.shown.map(result=>reuseVerification(result,m.result!.conditions,c,zone)):[]).find(Boolean);
        const r=cached.verified.get(zone.code)??reused??await post<ZoneResult>('/api/recommend/verify',{zone,conditions:c},abort.signal);abort.signal.throwIfAborted();if(!r.quotaHit&&!r.anchors.some(a=>a.checks.some(check=>['unknown','quota','skipped'].includes(check.status))))cached.verified.set(zone.code,r);done.push(r);setResults([...done]);
        if(r.quotaHit){quota=true;break;}
        if(done.filter(x=>x.status==='met').length>=c.count)break;
      }
      const shown=ranked(done,c.count);setSelected(shown[0]?.zone.code??null);
      if(shown.length){setProgress('검증 결과로 추천 이유를 정리하는 중…');const missing=shown.filter(r=>!cached.reasons[r.zone.code]);if(missing.length){const {reasons}=await post<{reasons:Record<string,string>}>('/api/recommend/explain',{zones:missing.map(r=>({code:r.zone.code,facts:facts(r,c)}))},abort.signal).catch(()=>({reasons:{}}));abort.signal.throwIfAborted();Object.assign(cached.reasons,reasons);}explanation={...cached.reasons};setReasons(explanation);}
      const met=done.filter(r=>r.status==='met').length;
      if(quota)say({role:'assistant',text:`카카오 경로 조회 한도(429)에 도달해 추가 조회를 멈췄습니다. 지금까지 확인한 ${done.length}개 동네의 결과만 보여 드리며, 확인하지 못한 항목은 '확인 불가'로 표시했습니다.`});
      else if(met>=c.count)say({role:'assistant',text:`조건을 모두 충족한 동네 ${met}곳을 찾았습니다. 카드를 눌러 지도에서 범위와 기준점을 확인해 보세요.`});
      else{const relax=relaxSuggestion(done),failing=relax?.[0].relax;
        say({role:'assistant',text:`조건을 모두 충족하는 동네가 ${met}곳${met<c.count?'으로 부족합니다':''}. 일부 위치에서만 충족한 곳은 '대안 추천'으로 표시했습니다.${failing?` ${categoryLabel(failing.key)} 조건을 ${limitText(failing.key,failing.to-relaxStep(failing.key))}에서 ${toText(failing.key,failing.to)} 늘려볼까요?`:''}`,actions:relax??undefined});}
    }catch(e){if(version!==generation.current)return;if(abort.signal.aborted){say({role:'assistant',text:`검색을 취소했습니다.${done.length?` 그때까지 확인한 ${done.length}개 동네 결과만 표시합니다.`:''}`});const shown=ranked(done,c.count);setSelected(shown[0]?.zone.code??null);}else setError(e instanceof Error?e.message:'검색에 실패했습니다.');}
    finally{if(version===generation.current){if(done.length)say({role:'assistant',text:'',result:{conditions:c,shown:ranked(done,c.count),reasons:explanation}});setBusy('idle');setProgress('');if(controller.current===abort)controller.current=null;}}
  }
  async function send(text:string){
    const value=text.trim();if(!value||busy!=='idle')return;const next=[...messages,{role:'user' as const,text:value}];setMessages(next);const version=generation.current;setBusy('thinking');setError('');
    try{
      const turn=await post<{action:'ask'|'search';reply:string;options:string[];conditions:Conditions}>('/api/recommend/chat',{messages:next.filter(m=>!m.result).map(m=>({role:m.role,text:m.text})),conditions,savedDestination:data.destinationLocation});
      if(version!==generation.current)return;
      setConditions(turn.conditions);say({role:'assistant',text:turn.reply||(turn.action==='search'?'조건을 정리했습니다. 동네를 찾아볼게요.':'조금만 더 알려 주세요.'),actions:turn.action==='ask'?turn.options.map(label=>({label,kind:'send'})):undefined});
      if(turn.action==='search')await runSearch(turn.conditions,/다른\s*동네|추가\s*후보/.test(value));else setBusy('idle');
    }catch(e){if(version!==generation.current)return;setError(e instanceof Error?e.message:'답변을 받지 못했습니다.');setBusy('idle');}
  }
  function act(action:Action){
    if(busy!=='idle')return;
    if(action.kind==='send'){void send(action.label);return;}
    say({role:'user',text:action.label});
    if(action.kind==='keep'){say({role:'assistant',text:'현재 조건을 그대로 유지합니다. 조건을 바꾸고 싶으면 언제든 입력해 주세요.'});return;}
    const {key,to}=action.relax!;const c:Conditions=key==='distance'?{...conditions,maxKm:to/1000}:key==='destination'?{...conditions,maxMinutes:to}:{...conditions,facilities:conditions.facilities.map(f=>f.category===key?{...f,maxWalkMinutes:to}:f)};
    setConditions(c);void runSearch(c);
  }
  const reset=()=>{generation.current++;searchCache.current.clear();controller.current?.abort();setBusy('idle');setProgress('');setMapOpen(false);setMapSnapshot(null);setMessages([intro]);setConditions(emptyConditions);setResults([]);setReasons({});setSelected(null);setError('');};
  const shown=ranked(results,conditions.count),current=(mapSnapshot?.shown??results).find(r=>r.zone.code===selected)??null;
  return <Context.Provider value={{mapDestination:mapSnapshot?.conditions.destination??conditions.destination,activate:setMapSnapshot,mapOpen,setMapOpen,messages,conditions,results,reasons,selected,setSelected,busy,progress,error,send,act,reset,cancel:()=>controller.current?.abort(),shown,current}}>{children}</Context.Provider>;
}
