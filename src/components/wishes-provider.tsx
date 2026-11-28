'use client';
import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {facilityCategories} from '@/lib/facilities';
import {emptyWishes,hasWishes,validWishes,wishChips,type Wishes} from '@/lib/wishes';
import {facilityIcon,facilityShort} from '@/lib/zip-icons';
// 내 조건: 정리된 모양만 이 브라우저에 둔다. 처음에 적은 문장은 저장하지 않는다.
const key='np-wishes-v1';
const Context=createContext<{wishes:Wishes;setWishes:(w:Wishes)=>void;ready:boolean}>(null!);
export function WishesProvider({children}:{children:ReactNode}){
  const [wishes,setState]=useState<Wishes>(emptyWishes);const [ready,setReady]=useState(false);
  useEffect(()=>{try{const v=JSON.parse(localStorage.getItem(key)??'null');if(validWishes(v))setState(v);}catch{}setReady(true);},[]);
  const setWishes=(w:Wishes)=>{setState(w);try{localStorage.setItem(key,JSON.stringify(w));}catch{}};
  return <Context.Provider value={{wishes,setWishes,ready}}>{children}</Context.Provider>;
}
export const useWishes=()=>useContext(Context);
export function WishChips({wishes}:{wishes:Wishes}){const chips=wishChips(wishes);return chips.length?<span className="wish-chips">{chips.map(c=><span key={c} className="wish-chip">{c}</span>)}</span>:<span className="hint">아직 정한 조건이 없어요</span>;}
/** 한 문장으로 적으면 AI가 조건으로 정리하고, 칩을 눌러 직접 고칠 수도 있다. */
export function WishesEditor({compact=false,onDone}:{compact?:boolean;onDone?:()=>void}){
  const {wishes,setWishes}=useWishes();const [text,setText]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');const [open,setOpen]=useState(!compact);
  async function parse(){
    if(!text.trim())return;setBusy(true);setMessage('');
    try{const response=await fetch('/api/ai/conditions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})}),body=await response.json();
      if(!response.ok)throw new Error(body.error??'조건을 정리하지 못했어요.');setWishes(body.wishes);setText('');setOpen(true);
      setMessage(hasWishes(body.wishes)?'AI가 조건을 정리했어요. 맞지 않으면 아래에서 바로 고쳐 주세요.':'문장에서 조건을 찾지 못했어요. 아래에서 직접 골라 주세요.');onDone?.();}
    catch(e){setMessage(e instanceof Error?e.message:'조건을 정리하지 못했어요.');setOpen(true);}finally{setBusy(false);}
  }
  const toggle=(patch:Partial<Wishes>)=>setWishes({...wishes,...patch});
  return <section className="wishes-editor" aria-label="내 조건">
    <form className="row-form wish-form" onSubmit={e=>{e.preventDefault();void parse();}}>
      <label htmlFor="wish-text" className="sr-only">원하는 동네 조건 한 문장</label>
      <input id="wish-text" value={text} maxLength={200} autoComplete="off" onChange={e=>setText(e.target.value)} placeholder="예: 조용하고 스터디카페 가까운 곳, 월세 50 이하"/>
      <button className="btn btn-primary btn-small" disabled={busy||!text.trim()}>{busy?'정리 중…':'AI로 정리'}</button>
    </form>
    <p className="message" role="status" aria-live="polite">{message}</p>
    <p className="hint">적은 문장은 조건을 정리할 때만 AI(OpenAI)로 보내고 저장하지 않아요. 정리된 조건만 이 브라우저에 남아요.</p>
    {compact&&!open?<button type="button" className="link-btn" onClick={()=>setOpen(true)}>직접 고르기 ▾</button>:<div className="wish-picker">
      <div className="map-subs wrap" role="group" aria-label="생활 조건">
        <button type="button" className="map-sub" aria-pressed={wishes.quiet} onClick={()=>toggle({quiet:!wishes.quiet})}>🔇 조용한 곳</button>
        <button type="button" className="map-sub" aria-pressed={wishes.nearStation} onClick={()=>toggle({nearStation:!wishes.nearStation})}>🚇 역·정류장 가까이</button>
        <button type="button" className="map-sub" aria-pressed={wishes.shortCommute} onClick={()=>toggle({shortCommute:!wishes.shortCommute})}>🏫 학교·직장 가까이</button>
      </div>
      <div className="map-subs wrap" role="group" aria-label="가까이 있었으면 하는 시설">{facilityCategories.map(([id,label])=>{const on=wishes.facilities.includes(id),icon=facilityIcon(id);return <button key={id} type="button" className="map-sub" aria-pressed={on} onClick={()=>toggle({facilities:on?wishes.facilities.filter(x=>x!==id):[...wishes.facilities,id]})}><span className="map-sub-icon">{icon?<img src={icon} alt=""/>:<span className="map-icon-text">{facilityShort(id)}</span>}</span>{label}</button>;})}</div>
      <label className="wish-rent">월세 상한 <input type="number" min="1" max="1000" step="1" placeholder="없음" value={wishes.rentMax??''} onChange={e=>{const v=e.target.valueAsNumber;toggle({rentMax:Number.isFinite(v)&&v>0&&v<=1000?v:null});}}/> 만원</label>
      {hasWishes(wishes)&&<button type="button" className="link-btn" onClick={()=>setWishes(emptyWishes)}>조건 모두 지우기</button>}
    </div>}
  </section>;
}
