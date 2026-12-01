import {test,expect} from '@playwright/test';
import {addressChat} from '../src/lib/address-chat.server';
import type {Evidence,SummaryRequest} from '../src/lib/ai-summary';
const input:SummaryRequest={addresses:[{id:'home',label:'집',address:'검증 주소',source:'kakao',coordinates:{lat:37.55,lng:126.91}}],radius:500,destination:null,days:20,roundTrip:true,month:'202610',type:'sh',min:0,max:null,transit:[]};
const evidence:Evidence[]=[{id:'walk',section:'facilities',text:'편의점 실제 도보 4분 · 260m',source:'TMAP 확인된 도보 경로'},{id:'noise',section:'noise',text:'주변 측정지점 주간 비교적 높은 편 · 집 내부 소음 아님',source:'동일 분기·지역 유형 비교'},{id:'safety',section:'safety',text:'경찰서 직선거리 180m · 안전 평가 아님',source:'카카오 장소 검색'}];
test('MOCK pros/cons reuses verified evidence in one AI call with sources and no invented drawback',async()=>{
  const original=globalThis.fetch,key=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='mock-key';let calls=0,answer='편의점은 실제 도보 4분 · 260m로 확인됐어요. 주변 측정지점의 주간 값은 비교적 높은 편이지만 집 내부 소음을 뜻하지 않아요.';let ids=['walk','noise'];
  globalThis.fetch=async(url,init)=>{calls++;expect(String(url)).toBe('https://api.openai.com/v1/responses');const body=JSON.parse(String(init?.body));expect(body.instructions).toContain('핵심 장점 최대 2개와 단점 최대 2개');expect(body.instructions).toContain('자료 부족은 단점으로 평가하지 않고');expect(body.instructions).toContain('직선거리');return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({answer,evidence_ids:ids})}]}]});};
  try{
    const result=await addressChat(input,[{role:'user',text:'이 동네 장단점 알려줘'}],evidence);expect(result.reply).toBe(answer);expect(result.sources.map(s=>s.id)).toEqual(ids);expect(calls).toBe(1);
    answer='검증된 자료가 부족해 장단점을 판단하기 어려워요. 확인된 단점을 임의로 만들지 않고 추가 확인이 필요해요.';ids=[];expect((await addressChat(input,[{role:'user',text:'이 동네 장단점 알려줘'}],[])).reply).toBe(answer);
    answer='편의점은 도보 99분이에요. 추가 확인이 필요해요.';await expect(addressChat(input,[{role:'user',text:'이 동네 장단점 알려줘'}],evidence)).rejects.toThrow('확인되지 않는 수치');
    answer='첫 문장입니다. 두 번째입니다. 세 번째입니다. 네 번째입니다. 다섯 번째입니다.';await expect(addressChat(input,[{role:'user',text:'이 동네 장단점 알려줘'}],evidence)).rejects.toThrow('간결하게');
  }finally{globalThis.fetch=original;if(key===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=key;}
});

test('MOCK one-line chat uses the existing evidence and source validation without another AI call',async()=>{
  const original=globalThis.fetch,key=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='mock-key';let calls=0,answer='조회된 편의점은 실제 도보 4분 거리이며, 주변 측정지점의 주간 값은 비교적 높은 편이에요.';let ids=['walk','noise'];
  globalThis.fetch=async(_url,init)=>{calls++;const body=JSON.parse(String(init?.body));expect(body.instructions).toContain('한국어 한 문장, 220자 이내');expect(body.instructions).toContain('근거 없는 접근성 평가');expect(JSON.parse(body.input).evidence.map((e:{id:string})=>e.id)).toEqual(ids.length?evidence.map(e=>e.id):[]);return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({answer,evidence_ids:ids})}]}]});};
  const messages=[{role:'user' as const,text:'이 동네 어떤지 한 줄로 요약해줘'}];
  try{
    const result=await addressChat(input,messages,evidence);expect(result.reply).toBe(answer);expect(result.sources.map(s=>s.id)).toEqual(ids);expect(calls).toBe(1);
    ids=[];answer='현재 검증된 자료가 부족해 이 동네의 특징을 판단하기 어려워요.';expect((await addressChat(input,messages,[])).reply).toBe(answer);
    // 근거 없는 수치·두 문장은 그대로 보여 주지 않고, 수치 없이 확인된 자료만 말하는 한 문장으로 바뀐다(다시 질문하라는 오류 대신).
    ids=['walk'];answer='편의점은 도보 99분이에요.';let fallback=await addressChat(input,messages,evidence);expect(fallback.fallback).toBe('numbers');expect(fallback.reply).not.toContain('99');expect(fallback.reply.split(/[.!?](?=\s|$)/).filter(p=>p.trim())).toHaveLength(1);
    answer='첫 문장입니다. 두 번째입니다.';fallback=await addressChat(input,messages,evidence);expect(fallback.fallback).toBe('format');expect(fallback.reply).not.toContain('두 번째');
  }finally{globalThis.fetch=original;if(key===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=key;}
});
