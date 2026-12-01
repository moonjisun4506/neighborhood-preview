'use client';
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {useApp} from './app-provider';
import {useTransit} from './transit-provider';
import {Icon} from './shell';
import {useRecommend} from './recommend-provider';
import {RecommendConversation,RecommendResultCards} from './recommend-screen';
import {rentMonths} from '@/lib/rent';
import type {SummaryRequest} from '@/lib/ai-summary';
import {useFacilities} from './facilities-provider';
import type {ChatPlace} from '@/lib/chat-walking';
import {rememberChatWalking} from '@/lib/route-client';
import {ChatMarkdown} from './chat-markdown';
import {useRent} from './rent-provider';
type Source={id:string;text:string;source:string};
type Message={id:number;role:'user'|'assistant'|'notice'|'error';text:string;addressId:string|null;addressLabel?:string;sources?:Source[];places?:ChatPlace[]};
const suggestions=['이 동네 장단점 알려줘','가장 가까운 편의점까지 몇 분이야?','이 동네 어떤지 한 줄로 요약해줘'];
// 추천 질문을 눌렀거나 같은 내용을 직접 입력했는지 비교할 때 띄어쓰기·물음표·마침표 차이는 무시한다.
const sameQuestion=(text:string)=>text.replace(/[\s?？.!]/g,'');
// 추천 질문 줄은 스크롤바를 숨기므로, PC 마우스 휠(세로)로도 이 줄만 좌우로 넘길 수 있게 한다.
const suggestionWheel=(row:HTMLDivElement|null)=>{if(!row)return;const onWheel=(e:WheelEvent)=>{if(row.scrollWidth<=row.clientWidth||Math.abs(e.deltaX)>=Math.abs(e.deltaY))return;e.preventDefault();row.scrollLeft+=e.deltaY;};row.addEventListener('wheel',onWheel,{passive:false});return()=>row.removeEventListener('wheel',onWheel);};
let nextId=1;
/** Chat messages asking for neighbourhood recommendations go to the existing AI 동네 추천 flow. */
export const isRecommendIntent=(text:string)=>!(/장단점|장점|단점/.test(text)&&!/추천|찾기|찾아/.test(text))&&/(동네|지역|행정동).{0,20}추천|추천.{0,12}(동네|지역)|살\s*만한\s*(동네|곳|지역)|어느\s*동네|동네.{0,6}(찾아|찾기|골라|알려)/.test(text);
type Ai={messages:Message[];draft:string;setDraft:(v:string)=>void;busy:boolean;usable:boolean;mode:'general'|'recommend';setMode:(m:'general'|'recommend')=>void;
  open:boolean;setOpen:(v:boolean)=>void;
  send:(text:string)=>Promise<void>;startRecommend:()=>void;endRecommend:()=>void;mapPlace:ChatPlace|null;showPlace:(place:ChatPlace)=>void};
const Context=createContext<Ai|null>(null);
export function useAi(){const v=useContext(Context);if(!v)throw new Error('AiProvider missing');return v;}
/** Shared chat/recommendation session survive page changes and open/close. */
export function AiProvider({children}:{children:ReactNode}){
  const {selected,data}=useApp(),transit=useTransit(),recommend=useRecommend(),rent=useRent();
  const facilities=useFacilities();const [mapPlace,setMapPlace]=useState<ChatPlace|null>(null);
  const showPlace=(place:ChatPlace)=>{recommend.setMapOpen(false);if(place.kind)transit.focusStation(place.id);else facilities.focus(place.id);setMapPlace({...place});setOpen(false);};
  const [mode,setMode]=useState<'general'|'recommend'>('general'),[messages,setMessages]=useState<Message[]>([]),[draft,setDraft]=useState(''),[busy,setBusy]=useState(false);
  const [open,setOpen]=useState(false);
  const controller=useRef<AbortController|null>(null),lastAddress=useRef<string|null|undefined>(undefined);
  const usable=selected?.source==='kakao'&&!!selected.coordinates;const addressId=usable?selected!.id:null;
  // When the selected house changes, mark the boundary; later requests only carry the new address's turns.
  useEffect(()=>{
    if(lastAddress.current===undefined||lastAddress.current===addressId){lastAddress.current=addressId;return;}
    lastAddress.current=addressId;controller.current?.abort();setBusy(false);setMapPlace(null);
    setMessages(m=>m.some(x=>x.role==='user')?[...m,{id:nextId++,role:'notice',addressId,text:addressId?`기준 주소가 ‘${selected!.address}’(으)로 바뀌었습니다. 위 대화는 이전 주소 기준이며, 이제부터는 새 주소의 조회 자료로만 답합니다.`:'선택한 주소가 해제되었습니다. 주소를 다시 선택하면 질문할 수 있어요.'}]:m);
  },[addressId]);// eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>()=>controller.current?.abort(),[]);
  const startRecommend=useCallback(()=>{setMode('recommend');setOpen(true);},[]);
  const endRecommend=useCallback(()=>{setMode('general');recommend.setMapOpen(false);},[recommend]);
  async function send(text:string){
    text=text.trim();if(!text||busy)return;
    if(isRecommendIntent(text)){setDraft('');startRecommend();if(recommend.busy==='idle')void recommend.send(text);return;}
    if(!usable){setDraft('');setMessages(m=>[...m,{id:nextId++,role:'user',text,addressId:null},{id:nextId++,role:'error',text:'주소 질문은 집 주소를 검색·선택한 뒤 할 수 있어요. ‘나에게 맞는 동네 찾기’에서 추천을 시작할 수 있어요.',addressId:null}]);return;}
    const house=selected!;
    const question:Message={id:nextId++,role:'user',text,addressId:house.id,addressLabel:house.address};
    const history=[...messages,question].filter(m=>m.addressId===house.id&&(m.role==='user'||m.role==='assistant')).slice(-12).map(m=>({role:m.role,text:m.text}));
    setMessages(m=>[...m,question]);setDraft('');setBusy(true);
    const abort=new AbortController();controller.current=abort;
    // 월세는 월세 탭에서 고른 조건(주택 유형·기준 월·보증금)과 같은 통계를 쓰고, 주요 장소는 종류·이름을 붙여 AI가 "학교까지" 같은 질문의 대상을 구분하게 한다.
    const c=rent.conditions,min=Number.parseInt(c.min,10),max=c.max.trim()?Number.parseInt(c.max,10):null,safeMin=Number.isSafeInteger(min)&&min>=0?min:0;
    const place=data.destinationLocation,placeKind=({school:'학교',work:'직장',place:'주요 장소'} as Record<string,string>)[data.destinationType]??'주요 장소',placeName=data.destinationName.trim();
    const request:SummaryRequest={monthlyCalculation:transit.monthlyCalculation,addresses:[house],radius:data.radius,destination:place?{...place,label:`${placeKind}${placeName?` ${placeName}`:''} · ${place.label}`.slice(0,200)}:null,days:data.commuteDays,roundTrip:data.commuteRoundTrip,month:rentMonths().includes(c.month)?c.month:rentMonths()[0],type:c.type,min:safeMin,max:max!==null&&Number.isSafeInteger(max)&&max>=safeMin?max:null,transit:[{addressId:house.id,nearby:transit.nearby?.data??null,routes:transit.routes?.data??null}]};
    try{
      const response=await fetch('/api/ai/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({request,messages:history}),signal:abort.signal});
      const body=await response.json();if(abort.signal.aborted)return;
      if(!response.ok)throw new Error(body.error??'답변을 받지 못했습니다.');
      rememberChatWalking(house.coordinates!,body.walkingRoutes??[]);
      setMessages(m=>[...m,{id:nextId++,role:'assistant',text:body.reply,sources:body.sources,places:body.places,addressId:house.id,addressLabel:house.address}]);
    }catch(e){if(!abort.signal.aborted)setMessages(m=>[...m,{id:nextId++,role:'error',text:e instanceof Error?e.message:'답변을 받지 못했습니다.',addressId:house.id}]);}
    finally{if(!abort.signal.aborted)setBusy(false);}
  }
  return <Context.Provider value={{messages,draft,setDraft,busy,usable,mode,setMode,open,setOpen,send,startRecommend,endRecommend,mapPlace,showPlace}}>{children}</Context.Provider>;
}
export function AiArea(){
  const ai=useAi(),{selected}=useApp(),recommend=useRecommend();const log=useRef<HTMLDivElement>(null),col=useRef<HTMLDivElement>(null);
  const {messages,draft,setDraft,busy,usable,mode,open,setOpen,send}=ai;
  const [recommendDraft,setRecommendDraft]=useState('');const isRecommend=mode==='recommend';
  useEffect(()=>{log.current?.scrollTo({top:log.current.scrollHeight});},[messages,busy,open,mode,recommend.messages,recommend.busy,recommend.shown]);
  // Mobile: keep the fixed chat panel above the on-screen keyboard (visual viewport shrinks, layout viewport may not).
  useEffect(()=>{const vv=window.visualViewport,el=col.current;if(!vv||!el)return;
    const fit=()=>el.style.setProperty('--kb-inset',Math.max(0,Math.round(window.innerHeight-vv.height-vv.offsetTop))+'px');
    fit();vv.addEventListener('resize',fit);vv.addEventListener('scroll',fit);return()=>{vv.removeEventListener('resize',fit);vv.removeEventListener('scroll',fit);};},[]);
  // One bottom input for both modes: general questions → AI chat, 동네 추천 → the existing recommendation session.
  const text=isRecommend?recommendDraft:draft,setText=isRecommend?setRecommendDraft:setDraft;
  // 지금 채팅 기록에서 이미 물어본 추천 질문은 빼고 남은 것만 보여 준다(새 채팅이면 다시 모두 보인다).
  // 첫 질문 전에는 세로 3개(is-initial), 한 번이라도 질문하면 가로 한 줄 스크롤(is-row)로 바뀐다.
  const asked=new Set(messages.filter(m=>m.role==='user').map(m=>sameQuestion(m.text))),remainingSuggestions=suggestions.filter(s=>!asked.has(sameQuestion(s)));
  const blocked=isRecommend?recommend.busy!=='idle':busy;
  const submit=()=>{if(isRecommend){const t=recommendDraft.trim();if(!t||recommend.busy!=='idle')return;setRecommendDraft('');void recommend.send(t);}else void send(draft);};
  return <>
    <div className={'col-ai'+(open?' ai-open':'')} ref={col}>
      <aside className="chat-dock win" aria-label="AI 동네 챗봇">
        <header className="win-bar chat-head"><span className="win-dots" aria-hidden="true"><i/><i/><i/></span><div className="chat-head-text"><h2 className="win-title">🤖 AI챗봇.app</h2><small>{mode==='recommend'?'AI 동네 추천 대화 중':usable?`기준 주소 · ${selected!.address}`:'주소를 선택하면 질문할 수 있어요'}</small></div>{isRecommend&&<button type="button" className="chat-back" aria-label="일반 챗봇으로 돌아가기" title="일반 챗봇으로 돌아가기" onClick={ai.endRecommend}>←</button>}<button type="button" className="chat-close" aria-label="챗봇 닫기" onClick={()=>setOpen(false)}><Icon name="close"/></button></header>
        {isRecommend?<div className="chat-recommend" ref={log}>
          <div className="chat-mode-bar"><strong><Icon name="travel_explore"/> AI 동네 추천 중</strong><button type="button" className="ui-button" onClick={recommend.reset} disabled={recommend.busy==='thinking'}>새 대화</button><button type="button" className="ui-button" onClick={ai.endRecommend}>추천 종료</button></div>
          <RecommendConversation compact/><RecommendResultCards onShowMap={()=>setOpen(false)}/>
        </div>:
        <div className="chat-log" ref={log} aria-live="polite">
          <div className="chat-top"><button type="button" className="chat-recommend-start ui-button" onClick={ai.startRecommend}><strong>{"🏡 나에게 맞는 동네 찾기"}</strong><span>{"학교·직장 거리, 주변 편의시설 등 원하는 조건을 알려주세요."}</span></button>
          {remainingSuggestions.length>0&&<div className={'chat-suggestions '+(asked.size?'is-row':'is-initial')} ref={suggestionWheel}>{remainingSuggestions.map(s=><button type="button" key={s} disabled={!usable||busy} onClick={()=>void send(s)}>{s}</button>)}</div>}</div>
          {messages.map(m=>m.role==='notice'?<p key={m.id} className="chat-notice" role="status">{m.text}</p>:<div key={m.id} className={'chat-bubble chat-'+m.role}>{m.role==='assistant'&&m.addressLabel&&<small className="chat-address">{m.addressLabel} 기준</small>}{m.role==='assistant'?<ChatMarkdown text={m.text}/>:<p>{m.text}</p>}{m.places?.filter(place=>!place.safety).map(place=><button type="button" className="ui-button" key={place.id} disabled={m.addressId!==selected?.id} onClick={()=>ai.showPlace(place)}>{place.name} {"· 지도에서 보기"}</button>)}{!!m.sources?.length&&<details className="chat-sources"><summary>근거 {m.sources.length}개</summary><ul>{m.sources.map(s=><li key={s.id}>{s.text}<small>{s.source}</small></li>)}</ul></details>}</div>)}
          {busy&&<div className="chat-bubble chat-assistant chat-typing" role="status"><p>조회 자료를 확인하는 중…</p></div>}
        </div>}
        <form className="chat-input" data-mode={mode} onSubmit={e=>{e.preventDefault();submit();}}><textarea aria-label={isRecommend?'동네 조건 입력':'AI 챗봇 질문 입력'} rows={2} maxLength={isRecommend?500:1000} value={text} placeholder={isRecommend?'지역·시설 조건을 입력해 주세요':usable?'이 동네에 대해 물어보세요':'집 주소를 선택한 뒤 질문하세요'} onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();submit();}}}/><button type="submit" className="btn btn-primary btn-small" aria-label={isRecommend?'보내기':'질문 보내기'} disabled={blocked||!text.trim()}><Icon name="send"/></button></form>
      </aside>

    </div>
    <button type="button" className="chat-fab" hidden={open} aria-label="AI 챗봇 열기" onClick={()=>setOpen(true)}><Icon name="smart_toy"/><span>AI 챗봇</span>{messages.length>0&&<i aria-hidden="true"/>}</button>
  </>;
}
