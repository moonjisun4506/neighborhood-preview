'use client';
import Link from 'next/link';
import {usePathname,useRouter} from 'next/navigation';
import {useEffect,useRef,useState} from 'react';
import {loginHref,useAuth} from './auth-provider';
import {useApp} from './app-provider';
import {isWorkspacePath} from '@/lib/workspace';
import type {AddressRecord} from '@/lib/demo-data';
export function Icon({name}:{name:string}){return <span aria-hidden="true" className="material-symbols-outlined">{name}</span>;}
/** 메인 화면 어디서든 '🏠 내 집' 검색 펼침을 열 때 쓰는 신호 */
export const openHomeEvent='zip-open-home';
export function openHomeSearch(){window.dispatchEvent(new Event(openHomeEvent));}
function useDropdown(){
  const [open,setOpen]=useState(false);const box=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(!open)return;const close=(e:MouseEvent|KeyboardEvent)=>{if(e instanceof KeyboardEvent?e.key==='Escape':!box.current?.contains(e.target as Node))setOpen(false);};document.addEventListener('mousedown',close);document.addEventListener('keydown',close);return()=>{document.removeEventListener('mousedown',close);document.removeEventListener('keydown',close);};},[open]);
  return {open,setOpen,box};
}
/** 맨 위 메뉴 막대: 브랜드 · 🏠 내 집(검색) · 👤 계정 · 📁 저장한 집 · ⚖ 주소 비교 · 시계 (my-area 구조) */
export function Header(){
  const {data,selected}=useApp();const path=usePathname();const home=useDropdown();
  const openHome=home.setOpen;useEffect(()=>{const open=()=>openHome(true);window.addEventListener(openHomeEvent,open);return()=>window.removeEventListener(openHomeEvent,open);},[openHome]);
  return <nav className="menubar" aria-label="메뉴">
    <Link href="/" className="menubar-brand"><img src="/icons/favicon.png" alt="" width={22} height={22}/><span className="mb-brand-text">미리보기.zip</span></Link>
    <div className="mb-menu" ref={home.box}>
      <button type="button" className="menubar-item mb-home-btn" aria-expanded={home.open} aria-controls="mb-home-drop" onClick={()=>home.setOpen(!home.open)}>🏠 <span className="mb-label">내 집</span> <b>{selected?.label??'고르기'}</b> ▾</button>
      {home.open&&<div className="mb-drop home-drop" id="mb-home-drop"><HomeSearch onPicked={()=>home.setOpen(false)}/></div>}
    </div>
    <HeaderAuth/>
    <Link className="menubar-item" href="/saved" aria-current={path==='/saved'?'page':undefined}>📁 <span className="mb-label mb-long">저장한 집</span> <span className="mb-count">{data.saved.length}</span></Link>
    <Link className="menubar-item" href="/compare" aria-current={path==='/compare'?'page':undefined}>⚖ <span className="mb-label mb-long">주소 비교</span> <span className="mb-count">{data.compare.length}</span></Link>
    {!isWorkspacePath(path)&&<Link className="menubar-item" href="/">🗺 <span className="mb-label mb-long">동네 보기</span></Link>}
    <Clock/>
  </nav>;
}
function Clock(){
  const [now,setNow]=useState<string>('');
  useEffect(()=>{const tick=()=>setNow(new Date().toLocaleString('ko-KR',{month:'long',day:'numeric',weekday:'short',hour:'numeric',minute:'2-digit',timeZone:'Asia/Seoul'}));tick();const timer=setInterval(tick,30000);return()=>clearInterval(timer);},[]);
  return <span className="menubar-clock" aria-hidden="true">{now}</span>;
}
type SearchResult={results:AddressRecord[];hasMore:boolean;warning?:string;error?:string};
/** 집 주소·건물명 검색 → 고르기. 카카오 결과는 저장하지 않고 고른 주소만 보관함 규칙대로 둔다. */
export function HomeSearch({onPicked}:{onPicked?:()=>void}){
  const {data,update,chooseAddress,ready}=useApp();const router=useRouter();const path=usePathname();
  const [results,setResults]=useState<AddressRecord[]>([]),[status,setStatus]=useState<'idle'|'loading'|'done'|'error'>('idle'),[message,setMessage]=useState(''),[page,setPage]=useState(1),[hasMore,setHasMore]=useState(false);
  const controller=useRef<AbortController|null>(null);const input=useRef<HTMLInputElement>(null);
  useEffect(()=>{input.current?.focus();return()=>controller.current?.abort();},[]);
  async function search(nextPage=1){
    const query=data.search.trim();if(!query)return;controller.current?.abort();const active=new AbortController();controller.current=active;
    setStatus('loading');setMessage('');if(nextPage===1)setResults([]);
    try{const response=await fetch('/api/locations/search?'+new URLSearchParams({q:query,page:String(nextPage)}),{signal:active.signal});const body:SearchResult=await response.json();if(active.signal.aborted)return;
      if(!response.ok)throw new Error(body.error||'주소를 검색하지 못했습니다. 다시 시도해 주세요.');
      setResults(previous=>nextPage===1?body.results:[...previous,...body.results.filter(a=>!previous.some(p=>p.id===a.id))]);setPage(nextPage);setHasMore(body.hasMore);
      setMessage(body.warning??(body.results.length||nextPage>1?'':'검색 결과가 없습니다. 도로명 주소나 다른 건물명으로 다시 검색해 주세요.'));setStatus('done');
    }catch(reason){if(active.signal.aborted)return;setMessage(reason instanceof Error?reason.message:'검색에 연결할 수 없습니다.');setStatus('error');}
  }
  return <>
    <form className="row-form home-search" onSubmit={e=>{e.preventDefault();void search();}} noValidate>
      <label htmlFor="address-query" className="sr-only">관심 있는 집 주소, 건물명 또는 지역</label>
      <input ref={input} id="address-query" value={data.search} maxLength={100} autoComplete="off" placeholder="집 주소나 건물 이름 (예: 서울 마포구 포은로 8)" onChange={e=>{controller.current?.abort();update({search:e.target.value});setStatus('idle');setResults([]);setHasMore(false);setMessage('');}}/>
      <button className="btn btn-primary btn-small" disabled={!ready||!data.search.trim()||status==='loading'}>{status==='loading'?'검색 중…':'검색'}</button>
    </form>
    <p className="message" role={status==='error'?'alert':'status'} aria-live="polite">{message}</p>
    {results.length>0&&<ul className="pick-list" aria-label="검색 결과에서 고르기">{results.map(address=><li key={address.id}><button type="button" className="pick address-option" onClick={()=>{chooseAddress(address);setResults([]);setStatus('idle');onPicked?.();if(!isWorkspacePath(path))router.push('/');}}><strong>{address.label}</strong><span>{address.roadAddress||address.address}{address.jibunAddress&&address.jibunAddress!==address.address?` · 지번 ${address.jibunAddress}`:''} · {address.lookupType==='place'?'장소':'주소'}</span></button></li>)}</ul>}
    {hasMore&&<button type="button" className="link-btn" disabled={status==='loading'} onClick={()=>void search(page+1)}>검색 결과 더 보기</button>}
    <p className="drop-label">카카오 주소·장소 검색 결과에서 기준 위치를 직접 고르세요.</p>
  </>;
}
function HeaderAuth(){
  const {auth,logout}=useAuth();const path=usePathname();const menu=useDropdown();const [error,setError]=useState('');
  if(auth.status==='loading')return <span className="menubar-item mb-hello" aria-hidden="true">…</span>;
  return <div className="mb-menu" ref={menu.box}>
    <button type="button" className="menubar-item mb-hello user-menu-button" aria-haspopup="menu" aria-expanded={menu.open} aria-controls="mb-acct-drop" onClick={()=>menu.setOpen(!menu.open)}>👤 {auth.status==='user'?<b>{auth.username}</b>:'들어가기'} ▾</button>
    {menu.open&&<div className="mb-drop acct-drop user-menu" id="mb-acct-drop" role="menu">
      {auth.status==='guest'?<>
        <p className="drop-label">로그인하면 관심 주소·메모·AI 요약을 PC와 휴대폰에서 함께 볼 수 있어요. 로그인하지 않아도 모든 정보를 볼 수 있어요.</p>
        {path!=='/login'&&<Link role="menuitem" className="btn btn-primary btn-small header-login" href={loginHref(path)} onClick={()=>menu.setOpen(false)}>로그인</Link>}
        {path!=='/signup'&&<Link role="menuitem" className="btn btn-soft btn-small header-signup" href={'/signup?next='+encodeURIComponent(path)} onClick={()=>menu.setOpen(false)}>회원가입</Link>}
      </>:<>
        <p className="drop-label"><strong>{auth.username}</strong><br/>{auth.persistent?'로그인 상태 유지 중':'이 브라우저 세션 동안 로그인'}</p>
        <Link role="menuitem" className="btn btn-soft btn-small" href="/saved" onClick={()=>menu.setOpen(false)}>📁 저장한 집</Link>
        <Link role="menuitem" className="btn btn-soft btn-small" href="/compare" onClick={()=>menu.setOpen(false)}>⚖ 주소 비교</Link>
        <button type="button" role="menuitem" className="link-btn" onClick={()=>{setError('');logout().catch(e=>setError(e.message));}}>나가기(로그아웃)</button>
        {error&&<p className="message" role="alert">{error}</p>}
      </>}
    </div>}
  </div>;
}
