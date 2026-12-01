'use client';
import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {usePathname} from 'next/navigation';
import {useApp} from './app-provider';
import {isWorkspacePath} from '@/lib/workspace';
import {rentMonths,type HousingType,type RentResult} from '@/lib/rent';
export type RentConditions={type:HousingType;month:string;min:string;max:string};
type State={key:string;status:'loading'|'done'|'error';result?:RentResult;error?:string};
const Context=createContext<{conditions:RentConditions;setConditions:(next:RentConditions)=>void;state:State|null;available:boolean;query:()=>void}>(null!);
/** 월세 조건과 결과를 한 곳에 둔다. 주소를 고르면 기본 조건(단독·다가구, 최근 완료 월, 보증금 제한 없음)으로 한 번 조회한다. */
export function RentProvider({children}:{children:ReactNode}){
  const {selected,ready}=useApp(),path=usePathname();
  const [conditions,setConditionsState]=useState<RentConditions>(()=>({type:'sh',month:rentMonths()[0],min:'0',max:''}));
  const [state,setState]=useState<State|null>(null);const controller=useRef<AbortController|null>(null);
  const lat=selected?.source==='kakao'?selected.coordinates?.lat:undefined,lng=selected?.source==='kakao'?selected.coordinates?.lng:undefined;
  const available=lat!==undefined&&lng!==undefined;
  const key=available?JSON.stringify([selected!.id,lat,lng,conditions]):'';
  function run(target:RentConditions){
    if(lat===undefined||lng===undefined)return;
    controller.current?.abort();const request=new AbortController();controller.current=request;const id=JSON.stringify([selected!.id,lat,lng,target]);
    setState({key:id,status:'loading'});
    fetch('/api/rent?'+new URLSearchParams({lat:String(lat),lng:String(lng),type:target.type,month:target.month,minDeposit:target.min,maxDeposit:target.max}),{signal:request.signal})
      .then(async response=>{const body=await response.json();if(!response.ok)throw new Error(body.error??'월세 자료를 조회하지 못했습니다.');if(!request.signal.aborted)setState({key:id,status:'done',result:body});})
      .catch(e=>{if(!request.signal.aborted)setState({key:id,status:'error',error:e instanceof Error?e.message:'실거래 조회에 실패했습니다.'});});
  }
  // 새 주소를 고르거나 주택 유형을 바꾸면 바로 조회한다. 계약월(지난달)·보증금(제한 없음)은 기본값 그대로 쓴다.
  const onWorkspace=isWorkspacePath(path);
  useEffect(()=>{if(!ready||!available||!onWorkspace)return;run(conditions);return()=>controller.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[ready,available,onWorkspace,selected?.id,lat,lng,conditions.type]);
  const current=state&&state.key===key?state:null;
  return <Context.Provider value={{conditions,setConditions:setConditionsState,state:current,available,query:()=>run(conditions)}}>{children}</Context.Provider>;
}
export const useRent=()=>useContext(Context);
