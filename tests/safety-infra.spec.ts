import {test,expect} from '@playwright/test';
import {openDetail} from './helpers/zip-ui';
import {classifyPolice,safetyInfraSummary,type SafetyInfraResult} from '../src/lib/safety-infra';
import {policePlaces} from '../src/lib/safety-infra.server';
// MOCK only: every /api request is fulfilled here; no real Kakao/TMAP/생활안전지도 call.
const origin={lat:37.55,lng:126.91};
const doc=(id:string,name:string,category:string,dLat:number)=>({id,place_name:name,category_name:category,address_name:name+' 지번',road_address_name:name+' 도로명',x:String(origin.lng),y:String(origin.lat+dLat)});
test('MOCK police filter keeps only real police offices within 2km, nearest first',()=>{
  expect(classifyPolice('서울마포경찰서 홍익지구대','사회,공공기관 > 행정기관 > 경찰서 > 지구대')).toBe('patrol');
  expect(classifyPolice('마포경찰서','사회,공공기관 > 행정기관 > 경찰서')).toBe('police');
  expect(classifyPolice('마포경찰서 민원실','사회,공공기관 > 행정기관 > 경찰서')).toBeNull();
  expect(classifyPolice('파출소','음식점 > 한식')).toBeNull();// a restaurant named 파출소 is not a police office
  expect(classifyPolice('경찰서 앞 주차장','교통,수송 > 주차장')).toBeNull();
  const places=policePlaces(origin,[doc('far','먼지구대','사회,공공기관 > 행정기관 > 경찰서 > 지구대',.03),doc('b','B파출소','사회,공공기관 > 행정기관 > 경찰서 > 파출소',.004),doc('a','A경찰서','사회,공공기관 > 행정기관 > 경찰서',.002),doc('a','A경찰서','사회,공공기관 > 행정기관 > 경찰서',.002),doc('x','파출소포차','음식점 > 술집',.001)]);
  expect(places.map(p=>[p.id,p.kind])).toEqual([['a','police'],['b','patrol']]);
});
test('MOCK safety wording: confirmed facts only, no "safe" verdict, no claim that missing means absent',()=>{
  const base:SafetyInfraResult={status:'ok',origin,radius:2000,places:[],limited:false,fetchedAt:new Date().toISOString(),source:'카카오'};
  const found=safetyInfraSummary({...base,places:[{id:'p',name:'홍익지구대',kind:'patrol',address:'',coordinates:origin,distanceMeters:300}]});
  expect(found).toBe('집에서 2km 안에 지구대·파출소 1곳이 확인됩니다. 안심귀갓길 정보는 현재 확인되지 않았습니다.');
  expect(safetyInfraSummary(base)).toContain('실제로 없다는 뜻은 아닙니다');expect(safetyInfraSummary(null)).toContain('시설이 없다는 뜻은 아닙니다');
  for(const text of [found,safetyInfraSummary(base),safetyInfraSummary(null)])expect(text).not.toMatch(/안전한 (동네|지역)입니다|위험|점수|등급/);
});
for(const width of [1440,390])test(`MOCK 치안 tab: safety infrastructure list ↔ map markers, zone overlay off by default at ${width}px`,async({page})=>{
  const home={id:'safety-infra-home',label:'집',address:'집',source:'kakao',coordinates:origin};let infraCalls=0;const walks:unknown[]=[];
  await page.setViewportSize({width,height:900});
  await page.addInitScript(a=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[a],selectedId:a.id,saved:[],compare:[],notes:{},layers:[],facilityLayerVersion:1,radius:500}));},home);
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'mocked off'}}));
  await page.route('**/api/safety?**',r=>r.fulfill({json:{status:'available',origin,radius:1000,bounds:{west:126.899,south:37.541,east:126.921,north:37.559},fetchedAt:new Date().toISOString(),message:'모의',imageUrl:'/api/safety/image?mock=1',legend:[],source:'생활안전지도',sourceUrl:'https://www.safemap.go.kr',catalog:{collectionYear:'2025',updated:'2025-12-29',cycle:'1년',period:'모의'}}}));
  await page.route('**/api/safety/image?**',r=>r.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==','base64')}));
  await page.route('**/api/safety/infra?**',r=>{infraCalls++;return r.fulfill({json:{status:'ok',origin,radius:2000,limited:false,fetchedAt:new Date().toISOString(),source:'카카오 장소 검색(경찰서·지구대·파출소)',places:[
    {id:'patrol-1',name:'검증지구대',kind:'patrol',address:'검증 주소 1',coordinates:{lat:37.553,lng:126.91},distanceMeters:334},{id:'police-1',name:'검증경찰서',kind:'police',address:'검증 주소 2',coordinates:{lat:37.545,lng:126.915},distanceMeters:700}]}});});
  await page.route('**/api/routes/walk/cached',r=>r.fulfill({json:{results:r.request().postDataJSON().destinations.map(()=>null)}}));
  await page.route('**/api/routes/walk',r=>{walks.push(r.request().postDataJSON().destination);return r.fulfill({json:{provider:'tmap',status:'ok',distanceMeters:410,seconds:330,fetchedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+86_000_000).toISOString()}});});
  await page.goto('/');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});expect(infraCalls).toBe(0);// not queried until 치안 is opened
  await openDetail(page,'치안');
  const panel=page.getByRole('region',{name:'주변 안전 인프라'});
  await expect(panel.locator('.safety-infra-summary')).toHaveText('집에서 2km 안에 경찰서 1곳, 지구대·파출소 1곳이 확인됩니다.');
  // Fixture address is not in Seoul: the 안심귀갓길 section says the data is not supported (never claims there is none).
  await expect(panel.locator('.safe-route-group [data-route-status="unsupported"]')).toHaveText('서울 외 지역은 안심귀갓길 공식 데이터를 연동하지 않아 확인하지 않았습니다(데이터 미지원).');
  await expect(panel.locator('[data-infra-missing="safe-house"]')).toHaveText('💡 안심지킴이집 등 공식 안심시설: 위치 자료 미지원');await expect(panel.locator('.ui-details')).toContainText('공개 자료가 주소만 제공해 실제 위치를 확인할 수 없어 표시하지 않습니다');// reason kept in ⓘ 상세 정보
  const row=panel.locator('.facility-result[data-infra-id="patrol-1"]');await expect(row).toContainText('검증지구대');await expect(row).toContainText('직선 334m');// name and straight-line distance in the row
  await expect(panel.locator('[data-safety-kind="patrol"] h4')).toContainText('지구대·파출소');await expect(panel.locator('[data-safety-kind="patrol"]').locator('[data-infra-id="patrol-1"]')).toHaveCount(1);// type = its group
  await expect(panel.locator('.ui-details').first()).toContainText('카카오 장소 검색');// source kept in ⓘ 상세 정보
  await expect(row.locator('.walking-label')).toHaveText('선택 시 확인');
  // Crime-zone overlay: off by default, only shown when '주의구간 보기' is turned on.
  await expect(page.locator('.safety-overlay')).toHaveCount(0);await expect(page.locator('.safety-infra-marker')).toHaveCount(2);
  await expect(page.getByRole('region',{name:'주변 치안 정보'})).toContainText('공식 참고 지도이며, 실제 사건 위치·건수나 이 집의 위험도를 뜻하지 않습니다.');
  expect(walks).toHaveLength(0);// nothing is walked automatically for safety facilities
  await row.click();await expect(row).toHaveAttribute('aria-pressed','true');
  if(width<1100)await page.getByRole('button',{name:'닫고 메인으로'}).click();
  const marker=page.locator('.safety-infra-marker[data-infra-id="patrol-1"]');await expect(marker).toHaveClass(/is-selected/);
  const popup=page.getByRole('dialog',{name:'시설 상세 정보'});await expect(popup).toContainText('검증지구대');await expect(popup.locator('.facility-popup-type')).toHaveText('지구대·파출소');await expect(popup).toContainText('도보 6분 · 410m');expect(walks).toHaveLength(1);
  await page.locator('.safety-infra-marker[data-infra-id="police-1"]').dispatchEvent('click');await expect(popup).toContainText('검증경찰서');await expect(page.locator('.safety-infra-marker[data-infra-id="patrol-1"]')).not.toHaveClass(/is-selected/);
  if(width>=1100)await expect(panel.locator('.facility-result[data-infra-id="police-1"]')).toHaveAttribute('aria-pressed','true');// map → list sync (PC)
  const toggle=page.getByRole('group',{name:'치안 지도 표시'}).getByRole('button',{name:'주의구간 보기'});await expect(toggle).toHaveAttribute('aria-pressed','false');
  await toggle.click();await expect(page.locator('.safety-overlay')).toHaveCount(1);await expect.poll(()=>page.locator('.address-map svg ellipse').evaluateAll(es=>es.some(e=>/stroke-dasharray/.test(e.getAttribute('style')??'')))).toBe(false);// no dashed radius circleawait toggle.click();await expect(page.locator('.safety-overlay')).toHaveCount(0);
  expect(infraCalls).toBe(1);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
