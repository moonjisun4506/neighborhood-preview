import {test,expect} from '@playwright/test';
import {oneLineSummary} from '../src/lib/one-line-summary.server';
import {practicalEvidence} from '../src/lib/practical-evidence.server';
import {walkingRoute} from '../src/lib/walk-route.server';
import {openAiSummary} from '../src/lib/ai.server';
import type {Evidence,SummaryRequest} from '../src/lib/ai-summary';
const address={id:'one-home',label:'집',address:'검증 주소',source:'kakao' as const,coordinates:{lat:37.55,lng:126.91}};
const input:SummaryRequest={summaryStyle:'oneLine',addresses:[address],radius:500,destination:null,days:20,roundTrip:true,month:'202611',type:'sh',min:0,max:null,transit:[]};
const walk:Evidence={id:'walk',section:'facilities',text:'편의점까지 확인된 도보 경로 4분, 다른 시설 도보는 미확인',source:'TMAP 확인된 도보 경로',summaryFacts:[{kind:'walk',label:'편의점',minutes:4,feature:'facility'}]};
test('MOCK one-line summary uses one verified facility without claiming most facilities are close',async()=>{
  const unverified:Evidence={id:'unknown',section:'facilities',text:'카페 직선 약 120m · 도보 시간 미확인',source:'카카오 실제 시설 조회'};
  const summary=await oneLineSummary('s',input,[walk,unverified]);const text=summary.sections[0].items[0].text;
  expect(text).toContain('편의점은 도보 4분');expect(text).not.toMatch(/대부분|카페|120|도보 5분/);expect(text.match(/[.!?。！？]/g)).toHaveLength(1);expect(summary.evidence).toEqual([walk]);
});
test('MOCK one-line summary can pair a verified walking fact with a comparison, without judging indoor noise',async()=>{
  const noise:Evidence={id:'noise',section:'noise',text:'동일 분기·일반지역 공식 측정지점 비교에서 주간이 높은 편',source:'공식 비교 자료',summaryFacts:[{kind:'noise',label:'주간 평균',level:'high'}]};
  const result=await oneLineSummary('s',input,[walk,noise],async()=>({primary:'walk:0',caution:'noise:0'}));
  expect(result.sections).toHaveLength(1);expect(result.sections[0].items).toHaveLength(1);expect(result.sections[0].items[0].text).toContain('주변 측정지점');expect(result.sections[0].items[0].text).toContain('집 내부 소음은 별도 확인');expect(result.evidence).toHaveLength(2);
  const invalid=await oneLineSummary('s',input,[walk,{...noise,summaryFacts:[{kind:'noise',label:'야간 평균',level:'low'}]}],async()=>({primary:'invented',caution:'invented'}));expect(invalid.sections[0].items[0].text).not.toContain('높은 편');
});
test('MOCK missing, straight-distance-only and expired data never creates a pro or con or a model request',async()=>{
  let calls=0;const choose=async()=>{calls++;return {primary:null,caution:null};};
  for(const evidence of [[],[{id:'distance',section:'facilities' as const,text:'편의점 직선 100m',source:'카카오'}],[{...walk,expiresAt:new Date(Date.now()-1000).toISOString()}]]){
    const result=await oneLineSummary('s',input,evidence,choose);expect(result.sections[0].items[0].text).toContain('검증 자료가 부족');expect(result.sections[0].items[0].text).not.toMatch(/도보 \d|안전|조용|멀어요|장점이/);
  }expect(calls).toBe(0);
});
test('MOCK an actual facility location can be described neutrally without manufacturing walking times',async()=>{
  const result=await oneLineSummary('s',input,[{id:'location',section:'overview',text:'카페 위치 조회',source:'카카오',summaryFacts:[{kind:'location',label:'반경 500m 안의 카페'}]}]);expect(result.sections[0].items[0].text).toContain('위치가 조회됐지만');expect(result.sections[0].items[0].text).not.toMatch(/도보 \d/);
});
test('MOCK practical evidence does not promote unverified facilities or noise factors to one-line judgements',async()=>{
  const facts=await practicalEvidence(input,address,[],null,null);const evidence=facts.map((f,i)=>({...f,id:String(i)}));const summary=await oneLineSummary('s',input,evidence);expect(summary.sections[0].items[0].text).toContain('검증 자료가 부족');expect(evidence.flatMap(e=>e.summaryFacts??[])).toHaveLength(0);
});
test('MOCK actual cached walking results become structured summary facts; unverified cafes never become walking claims',async()=>{
  const real=globalThis.fetch,saved={database:process.env.DATABASE_URL,kakao:process.env.KAKAO_REST_API_KEY,tmap:process.env.TMAP_APP_KEY};delete process.env.DATABASE_URL;delete process.env.KAKAO_REST_API_KEY;process.env.TMAP_APP_KEY='mock-tmap';let calls=0;
  globalThis.fetch=(async()=>{calls++;return Response.json({features:[{properties:{totalTime:217,totalDistance:260}}]});}) as typeof fetch;
  try{
    const coordinates={lat:37.551,lng:126.91};await walkingRoute(address.coordinates,coordinates);
    const fixture=(category:'convenience'|'cafe')=>({source:'kakao' as const,origin:address.coordinates,radius:500,category,limited:false,fetchedAt:new Date().toISOString(),places:[{id:category,name:category,category,categoryName:category,address:'주소',jibunAddress:'',coordinates:category==='convenience'?coordinates:{lat:37.552,lng:126.91},distanceMeters:100}]});
    const facts=await practicalEvidence(input,address,[{label:'편의점',data:fixture('convenience')},{label:'카페',data:fixture('cafe')}],null,null);
    const evidence=facts.map((f,i)=>({...f,id:String(i)}));const result=await oneLineSummary('s',input,evidence,async candidates=>({primary:candidates.find(c=>c.fact.kind==='walk')!.id,caution:null}));
    expect(result.sections[0].items[0].text).toContain('편의점은 도보 4분');expect(result.sections[0].items[0].text).not.toContain('카페');expect(calls).toBe(1);
  }finally{globalThis.fetch=real;for(const [key,value] of [['DATABASE_URL',saved.database],['KAKAO_REST_API_KEY',saved.kakao],['TMAP_APP_KEY',saved.tmap]]){if(value===undefined)delete process.env[key!];else process.env[key!]=value;}}
});
test('MOCK summary API service selects the one-line branch with one bounded model call and evidence IDs only',async()=>{
  const real=globalThis.fetch,saved=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='mock-openai';let calls=0;
  globalThis.fetch=(async(url:RequestInfo|URL,init?:RequestInit)=>{expect(String(url)).toBe('https://api.openai.com/v1/responses');calls++;const request=JSON.parse(init!.body as string);expect(request.max_output_tokens).toBe(200);expect(request.text.format.name).toBe('one_line_evidence_choice');return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({primary:'walk:0',caution:'noise:0'})}]}]});}) as typeof fetch;
  try{const summary=await openAiSummary('s',input,[walk,{id:'noise',section:'noise',text:'주간 상대 비교',source:'공식 비교 자료',summaryFacts:[{kind:'noise',label:'주간 평균',level:'high'}]}]);expect(summary.style).toBe('oneLine');expect(summary.sections).toHaveLength(1);expect(calls).toBe(1);}finally{globalThis.fetch=real;if(saved===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=saved;}
});
