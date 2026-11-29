'use client';
import {useEffect,useRef,useState} from 'react';
import {usePathname} from 'next/navigation';
import {useApp} from './app-provider';
import {useTransit} from './transit-provider';
import {Icon} from './shell';
import {useRecommend} from './recommend-provider';
import {RecommendConversation,RecommendResultCards} from './recommend-screen';
import {rentMonths} from '@/lib/rent';
import type {SummaryRequest} from '@/lib/ai-summary';
type Source={id:string;text:string;source:string};
type Message={id:number;role:'user'|'assistant'|'notice'|'error';text:string;addressId:string|null;addressLabel?:string;sources?:Source[]};
const workspacePaths=['/','/explore','/transport','/summary','/recommend'];
const suggestions=['가까운 편의점은 어디야?','주요 장소까지 얼마나 걸려?','이 지역 월세 통계 알려줘','주변 소음 측정값은?'];
let nextId=1;
/** Chat messages asking for neighbourhood recommendations go to the existing AI 동네 추천 flow. */
export const isRecommendIntent=(text:string)=>/(동네|지역|행정동).{0,20}추천|추천.{0,12}(동네|지역)|살s*만한s*(동네|곳|지역)|어느s*동네|동네.{0,6}(찾아|골라|알려)/.test(text);
// Mounted once in the root layout, so the conversation and draft survive tab (route) changes and open/close.
export function AddressChatDock(){
  const path=usePathname(),show=workspacePaths.includes(path);
  const {selected,data}=useApp(),transit=useTransit();
  const recommend=useRecommend(),[mode,setMode]=useState<'general'|'recommend'>('general');
  const [messages,setMessages]=useState<Message[]>([]),[draft,setDraft]=useState(''),[open,setOpen]=useState(false),[busy,setBusy]=useState(false);
  const controller=useRef<AbortController|null>(null),log=useRef<HTMLDivElement>(null),lastAddress=useRef<string|null|undefined>(undefined);
  const usable=selected?.source==='kakao'&&!!selected.coordinates;const addressId=usable?selected!.id:null;
  // When the selected house changes, mark the boundary; later requests only carry the new address's turns.
  useEffect(()=>{
    if(lastAddress.current===undefined||lastAddress.current===addressId){lastAddress.current=addressId;return;}
    lastAddress.current=addressId;controller.current?.abort();setBusy(false);
    setMessages(m=>m.some(x=>x.role==='user')?[...m,{id:nextId++,role:'notice',addressId,text:addressId?`기준 주소가 ‘${selected!.address}’(으)로 바뀌었습니다. 위 대화는 이전 주소 기준이며, 이제부터는 새 주소의 조회 자료로만 답합니다.`:'선택한 주소가 해제되었습니다. 주소를 다시 선택하면 질문할 수 있어요.'}]:m);
  },[addressId]);// eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{log.current?.scrollTo({top:log.current.scrollHeight});},[messages,busy,open]);
  useEffect(()=>()=>controller.current?.abort(),[]);
  async function send(text:string){
    text=text.trim();if(!text||busy)return;
    if(isRecommendIntent(text)){setDraft('');setMode('recommend');if(recommend.busy==='idle')void recommend.send(text);return;}
    if(!usable){setDraft('');setMessages(m=>[...m,{id:nextId++,role:'user',text,addressId:null},{id:nextId++,role:'error',text:'주소 질문은 집 주소를 검색·선택한 뒤 할 수 있어요. 동네 추천은 위의 [AI 동네 추천 시작]으로 바로 시작할 수 있어요.',addressId:null}]);return;}
    const house=selected!;
    const question:Message={id:nextId++,role:'user',text,addressId:house.id,addressLabel:house.address};
    const history=[...messages,question].filter(m=>m.addressId===house.id&&(m.role==='user'||m.role==='assistant')).slice(-12).map(m=>({role:m.role,text:m.text}));
    setMessages(m=>[...m,question]);setDraft('');setBusy(true);
    const abort=new AbortController();controller.current=abort;
    const request:SummaryRequest={monthlyCalculation:transit.monthlyCalculation,selectedRoute:transit.selectedRoute??undefined,addresses:[house],radius:data.radius,destination:data.destinationLocation,days:data.commuteDays,roundTrip:data.commuteRoundTrip,month:rentMonths()[0],type:'sh',min:0,max:null,transit:[{addressId:house.id,nearby:transit.nearby?.data??null,routes:transit.routes?.data??null}]};
    try{
      const response=await fetch('/api/ai/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({request,messages:history}),signal:abort.signal});
      const body=await response.json();if(abort.signal.aborted)return;
      if(!response.ok)throw new Error(body.error??'답변을 받지 못했습니다.');
      setMessages(m=>[...m,{id:nextId++,role:'assistant',text:body.reply,sources:body.sources,addressId:house.id,addressLabel:house.address}]);
    }catch(e){if(!abort.signal.aborted)setMessages(m=>[...m,{id:nextId++,role:'error',text:e instanceof Error?e.message:'답변을 받지 못했습니다.',addressId:house.id}]);}
    finally{if(!abort.signal.aborted)setBusy(false);}
  }
  return <>
    <aside className={'chat-dock'+(open?' chat-open':'')} hidden={!show} aria-label="AI 동네 챗봇">
      <header className="chat-head"><span className="chat-avatar"><Icon name="smart_toy"/></span><div><strong>AI 동네 챗봇</strong><small>{usable?`기준 주소 · ${selected!.address}`:'주소를 선택하면 질문할 수 있어요'}</small></div><button type="button" className="chat-close" aria-label="챗봇 닫기" onClick={()=>setOpen(false)}><Icon name="close"/></button></header>
      {mode==='recommend'?<div className="chat-recommend">
        <div className="chat-mode-bar"><strong><Icon name="travel_explore"/> AI 동네 추천 중</strong><button type="button" className="ui-button" onClick={recommend.reset} disabled={recommend.busy==='thinking'}>새 대화</button><button type="button" className="ui-button" onClick={()=>setMode('general')}>추천 종료</button></div>
        <p className="field-help">서울 동네(행정동) 추천 대화입니다. 현재 선택한 집 주소 질문과 따로 진행되며, 종료해도 조건과 결과는 유지됩니다.</p>
        {path==='/recommend'?<p className="chat-notice" role="status">왼쪽 AI 동네 추천 화면에서 같은 대화가 이어지고 있어요. 다른 탭으로 이동하면 여기에서 계속할 수 있어요.</p>:<><RecommendConversation inputId="chat-recommend-input" compact/><RecommendResultCards/></>}
      </div>:<>
      <section className="chat-recommend-guide" aria-label="AI 동네 추천 안내"><strong>나에게 맞는 동네를 찾고 있나요?</strong><p>학교·직장과의 거리, 주변 편의시설 등 원하는 조건을 알려주세요.</p><button type="button" className="ui-button selected" onClick={()=>setMode('recommend')}>AI 동네 추천 시작</button></section>
      <div className="chat-log" ref={log} aria-live="polite">
        {!messages.length&&<div className="chat-empty"><p>현재 선택한 집 주소의 <b>실제 조회 자료</b>로만 답해요. 다른 탭을 보면서도 질문할 수 있어요.</p><div className="chat-suggestions">{suggestions.map(s=><button type="button" key={s} disabled={!usable||busy} onClick={()=>void send(s)}>{s}</button>)}</div></div>}
        {messages.map(m=>m.role==='notice'?<p key={m.id} className="chat-notice" role="status">{m.text}</p>:<div key={m.id} className={'chat-bubble chat-'+m.role}>{m.role==='assistant'&&m.addressLabel&&<small className="chat-address">{m.addressLabel} 기준</small>}<p>{m.text}</p>{!!m.sources?.length&&<details className="chat-sources"><summary>근거 {m.sources.length}개</summary><ul>{m.sources.map(s=><li key={s.id}>{s.text}<small>{s.source}</small></li>)}</ul></details>}</div>)}
        {busy&&<div className="chat-bubble chat-assistant chat-typing" role="status"><p>조회 자료를 확인하는 중…</p></div>}
      </div>
      <form className="chat-input" onSubmit={e=>{e.preventDefault();void send(draft);}}><textarea aria-label="AI 챗봇 질문 입력" rows={2} maxLength={1000} value={draft} placeholder={usable?'이 동네에 대해 물어보거나 동네 추천을 요청하세요':'동네 추천을 요청하거나, 집 주소를 선택한 뒤 질문하세요'} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send(draft);}}}/><button type="submit" className="ui-button selected" aria-label="질문 보내기" disabled={busy||!draft.trim()}><Icon name="send"/></button></form>
      <p className="chat-foot">조회되지 않은 수치는 만들지 않아요 · 소음·치안은 참고 정보이며 집의 실제 수준이 아닙니다.</p>
      </>}
    </aside>
    <button type="button" className="chat-fab" hidden={!show||open} aria-label="AI 챗봇 열기" onClick={()=>setOpen(true)}><Icon name="smart_toy"/><span>AI 챗봇</span>{messages.length>0&&<i aria-hidden="true"/>}</button>
  </>;
}
