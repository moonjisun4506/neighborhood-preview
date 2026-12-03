import {test,expect,type Page} from '@playwright/test';
import {installMockMap} from './helpers/mock-map';
import {openDetail} from './helpers/zip-ui';
installMockMap();
const homes=[0,1,2].map(i=>({id:'retain-'+i,label:'후보 '+String.fromCharCode(65+i),address:'서울 검증 주소 '+i,source:'kakao',coordinates:{lat:37.55+i*.01,lng:126.91+i*.01}}));
const school={id:'ret-school',label:'기존 학교',address:'기존 학교 주소',source:'kakao',coordinates:{lat:37.6,lng:126.98}},newSchool={...school,id:'ret-new-school',label:'새 학교',coordinates:{lat:37.62,lng:127}};
async function setup(page:Page,width:number,shortRoutes=false){
  const calls:{path:string;house:number;type:string|null;destination?:unknown;view:string}[]=[];let shortCount=0,slow=false,release:()=>void=()=>{};const gate=new Promise<void>(r=>release=r);
  const ix=(lat:number)=>homes.findIndex(h=>Math.abs(h.coordinates.lat-lat)<1e-8);
  await page.setViewportSize({width,height:950});await page.addInitScript(({homes,school})=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:homes,selectedId:homes[0].id,saved:homes.map(h=>h.id),compare:homes.slice(0,2).map(h=>h.id),notes:{},layers:[],facilityLayerVersion:1,radius:500,destinationLocation:school,destination:school.label,commuteDays:20,commuteRoundTrip:true}));},{homes,school});
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'MOCK unrelated API'}}));
  await page.route('**/api/auth/me',r=>r.fulfill({json:{user:null}}));await page.route('**/api/saved',r=>r.fulfill({json:{entries:[],account:null}}));
  await page.route('**/api/locations/search?**',r=>r.fulfill({json:{results:[newSchool]}}));
  await page.route(/\/api\/(facilities\?|transit\/nearby\?|routes\/transit$|rent\?|noise\?)/,async r=>{
    const url=new URL(r.request().url()),body=r.request().method()==='POST'?r.request().postDataJSON():null,origin=body?.origin??{lat:Number(url.searchParams.get('lat')),lng:Number(url.searchParams.get('lng'))},i=ix(origin.lat),iso=new Date().toISOString(),type=url.searchParams.get('type');
    calls.push({path:url.pathname,house:i,type,destination:body?.destination,view:new URL(r.request().headers().referer??page.url()).pathname});
    if(url.pathname==='/api/facilities'){const category=url.searchParams.get('category');return r.fulfill({json:{source:'kakao',origin,radius:2000,category,fetchedAt:iso,places:[{id:homes[i].id+'-'+category,name:homes[i].label+' '+category,category,coordinates:{lat:origin.lat+.001,lng:origin.lng},distanceMeters:111}]}});}
    if(url.pathname==='/api/transit/nearby')return r.fulfill({json:{provider:'public',origin,radius:2000,stations:[],fetchedAt:iso}});
    if(url.pathname==='/api/routes/transit'){const next=body.destination.lat===newSchool.coordinates.lat,ttl=shortRoutes&&shortCount++<2?500:600000;return r.fulfill({json:{provider:'kakao',...body,outbound:{status:'ok',paths:[{id:'p',minutes:next?7+i:15+i*10,fare:1000+i*200,transfers:0,legs:[]}]},inbound:{status:'no_route',paths:[]},fetchedAt:iso,expiresAt:new Date(Date.now()+ttl).toISOString()}});}
    if(url.pathname==='/api/rent'){if(slow&&type==='rh')await gate;return r.fulfill({json:{region:{code:String(i),name:'검증구'+i},month:url.searchParams.get('month'),type,minDeposit:0,maxDeposit:null,statistics:{medianRent:50+i*10+(type==='rh'?10:type==='offi'?20:0),medianDeposit:1000,count:12,smallSample:false},retrievedAt:iso}}).catch(()=>{});}
    return r.fulfill({json:{origin,radius:1000,points:[],warnings:[],fetchedAt:iso,period:'',limited:false}});
  });
  await page.route('**/api/routes/walk/cached',r=>r.fulfill({json:{results:r.request().postDataJSON().destinations.map(()=>({provider:'tmap',status:'ok',seconds:120,distanceMeters:150,fetchedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+3600000).toISOString()}))}}));
  await page.route('**/api/routes/walk',r=>r.fulfill({status:503,json:{code:'UPSTREAM',error:'No live walking in retention test'}}));
  return {calls,comparison:()=>calls.filter(c=>c.view==='/compare'),slow:()=>{slow=true;},release:()=>release()};
}
const query=(page:Page)=>page.getByRole('button',{name:'같은 조건으로 비교 조회',exact:true});
const summary=(page:Page)=>page.getByRole('region',{name:'AI 집 비교 요약'});
const row=(page:Page,name:string)=>page.locator('.comparison-matrix tbody tr').filter({has:page.locator('th',{hasText:name})});
const saved=(page:Page)=>page.locator('a[href="/saved"]').first().click();
const back=(page:Page)=>page.locator('a[href="/compare"]').first().click();
for(const width of [1440,390])test(`MOCK comparison retained across navigation and selectively refreshed at ${width}px`,async({page})=>{
  test.setTimeout(90000);const state=await setup(page,width);await page.goto('/compare');await query(page).click();await expect(summary(page)).toBeVisible();const first=state.comparison().length;
  await saved(page);await back(page);await expect(summary(page)).toBeVisible();await expect(row(page,'주변 생활시설')).toContainText('후보 A convenience');await page.waitForTimeout(100);expect(state.comparison()).toHaveLength(first);
  await page.getByRole('button',{name:'저장한 주소 추가 (최대 3곳)',exact:true}).click();await page.getByRole('button',{name:'후보 C 추가',exact:true}).click();await expect(summary(page)).toBeVisible();await expect(row(page,'주변 생활시설')).toContainText('후보 C convenience');
  const added=state.comparison().slice(first);expect(added.length).toBeGreaterThan(0);expect(added.every(c=>c.house===2)).toBe(true);const beforeDelete=state.comparison().length;
  await page.getByRole('button',{name:'후보 B 비교에서 제외',exact:true}).click();await expect(page.locator('.comparison-matrix thead th')).toHaveCount(3);await expect(summary(page)).toBeVisible();await page.waitForTimeout(100);expect(state.comparison()).toHaveLength(beforeDelete);
  await page.getByRole('combobox',{name:/주택 유형/}).selectOption('rh');await expect(row(page,'월세 참고 통계')).toContainText('월세 중위값 60만원');await expect(row(page,'월세 참고 통계')).toContainText('월세 중위값 80만원');await expect(summary(page)).toBeVisible();
  const rents=state.comparison().slice(beforeDelete);expect(rents).toHaveLength(2);expect(rents.every(c=>c.path==='/api/rent'&&c.type==='rh')).toBe(true);
  await saved(page);await back(page);await expect(page.getByRole('combobox',{name:/주택 유형/})).toHaveValue('rh');await expect(summary(page)).toBeVisible();const beforeSettings=state.comparison().length;
  await page.locator('a[href="/explore"]').first().click();if(width>=1100)await expect(page.locator('#detail .detail-tabs')).toBeVisible();await openDetail(page,'주요 장소');const routeButton=page.getByRole('button',{name:'대중교통 경로 조회',exact:true});if(await routeButton.isVisible())await routeButton.click();await page.getByLabel('월 이용 일수').fill('22');await back(page);await expect(row(page,'월 예상 교통비')).toContainText('44,000원');await expect(summary(page)).toBeVisible();expect(state.comparison()).toHaveLength(beforeSettings);
  await page.locator('a[href="/explore"]').first().click();if(width>=1100)await expect(page.locator('#detail .detail-tabs')).toBeVisible();await openDetail(page,'주요 장소');await page.locator('.registered-destination').getByRole('button',{name:'변경',exact:true}).click();await page.getByLabel('주요 장소',{exact:true}).fill('새 학교');await page.getByRole('button',{name:'장소 검색',exact:true}).click();await page.locator('.destination-results .address-option').click();await back(page);await expect(row(page,'주요 장소까지')).toContainText('대중교통 7분');await expect(summary(page)).toBeVisible();
  const changed=state.comparison().slice(beforeSettings);expect(changed).toHaveLength(2);expect(changed.every(c=>c.path==='/api/routes/transit')).toBe(true);for(const c of changed)expect(c.destination).toEqual(newSchool.coordinates);
  expect(await page.evaluate(()=>Object.hasOwn(JSON.parse(localStorage.getItem('neighborhood-preview-v2')!),'comparisonState'))).toBe(false);
});
test('MOCK expired route refreshes only routes on return',async({page})=>{
  const state=await setup(page,1440,true);await page.goto('/compare');await query(page).click();await expect(summary(page)).toBeVisible();await saved(page);const before=state.comparison().length;await page.waitForTimeout(650);await back(page);await expect(summary(page)).toBeVisible();await expect.poll(()=>state.comparison().length-before).toBe(2);expect(state.comparison().slice(before).every(c=>c.path==='/api/routes/transit')).toBe(true);
});
test('MOCK superseded rent response cannot overwrite the current housing type',async({page})=>{
  const state=await setup(page,1440);await page.goto('/compare');await query(page).click();await expect(summary(page)).toBeVisible();state.slow();await page.getByRole('combobox',{name:/주택 유형/}).selectOption('rh');await expect.poll(()=>state.comparison().filter(c=>c.path==='/api/rent'&&c.type==='rh').length).toBe(1);
  await page.getByRole('combobox',{name:/주택 유형/}).selectOption('offi');await expect(row(page,'월세 참고 통계')).toContainText('월세 중위값 70만원');await expect(summary(page)).toBeVisible();state.release();await page.waitForTimeout(150);await expect(page.getByRole('combobox',{name:/주택 유형/})).toHaveValue('offi');await expect(row(page,'월세 참고 통계')).not.toContainText('월세 중위값 60만원');
});
