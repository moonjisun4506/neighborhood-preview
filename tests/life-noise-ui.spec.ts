import {test,expect} from '@playwright/test';
import {openDetail} from './helpers/zip-ui';
// MOCK only: every /api request is fulfilled here.
const home={id:'ln-home',label:'집',address:'집',source:'kakao',coordinates:{lat:37.55,lng:126.91}},iso=()=>new Date().toISOString();
test.beforeEach(async({page})=>{
  await page.addInitScript(a=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[a],selectedId:a.id,saved:[],compare:[],notes:{},layers:['convenience'],facilityLayerVersion:1,radius:500}));},home);
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'mocked off'}}));
  await page.route('**/api/facilities?**',r=>{const category=new URL(r.request().url()).searchParams.get('category');return r.fulfill({json:{source:'kakao',origin:home.coordinates,radius:500,category,places:category==='convenience'?[{id:'c-1',name:'편의점 1',category,coordinates:{lat:37.551,lng:126.911},distanceMeters:140}]:[]}});});
  await page.route('**/api/transit/nearby?**',r=>r.fulfill({json:{provider:'public',origin:home.coordinates,radius:2000,fetchedAt:iso(),stations:[{id:'bus-1',kind:'bus',name:'정류장 1',coordinates:{lat:37.5495,lng:126.9095},distanceMeters:70}]}}));
  await page.route('**/api/routes/walk/cached',r=>r.fulfill({json:{results:r.request().postDataJSON().destinations.map(()=>null)}}));
  await page.route('**/api/routes/walk',r=>r.fulfill({status:429,json:{code:'QUOTA',error:'quota'}}));
});
test('MOCK map tabs: 전체 merged into 생활, which keeps facility and station markers and both filters',async({page})=>{
  await page.goto('/');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});
  const group=page.getByRole('group',{name:'지도에 보일 종류'});
  await expect(group.locator('.map-seg-btn')).toHaveText(['생활','교통','소음','치안']);await expect(group.getByRole('button',{name:'생활',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(group.getByLabel('생활시설 종류')).toBeVisible();await expect(group.getByLabel('정류장 종류')).toBeVisible();
  await expect(page.locator('.facility-map-marker,.map-cluster').first()).toBeAttached();await expect(page.locator('.transit-map-marker,.map-cluster').first()).toBeAttached();
  await group.getByRole('button',{name:'교통',exact:true}).click();await expect(group.getByLabel('생활시설 종류')).toHaveCount(0);await expect(group.getByLabel('정류장 종류')).toBeVisible();
});
test('MOCK 소음 tab explains values: day/night, place, period, source, comparison only when available',async({page})=>{
  const point=(id:string,extra:object)=>({id,kind:'environment',network:'manual',name:'측정지점 '+id,address:'측정 주소',coordinates:{lat:37.552,lng:126.912},distanceMeters:300,measuredPeriod:'2025년 4분기 (CSV 과거 측정값 · 개별 측정일 미제공)',metrics:[{label:'주간 평균',db:63},{label:'야간 평균',db:49}],source:'한국환경공단 환경소음 측정망 CSV',sourceUrl:'https://www.data.go.kr/data/15065396/fileData.do',...extra});
  await page.route('**/api/noise?**',r=>r.fulfill({json:{origin:home.coordinates,radius:1000,fetchedAt:iso(),period:'2025년 4분기',limited:false,warnings:[],sources:[],points:[
    point('a',{comparison:{area:'일반',scope:'서울특별시',peers:90,period:'2025년 4분기',day:{level:'high',percent:80},night:{level:'mid',percent:55}}}),point('b',{kind:'rail',metrics:[{label:'지면 위 주간 평균',db:70}]})]}}));
  await page.goto('/');await openDetail(page,'소음');
  const cards=page.locator('.noise-measurement');await expect(cards.first()).toContainText('주간 평균');await expect(cards.first()).toContainText('야간 평균');await expect(cards.first()).toContainText('2025년 4분기');
  await expect(page.locator('.noise-panel')).toContainText('서울특별시의 일반지역 공식 측정지점 90곳과 비교하면 주간은 높은 편(낮은 쪽부터 80% 위치), 야간은 중간 수준(낮은 쪽부터 55% 위치)입니다');
  await expect(page.locator('.noise-panel')).toContainText('이 집의 실제 소음 수준이 아닙니다');
  await expect(page.locator('.noise-panel')).toContainText('높고 낮음을 판단하지 않습니다');// rail point: no comparable data
  await expect(page.locator('.noise-standard')).toContainText('기준 초과 여부는 판단하지 않습니다');
});
