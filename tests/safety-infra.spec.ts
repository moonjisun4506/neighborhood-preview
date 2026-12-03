import {installMockMap} from './helpers/mock-map';
installMockMap();
import {test,expect} from '@playwright/test';
import {closeDetail,openDetail} from './helpers/zip-ui';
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
  await expect(row.locator('.walking-label')).toHaveText('도보 6분 · 410m');// both kinds ON by default: the on-screen nearest places are walked automatically
  // Crime-zone overlay: off by default, only shown when '주의구간 보기' is turned on.
  await expect(page.locator('.safety-overlay')).toHaveCount(0);await expect(page.locator('.safety-infra-marker')).toHaveCount(2);
  await expect(page.getByRole('region',{name:'주변 치안 정보'})).toContainText('실제 사건 위치나 이 집의 위험 등급이 아닌 공식 참고 지도입니다.');
  await expect.poll(()=>walks.length).toBe(2);expect(new Set(walks.map(w=>JSON.stringify(w))).size).toBe(2);// patrol-1 and police-1, each exactly once
  await row.click();await expect(row).toHaveAttribute('aria-pressed','true');
  if(width<1100)await page.getByRole('button',{name:'닫고 메인으로'}).click();
  const marker=page.locator('.safety-infra-marker[data-infra-id="patrol-1"]');await expect(marker).toHaveClass(/is-selected/);
  const popup=page.getByRole('dialog',{name:'시설 상세 정보'});await expect(popup).toContainText('검증지구대');await expect(popup.locator('.facility-popup-type')).toHaveText('지구대·파출소');await expect(popup).toContainText('도보 6분 · 410m');expect(walks).toHaveLength(2);// already walked: selection reuses the cached route
  await page.locator('.safety-infra-marker[data-infra-id="police-1"]').dispatchEvent('click');await expect(popup).toContainText('검증경찰서');await expect(popup).toContainText('도보 6분 · 410m');expect(walks).toHaveLength(2);await expect(page.locator('.safety-infra-marker[data-infra-id="patrol-1"]')).not.toHaveClass(/is-selected/);
  if(width>=1100)await expect(panel.locator('.facility-result[data-infra-id="police-1"]')).toHaveAttribute('aria-pressed','true');// map → list sync (PC)
  const toggle=page.getByRole('group',{name:'치안 지도 표시'}).getByRole('button',{name:'주의구간 보기'});await expect(toggle).toHaveAttribute('aria-pressed','false');
  await toggle.click();await expect(page.locator('.safety-overlay')).toHaveCount(1);await expect.poll(()=>page.locator('.address-map svg ellipse').evaluateAll(es=>es.some(e=>/stroke-dasharray/.test(e.getAttribute('style')??'')))).toBe(false);// no dashed radius circleawait toggle.click();await expect(page.locator('.safety-overlay')).toHaveCount(0);
  expect(infraCalls).toBe(1);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('MOCK 치안 auto walking: only kinds toggled ON, nearest 1 each, only while the list is on screen, cached reuse, failures never become minutes',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  const home={id:'safety-walk-home',label:'집',address:'집',source:'kakao',coordinates:origin},at=(d:{lat:number;lng:number})=>`${d.lat.toFixed(6)},${d.lng.toFixed(6)}`;
  const place=(id:string,name:string,kind:'police'|'patrol',m:number,sign=1)=>({id,name,kind,address:'검증 주소',coordinates:{lat:origin.lat+sign*m/111195,lng:origin.lng},distanceMeters:m});
  const police=[place('police-1','검증경찰서1','police',300),place('police-2','검증경찰서2','police',900),place('police-3','검증경찰서3','police',1500)];
  const patrol=[place('patrol-1','검증지구대1','patrol',334,-1),place('patrol-2','검증파출소2','patrol',1200,-1)];
  const failing=at(police[1].coordinates),walks:string[]=[];
  await page.addInitScript(a=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[a],selectedId:a.id,saved:[],compare:[],notes:{},layers:[],facilityLayerVersion:1,radius:500}));},home);
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'mocked off'}}));
  await page.route('**/api/safety/infra?**',r=>r.fulfill({json:{status:'ok',origin,radius:2000,limited:false,fetchedAt:new Date().toISOString(),source:'카카오 장소 검색(경찰서·지구대·파출소)',places:[...patrol,...police]}}));
  await page.route('**/api/routes/walk/cached',r=>r.fulfill({json:{results:r.request().postDataJSON().destinations.map(()=>null)}}));
  await page.route('**/api/routes/walk',r=>{const key=at(r.request().postDataJSON().destination);walks.push(key);
    return key===failing?r.fulfill({status:502,json:{code:'UPSTREAM',error:'도보 제공사 응답 오류'}}):r.fulfill({json:{provider:'tmap',status:'ok',distanceMeters:410,seconds:330,fetchedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+86_000_000).toISOString()}});});
  await page.goto('/');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});
  const segment=page.getByRole('group',{name:'지도에 보일 종류'}).getByRole('button',{name:'치안',exact:true}),toggles=page.getByRole('group',{name:'치안 지도 표시'});
  const showToggles=async()=>{if(!await toggles.isVisible())await segment.click();await expect(toggles).toBeVisible();};
  await showToggles();await toggles.getByRole('button',{name:'경찰서 숨기기'}).click();await toggles.getByRole('button',{name:'지구대·파출소 숨기기'}).click();
  // 1·4) Both kinds OFF: the list is shown, nothing is walked.
  await openDetail(page,'치안');const panel=page.getByRole('region',{name:'주변 안전 인프라'}),label=(id:string)=>panel.locator(`.facility-result[data-infra-id="${id}"] .walking-label`);
  await expect(panel.locator('.facility-result[data-infra-id]')).toHaveCount(5);await page.waitForTimeout(1500);expect(walks).toHaveLength(0);
  // 2) 경찰서 ON: only its nearest 1 is walked; the 3rd waits for a selection. 6) A failed route shows no minutes.
  await showToggles();await toggles.getByRole('button',{name:'경찰서 보이기'}).click();
  await expect.poll(()=>walks.length).toBe(1);await page.waitForTimeout(1000);
  expect(walks).toEqual([at(police[0].coordinates)]);
  await panel.locator('.facility-result[data-infra-id="police-2"]').click();await expect(label('police-2')).toHaveText('도보 확인 불가');expect(walks).toHaveLength(2);
  await expect(label('police-1')).toHaveText('도보 6분 · 410m');await expect(label('police-2')).not.toHaveText(/도보 \d+분/);await expect(label('police-3')).toHaveText('선택 시 확인');
  // 3) Not on screen → not walked: with the detail closed, turning 지구대·파출소 ON walks nothing until the list is visible again.
  await closeDetail(page);await showToggles();await toggles.getByRole('button',{name:'지구대·파출소 보이기'}).click();await page.waitForTimeout(1500);expect(walks).toHaveLength(2);
  await openDetail(page,'치안');await expect.poll(()=>walks.length).toBe(3);await page.waitForTimeout(1000);
  expect(walks.slice(2)).toEqual([at(patrol[0].coordinates)]);expect(walks).not.toContain(at(patrol[1].coordinates));
  expect(walks.filter(w=>w===failing)).toHaveLength(1);// the failed route is not retried automatically
  // 5·7) Selecting a walked place (list → marker → popup) reuses the cached route: no new walking call.
  const row=panel.locator('.facility-result[data-infra-id="police-1"]');await row.click();await expect(row).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.safety-infra-marker[data-infra-id="police-1"]')).toHaveClass(/is-selected/);
  await expect(page.getByRole('dialog',{name:'시설 상세 정보'})).toContainText('도보 6분 · 410m');expect(walks).toHaveLength(3);
});
