import {test,expect} from '@playwright/test';
import {tmapDirection} from '../src/lib/tmap';
import {sortPaths,pathWalkMinutes,pathKind,type TransitPath,type TransitRoutes} from '../src/lib/transit';
import {practicalEvidence} from '../src/lib/practical-evidence.server';
import type {SummaryRequest} from '../src/lib/ai-summary';
// MOCK: TMAP transit responses are fixtures shaped like the real API. No provider call is made in this file.
const walk=(m:number,a:string,b:string)=>({mode:'walk' as const,minutes:m,lines:[],startName:a,endName:b});
const bus:TransitPath={id:'tmap-0',minutes:35,fare:1500,transfers:0,walkMinutes:5,legs:[walk(2,'집','정류장'),{mode:'bus',minutes:30,lines:['모의 7011'],startName:'정류장',endName:'학교 앞'},walk(3,'학교 앞','학교')]};
const subway:TransitPath={id:'tmap-1',minutes:25,fare:1400,transfers:1,walkMinutes:9,legs:[walk(5,'집','A역'),{mode:'subway',minutes:8,lines:['모의 2호선'],startName:'A역',endName:'B역'},{mode:'subway',minutes:8,lines:['모의 6호선'],startName:'B역',endName:'C역'},walk(4,'C역','학교')]};
const mixed:TransitPath={id:'tmap-2',minutes:30,fare:1600,transfers:1,walkMinutes:3,legs:[walk(1,'집','정류장'),{mode:'bus',minutes:12,lines:['모의 마을01'],startName:'정류장',endName:'A역'},{mode:'subway',minutes:14,lines:['모의 2호선'],startName:'A역',endName:'C역'},walk(2,'C역','학교')]};

test('MOCK unit: TMAP walk time, kinds and stable sorting by time, transfers and walking',()=>{
  const parsed=tmapDirection({metaData:{plan:{itineraries:[{totalTime:1500,totalWalkTime:540,transferCount:1,fare:{regular:{totalFare:1400,currency:{currencyCode:'KRW'}}},legs:[{mode:'WALK',sectionTime:300},{mode:'SUBWAY',sectionTime:900,route:'2호선'},{mode:'WALK',sectionTime:240}]},{totalTime:2100,transferCount:0,legs:[{mode:'WALK',sectionTime:120},{mode:'BUS',sectionTime:1800,route:'7011'},{mode:'WALK'}]}]}}});
  expect(parsed.paths.map(p=>p.walkMinutes)).toEqual([9,null]);// second: a walk leg without time → unknown, not guessed
  expect(pathKind(subway)).toBe('지하철');expect(pathKind(bus)).toBe('버스');expect(pathKind(mixed)).toBe('버스+지하철');
  expect(pathWalkMinutes({...bus,walkMinutes:undefined})).toBe(5);
  const paths=[bus,subway,mixed];
  expect(sortPaths(paths,'time').map(p=>p.id)).toEqual(['tmap-1','tmap-2','tmap-0']);
  expect(sortPaths(paths,'transfers').map(p=>p.id)).toEqual(['tmap-0','tmap-1','tmap-2']);
  expect(sortPaths(paths,'walk').map(p=>p.id)).toEqual(['tmap-2','tmap-0','tmap-1']);
  expect(sortPaths([{...bus,minutes:null},subway],'time').map(p=>p.id)).toEqual(['tmap-1','tmap-0']);
  expect(paths.map(p=>p.id)).toEqual(['tmap-0','tmap-1','tmap-2']);// input untouched
});

test('MOCK AI evidence uses the selected route and only states a fare calculated for that same route',async()=>{
  const house={id:'h',label:'집',address:'집 주소',source:'kakao' as const,coordinates:{lat:37.5,lng:127}},school={...house,id:'s',label:'학교'};
  const routes:TransitRoutes={provider:'tmap',origin:house.coordinates,destination:school.coordinates,fetchedAt:new Date().toISOString(),outbound:{status:'ok',paths:[bus,subway,mixed]},inbound:{status:'ok',paths:[bus,subway,mixed]}};
  const input:SummaryRequest={addresses:[house],destination:school,radius:500,days:20,roundTrip:true,month:'202610',type:'sh',min:0,max:null,transit:[]};
  const commute=async()=>(await practicalEvidence(input,house,[],null,routes)).filter(f=>f.section==='commute').map(f=>f.text).join(' ');
  expect(await commute()).toContain('약 25분');expect(await commute()).toContain('지하철 경로');// default = fastest, not the provider's first (bus)
  input.selectedRoute={addressId:'h',destinationId:'s',outboundId:'tmap-0',inboundId:'tmap-0'};
  const text=await commute();expect(text).toContain('약 35분');expect(text).toContain('모의 7011');expect(text).toContain('환승 0회, 도보 약 5분');expect(text).not.toContain('60,000원');
  input.monthlyCalculation={addressId:'h',destinationId:'s',outboundId:'tmap-0',inboundId:'tmap-0',days:20};expect(await commute()).toContain('60,000원');
  input.selectedRoute={...input.selectedRoute,outboundId:'tmap-1'};expect(await commute()).not.toContain('60,000원');// stale calculation for another route
});

for(const width of [1440,390])test(`MOCK UI at ${width}px: sort reuses one response, subway first by time, metrics, monthly fare and AI payload follow selection`,async({page},info)=>{
  const a={id:'sort-house',label:'정렬 집',address:'정렬 집 주소',source:'kakao',coordinates:{lat:37.55,lng:126.91}},b={...a,id:'sort-school',label:'정렬 학교',address:'정렬 학교 주소',coordinates:{lat:37.58,lng:126.95}};let calls=0;let aiBody:SummaryRequest|null=null;
  await page.setViewportSize({width,height:950});
  await page.addInitScript(({a,b})=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[a,b],selectedId:a.id,saved:[],compare:[],notes:{},layers:[],facilityLayerVersion:1,radius:500,destinationLocation:b,commuteDays:20}));},{a,b});
  for(const path of ['**/api/noise?**','**/api/safety?**'])await page.route(path,r=>r.fulfill({status:503,json:{error:'생략'}}));
  await page.route('**/api/tmap/transit',r=>{calls++;return r.fulfill({json:{provider:'tmap',origin:a.coordinates,destination:b.coordinates,outbound:{status:'ok',paths:[bus,subway,mixed]},inbound:{status:'ok',paths:[bus,{...subway,fare:1450},mixed]},fetchedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+3600000).toISOString()}});});
  await page.route('**/api/ai/summary',r=>{aiBody=r.request().postDataJSON();return r.fulfill({status:503,json:{error:'모의: AI 호출 생략'}});});
  await page.goto('/transport');await page.getByRole('button',{name:'대중교통 경로 조회',exact:true}).click();
  const outbound=page.locator('.direction-paths').first(),sort=page.getByRole('group',{name:'경로 정렬 기준'});
  // 최소 시간 (default): the faster subway path is first even though TMAP listed the bus first.
  await expect(sort.getByRole('button',{name:'최소 시간'})).toHaveAttribute('aria-pressed','true');
  await expect(outbound.locator('.route-kind')).toHaveText('지하철');await expect(outbound.locator('.route-summary')).toContainText('지하철 모의 2호선 → 지하철 모의 6호선');
  const metrics=outbound.locator('.route-metrics');await expect(metrics).toContainText('25분');await expect(metrics).toContainText('1회');await expect(metrics).toContainText('도보 시간9분');await expect(metrics).toContainText('1,400원');
  await expect(outbound.getByLabel('가는 편 경로 선택').locator('option').first()).toContainText('25분 · 지하철 · 환승 1회 · 도보 9분');
  await page.getByRole('button',{name:'1달 교통비 계산하기',exact:true}).click();await expect(page.locator('.monthly-cost')).toContainText('57,000원');// (1,400+1,450)×20
  await page.screenshot({path:info.outputPath('route-time-'+width+'.png'),fullPage:true});
  // 최소 환승 → bus; 최소 도보 → bus+subway. No additional provider call.
  await sort.getByRole('button',{name:'최소 환승'}).click();await expect(outbound.locator('.route-kind')).toHaveText('버스');await expect(metrics).toContainText('0회');await expect(page.locator('.monthly-cost')).toContainText('60,000원');
  await sort.getByRole('button',{name:'최소 도보'}).click();await expect(outbound.locator('.route-kind')).toHaveText('버스+지하철');await expect(metrics).toContainText('도보 시간3분');await expect(page.locator('.monthly-cost')).toContainText('64,000원');
  // Manual pick from the list overrides the sort's top choice.
  await outbound.getByLabel('가는 편 경로 선택').selectOption('tmap-1');await expect(outbound.locator('.route-kind')).toHaveText('지하철');await expect(page.locator('.monthly-cost')).toContainText('60,000원');// (1,400+1,600)×20
  expect(calls).toBe(1);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  // The AI request carries exactly the selected routes and the matching calculation.
  await page.getByRole('tab',{name:'AI 요약',exact:true}).click();await page.getByRole('button',{name:'AI 요약하기',exact:true}).click();await expect.poll(()=>aiBody).not.toBeNull();
  expect(aiBody!.selectedRoute).toEqual({addressId:a.id,destinationId:b.id,outboundId:'tmap-1',inboundId:'tmap-2'});expect(aiBody!.monthlyCalculation).toMatchObject({outboundId:'tmap-1',inboundId:'tmap-2',days:20});
  await page.getByRole('tab',{name:'교통·소음·치안',exact:true}).click();await expect(page.locator('.direction-paths').first().locator('.route-kind')).toHaveText('지하철');expect(calls).toBe(1);
});
