import {test,expect} from '@playwright/test';
import {noiseFactors} from '../src/lib/noise-factors';
import {monthlyTransportCost,type TransitRoutes} from '../src/lib/transit';
import {monthlyFor} from '../src/lib/friendly-summary.server';
import type {FacilityPlace} from '../src/lib/facilities';
import type {NoiseResult} from '../src/lib/noise';
import type {SummaryRequest} from '../src/lib/ai-summary';
import {openDetail} from './helpers/zip-ui';
import {practicalEvidence} from '../src/lib/practical-evidence.server';
const home={id:'nc-home',label:'집',address:'검증 집 주소',source:'kakao' as const,coordinates:{lat:37.55,lng:126.91}};
const work={...home,id:'nc-work',label:'직장',address:'검증 직장 주소',coordinates:{lat:37.57,lng:126.98}};
const routes=():TransitRoutes=>({provider:'kakao',origin:home.coordinates,destination:work.coordinates,fetchedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+600000).toISOString(),outbound:{status:'ok',paths:[{id:'out',minutes:30,fare:1500,transfers:0,legs:[]},{id:'out-2',minutes:40,fare:1700,transfers:0,legs:[]}]},inbound:{status:'ok',paths:[{id:'back',minutes:35,fare:1600,transfers:0,legs:[]}]}});
const noise=():NoiseResult=>({origin:home.coordinates,radius:1000,fetchedAt:new Date().toISOString(),period:'2025년 4분기',warnings:[],limited:false,points:[{id:'n1',kind:'environment',network:'manual',name:'검증 관측점',address:'검증 관측 주소',coordinates:{lat:37.551,lng:126.91},distanceMeters:111,measuredPeriod:'2025년 4분기',metrics:[{label:'주간 평균',db:61},{label:'야간 평균',db:48}],comparison:{area:'일반',scope:'서울특별시',peers:90,period:'2025년 4분기',day:{level:'high',percent:80},night:{level:'mid',percent:55}},source:'공식 측정자료',sourceUrl:'https://example.invalid/noise'}],references:[{id:'road',kind:'roadside',name:'도로변 관측점',coordinates:{lat:37.551,lng:126.91},distanceMeters:1,sourceUrl:'https://example.invalid/road'},{id:'rail',kind:'rail',name:'철도 관측점',coordinates:{lat:37.552,lng:126.91},distanceMeters:1,sourceUrl:'https://example.invalid/rail'}]});
test('MOCK noise factors never turn a hospital, station, few pubs or observation points into invented noise',()=>{
  const place=(id:string,categoryName:string):FacilityPlace=>({id,name:id,category:'medical',categoryName,address:'주소',jibunAddress:'',coordinates:{lat:37.5501,lng:126.91},distanceMeters:1});
  const factors=noiseFactors(home.coordinates,noise(),[place('응급실처럼 보이는 이름의 의원','의원'),place('일반 병원','병원'),place('술집1','주점'),place('술집1','주점')],500);
  expect(factors[1].evidence).toHaveLength(0);expect(factors[1].text).toContain('확인할 수 없습니다');
  expect(factors[2].evidence).toHaveLength(1);expect(factors[2].text).toContain('밀집 여부나 소음 발생을 판단할 수 없습니다');
  expect(factors[0].evidence[0].text).toContain('도로·선로까지의 거리가 아님');expect(factors[3].text).toContain('지상 여부는 확인할 수 없습니다');
  expect(factors.map(f=>f.text).join(' ')).not.toMatch(/\d+\s*dB|위험 점수|소음이 크|유흥가입니다/);
  const confirmed=noiseFactors(home.coordinates,null,[place('분류 확인 병원','종합병원')],500)[1];expect(confirmed.evidence).toHaveLength(1);expect(confirmed.text).toContain('응급실 운영');
});
test('MOCK monthly fare uses actual selected fares, valid days and the saved one-way/round-trip setting',()=>{
  expect(monthlyTransportCost(1500,20,true)).toBe(60000);expect(monthlyTransportCost(1500,20,false)).toBe(30000);expect(monthlyTransportCost(null,20,true)).toBeNull();expect(monthlyTransportCost(1500,0,true)).toBeNull();
  const input:SummaryRequest={addresses:[home],destination:work,radius:500,days:20,roundTrip:false,month:'202611',type:'sh',min:0,max:null,transit:[],monthlyCalculation:{addressId:home.id,destinationId:work.id,outboundId:'out-2',inboundId:'',days:20}};
  expect(monthlyFor(input,home.id,routes())).toMatchObject({cost:34000,roundTrip:false});input.roundTrip=true;expect(monthlyFor(input,home.id,routes())).toMatchObject({cost:1700*2*20,outFare:1700,roundTrip:true});// no return route needed
});
test('MOCK noise factor evidence for AI/chat uses the same verified explanations as the tab',async()=>{
  const input:SummaryRequest={addresses:[home],destination:null,radius:500,days:20,roundTrip:true,month:'202611',type:'sh',min:0,max:null,transit:[]};
  const text=(await practicalEvidence(input,home,[],null,null,noise())).filter(f=>f.section==='noise').map(f=>f.text).join(' ');
  for(const factor of noiseFactors(home.coordinates,noise(),[],500))expect(text).toContain(factor.text);
  expect(text).toContain('집 내부 소음이나 dB 예측이 아닙니다');
});
for(const width of [1440,390])test(`MOCK concise noise overview/details and monthly calculation persist after route lookup and reload at ${width}px`,async({page},info)=>{
  await page.setViewportSize({width,height:1000});
  await page.addInitScript(({home,work})=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[home],selectedId:home.id,destinationLocation:work,destination:work.label,layers:[],facilityLayerVersion:1,radius:500,commuteDays:20,commuteRoundTrip:true}));},{home,work});
  await page.route('https://**/*',r=>r.abort());await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'MOCK off'}}));
  await page.route('**/api/noise?**',r=>r.fulfill({json:noise()}));await page.route('**/api/transit/nearby?**',r=>r.fulfill({json:{stations:[],origin:home.coordinates,radius:2000}}));
  let mode='ok';const requested:{origin:unknown;destination:unknown}[]=[];
  await page.route('**/api/routes/transit',r=>{requested.push(r.request().postDataJSON());const value=routes();if(mode==='missing')value.outbound.paths.forEach(p=>p.fare=null);return r.fulfill(mode==='error'?{status:502,json:{error:'검증 경로 조회 실패',code:'UPSTREAM'}}:{json:value});});
  await page.route('**/api/locations/search?**',r=>r.fulfill({json:{results:[{...work,id:'nc-work-2',label:'새 직장',coordinates:{lat:37.58,lng:126.99}}]}}));
  await page.goto('/');await openDetail(page,'소음');
  const panel=page.getByRole('region',{name:'공식 소음 측정자료'}),details=panel.locator('.noise-all-details');
  await expect(panel.locator('.noise-overview')).toContainText('61');await expect(panel.locator('.noise-overview')).toContainText('비교적 높은 편');await expect(details).not.toHaveAttribute('open','');await expect(panel.locator('.noise-facts').first()).toBeHidden();await expect(panel.locator('.noise-factor-summary')).toContainText('확인할 수 없습니다');
  expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);await page.screenshot({path:info.outputPath(`noise-overview-${width}.png`),fullPage:true});
  await details.locator(':scope > summary').click();await expect(panel.locator('.noise-facts').first()).toBeVisible();await expect(panel.locator('.noise-basis').first()).toContainText('90곳');await expect(panel.locator('.noise-standard')).toBeVisible();
  await openDetail(page,'주요 장소');await page.getByRole('button',{name:'1달 교통비 계산하기',exact:true}).click();
  await expect(page.locator('.monthly-cost')).toContainText('60,000원');expect(requested[0]).toEqual({origin:home.coordinates,destination:work.coordinates});await expect(page.getByLabel('월 이용 일수')).toBeVisible();
  await page.getByLabel('월 이용 일수').fill('22');await expect(page.locator('.monthly-cost')).toContainText('66,000원');await page.getByLabel('월 이용 일수').fill('20');
  await page.getByLabel('월 이용 일수').fill('');await expect(page.locator('.monthly-cost')).toContainText('1~31일');await expect(page.locator('.monthly-cost strong')).toHaveText('월 예상 교통비: 정보 없음');
  await page.getByLabel('월 이용 일수').fill('20');await page.getByLabel('왕복으로 계산').uncheck();await expect(page.locator('.monthly-cost')).toContainText('30,000원');
  await page.getByLabel('가는 편 경로 선택').selectOption('1');await expect(page.locator('.monthly-cost')).toContainText('34,000원');await expect(page.locator('.place-sum')).toContainText('34,000원');
  await page.reload();await openDetail(page,'주요 장소');await page.getByRole('button',{name:'1달 교통비 계산하기',exact:true}).click();await expect(page.getByLabel('왕복으로 계산')).not.toBeChecked();await expect(page.locator('.monthly-cost')).toContainText('30,000원');
  await page.locator('.registered-destination').getByRole('button',{name:'변경',exact:true}).click();await page.getByLabel('주요 장소',{exact:true}).fill('새 직장');await page.getByRole('button',{name:'장소 검색',exact:true}).click();await page.locator('.destination-results .address-option').click();await expect(page.locator('.registered-destination')).toContainText('새 직장');
  mode='missing';await page.getByRole('button',{name:'1달 교통비 계산하기',exact:true}).click();await expect(page.locator('.monthly-cost')).toContainText('가는 편 경로의 요금이 없어');await expect(page.locator('.monthly-cost strong')).toHaveText('월 예상 교통비: 요금 확인 불가');
  expect(requested.at(-1)?.destination).toEqual({lat:37.58,lng:126.99});
  await page.reload();mode='error';await openDetail(page,'주요 장소');await page.getByRole('button',{name:'1달 교통비 계산하기',exact:true}).click();await expect(page.locator('.monthly-cost')).toContainText('경로 조회 실패');await expect(page.locator('.monthly-cost strong')).toHaveText('월 예상 교통비: 정보 없음');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
