'use client';
import {useEffect,useState,type ReactNode} from 'react';

const storageKey='neighborhood-preview-memo-intro-v1';
let acknowledged=false;

export function MemoIntro({children}:{children:ReactNode}){
  const [visible,setVisible]=useState(false);
  useEffect(()=>{
    try{if(localStorage.getItem(storageKey)==='seen')return;}catch{/* Storage may be unavailable. */}
    if(!acknowledged)setVisible(true);
  },[]);
  function dismiss(){
    acknowledged=true;
    try{localStorage.setItem(storageKey,'seen');}catch{/* Keep dismissal for this session in memory. */}
    setVisible(false);
  }
  return <div className="map-memo-guide">
    {visible&&<aside className="memo-intro" aria-labelledby="memo-intro-title">
      <strong id="memo-intro-title">이 동네, 어떤가요? 🏡</strong>
      <p>마음에 드는 점이나 궁금한 점을 메모해 보세요!</p>
      <button type="button" className="memo-intro-close" aria-label="메모 안내 닫기" onClick={dismiss}>×</button>
    </aside>}
    <div className="memo-intro-trigger" onClick={dismiss}>{children}</div>
  </div>;
}
