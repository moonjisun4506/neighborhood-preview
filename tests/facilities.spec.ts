import {openHomeSearch,openDetail,closeDetail,openAiSummary,setFacility,setStation,representedIds,selectMarker,chooseHouse} from './helpers/zip-ui';
import {test,expect,type Page} from '@playwright/test';
import {facilityCategories,straightLineDistance,type FacilityResponse} from '../src/lib/facilities';
import type {AddressRecord} from '../src/lib/demo-data';
import {writeFile} from 'node:fs/promises';
test.use({actionTimeout:10000});

async function seed(page:Page,address:AddressRecord,layers:string[]){await page.addInitScript(({address,layers})=>{
  if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[address],selectedId:address.id,saved:[],compare:[],notes:{},layers,radius:500,facilityLayerVersion:1}));
},{address,layers});}

test('real API returns only in-radius Kakao facilities for all ten types and three radii',async({request},testInfo)=>{
  test.setTimeout(120000);
  const lookup=await request.get('/api/locations/search',{params:{q:'서울 마포구 와우산로 94'}});expect(lookup.ok()).toBe(true);
  const address:AddressRecord=(await lookup.json()).results[0];const origin=address.coordinates!;const report:unknown[]=[];
  for(const radius of [300,500,1000]){
    const queue=[...facilityCategories];
    await Promise.all(Array.from({length:3},async()=>{while(queue.length){const [category,label]=queue.shift()!;
      const response=await request.get('/api/facilities',{params:{...origin,radius,category}});expect(response.status(),`${label} ${radius}m`).toBe(200);
      const body:FacilityResponse=await response.json();expect(body.source).toBe('kakao');expect(body.origin).toEqual(origin);expect(body.radius).toBe(radius);
      expect(new Set(body.places.map(p=>p.id)).size).toBe(body.places.length);
      for(const place of body.places){expect(place.id).toBeTruthy();expect(place.name).toBeTruthy();expect(place.address).toBeTruthy();expect(place.category).toBe(category);expect(place.distanceMeters).toBeLessThanOrEqual(radius);expect(place.distanceMeters).toBeCloseTo(straightLineDistance(origin,place.coordinates),5);}
      if(category==='cafe')for(const place of body.places)expect(place.name+' '+place.categoryName).not.toMatch(/스터디|독서실|프린트|인쇄|출력/);
      report.push({radius,category,label,count:body.places.length,limited:body.limited,partial:Boolean(body.warning),example:body.places[0]});
    }}));
  }
  expect(report).toHaveLength(30);const reportPath=testInfo.outputPath('real-facility-results.json');await writeFile(reportPath,JSON.stringify({address,results:report},null,2));await testInfo.attach('real-facility-results.json',{path:reportPath,contentType:'application/json'});
});


test('real facility markers, individual filters, popup, radius and fixed address origin',async({page,request})=>{
  test.setTimeout(90000);
  const search=await request.get('/api/locations/search',{params:{q:'서울 마포구 와우산로 94'}});expect(search.ok()).toBe(true);const address:AddressRecord=(await search.json()).results[0],origin=address.coordinates!;
  await seed(page,address,['cafe']);const calls:URL[]=[];page.on('request',r=>{if(r.url().includes('/api/facilities?'))calls.push(new URL(r.url()));});
  const pending=page.waitForResponse(r=>r.url().includes('/api/facilities?'));
  await page.setViewportSize({width:1440,height:1000});await page.goto('/explore');const response:FacilityResponse=await (await pending).json();expect(response.places.length).toBeGreaterThan(0);
  const ids=(radius:number)=>response.places.map(p=>({...p,distance:straightLineDistance(origin,p.coordinates)})).filter(p=>p.distance<=radius).sort((a,b)=>a.distance-b.distance||a.id.localeCompare(b.id)).slice(0,2).map(p=>p.id).sort();
  const canvas=page.getByTestId('map-canvas');await expect(canvas).toHaveAttribute('data-map-ready','true',{timeout:30000});await expect.poll(()=>representedIds(page)).toEqual(ids(500));
  expect(ids(500).length).toBeGreaterThan(0);await selectMarker(page,ids(500)[0]);const place=response.places.find(p=>p.id===ids(500)[0])!;
  await expect(page.getByRole('dialog',{name:'시설 상세 정보'})).toContainText(place.name);await expect(page.getByRole('dialog',{name:'시설 상세 정보'})).not.toContainText('직선거리 약');
  await page.getByRole('button',{name:'시설 상세 닫기'}).click();await page.waitForTimeout(450);
  const before=calls.length,center=await page.getByTestId('map-center').innerText(),box=(await canvas.boundingBox())!;
  await page.mouse.move(box.x+60,box.y+120);await page.mouse.down();await page.mouse.move(box.x+150,box.y+170,{steps:8});await page.mouse.up();await expect.poll(()=>page.getByTestId('map-center').innerText()).not.toBe(center);
  expect(calls.length).toBe(before);await expect(page.getByTestId('facility-origin')).toHaveAttribute('data-origin-lng',String(origin.lng));
  await setFacility(page,'일반 카페',false);await expect.poll(()=>representedIds(page)).toEqual([]);await setFacility(page,'일반 카페',true);await expect.poll(()=>representedIds(page)).toEqual(ids(500));expect(calls.length).toBe(before);
  await page.getByRole('button',{name:'300m',exact:true}).click();await expect.poll(()=>representedIds(page)).toEqual(ids(300));expect(calls.length).toBe(before);
  expect(calls.every(u=>u.searchParams.get('lat')===String(origin.lat)&&u.searchParams.get('lng')===String(origin.lng)&&u.searchParams.get('radius')==='2000')).toBe(true);
  await setFacility(page,'편의점',true);await expect.poll(async()=>(await representedIds(page,'facility','convenience')).length).toBeGreaterThan(0);await page.waitForTimeout(450);
  const camera=async()=>((await page.getByTestId('map-center').innerText()).match(/[0-9]+[.][0-9]+/g)??[]).map(Number),beforeResize=await camera();
  await page.setViewportSize({width:390,height:844});await expect.poll(async()=>Math.abs((await camera())[0]-beforeResize[0])).toBeLessThan(.0001);await expect.poll(async()=>Math.abs((await camera())[1]-beforeResize[1])).toBeLessThan(.0001);
  await setFacility(page,'일반 카페',false);await expect.poll(()=>representedIds(page,'facility','cafe')).toEqual([]);
  await closeDetail(page);await page.getByRole('button',{name:'선택 주소로 복귀'}).click();await expect.poll(async()=>Math.abs((await camera())[0]-origin.lat)).toBeLessThan(.00005);await page.screenshot({path:'test-results/facilities-live-mobile.png',fullPage:true});
});


test('mocked empty, error, retry and stale facility responses are distinguishable',async({page})=>{
  const address:AddressRecord={id:'test',label:'테스트 주소',address:'테스트용 주소',coordinates:{lat:37.5525,lng:126.925},source:'kakao'},other={...address,id:'test-other',label:'새 집',coordinates:{lat:37.57,lng:126.94}};
  await seed(page,address,['cafe']);let fail=true,delayed=false;
  await page.route('**/api/locations/search?**',r=>r.fulfill({json:{results:[other],hasMore:false}}));
  await page.route('**/api/facilities?**',async r=>{
    const q=new URL(r.request().url()).searchParams,old=q.get('lat')===String(address.coordinates!.lat),category=q.get('category');
    if(fail)return r.fulfill({status:429,json:{error:'시설 검색 요청 한도를 초과했습니다.'}});
    if(old&&category==='convenience'){delayed=true;await new Promise(resolve=>setTimeout(resolve,600));}
    await r.fulfill({json:{source:'kakao',origin:old?address.coordinates:other.coordinates,radius:2000,category,places:old&&category==='convenience'?[{id:'stale',name:'오래된 결과',address:'테스트',coordinates:address.coordinates,category,distanceMeters:0}]:[],limited:false}}).catch(()=>{});
  });
  await page.goto('/explore');await openDetail(page,'생활편의');await expect(page.locator('.facility-errors')).toContainText('요청 한도를 초과');
  fail=false;await page.getByRole('button',{name:'실패한 시설 다시 조회'}).click();await expect(page.getByText('이 반경에서 선택한 시설의 검색 결과가 없습니다.')).toBeVisible();
  await setFacility(page,'편의점',true);await expect.poll(()=>delayed).toBe(true);await chooseHouse(page,'새 집');await closeDetail(page);await page.getByRole('button',{name:'300m',exact:true}).click();await page.waitForTimeout(800);
  await expect(page.getByTestId('selected-address')).toHaveAttribute('data-address-id',other.id);await expect(page.getByText('오래된 결과',{exact:true})).toHaveCount(0);await expect.poll(()=>representedIds(page)).toEqual([]);
  await expect(page.getByRole('button',{name:'300m',exact:true})).toHaveAttribute('aria-pressed','true');
});

test('facility endpoint validates origin, category and exact supported radii',async({request})=>{
  for(const params of [{lat:'',lng:'126.9',radius:'500',category:'cafe'},{lat:'91',lng:'126.9',radius:'500',category:'cafe'},{lat:'37.5',lng:'126.9',radius:'400',category:'cafe'},{lat:'37.5',lng:'126.9',radius:'500',category:'unknown'}])expect((await request.get('/api/facilities',{params})).status()).toBe(400);
});


test('all ten facility toggles independently hide and restore mocked marker results',async({page})=>{
 const address:AddressRecord={id:'filter-test',label:'필터 테스트 주소',address:'필터 테스트용 주소',coordinates:{lat:37.5525,lng:126.925},source:'kakao'};
 await seed(page,address,facilityCategories.map(c=>c[0]));
 await page.route('**/api/facilities?**',r=>{const category=new URL(r.request().url()).searchParams.get('category'),index=facilityCategories.findIndex(c=>c[0]===category);return r.fulfill({json:{source:'kakao',origin:address.coordinates,radius:2000,category,places:[{id:'test-'+category,name:'시설 '+category,address:'테스트 주소',category,coordinates:{lat:37.5525+(index+1)*.0001,lng:126.925},distanceMeters:(index+1)*11}],limited:false}});});
 await page.goto('/explore');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});const all=facilityCategories.map(([id])=>'test-'+id).sort();await expect.poll(()=>representedIds(page)).toEqual(all);
 const active=new Set(all);
 for(const [id,label] of facilityCategories){await setFacility(page,label,false);active.delete('test-'+id);await expect.poll(()=>representedIds(page)).toEqual([...active].sort());}
 for(const [id,label] of facilityCategories){await setFacility(page,label,true);active.add('test-'+id);await expect.poll(()=>representedIds(page)).toEqual([...active].sort());}
 await expect.poll(()=>representedIds(page)).toEqual(all);
});

// Existing facility tests isolate pedestrian calls; actual TMAP is tested only with RUN_TMAP_LIVE=1.
test.beforeEach(async({page})=>{await page.route(/\/api\/(?:tmap|routes)\/walk/,r=>r.fulfill({status:503,json:{code:'TEST_ISOLATED',error:'도보 API 실검증은 별도 TMAP 검사에서 실행합니다.'}}));});
