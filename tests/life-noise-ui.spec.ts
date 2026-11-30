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
for(const width of [1440,390])test(`MOCK 소음 tab: day/night badges and plain explanations reuse the same-quarter comparison; rail has no rating at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900});
  const point=(id:string,extra:object)=>({id,kind:'environment',network:'manual',name:'측정지점 '+id,address:'측정 주소 '+id,coordinates:{lat:37.552,lng:126.912},distanceMeters:300,measuredPeriod:'2025년 4분기 (CSV 과거 측정값 · 개별 측정일 미제공)',metrics:[{label:'주간 평균',db:63},{label:'야간 평균',db:49}],source:'한국환경공단 환경소음 측정망 CSV',sourceUrl:'https://www.data.go.kr/data/15065396/fileData.do',...extra});
  await page.route('**/api/noise?**',r=>r.fulfill({json:{origin:home.coordinates,radius:1000,fetchedAt:iso(),period:'2025년 4분기',limited:false,warnings:[],sources:[],points:[
    point('a',{comparison:{area:'일반',scope:'서울특별시',peers:90,period:'2025년 4분기',day:{level:'high',percent:80},night:{level:'mid',percent:55}}}),
    point('b',{kind:'rail',name:'철도 측정지점',metrics:[{label:'지면 위 주간 평균',db:70},{label:'지면 위 야간 22시',db:62}],measuredPeriod:'2025년 상반기',source:'한국환경공단 철도소음 측정정보 API'}),
    point('c',{comparison:{area:'도로',scope:'전국',peers:640,period:'2025년 4분기',day:{level:'low',percent:12}}})]}}));
  await page.goto('/');await openDetail(page,'소음');await page.locator('.noise-all-details > summary').click();
  const card=page.locator('.noise-measurement[data-noise-id="a"]');
  // Badges sit right next to the day and night values in the always-visible summary.
  await expect(card.locator('summary [data-metric="주간 평균"] .noise-level')).toHaveText('비교적 높은 편');await expect(card.locator('summary [data-metric="주간 평균"] .noise-level')).toHaveAttribute('data-level','high');
  await expect(card.locator('summary [data-metric="야간 평균"] .noise-level')).toHaveText('중간 수준');
  await expect(card.locator('summary .noise-level-note[data-level="high"]')).toHaveText('같은 분기 같은 지역(서울특별시)의 비슷한 환경(일반지역)에 있는 측정 지점과 비교하면 주간 소음이 비교적 높은 편이에요.');
  await expect(card.locator('summary .noise-level-note[data-level="mid"]')).toContainText('야간 소음이 중간 수준이에요.');
  await expect(card.locator('.noise-basis')).toHaveText('비교 기준: 2025년 4분기 · 서울특별시 · 일반지역 공식 측정지점 90곳 · 낮은 쪽부터 순위');
  await expect(card.locator('.noise-facts')).toContainText(/측정 위치측정지점 a · 측정 주소 a \(집에서 직선 약 \d+m\)/);// distance recomputed from coordinatesawait expect(card.locator('.noise-facts')).toContainText('측정 시점2025년 4분기');await expect(card.locator('.noise-facts')).toContainText('출처한국환경공단 환경소음 측정망 CSV');
  await expect(card).toContainText('이 집의 실제 소음 수준이나 법적 기준 초과 여부가 아닙니다');
  // Rail (no comparable data): no badge, no rating.
  const rail=page.locator('.noise-measurement[data-noise-id="b"]');await rail.locator('summary').click();
  await expect(rail.locator('.noise-level')).toHaveCount(0);await expect(rail.locator('.noise-level-note[data-level="none"]').first()).toContainText('비교할 수 있는 자료가 부족합니다');await expect(rail).not.toContainText('높은 편');await expect(rail).not.toContainText('낮은 편');await expect(rail.locator('.noise-basis')).toHaveCount(0);
  // Nationwide fallback: day compared, night not available → only the day badge.
  const road=page.locator('.noise-measurement[data-noise-id="c"]');await road.locator('summary').click();
  await expect(road.locator('summary [data-metric="주간 평균"] .noise-level')).toHaveText('비교적 낮은 편');await expect(road.locator('summary [data-metric="야간 평균"] .noise-level')).toHaveCount(0);
  await expect(road.locator('.noise-level-note[data-level="low"]')).toContainText('같은 분기 전국의 비슷한 환경(도로변지역)에 있는 측정 지점과 비교하면 주간 소음이 비교적 낮은 편이에요.');await expect(road.locator('.noise-basis')).toContainText('전국(같은 도시 표본이 10곳 미만) · 도로변지역 공식 측정지점 640곳');
  await expect(road.locator('summary [data-metric="야간 평균"] .noise-level-note')).toContainText('비교할 수 있는 자료가 부족합니다');
  await road.locator('summary').click();
  await expect(road.locator('summary .noise-level-note').first()).toBeVisible();
  await expect(page.locator('.map-radius-btn')).toHaveCount(0);
  await expect(page.locator('.noise-panel')).toContainText('반경 1km');
  for(const metric of await page.locator('.noise-metric-grid > span').all())expect(await metric.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await expect(page.locator('.noise-standard')).toContainText('기준 초과 여부는 판단하지 않습니다');
  for(const text of await page.locator('.noise-explain').allTextContents())expect(text).not.toMatch(/초과합니다|기준을 넘|dB\(A\) 이상/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
