import {installMockMap} from './helpers/mock-map';
installMockMap();
import {test,expect} from '@playwright/test';
import {openDetail,selectMarker,chooseHouse} from './helpers/zip-ui';
const baseline=process.env.WALK_BASELINE==='1';
const a={id:'opt-a',label:'집 A',address:'서울 집 A',source:'kakao',coordinates:{lat:37.55,lng:126.91}},b={...a,id:'opt-b',label:'집 B',address:'서울 집 B',coordinates:{lat:37.57,lng:126.93}};
const iso=()=>new Date().toISOString();
const route=(seconds=180)=>({provider:'tmap',status:'ok',distanceMeters:240,seconds,fetchedAt:iso(),expiresAt:new Date(Date.now()+3600000).toISOString()});
for(const width of [1440,390])for(const cached of [false,true])test(`MOCK walk optimization ${width}px cached=${cached}`,async({page},info)=>{
 const calls:{origin:{lat:number;lng:number};destination:{lat:number;lng:number}}[]=[];let active=0,peak=0;
 const key=(d:{lat:number;lng:number})=>`${d.lat.toFixed(6)},${d.lng.toFixed(6)}`;
 const point=(origin:typeof a.coordinates,kind:string,i:number)=>({lat:origin.lat+({convenience:1,medical:-1,bus:2,subway:-2,police:3,patrol:-3}[kind]!)*.002,lng:origin.lng+i*.003});
 const at=(kind:string,i:number)=>point(a.coordinates,kind,i);
 const count=(kind:string,i:number)=>calls.filter(c=>key(c.origin)===key(a.coordinates)&&key(c.destination)===key(at(kind,i))).length;
 await page.setViewportSize({width,height:950});
 await page.addInitScript(({a,b})=>localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[a,b],selectedId:a.id,saved:[],compare:[],notes:{},layers:['convenience','medical'],facilityLayerVersion:1,radius:500})),{a,b});
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'mocked off'}}));
 await page.route('**/api/locations/search?**',r=>r.fulfill({json:{results:[b]}}));
 await page.route('**/api/facilities?**',r=>{const p=new URL(r.request().url()).searchParams,category=p.get('category')!,origin={lat:Number(p.get('lat')),lng:Number(p.get('lng'))};return r.fulfill({json:{source:'kakao',origin,radius:2000,category,fetchedAt:iso(),places:[1,2,3].map(i=>({id:category+'-'+i,name:category+' '+i,address:'주소',jibunAddress:'주소',category,categoryName:category,coordinates:point(origin,category,i),distanceMeters:300*i}))}});});
 await page.route('**/api/transit/nearby?**',r=>{const p=new URL(r.request().url()).searchParams,origin={lat:Number(p.get('lat')),lng:Number(p.get('lng'))};return r.fulfill({json:{provider:'public',origin,radius:2000,fetchedAt:iso(),stations:['bus','subway'].flatMap(kind=>[1,2,3].map(i=>({id:kind+'-'+i,name:kind+' '+i,kind,coordinates:point(origin,kind,i),distanceMeters:300*i,lineName:null,arsId:null})))}});});
 await page.route('**/api/safety/infra?**',r=>r.fulfill({json:{status:'ok',origin:a.coordinates,radius:2000,limited:false,fetchedAt:iso(),places:['police','patrol'].flatMap(kind=>[1,2,3].map(i=>({id:kind+'-'+i,name:kind+' '+i,kind,address:'주소',coordinates:at(kind,i),distanceMeters:300*i})))}}));
 await page.route('**/api/routes/walk/cached',r=>{const body=r.request().postDataJSON();return r.fulfill({json:{results:body.destinations.map((d:typeof a.coordinates)=>cached&&key(body.origin)===key(a.coordinates)&&key(d)===key(at('medical',2))?route(120):null)}});});
 await page.route('**/api/routes/walk',async r=>{const body=r.request().postDataJSON();calls.push(body);active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,180));active--;return r.fulfill({json:route(key(body.origin)===key(a.coordinates)?180:420)});});
 await page.goto('/explore');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});
 await openDetail(page,'생활편의');const rows=page.locator('.facility-result[data-place-id]');await expect(rows).toHaveCount(4);
 for(const kind of ['convenience','medical'])for(const i of [1,2]){await page.locator(`[data-place-id="${kind}-${i}"].facility-result`).scrollIntoViewIfNeeded();await page.waitForTimeout(350);}
 await expect.poll(()=>count('medical',1)).toBe(1);await page.waitForTimeout(1000);
 const life=calls.filter(c=>['convenience','medical'].some(k=>[1,2].some(i=>key(c.destination)===key(at(k,i))))).length;
 expect(life).toBe(baseline?(cached?3:4):2);expect(count('convenience',2)).toBe(baseline?1:0);expect(count('medical',2)).toBe(baseline&&!cached?1:0);
 if(cached)await expect(page.locator('.facility-result[data-place-id="medical-2"]')).toContainText('도보 2분');
 await openDetail(page,'정류장');const stations=page.locator('.transit-station-list [data-station-id]');await expect(stations).toHaveCount(baseline?6:4);
 for(const kind of ['bus','subway'])for(const i of [1,2]){await stations.locator(`xpath=self::*[@data-station-id="${kind}-${i}"]`).scrollIntoViewIfNeeded();await page.waitForTimeout(350);}
 await page.waitForTimeout(1000);const transit=['bus','subway'].reduce((n,k)=>n+count(k,1),0);expect(transit).toBe(baseline&&width===390?0:2);expect(count('bus',2)+count('subway',2)).toBe(0);
 await openDetail(page,'치안');const infra=page.locator('.safety-infra-list [data-infra-id]');await expect(infra).toHaveCount(6);
 for(const kind of ['police','patrol'])for(const i of [1,2,3]){await page.locator(`.facility-result[data-infra-id="${kind}-${i}"]`).scrollIntoViewIfNeeded();await page.waitForTimeout(350);}
 await page.waitForTimeout(1000);const safety=calls.filter(c=>['police','patrol'].some(k=>[1,2,3].some(i=>key(c.destination)===key(at(k,i))))).length;
 expect(safety).toBe(baseline?4:2);for(const kind of ['police','patrol']){expect(count(kind,1)).toBe(1);expect(count(kind,2)).toBe(baseline?1:0);expect(count(kind,3)).toBe(0);}
 await info.attach('automatic-counts',{body:JSON.stringify({width,cached,phase:baseline?'baseline':'optimized',life,transit,safety,total:life+transit+safety,peak}),contentType:'application/json'});
 if(baseline)return;
 // Selecting a second police row, a second bus marker and second facility row shares each request with its popup.
 await page.locator('.facility-result[data-infra-id="police-2"]').click();await expect(page.getByRole('dialog',{name:'시설 상세 정보'})).toContainText('도보 3분');expect(count('police',2)).toBe(1);
 await openDetail(page,'정류장');await selectMarker(page,'bus-2','station');await expect(page.getByRole('dialog',{name:'정류장 상세 정보'})).toContainText('도보 3분');await openDetail(page,'정류장');await stations.locator('xpath=self::*[@data-station-id="bus-2"]').click();expect(count('bus',2)).toBe(1);
 await openDetail(page,'생활편의');await page.locator('.facility-result[data-place-id="convenience-2"]').click();await selectMarker(page,'convenience-2');await expect(page.getByRole('dialog',{name:'시설 상세 정보'})).toContainText('도보 3분');expect(count('convenience',2)).toBe(1);
 if(cached){await openDetail(page,'생활편의');await page.locator('.facility-result[data-place-id="medical-2"]').click();await expect(page.getByRole('dialog',{name:'시설 상세 정보'})).toContainText('도보 2분');expect(count('medical',2)).toBe(0);}
 const before=calls.length;await openDetail(page,'정류장');await openDetail(page,'생활편의');await page.waitForTimeout(800);expect(calls).toHaveLength(before);expect(peak).toBeLessThanOrEqual(2);
 await chooseHouse(page,'집 B');await expect(page.getByRole('dialog',{name:/상세 정보$/})).toHaveCount(0);await openDetail(page,'생활편의');await expect(page.locator('.facility-result[data-place-id="convenience-1"]')).toContainText('도보 7분');await expect(page.locator('.facility-result[data-place-id="medical-2"] .walking-label')).toHaveAttribute('data-walking','idle');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

for(const cached of [false,true])test(`MOCK selecting during a delayed cache read cached=${cached}`,async({page})=>{
 const origin=a.coordinates,second={lat:origin.lat+.002,lng:origin.lng};let release:()=>void=()=>{},cacheStarted=0;
 const gate=new Promise<void>(resolve=>release=resolve),walks:typeof second[]=[];
 await page.setViewportSize({width:1440,height:950});
 await page.addInitScript(a=>localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[a],selectedId:a.id,layers:['convenience'],facilityLayerVersion:1,radius:500})),a);
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'mocked off'}}));
 await page.route('**/api/facilities?**',r=>r.fulfill({json:{source:'kakao',origin,radius:2000,category:'convenience',places:[1,2].map(i=>({id:'delayed-'+i,name:'시설 '+i,category:'convenience',coordinates:{lat:origin.lat+.001*i,lng:origin.lng},distanceMeters:111*i}))}}));
 await page.route('**/api/routes/walk/cached',async r=>{cacheStarted++;await gate;return r.fulfill({json:{results:r.request().postDataJSON().destinations.map((d:typeof second)=>cached&&d.lat===second.lat?route(120):null)}});});
 await page.route('**/api/routes/walk',r=>{walks.push(r.request().postDataJSON().destination);return r.fulfill({json:route(180)});});
 await page.goto('/explore');await openDetail(page,'생활편의');await expect.poll(()=>cacheStarted).toBeGreaterThan(0);
 const row=page.locator('.facility-result[data-place-id="delayed-2"]');await expect(row.locator('.walking-label')).toHaveAttribute('data-walking','loading');await row.click();
 await page.waitForTimeout(300);expect(walks).toHaveLength(0);release();
 await expect(page.getByRole('dialog',{name:'시설 상세 정보'})).toContainText(cached?'도보 2분':'도보 3분');
 expect(walks.filter(d=>d.lat===second.lat)).toHaveLength(cached?0:1);await expect.poll(()=>walks.filter(d=>d.lat!==second.lat).length).toBe(1);
});
