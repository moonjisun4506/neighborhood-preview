import {installMockMap} from './helpers/mock-map';
installMockMap();

import {openHomeSearch,openDetail,closeDetail,selectMarker,chooseHouse} from './helpers/zip-ui';
import {test,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';

for(const width of [1440,390])test(`MOCK walking details: pending reuse, failures and stale selection at ${width}px`,async({page},info)=>{
  const a={id:'walk-a',label:'집 A',address:'집 A',source:'kakao',coordinates:{lat:37.55,lng:126.91}},b={...a,id:'walk-b',label:'집 B',address:'집 B',coordinates:{lat:37.56,lng:126.92}};
  let release:()=>void=()=>{};const pending=new Promise<void>(r=>release=r),calls=new Map<string,number>();
  await page.setViewportSize({width,height:900});
  await page.addInitScript(a=>localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[a],selectedId:a.id,saved:[],compare:[],notes:{},layers:['convenience'],facilityLayerVersion:1,radius:500})),a);
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'mocked off'}}));
  await page.route('**/api/routes/walk/cached',r=>r.fulfill({json:{results:r.request().postDataJSON().destinations.map(()=>null)}}));
  await page.route('**/api/transit/nearby?**',r=>r.fulfill({json:{stations:[],provider:'public',origin:a.coordinates,radius:2000,fetchedAt:new Date().toISOString()}}));
  await page.route('**/api/locations/search?**',r=>r.fulfill({json:{results:[b]}}));
  await page.route('**/api/facilities?**',r=>{const p=new URL(r.request().url()).searchParams,origin={lat:Number(p.get('lat')),lng:Number(p.get('lng'))};return r.fulfill({json:{source:'kakao',origin,radius:2000,category:'convenience',places:[0,1].map(i=>({id:'walk-'+i,name:'시설 '+i,category:'convenience',coordinates:{lat:origin.lat+.001*(i+1),lng:origin.lng},distanceMeters:111*(i+1)}))}});});
  await page.route('**/api/routes/walk',async r=>{
    const {origin,destination}=r.request().postDataJSON(),key=origin.lat+':'+destination.lat;calls.set(key,(calls.get(key)??0)+1);
    if(Math.abs(origin.lat-a.coordinates.lat)<1e-8&&Math.abs(destination.lat-37.551)<1e-8)await pending;
    else if(Math.abs(origin.lat-a.coordinates.lat)<1e-8)return r.fulfill({status:502,json:{code:'UPSTREAM',error:'fixture failure'}});
    await r.fulfill({json:{provider:'kakao',status:'ok',distanceMeters:origin.lat===a.coordinates.lat?321:222,seconds:origin.lat===a.coordinates.lat?125:90,fetchedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+600000).toISOString()}});
  });
  await page.goto('/explore');await openDetail(page,'생활편의');
  await expect.poll(()=>calls.size).toBe(1); // Only the nearest place is looked up automatically; others wait for selection.
  const first=page.locator('.facility-result[data-place-id="walk-0"]'),second=page.locator('.facility-result[data-place-id="walk-1"]');
  await first.click();await first.click();expect(calls.get(a.coordinates.lat+':'+(a.coordinates.lat+.001))).toBe(1);
  await second.click();const popup=page.getByRole('dialog',{name:'시설 상세 정보'});await expect(popup).toContainText('도보 확인 불가');
  release();await expect(first).toContainText('도보 3분 · 321m');await expect(popup).not.toContainText('321m');
  const before=[...calls.values()].reduce((a,b)=>a+b,0);await first.click();await expect(popup).toContainText('도보 3분 · 321m');
  expect([...calls.values()].reduce((a,b)=>a+b,0)).toBe(before);
  await chooseHouse(page,'집 B');await expect(page.locator('.facility-popup')).toHaveCount(0);
  await openDetail(page,'생활편의');await first.click();await expect(popup).toContainText('도보 2분 · 222m');await expect(popup).not.toContainText('321m');
  await expect(popup).not.toContainText('직선거리');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.screenshot({path:info.outputPath('walking-'+width+'.png'),fullPage:true});
});
test('LIVE eight walking destinations: two stores, pharmacies, bus stops and stations',async({page,request},info)=>{
  test.skip(process.env.RUN_WALKING_LIVE!=='1','Explicit opt-in for eight real walking requests');test.setTimeout(240000);
  const lookup=await request.get('/api/locations/search',{params:{q:'서울 중구 세종대로 110'}});expect(lookup.ok()).toBe(true);const house=(await lookup.json()).results[0],origin=house.coordinates;
  const fetchPlaces=async(category:string)=>{const r=await request.get('/api/facilities',{params:{...origin,radius:1000,category}});expect(r.ok()).toBe(true);return (await r.json()).places;};
  const stores=(await fetchPlaces('convenience')).slice(0,2),pharmacies=(await fetchPlaces('medical')).filter((p:{categoryName?:string})=>p.categoryName?.includes('약국')).slice(0,2);
  const nearby=await request.get('/api/transit/nearby',{params:{...origin,radius:1000}});expect(nearby.ok()).toBe(true);const stations=(await nearby.json()).stations,buses=stations.filter((s:{kind:string})=>s.kind==='bus').slice(0,2),subways=stations.filter((s:{kind:string})=>s.kind==='subway').slice(0,2);
  for(const group of [stores,pharmacies,buses,subways])expect(group).toHaveLength(2);
  // The UI fixtures contain only the real records just returned above; walking calls are not mocked.
  await page.addInitScript(house=>localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[house],selectedId:house.id,saved:[],compare:[],notes:{},layers:['convenience','medical'],facilityLayerVersion:1,radius:1000})),house);
  await page.route('**/api/facilities?**',r=>{const category=new URL(r.request().url()).searchParams.get('category');return r.fulfill({json:{source:'kakao',origin,radius:1000,category,places:category==='medical'?pharmacies:stores}});});
  await page.route('**/api/transit/nearby?**',r=>r.fulfill({json:{provider:'public',origin,radius:1000,stations:[...buses,...subways],fetchedAt:new Date().toISOString()}}));
  // Server-cache lookup is disabled here so every click is observed as its own pedestrian request.
  await page.route('**/api/routes/walk/cached',r=>r.fulfill({json:{results:r.request().postDataJSON().destinations.map(()=>null)}}));
  let calls=0;page.on('request',r=>{if(r.url().endsWith('/api/routes/walk'))calls++;});
  await page.goto('/explore');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});expect(calls).toBe(0);
  await openDetail(page,'생활편의');await openDetail(page,'정류장');
  const observations=[];
  for(const [i,place] of [...stores,...pharmacies,...buses,...subways].entries()){
    await page.setViewportSize({width:i%2?390:1440,height:950});
    const button=i<4?page.locator('.facility-result[data-place-id="'+place.id+'"]'):page.locator('.transit-station-list [data-station-id="'+place.id+'"]');
    const responsePromise=page.waitForResponse(r=>r.url().endsWith('/api/routes/walk'));await button.click();const response=await responsePromise,body=await response.json();expect(response.ok(),body.code??'walking API').toBe(true);expect(body.status).toBe('ok');expect(response.request().postDataJSON()).toEqual({origin,destination:place.coordinates});
    const popup=page.getByRole('dialog');await expect(popup).toContainText(place.name);await expect(popup).toContainText('도보 '+Math.max(1,Math.ceil(body.seconds/60))+'분 · '+Math.round(body.distanceMeters)+'m');await expect(popup).not.toContainText('직선거리');
    if(i>=6)await expect(popup).toContainText('역 대표 위치 기준');
    await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:info.outputPath('real-walking-'+i+'.png'),fullPage:true});await popup.getByRole('button',{name:/상세 닫기/}).click();await button.click();await expect(popup).toContainText(Math.round(body.distanceMeters)+'m');expect(calls).toBe(i+1);await popup.getByRole('button',{name:/상세 닫기/}).click();
    observations.push({name:place.name,coordinates:place.coordinates,distanceMeters:body.distanceMeters,seconds:body.seconds});
  }
  const report=info.outputPath('actual-walking-results.json');await writeFile(report,JSON.stringify({origin,observations},null,2));await info.attach('actual-walking-results.json',{path:report,contentType:'application/json'});
});
