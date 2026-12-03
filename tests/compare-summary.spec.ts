import {test,expect} from '@playwright/test';
import {compareJourney,type ComparisonData} from '../src/lib/comparison';
import {costFact,houseFacts,compareSummary,type HouseFacts,type PlaceFact} from '../src/lib/compare-summary';
import type {TransitRoutes} from '../src/lib/transit';
import type {WalkingStatus} from '../src/lib/route-client';

const a={lat:37.48,lng:126.95},b={lat:37.5,lng:126.93},school={lat:37.46,lng:126.95};
const routes=(minutes:number,fare:number|null,transfers=1):TransitRoutes=>({provider:'kakao',origin:a,destination:school,fetchedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+600000).toISOString(),outbound:{status:'ok',paths:[{id:'o',minutes,fare,transfers,legs:[]}]},inbound:{status:'error',paths:[],message:'오는 편 조회 실패'}} as TransitRoutes);
const place=(id:string,category:string,lat:number,lng:number)=>({id,name:id,category,categoryName:category,address:'',jibunAddress:'',coordinates:{lat,lng},distanceMeters:0});
const facilities=(o:{lat:number;lng:number},offset:number):ComparisonData['facilities']=>[{category:'convenience' as never,label:'편의점',response:{source:'kakao',origin:o,radius:2000,category:'convenience' as never,places:[place('편의점'+offset,'convenience',o.lat+offset,o.lng)]} as never}];
const rent=(name:string,median:number)=>({region:{name,code:'1'},month:'202610',type:'sh',statistics:{medianRent:median,count:12,smallSample:false}}) as never;
const noWalk=():WalkingStatus=>({state:'unavailable'});

test('MOCK comparison summary uses the same monthly cost as the table and never invents data',()=>{
  const days=20,roundTrip=true;
  const resultA:ComparisonData={facilities:facilities(a,0.0005),routes:routes(59,1650),rent:rent('관악구',50)};
  const resultB:ComparisonData={facilities:facilities(b,0.004),routeError:'경로 없음',rent:rent('동작구',58)};
  // Table cell and summary share costFact(compareJourney(...)).
  const table=costFact(compareJourney(resultA.routes,days,roundTrip),days,roundTrip);
  expect(table).toEqual({status:'ok',won:66000,formula:'1,650원 × 2 × 20일'});
  // B has no transit: a cached real walking route is used for time, never for fare.
  const walk=(o:{lat:number},d:{lat:number}):WalkingStatus=>o.lat===b.lat&&d.lat===school.lat?{state:'ok',route:{status:'ok',seconds:1080,distanceMeters:1400} as never}:{state:'unavailable'};
  const houses=[houseFacts('집 A',resultA,a,{destination:school,days,roundTrip,walk}),houseFacts('집 B',resultB,b,{destination:school,days,roundTrip,walk})];
  expect(houses[1].route).toEqual({kind:'walk',minutes:18,meters:1400});expect(houses[1].cost).toEqual({status:'none'});
  const s=compareSummary(houses,{destination:'학교',days,roundTrip});
  const text=[s.conclusion,...s.sections.map(x=>x.text),...s.checks].join(' ');
  expect(text).toContain('집 A 66,000원');expect(text).toContain('집 B 도보 18분');expect(text).toContain('대중교통 59분(환승 1회)');
  expect(text).toContain('8만원 차이');expect(text).toContain('개별 집의 실제 월세는 아니에요');
  expect(text).toContain('편의점: 집 A 직선');expect(text).not.toMatch(/\d+곳|서울|WMS|출처/);// no counts, addresses or technical sources in the body
  expect(s.checks.length).toBeLessThanOrEqual(2);expect(text).not.toMatch(/추천|점수|순위/);
  // A house without noise data is "측정자료 없음" only when another house has measurements; otherwise the paragraph is omitted.
  expect(s.sections.some(x=>x.key==='noise')).toBe(false);
  // Missing fare → 요금 확인 불가 in both table and summary.
  const nofare=houseFacts('집 A',{facilities:[],routes:routes(40,null)},a,{destination:school,days,roundTrip,walk:noWalk});
  expect(nofare.cost).toEqual({status:'nofare'});expect(compareSummary([nofare,houses[1]],{destination:'학교',days,roundTrip}).sections[0].text).toContain('집 A 요금 확인 불가');
});

test('MOCK walking commute counts in the conclusion and the regional-statistics reference total',()=>{
  const days=20,roundTrip=true;
  const resultA:ComparisonData={facilities:facilities(a,0.0005),routes:routes(59,1650),rent:rent('관악구',50)};
  const resultB:ComparisonData={facilities:facilities(b,0.004),routeError:'경로 없음',rent:rent('동작구',58)};
  const walk=(o:{lat:number},d:{lat:number}):WalkingStatus=>o.lat===b.lat&&d.lat===school.lat?{state:'ok',route:{status:'ok',seconds:720,distanceMeters:900} as never}:{state:'unavailable'};
  const houses=[houseFacts('집 A',resultA,a,{destination:school,days,roundTrip,walk}),houseFacts('집 B',resultB,b,{destination:school,days,roundTrip,walk})];
  expect(houses[1].cost).toEqual({status:'none'});// the table's transit-fare state is unchanged
  const s=compareSummary(houses,{destination:'학교',days,roundTrip}),commute=s.sections.find(x=>x.key==='commute')!.text,rentText=s.sections.find(x=>x.key==='rent')!.text;
  expect(s.conclusion).toContain('집 A는 주변 생활시설 직선거리·지역 월세 통계 면에서');expect(s.conclusion).toContain('집 B는 학교까지 이동 시간(도보 12분)·도보 통학 교통비(0원) 면에서 유리해요');
  expect(commute).toContain('집 B가 47분 더 짧아요');expect(commute).toContain('집 A 66,000원');expect(commute).toContain('집 B 도보 통학 시 교통비 0원(대중교통 요금 정보 없음)');
  expect(rentText).toContain('지역 통계 기반 참고 합계(월세 중위값+월 통학비): 집 A 566,000원, 집 B 580,000원');
  // No confirmed walking route → no 0원 assumption and no total.
  const unknown=compareSummary([houses[0],houseFacts('집 B',resultB,b,{destination:school,days,roundTrip,walk:()=>({state:'idle'})})],{destination:'학교',days,roundTrip});
  expect(unknown.sections.map(x=>x.text).join(' ')).not.toMatch(/교통비 0원|참고 합계/);
});


const fact=(name:string,patch:Partial<HouseFacts>={}):HouseFacts=>({name,route:{kind:'none'},cost:{status:'none'},places:[],nearby:[],rent:null,noise:{status:'none',parts:[],meters:null},...patch});
const pf=(category:string,walkMinutes:number|null,meters=100,walkState:PlaceFact['walkState']=walkMinutes===null?'unavailable':'ok'):PlaceFact=>({category,name:category+' 대표',meters,walkMinutes,walkState});
const rf=(median:number,region:string,basis='202611|sh|0|null',small=false):HouseFacts['rent']=>({median,region,type:'단독·다가구',small,basis});
const options={destination:'연세대학교 신촌캠퍼스',days:20,roundTrip:true};
test('MOCK three-house conclusion covers every criterion and groups tied walking commuters',()=>{
  const A=fact('집 A',{route:{kind:'transit',minutes:59,transfers:1},cost:{status:'ok',won:66000,formula:'모의'},places:[pf('편의점',2),pf('카페',3)],nearby:[pf('버스',2),pf('지하철',3)],rent:rf(50,'관악구')});
  const B=fact('집 B',{route:{kind:'walk',minutes:12,meters:900},places:[pf('편의점',5),pf('카페',6)],nearby:[pf('버스',4),pf('지하철',5)],rent:rf(58,'서대문구')});
  const C=fact('집 C',{...B,name:'집 C',rent:rf(60,'마포구')});
  const summary=compareSummary([A,B,C],options),text=summary.conclusion;
  expect(text).toContain('집 A는');expect(text).toContain('주변 생활시설 접근성');expect(text).toContain('주변 대중교통 접근성');expect(text).toContain('지역 월세 통계');
  expect(summary.conclusionRows.map(r=>r.name)).toEqual(['집 A','집 B','집 C']);
  for(const name of ['집 B','집 C']){const row=summary.conclusionRows.find(r=>r.name===name)!;expect(row.text).toContain('도보 12분');expect(row.text).toContain('도보 통학 교통비(0원)');}
  expect(text).toContain('집 B와 집 C는');expect(text).toContain('연세대학교 신촌캠퍼스까지 이동 시간(도보 12분)');expect(text).toContain('도보 통학 교통비(0원)');
  expect(text.match(/\.(?:\s|$)/g)?.length).toBeGreaterThanOrEqual(2);expect(text.match(/\.(?:\s|$)/g)?.length).toBeLessThanOrEqual(3);
  expect(summary.sections.find(s=>s.key==='commute')!.text).toContain('집 B와 집 C가 공동으로 가장 짧아요');expect(text).not.toMatch(/추천|종합 순위|점수/);
});
test('MOCK tied leaders are preserved for facilities, transit, fares and regional rents',()=>{
  const A=fact('집 A',{route:{kind:'transit',minutes:20,transfers:0},cost:{status:'ok',won:40000,formula:''},places:[pf('편의점',3)],nearby:[pf('버스',2)],rent:rf(45,'A구')});
  const B=fact('집 B',{...A,name:'집 B',rent:rf(45,'B구')});const C=fact('집 C',{...A,name:'집 C',route:{kind:'transit',minutes:40,transfers:1},cost:{status:'ok',won:60000,formula:''},places:[pf('편의점',6)],nearby:[pf('버스',7)],rent:rf(65,'C구')});
  const s=compareSummary([A,B,C],options);expect(s.conclusion).toContain('집 A와 집 B는');expect(s.conclusion).not.toContain('집 C는');expect(s.conclusionRows.map(r=>r.name)).toEqual(['집 A','집 B']);expect(s.conclusionRows[0].text).toBe(s.conclusionRows[1].text);
  for(const label of ['주변 생활시설 접근성','주변 대중교통 접근성','월 예상 교통비','지역 월세 통계'])expect(s.conclusion).toContain(label);
  expect(s.sections.find(x=>x.key==='facilities')!.text).toContain('집 A와 집 B가 공동으로 가장 가까워요');
  expect(s.sections.find(x=>x.key==='rent')!.text).toContain('집 A와 집 B 지역이 공동으로 가장 낮아요');
});
test('MOCK mixed distance/time, pending and missing candidates never establish an access advantage',()=>{
  const A=fact('집 A',{places:[pf('편의점',6,80)],nearby:[pf('버스',2)]}),B=fact('집 B',{places:[pf('편의점',null,30)],nearby:[pf('버스',null,40)]});
  const mixed=compareSummary([A,B],{...options,destination:null});expect(mixed.conclusion).not.toContain('유리해요');expect(mixed.sections.find(s=>s.key==='facilities')!.text).toContain('단위가 다른');
  const C=fact('집 C',{places:[pf('편의점',null,50,'loading')]});const pendingSummary=compareSummary([A,fact('집 B',{places:[pf('편의점',8)]}),C],{...options,destination:null});
  expect(pendingSummary.conclusion).toContain('잠정 비교');expect(pendingSummary.conclusion).not.toContain('유리해요');
  expect(compareSummary([A,fact('집 B')],{...options,destination:null}).conclusion).not.toContain('유리해요');
});
test('MOCK access comparisons align categories rather than array order and keep split strengths',()=>{
  const A=fact('집 A',{places:[pf('편의점',2),pf('공원',9)]}),B=fact('집 B',{places:[pf('공원',3),pf('편의점',7)]});
  const s=compareSummary([A,B],{...options,destination:null});expect(s.conclusion).toContain('집 A는 주변 생활시설(편의점) 접근성');expect(s.conclusion).toContain('집 B는 주변 생활시설(공원) 접근성');
  expect(s.sections.find(x=>x.key==='facilities')!.text).toContain('공원: 집 A 도보 9분, 집 B 도보 3분');
});
test('MOCK all equal, incompatible rent conditions and sparse statistics produce no invented advantage',()=>{
  const A=fact('집 A',{route:{kind:'transit',minutes:20,transfers:0},cost:{status:'ok',won:40000,formula:''},places:[pf('편의점',3)],rent:rf(50,'A구')});
  const B=fact('집 B',{...A,name:'집 B',rent:rf(50,'B구')});
  const equal=compareSummary([A,B],options);expect(equal.conclusion).not.toContain('유리해요');expect(equal.conclusionRows).toEqual([]);expect(equal.sections.find(s=>s.key==='commute')!.text).toContain('예상 소요 시간이 모두 같아요');
  const otherMonth=fact('집 B',{rent:rf(60,'B구','202610|sh|0|null')});expect(compareSummary([fact('집 A',{rent:rf(50,'A구')}),otherMonth],options).conclusion).not.toContain('유리해요');
  expect(compareSummary([fact('집 A',{rent:rf(40,'A구','202611|sh|0|null',true)}),fact('집 B',{rent:rf(60,'B구')})],options).conclusion).not.toContain('유리해요');
});
test('MOCK cache updates change access advantages and pending commute never gives an unverified zero fare',()=>{
  const result:ComparisonData={facilities:facilities(a,.001)};let walkState:WalkingStatus={state:'loading'};
  const create=()=>houseFacts('집 A',result,a,{...options,destination:school,walk:()=>walkState});
  const B=fact('집 B',{route:{kind:'walk',minutes:12,meters:900},places:[pf('편의점',8)]});
  const waiting=compareSummary([create(),B],options);expect(waiting.conclusion).toContain('잠정');expect(waiting.conclusion).not.toContain('유리해요');
  walkState={state:'ok',route:{status:'ok',seconds:180,distanceMeters:210} as never};
  const done=compareSummary([create(),B],options);expect(done.conclusion).toContain('집 A는');expect(done.conclusion).toContain('주변 생활시설 접근성');expect(done.conclusion).not.toContain('잠정');
  const commuting=done.sections.find(s=>s.key==='commute')!.text;expect(commuting).toContain('집 A 도보 3분');expect(commuting).toContain('집 B 도보 12분');
});
