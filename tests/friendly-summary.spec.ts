import {test,expect} from '@playwright/test';
import {allowedNumbers,checkText,easyFacts,friendlySummary} from '../src/lib/friendly-summary.server';
import {validWishes,wishChips,emptyWishes} from '../src/lib/wishes';
import type {Evidence,SummaryRequest} from '../src/lib/ai-summary';
import type {RentResult} from '../src/lib/rent';
import type {NoiseResult} from '../src/lib/noise';
const origin={lat:37.5598,lng:126.9425};
const rent:RentResult={region:{code:'11410',name:'서울특별시 서대문구'},month:'202610',type:'sh',minDeposit:0,maxDeposit:null,statistics:{count:184,meanRent:56.3,medianRent:52,medianDeposit:1000,smallSample:false},fetchedCount:402,excludedCount:0,retrievedAt:new Date().toISOString()};
const noise:NoiseResult={origin,radius:1000,points:[{id:'n1',kind:'environment',name:'신촌동 측정소',address:'모의 주소',coordinates:{lat:37.5621,lng:126.9441},distanceMeters:292,measuredPeriod:'2026-06-30 (일평균)',metrics:[{label:'일평균 LEQ',db:61.2}],source:'국가소음정보시스템',sourceUrl:'https://www.noiseinfo.or.kr'}],warnings:[],fetchedAt:new Date().toISOString(),period:'예시',limited:false};

test('MOCK easy numbers are computed by code: rent gap, yearly gap, daily fare, rounded distance and noise example',()=>{
  const facts=easyFacts({wishes:{...emptyWishes,quiet:true,rentMax:50},rent,noise,origin,routes:null,monthly:{cost:60000,outFare:1500,backFare:1500,days:20}}).join(' ');
  expect(facts).toContain('생각한 50만원보다 2만원 높아요');expect(facts).toContain('1년(12달)이면 24만원 차이');
  expect(facts).toContain('하루로 치면 3,000원');expect(facts).toContain('약 300m');expect(facts).toContain('보통 대화 소리(약 60dB)');
  expect(facts).toContain('밤 10시 이후');
});

test('MOCK number check allows only numbers that were handed over (with matching units) and blocks judgement words',()=>{
  const allowed=allowedNumbers(['월세 중앙값 52만원, 거래 184건','도보 약 4분','일평균 LEQ 61.2 dB(A)','한 달 교통비 60,000원','2호선']);
  expect(checkText('월세 가운데 값은 52만원이고 스터디카페까지 걸어서 4분이에요.',allowed)).toBeNull();
  expect(checkText('하루 평균 소리는 61.2dB예요. 2호선을 타요. 교통비는 60,000원이에요.',allowed)).toBeNull();
  expect(checkText('월세가 2만원 싸요.',allowed)).toContain('넘기지 않은 숫자');
  expect(checkText('걸어서 52분이에요.',allowed)).toContain('넘기지 않은 숫자');
  expect(checkText('밤길이 안전한 편이에요.',allowed)).toBe('단정·평가 표현');
  expect(checkText('- 월세 52만원',allowed)).toBe('목록·마크다운');
});

const address={id:'house',label:'집',address:'서울 서대문구 예시로 1',source:'kakao' as const,coordinates:origin};
const input:SummaryRequest={wishes:{...emptyWishes,quiet:true,rentMax:50},addresses:[address],destination:null,radius:500,days:20,roundTrip:true,month:'202610',type:'sh',min:0,max:null,transit:[]};
const evidence:Evidence[]=[
  {id:'e1',section:'overview',text:'서울 서대문구 예시로 1에서 반경 500m 안에 편의점의 실제 검색 결과를 확인했습니다.',source:'주소 카드 · 선택 주소 · 카카오 조회'},
  {id:'e2',section:'rent',text:'서울특별시 서대문구의 2026년 10월 단독·다가구 월세 거래 184건. 월세 중앙값 52만원.',source:'국토교통부 실제 월세 통계'},
  {id:'e3',section:'facilities',text:'도보 5분 이내에 편의점이 있어 일상 용무를 볼 때 이용할 수 있습니다.',source:'주소 카드 · 카카오 실제 시설'},
  {id:'e4',section:'noise',text:'가장 가까운 환경소음 측정지점 신촌동 측정소(직선 약 292m)의 일평균 LEQ 61.2 dB(A)입니다.',source:'주소 카드 · 공식 소음 측정자료'},
  {id:'e5',section:'safety',text:'생활안전지도 범죄주의구간 참고 지도를 확인할 수 있습니다.',source:'주소 카드 · 생활안전지도 공식 범죄주의구간 WMS'},
  {id:'e6',section:'checks',text:'생활할 시간대에 방문해 소음을 직접 확인해 주세요.',source:'주소 카드 · 계약 전 추가 확인'},
  ...easyFacts({wishes:input.wishes,rent,noise,origin,routes:null,monthly:null}).map((text,i)=>({id:'x'+i,section:'easy' as const,text,source:'쉬운 설명 · 코드 계산'})),
];

test('MOCK friendly summary: safety data never reaches the writer, bad sections are retried then replaced by evidence',async()=>{
  const seen:string[]=[];let call=0;
  const writer=async(payload:unknown,problems:string[])=>{seen.push(JSON.stringify(payload));call++;
    if(call===1)return {headline:'조용한 곳을 원하셨는데 소음은 직접 확인해 보세요.',rent:'월세 가운데 값은 52만원으로 생각한 50만원보다 2만원 높아요.',life:'편의점이 걸어서 7분이에요.',commute:'',noise:'근처 측정소의 하루 평균 소리는 61.2dB예요. 집 안 소리와는 달라요.',check:'밤길이 안전한지 보세요.'};
    expect(problems.join(' ')).toContain('life');
    return {headline:'조용한 곳을 원하셨는데 소음은 직접 확인해 보세요.',rent:'',life:'편의점이 걸어서 9분이에요.',commute:'',noise:'',check:'밤 10시 이후에 한 번 가서 창문을 열어 보세요.'};};
  const summary=await friendlySummary('id-1',input,evidence,writer);
  expect(call).toBe(2);expect(seen.join(' ')).not.toContain('범죄주의구간');
  expect(summary.style).toBe('friendly');expect(summary.wishes).toEqual(['조용한 곳','월세 50만원 이하']);
  const text=(key:string)=>summary.sections.find(s=>s.key===key)?.items[0];
  expect(text('rent')!.text).toContain('2만원 높아요');expect(text('rent')!.source).toContain('AI 정리');
  expect(text('facilities')!.text).toBe(evidence[2].text);expect(text('facilities')!.source).toContain('기본 문장');
  expect(text('checks')!.text).toContain('밤 10시 이후');
  expect(summary.sections.some(s=>s.key==='commute')).toBe(false);
});

test('MOCK wishes validation and chips',()=>{
  expect(validWishes({...emptyWishes,facilities:['study','laundry'],rentMax:60})).toBe(true);
  expect(validWishes({...emptyWishes,facilities:['bar']})).toBe(false);
  expect(validWishes({...emptyWishes,rentMax:-1})).toBe(false);
  expect(wishChips({...emptyWishes,quiet:true,facilities:['study'],rentMax:60})).toEqual(['조용한 곳','월세 60만원 이하','스터디카페 가까이']);
});

test('MOCK conditions API rejects cross-site and empty or too long text',async({request,baseURL})=>{
  const origin=new URL(baseURL!).origin;
  expect((await request.post('/api/ai/conditions',{headers:{Origin:'https://evil.example'},data:{text:'조용한 곳'}})).status()).toBe(403);
  expect((await request.post('/api/ai/conditions',{headers:{Origin:origin},data:{text:''}})).status()).toBe(400);
  expect((await request.post('/api/ai/conditions',{headers:{Origin:origin},data:{text:'가'.repeat(201)}})).status()).toBe(400);
});
