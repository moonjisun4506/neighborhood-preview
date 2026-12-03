import {installMockMap} from './helpers/mock-map';
installMockMap();
import {test,expect} from '@playwright/test';
import fixture from './fixtures/monthly-transit.production.json';
import {openDetail,closeDetail} from './helpers/zip-ui';
import {monthlyTransportCost} from '../src/lib/transit';
const home={id:'cost-home',label:'연세대학교',address:'서울 서대문구 연세로 50',source:'kakao',coordinates:fixture.routes.origin};
const destination={id:'cost-work',label:'서울특별시청',address:'서울 중구 세종대로 110',source:'kakao',coordinates:fixture.routes.destination};
test('MOCK monthly example: one-way fare × days, round trip = one-way fare × 2 × days (return fare not needed)',()=>{
  expect(monthlyTransportCost(1500,20,true)).toBe(60000);expect(monthlyTransportCost(1500,20,false)).toBe(30000);expect(monthlyTransportCost(null,20,true)).toBeNull();
});
// Replay the real Production response in MOCK tests; never call paid providers here.
for(const width of [1440,390])test(`MOCK Production fare response survives collapse, close and tab changes at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:1000});
  await page.addInitScript(({home,destination})=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[home],selectedId:home.id,destinationLocation:destination,destination:destination.label,layers:[],facilityLayerVersion:1,radius:500,commuteDays:20,commuteRoundTrip:true}));},{home,destination});
  await page.route('https://**/*',r=>r.abort());await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'MOCK unrelated request disabled'}}));
  await page.route('**/api/transit/nearby?**',r=>r.fulfill({json:{stations:[],origin:home.coordinates,radius:2000}}));
  await page.route('**/api/locations/search?**',r=>r.fulfill({json:{results:[{...destination,id:'other-work',label:'새 목적지',coordinates:{lat:37.58,lng:126.99}}]}}));
  let calls=0,fail=false;
  await page.route('**/api/routes/transit',r=>{calls++;const body=r.request().postDataJSON(),routes=structuredClone(fixture.routes);Object.assign(routes,body,{fetchedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+600000).toISOString()});return r.fulfill(fail?{status:502,json:{error:'제공사 연결 실패',code:'UPSTREAM'}}:{json:routes});});
  await page.goto('/');await openDetail(page,'주요 장소');await page.getByRole('button',{name:'대중교통 경로 조회',exact:true}).click();
  const result=page.locator('.monthly-cost-result');
  await expect(result).toHaveText('월 예상 교통비: 128,000원');await expect(page.locator('.round-trip-fare')).toContainText('3,200원 × 2 × 20일');await expect(result).toBeInViewport();await expect(page.getByLabel('월 이용 일수')).toHaveValue('20');
  await page.getByLabel('가는 편 경로 선택').selectOption('1');await expect(result).toHaveText('월 예상 교통비: 60,000원');
  await page.getByRole('button',{name:'교통비 입력 접기',exact:true}).click();await expect(page.getByLabel('월 이용 일수')).toHaveCount(0);await expect(result).toHaveText('월 예상 교통비: 60,000원');
  await closeDetail(page);await page.locator('.place-main').click();await expect(page.getByLabel('가는 편 경로 선택')).toHaveValue('1');await expect(page.getByLabel('월 이용 일수')).toHaveValue('20');await expect(result).toHaveText('월 예상 교통비: 60,000원');
  await page.getByLabel('월 이용 일수').fill('22');await expect(result).toHaveText('월 예상 교통비: 66,000원');
  await page.getByRole('tab',{name:'교통',exact:true}).click();await page.getByRole('tab',{name:'주요 장소',exact:true}).click();await expect(page.getByLabel('가는 편 경로 선택')).toHaveValue('1');await expect(page.getByLabel('월 이용 일수')).toHaveValue('22');await expect(result).toHaveText('월 예상 교통비: 66,000원');
  await page.getByLabel('왕복으로 계산').uncheck();await expect(result).toHaveText('월 예상 교통비: 33,000원');await closeDetail(page);await page.locator('.place-main').click();await expect(page.getByLabel('왕복으로 계산')).not.toBeChecked();await expect(result).toHaveText('월 예상 교통비: 33,000원');
  await page.locator('.return-route > summary').click();await page.getByLabel('오는 편 경로 선택').selectOption('2');await page.getByLabel('왕복으로 계산').check();await expect(result).toHaveText('월 예상 교통비: 66,000원');await expect(page.locator('.round-trip-note')).toContainText('실제 왕복 요금은 다를 수 있습니다');// a return path without a fare does not block the round trip
  await closeDetail(page);await page.locator('.place-main').click();await page.locator('.return-route > summary').click();await expect(page.getByLabel('오는 편 경로 선택')).toHaveValue('2');await expect(result).toHaveText('월 예상 교통비: 66,000원');
  await page.getByLabel('오는 편 경로 선택').selectOption('0');await expect(result).toHaveText('월 예상 교통비: 66,000원');await page.getByLabel('월 이용 일수').fill('');await expect(result).toHaveText('월 예상 교통비: 정보 없음');await page.getByLabel('월 이용 일수').fill('20');await expect(result).toHaveText('월 예상 교통비: 60,000원');expect(calls).toBe(1);
  await page.locator('.registered-destination').getByRole('button',{name:'변경',exact:true}).click();await page.getByLabel('주요 장소',{exact:true}).fill('새 목적지');await page.getByRole('button',{name:'장소 검색',exact:true}).click();await page.locator('.destination-results .address-option').click();await expect(page.locator('.registered-destination')).toContainText('새 목적지');await expect(result).toHaveText('월 예상 교통비: 정보 없음');
  fail=true;await page.getByRole('button',{name:'대중교통 경로 조회',exact:true}).click();await expect(page.locator('.monthly-cost')).toContainText('경로 조회 실패');await expect(result).toHaveText('월 예상 교통비: 정보 없음');expect(calls).toBe(2);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
for(const width of [1440,390])test(`MOCK round trip shows the 편도 × 2 basis, updates with days, and a missing one-way fare shows 요금 확인 불가 at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:1000});
  await page.addInitScript(({home,destination})=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[home],selectedId:home.id,destinationLocation:destination,destination:destination.label,layers:[],facilityLayerVersion:1,radius:500,commuteDays:20,commuteRoundTrip:true}));},{home,destination});
  await page.route('https://**/*',r=>r.abort());await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'MOCK unrelated request disabled'}}));
  // Only the outbound route is returned (inbound failed): the round trip is still calculated from the outbound fare.
  await page.route('**/api/routes/transit',r=>{const routes=structuredClone(fixture.routes) as unknown as import('../src/lib/transit').TransitRoutes;routes.outbound.paths[1].fare=null;routes.inbound={status:'error',paths:[],code:'UPSTREAM',message:'오는 편 조회 실패'};Object.assign(routes,{fetchedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+600000).toISOString()});return r.fulfill({json:routes});});
  await page.goto('/');await openDetail(page,'주요 장소');await page.getByRole('button',{name:'대중교통 경로 조회',exact:true}).click();
  const result=page.locator('.monthly-cost-result');
  await expect(page.locator('.monthly-cost label').filter({hasText:'왕복으로 계산'})).toContainText('(편도 요금 × 2 기준)');
  await expect(result).toHaveText('월 예상 교통비: 128,000원');await expect(page.locator('.round-trip-fare')).toContainText('3,200원 × 2 × 20일');await expect(page.locator('.round-trip-note')).toBeVisible();
  await page.getByLabel('월 이용 일수').fill('10');await expect(result).toHaveText('월 예상 교통비: 64,000원');// updates immediately
  await page.getByLabel('왕복으로 계산').uncheck();await expect(result).toHaveText('월 예상 교통비: 32,000원');await expect(page.locator('.round-trip-note')).toHaveCount(0);
  await page.getByLabel('가는 편 경로 선택').selectOption('1');await expect(result).toHaveText('월 예상 교통비: 요금 확인 불가');await expect(page.locator('.monthly-cost')).not.toContainText('0원');// no invented fare
  await page.getByLabel('왕복으로 계산').check();await expect(result).toHaveText('월 예상 교통비: 요금 확인 불가');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
