'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';

/** 터치 화면에서 말줄임으로 잘린 카드 정보를 전체로 보여 주는 작은 팝오버(PC는 기존 title 툴팁).
 *  카드 밖에 겹쳐 떠서 카드 크기·목록 배치는 바뀌지 않고, 카드 선택 버튼과 분리되어 선택 상태도 바꾸지 않는다. */
export function FullInfoPopover({label,children}:{label:string;children:ReactNode}){
  const [open,setOpen]=useState(false);const box=useRef<HTMLSpanElement>(null);
  useEffect(()=>{
    if(!open)return;
    const outside=(e:PointerEvent)=>{if(!box.current?.contains(e.target as Node))setOpen(false);};
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(false);};
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
  },[open]);
  return <span className="full-info" ref={box}>
    <button type="button" className="full-info-btn" aria-expanded={open} aria-label={`${label} 전체 정보 보기`} onClick={()=>setOpen(o=>!o)}>전체</button>
    {open&&<span className="full-info-pop" role="dialog" aria-label={`${label} 전체 정보`}>{children}</span>}
  </span>;
}
