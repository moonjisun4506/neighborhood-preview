
import {test,expect} from '@playwright/test';
import {openDetail,closeDetail,setStation,representedIds,selectMarker} from './helpers/zip-ui';

for(const width of [1440,390])test(`station filters move to facilities and preserve independent route queries at ${width}px`,async({page},info)=>{
 const a={id:'station-layout-a',label:'검증 집 A',address:'검증 집 A 주소',source:'kakao',coordinates:{lat:37.55,lng:126.91}},b={...a,id:'station-layout-work',label:'검증 직장',address:'검증 직장 주소',coordinates:{lat:37.57,lng:126.94}};let nearbyCalls=0,routeCalls=0,walkingCalls=0;
 await page.setViewportSize({width,height:950});
 await page.addInitScript(({a,b})=>localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[a,b],selectedId:a.id,saved:[],compare:[],notes:{},layers:['convenience','cafe'],facilityLayerVersion:1,radius:500,destinationLocation:b,commuteDays:20})),{a,b});
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'mocked off'}}));// no real API from this test
 await page.route('**/api/routes/walk/cached',r=>r.fulfill({json:{results:r.request().postDataJSON().destinations.map(()=>null)}}));
 await page.route('**/api/transit/nearby?**',r=>{nearbyCalls++;return r.fulfill({json:{provider:'public',origin:a.coordinates,radius:2000,fetchedAt:new Date().toISOString(),stations:[{id:'mock-bus',name:'검증 버스정류장',kind:'bus',coordinates:{lat:37.552,lng:126.91},distanceMeters:222,lineName:null,arsId:'00123'},{id:'mock-subway',name:'검증 지하철역',kind:'subway',coordinates:{lat:37.551,lng:126.911},distanceMeters:142,lineName:null,arsId:null}]}});});
 await page.route('**/api/facilities?**',r=>{const q=new URL(r.request().url()).searchParams,category=q.get('category');return r.fulfill({json:{source:'kakao',origin:a.coordinates,category,radius:2000,limited:false,places:[0,1,2].map(i=>({id:category+'-'+i,name:'검증 '+category+' '+i,address:'검증 시설 주소',category,coordinates:{lat:37.55+.0001*(i+1),lng:126.91},distanceMeters:11*(i+1)}))}});});
 await page.route('**/api/routes/walk',r=>{walkingCalls++;return r.fulfill({json:{provider:'kakao',status:'ok',distanceMeters:250,seconds:210,fetchedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+600000).toISOString()}});});
 await page.route('**/api/routes/transit',r=>{routeCalls++;const path={id:'mock-route',minutes:21,fare:1500,transfers:0,legs:[{mode:'bus',minutes:21,lines:['7011'],startName:'출발',endName:'도착'}]};return r.fulfill({json:{provider:'kakao',origin:a.coordinates,destination:b.coordinates,outbound:{status:'ok',paths:[path]},inbound:{status:'ok',paths:[{...path,fare:1600}]},fetchedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+600000).toISOString()}});});
 await page.goto('/explore');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});await closeDetail(page);await page.getByRole('group',{name:'지도에 보일 종류'}).getByRole('button',{name:'생활',exact:true}).click();
 await expect.poll(()=>representedIds(page)).toEqual(['cafe-0','cafe-1','convenience-0','convenience-1']);await expect.poll(()=>representedIds(page,'station')).toEqual(['mock-bus','mock-subway']);expect(routeCalls).toBe(0);await expect.poll(()=>walkingCalls).toBeGreaterThan(0);
 await setStation(page,'버스정류장',false);await expect.poll(()=>representedIds(page,'station')).toEqual(['mock-subway']);
 await setStation(page,'버스정류장',true);await setStation(page,'지하철역',false);await expect.poll(()=>representedIds(page,'station')).toEqual(['mock-bus']);await setStation(page,'지하철역',true);expect(nearbyCalls).toBe(1);
 await selectMarker(page,'mock-bus','station');const popup=page.getByRole('dialog',{name:'정류장 상세 정보'});await expect(popup).toContainText('도보 4분 · 250m');
 await closeDetail(page);await popup.getByRole('button',{name:'정류장 상세 닫기'}).click();
 await openDetail(page,'생활편의');for(const c of ['convenience','cafe'])await expect(page.locator('.nearest-facility-group[data-category='+c+'] .facility-result')).toHaveCount(2);
 await page.locator('.facility-result[data-place-id="convenience-0"]').click();await expect(page.getByRole('dialog',{name:'시설 상세 정보'})).toContainText('도보 4분 · 250m');
 await openDetail(page,'주요 장소');await expect(page.getByRole('region',{name:'주요 장소 등록'})).toBeVisible();expect(routeCalls).toBe(0);
 await page.getByRole('button',{name:'대중교통 경로 조회',exact:true}).click();await expect(page.locator('.direction-paths').first()).toContainText('21분');expect(routeCalls).toBe(1);
 await page.getByRole('button',{name:'1달 교통비 계산하기',exact:true}).click();await expect(page.locator('.monthly-cost')).toContainText('62,000원');
 await openDetail(page,'생활편의');await openDetail(page,'주요 장소');await page.getByRole('button',{name:'대중교통 경로 조회',exact:true}).click();expect(routeCalls).toBe(1);
 await closeDetail(page);await expect(page.getByRole('group',{name:'검색 반경'})).toHaveCount(0);expect(nearbyCalls).toBe(1);expect(routeCalls).toBe(1);// fixed radius: no extra station or route queries
 await expect(page.getByTestId('selected-address')).toHaveAttribute('data-address-id',a.id);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await page.screenshot({path:info.outputPath('stations-'+width+'.png'),fullPage:true});
});
