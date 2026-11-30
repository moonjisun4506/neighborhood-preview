'use client';
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {useApp} from './app-provider';
import {useTransit} from './transit-provider';
import {Icon} from './shell';
import {useRecommend} from './recommend-provider';
import {RecommendConversation,RecommendResultCards} from './recommend-screen';
import {AiSummaryPanel} from './ai-summary-panel';
import {rentMonths} from '@/lib/rent';
import type {SummaryRequest} from '@/lib/ai-summary';
import {useFacilities} from './facilities-provider';
import {answerWalkingQuestion,type ChatPlace} from '@/lib/chat-walking';
import {fetchChatWalking} from '@/lib/route-client';
type Source={id:string;text:string;source:string};
type Message={id:number;role:'user'|'assistant'|'notice'|'error';text:string;addressId:string|null;addressLabel?:string;sources?:Source[];places?:ChatPlace[]};
const suggestions=['가까운 편의점은 어디야?','주요 장소까지 얼마나 걸려?','이 지역 월세 통계 알려줘','주변 소음 측정값은?'];
let nextId=1;
/** Chat messages asking for neighbourhood recommendations go to the existing AI 동네 추천 flow. */
export const isRecommendIntent=(text:string)=>/(동네|지역|행정동).{0,20}추천|추천.{0,12}(동네|지역)|살\s*만한\s*(동네|곳|지역)|어느\s*동네|동네.{0,6}(찾아|골라|알려)/.test(text);
type Ai={messages:Message[];draft:string;setDraft:(v:string)=>void;busy:boolean;usable:boolean;mode:'general'|'recommend';setMode:(m:'general'|'recommend')=>void;
  open:boolean;setOpen:(v:boolean)=>void;recommendOpen:boolean;setRecommendOpen:(v:boolean)=>void;summaryOpen:boolean;setSummaryOpen:(v:boolean)=>void;
  send:(text:string)=>Promise<void>;startRecommend:()=>void;endRecommend:()=>void;openSummary:()=>void;mapPlace:ChatPlace|null;showPlace:(place:ChatPlace)=>void};
const Context=createContext<Ai|null>(null);
export function useAi(){const v=useContext(Context);if(!v)throw new Error('AiProvider missing');return v;}
/** Chat, AI 동네 추천 card and AI 요약 card state. Lives in the root layout so page changes and open/close never reset it. */
export function AiProvider({children}:{children:ReactNode}){
  const {selected,data}=useApp(),transit=useTransit(),recommend=useRecommend();
  const facilities=useFacilities();const [mapPlace,setMapPlace]=useState<ChatPlace|null>(null);
  const showPlace=(place:ChatPlace)=>{recommend.setMapOpen(false);if(place.kind)transit.focusStation(place.id);else facilities.focus(place.id);setMapPlace({...place});setOpen(false);};
  const [mode,setMode]=useState<'general'|'recommend'>('general'),[messages,setMessages]=useState<Message[]>([]),[draft,setDraft]=useState(''),[busy,setBusy]=useState(false);
  const [open,setOpen]=useState(false),[recommendOpen,setRecommendOpen]=useState(false),[summaryOpen,setSummaryOpen]=useState(false);
  const controller=useRef<AbortController|null>(null),lastAddress=useRef<string|null|undefined>(undefined);
  const usable=selected?.source==='kakao'&&!!selected.coordinates;const addressId=usable?selected!.id:null;
  // When the selected house changes, mark the boundary; later requests only carry the new address's turns.
  useEffect(()=>{
    if(lastAddress.current===undefined||lastAddress.current===addressId){lastAddress.current=addressId;return;}
    lastAddress.current=addressId;controller.current?.abort();setBusy(false);setMapPlace(null);
    setMessages(m=>m.some(x=>x.role==='user')?[...m,{id:nextId++,role:'notice',addressId,text:addressId?`기준 주소가 ‘${selected!.address}’(으)로 바뀌었습니다. 위 대화는 이전 주소 기준이며, 이제부터는 새 주소의 조회 자료로만 답합니다.`:'선택한 주소가 해제되었습니다. 주소를 다시 선택하면 질문할 수 있어요.'}]:m);
  },[addressId]);// eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>()=>controller.current?.abort(),[]);
  const startRecommend=useCallback(()=>{setMode('recommend');setRecommendOpen(true);},[]);
  const endRecommend=useCallback(()=>{setMode('general');recommend.setMapOpen(false);},[recommend]);
  // Former "AI 요약" tab/links land here: expand the card (and the mobile sheet) and bring it into view.
  const openSummary=useCallback(()=>{setSummaryOpen(true);setOpen(true);setTimeout(()=>document.getElementById('ai-summary-card')?.scrollIntoView({block:'nearest',behavior:'smooth'}),60);},[]);
  async function send(text:string){
    text=text.trim();if(!text||busy)return;
    if(isRecommendIntent(text)){setDraft('');startRecommend();if(recommend.busy==='idle')void recommend.send(text);return;}
    if(!usable){setDraft('');setMessages(m=>[...m,{id:nextId++,role:'user',text,addressId:null},{id:nextId++,role:'error',text:'주소 질문은 집 주소를 검색·선택한 뒤 할 수 있어요. 동네 추천은 아래 ‘AI 동네 추천’에서 바로 시작할 수 있어요.',addressId:null}]);return;}
    const house=selected!;
    const question:Message={id:nextId++,role:'user',text,addressId:house.id,addressLabel:house.address};
    const history=[...messages,question].filter(m=>m.addressId===house.id&&(m.role==='user'||m.role==='assistant')).slice(-12).map(m=>({role:m.role,text:m.text}));
    setMessages(m=>[...m,question]);setDraft('');setBusy(true);
    const abort=new AbortController();controller.current=abort;
    const request:SummaryRequest={monthlyCalculation:transit.monthlyCalculation,addresses:[house],radius:data.radius,destination:data.destinationLocation,days:data.commuteDays,roundTrip:data.commuteRoundTrip,month:rentMonths()[0],type:'sh',min:0,max:null,transit:[{addressId:house.id,nearby:transit.nearby?.data??null,routes:transit.routes?.data??null}]};
    try{
      const walking=await answerWalkingQuestion(text,house.coordinates!,facilities.places,transit.allStations,destination=>fetchChatWalking(house.coordinates!,destination,abort.signal),abort.signal);
      if(abort.signal.aborted)return;
      if(walking){setMessages(m=>[...m,{id:nextId++,role:'assistant',text:walking.reply,places:walking.places,addressId:house.id,addressLabel:house.address}]);return;}
      const response=await fetch('/api/ai/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({request,messages:history}),signal:abort.signal});
      const body=await response.json();if(abort.signal.aborted)return;
      if(!response.ok)throw new Error(body.error??'답변을 받지 못했습니다.');
      setMessages(m=>[...m,{id:nextId++,role:'assistant',text:body.reply,sources:body.sources,addressId:house.id,addressLabel:house.address}]);
    }catch(e){if(!abort.signal.aborted)setMessages(m=>[...m,{id:nextId++,role:'error',text:e instanceof Error?e.message:'답변을 받지 못했습니다.',addressId:house.id}]);}
    finally{if(!abort.signal.aborted)setBusy(false);}
  }
  return <Context.Provider value={{messages,draft,setDraft,busy,usable,mode,setMode,open,setOpen,recommendOpen,setRecommendOpen,summaryOpen,setSummaryOpen,send,startRecommend,endRecommend,openSummary,mapPlace,showPlace}}>{children}</Context.Provider>;
}
function Fold({id,title,open,onToggle,children,badge}:{id:string;title:string;open:boolean;onToggle:()=>void;children:ReactNode;badge?:ReactNode}){
  return <section className={'win ai-fold'+(open?' is-open':'')} id={id} aria-label={title}>
    <button type="button" className="win-bar ai-fold-head" aria-expanded={open} aria-controls={id+'-body'} onClick={onToggle}><span className="win-dots" aria-hidden="true"><i/><i/><i/></span><span className="win-title">{title}</span>{badge}<span className="ai-fold-chevron" aria-hidden="true">{open?'▴':'▾'}</span></button>
    {/* Kept mounted while folded so a conversation or generated summary is never lost. */}
    <div className="ai-fold-body" id={id+'-body'} hidden={!open}>{children}</div>
  </section>;
}
/** AI area: ① chat (always shown) ② AI 동네 추천 (folded) ③ AI 요약 (folded). PC: left column; mobile: floating sheet. */
export function AiArea(){
  const ai=useAi(),{selected}=useApp(),recommend=useRecommend();const log=useRef<HTMLDivElement>(null);
  const {messages,draft,setDraft,busy,usable,mode,open,setOpen,send}=ai;
  useEffect(()=>{log.current?.scrollTo({top:log.current.scrollHeight});},[messages,busy,open]);
  return <>
    <div className={'col-ai'+(open?' ai-open':'')}>
      <aside className="chat-dock win" aria-label="AI 동네 챗봇">
        <header className="win-bar chat-head"><span className="win-dots" aria-hidden="true"><i/><i/><i/></span><div className="chat-head-text"><h2 className="win-title">🤖 AI챗봇.app</h2><small>{mode==='recommend'?'AI 동네 추천 대화 중':usable?`기준 주소 · ${selected!.address}`:'주소를 선택하면 질문할 수 있어요'}</small></div><button type="button" className="chat-close" aria-label="챗봇 닫기" onClick={()=>setOpen(false)}><Icon name="close"/></button></header>
        {mode==='recommend'?<div className="chat-recommend">
          <div className="chat-mode-bar"><strong><Icon name="travel_explore"/> AI 동네 추천 중</strong><button type="button" className="ui-button" onClick={recommend.reset} disabled={recommend.busy==='thinking'}>새 대화</button><button type="button" className="ui-button" onClick={ai.endRecommend}>추천 종료</button></div>
          <RecommendConversation inputId="chat-recommend-input" compact/><RecommendResultCards onShowMap={()=>setOpen(false)}/>
        </div>:<>
        <div className="chat-log" ref={log} aria-live="polite">
          {!messages.length&&<div className="chat-empty"><p>현재 선택한 집 주소의 <b>실제 조회 자료</b>로만 답해요.</p><div className="chat-suggestions">{suggestions.map(s=><button type="button" key={s} disabled={!usable||busy} onClick={()=>void send(s)}>{s}</button>)}</div></div>}
          {messages.map(m=>m.role==='notice'?<p key={m.id} className="chat-notice" role="status">{m.text}</p>:<div key={m.id} className={'chat-bubble chat-'+m.role}>{m.role==='assistant'&&m.addressLabel&&<small className="chat-address">{m.addressLabel} 기준</small>}<p>{m.text}</p>{m.places?.map(place=><button type="button" className="ui-button" key={place.id} disabled={m.addressId!==selected?.id} onClick={()=>ai.showPlace(place)}>{place.name} {"· 지도에서 보기"}</button>)}{!!m.sources?.length&&<details className="chat-sources"><summary>근거 {m.sources.length}개</summary><ul>{m.sources.map(s=><li key={s.id}>{s.text}<small>{s.source}</small></li>)}</ul></details>}</div>)}
          {busy&&<div className="chat-bubble chat-assistant chat-typing" role="status"><p>조회 자료를 확인하는 중…</p></div>}
        </div>
        <form className="chat-input" onSubmit={e=>{e.preventDefault();void send(draft);}}><textarea aria-label="AI 챗봇 질문 입력" rows={2} maxLength={1000} value={draft} placeholder={usable?'이 동네에 대해 물어보세요':'집 주소를 선택한 뒤 질문하세요'} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send(draft);}}}/><button type="submit" className="btn btn-primary btn-small" aria-label="질문 보내기" disabled={busy||!draft.trim()}><Icon name="send"/></button></form>
        <p className="chat-foot">조회되지 않은 수치는 만들지 않아요 · 소음·치안은 참고 정보예요.</p>
        </>}
      </aside>
      <Fold id="ai-recommend-card" title="🧭 AI 동네 추천" open={ai.recommendOpen} onToggle={()=>ai.setRecommendOpen(!ai.recommendOpen)} badge={mode==='recommend'?<span className="ai-fold-badge">진행 중</span>:null}>
        {mode==='recommend'?<div className="chat-recommend-guide" aria-label="AI 동네 추천 안내"><strong>추천 대화가 위 챗봇 창에서 진행 중이에요.</strong><p>조건과 결과는 탭을 옮겨도 유지돼요. 챗봇 창의 [추천 종료]를 누르면 현재 주소 질문으로 돌아가요.</p></div>
          :<section className="chat-recommend-guide" aria-label="AI 동네 추천 안내"><strong>나에게 맞는 동네를 찾고 있나요?</strong><p>학교·직장과의 거리, 주변 편의시설 등 원하는 조건을 알려주세요.</p><button type="button" className="btn btn-primary btn-small" onClick={ai.startRecommend}>AI 동네 추천 시작</button></section>}
      </Fold>
      <Fold id="ai-summary-card" title="✨ AI 요약" open={ai.summaryOpen} onToggle={()=>ai.setSummaryOpen(!ai.summaryOpen)}>
        <AiSummaryPanel/>
      </Fold>
    </div>
    <button type="button" className="chat-fab" hidden={open} aria-label="AI 챗봇 열기" onClick={()=>setOpen(true)}><Icon name="smart_toy"/><span>AI 챗봇</span>{messages.length>0&&<i aria-hidden="true"/>}</button>
  </>;
}
