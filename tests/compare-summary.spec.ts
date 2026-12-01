import {test,expect} from '@playwright/test';
import {compareJourney,type ComparisonData} from '../src/lib/comparison';
import {costFact,houseFacts,compareSummary} from '../src/lib/compare-summary';
import type {TransitRoutes} from '../src/lib/transit';
import type {WalkingStatus} from '../src/lib/route-client';

const a={lat:37.48,lng:126.95},b={lat:37.5,lng:126.93},school={lat:37.46,lng:126.95};
const routes=(minutes:number,fare:number|null,transfers=1):TransitRoutes=>({provider:'kakao',origin:a,destination:school,fetchedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+600000).toISOString(),outbound:{status:'ok',paths:[{id:'o',minutes,fare,transfers,legs:[]}]},inbound:{status:'error',paths:[],message:'오는 편 조회 실패'}} as TransitRoutes);
const place=(id:string,category:string,lat:number,lng:number)=>({id,name:id,category,categoryName:category,address:'',jibunAddress:'',coordinates:{lat,lng},distanceMeters:0});
const facilities=(o:{lat:number;lng:number},offset:number):ComparisonData['facilities']=>[{category:'convenience' as never,label:'편의점',response:{source:'kakao',origin:o,radius:2000,category:'convenience' as never,places:[place('편의점'+offset,'convenience',o.lat+offset,o.lng)]} as never}];
const rent=(name:string,median:number)=>({region:{name,code:'1'},month:'202610',type:'sh',statistics:{medianRent:median,count:12,smallSample:false}}) as never;
const noWalk=():WalkingStatus=>({state:'idle'});

test('MOCK comparison summary uses the same monthly cost as the table and never invents data',()=>{
  const days=20,roundTrip=true;
  const resultA:ComparisonData={facilities:facilities(a,0.0005),routes:routes(59,1650),rent:rent('관악구',50)};
  const resultB:ComparisonData={facilities:facilities(b,0.004),routeError:'경로 없음',rent:rent('동작구',58)};
  // Table cell and summary share costFact(compareJourney(...)).
  const table=costFact(compareJourney(resultA.routes,days,roundTrip),days,roundTrip);
  expect(table).toEqual({status:'ok',won:66000,formula:'1,650원 × 2 × 20일'});
  // B has no transit: a cached real walking route is used for time, never for fare.
  const walk=(o:{lat:number},d:{lat:number}):WalkingStatus=>o.lat===b.lat&&d.lat===school.lat?{state:'ok',route:{status:'ok',seconds:1080,distanceMeters:1400} as never}:{state:'idle'};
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
  const walk=(o:{lat:number},d:{lat:number}):WalkingStatus=>o.lat===b.lat&&d.lat===school.lat?{state:'ok',route:{status:'ok',seconds:720,distanceMeters:900} as never}:{state:'idle'};
  const houses=[houseFacts('집 A',resultA,a,{destination:school,days,roundTrip,walk}),houseFacts('집 B',resultB,b,{destination:school,days,roundTrip,walk})];
  expect(houses[1].cost).toEqual({status:'none'});// the table's transit-fare state is unchanged
  const s=compareSummary(houses,{destination:'학교',days,roundTrip}),commute=s.sections.find(x=>x.key==='commute')!.text,rentText=s.sections.find(x=>x.key==='rent')!.text;
  expect(s.conclusion).toContain('집 A는 가까운 생활시설·지역 월세 통계 면에서');expect(s.conclusion).toContain('집 B는 학교까지 이동 시간·도보 통학 교통비 면에서 유리해요');
  expect(commute).toContain('집 B가 47분 더 짧아요');expect(commute).toContain('집 A 66,000원');expect(commute).toContain('집 B 도보 통학 시 교통비 0원(대중교통 요금 정보 없음)');
  expect(rentText).toContain('지역 통계 기반 참고 합계(월세 중위값+월 통학비): 집 A 566,000원, 집 B 580,000원');
  // No confirmed walking route → no 0원 assumption and no total.
  const unknown=compareSummary([houses[0],houseFacts('집 B',resultB,b,{destination:school,days,roundTrip,walk:()=>({state:'idle'})})],{destination:'학교',days,roundTrip});
  expect(unknown.sections.map(x=>x.text).join(' ')).not.toMatch(/교통비 0원|참고 합계/);
});
