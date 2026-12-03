import {installMockMap} from './helpers/mock-map';
installMockMap();
import {test,expect,type Page,type Locator} from '@playwright/test';
import {openDetail,selectMarker} from './helpers/zip-ui';
// MOCK only: every /api request is fulfilled here, so no real Kakao/TMAP/DB call is made.
const iso=(ms:number)=>new Date(Date.now()+ms).toISOString();
const okRoute=(seconds:number,meters:number)=>({provider:'tmap',status:'ok',distanceMeters:meters,seconds,fetchedAt:iso(0),expiresAt:iso(86_000_000)});
const at=(d:{lat:number;lng:number})=>`${d.lat.toFixed(6)},${d.lng.toFixed(6)}`;
const categories=['convenience','market','daiso','oliveyoung','cafe','study','print','laundry','park','medical'];
type Walk={key:string};
/** Mock walking endpoint with a delay so concurrency and duplicate requests are observable. */
async function mockWalks(page:Page,respond:(key:string)=>{status?:number;json:unknown},delay=400){
  const state={walks:[] as Walk[],inflight:0,peak:0};
  await page.route('**/api/routes/walk',async r=>{const key=at(r.request().postDataJSON().destination);state.walks.push({key});state.inflight++;state.peak=Math.max(state.peak,state.inflight);
    await new Promise(done=>setTimeout(done,delay));state.inflight--;const out=respond(key);return r.fulfill({status:out.status??200,json:out.json});});
  return state;
}
/** Same rule as the app's IntersectionObserver: visible inside every clipping scroll ancestor and the viewport (+80px below). */
async function onScreen(cards:Locator){
  return cards.evaluateAll(elements=>elements.filter(element=>{
    const box=element.getBoundingClientRect();let top=box.top,bottom=box.bottom;
    for(let parent=element.parentElement;parent;parent=parent.parentElement){const style=getComputedStyle(parent);if(/(auto|scroll|hidden)/.test(style.overflowY)){const clip=parent.getBoundingClientRect();top=Math.max(top,clip.top);bottom=Math.min(bottom,clip.bottom);}}
    return Math.min(bottom,innerHeight+80)>Math.max(top,0);
  }).map(element=>element.getAttribute('data-place-id')!));
}
const settle=async(state:{inflight:number})=>{await expect.poll(()=>state.inflight,{timeout:15000}).toBe(0);await new Promise(done=>setTimeout(done,1200));await expect.poll(()=>state.inflight).toBe(0);};

test('MOCK 생활편의: only first on-screen cards are walked, scrolling never walks second places, max 2 at once, no duplicates, cache hits never call',async({page})=>{
  await page.setViewportSize({width:1440,height:600});
  const home={id:'walk-home',label:'집',address:'집',source:'kakao',coordinates:{lat:37.55,lng:126.91}};
  // 10 kinds × 2 places: the nearest (convenience-1) is already in the server cache.
  const coordinates=new Map<string,string>();const place=(category:string,i:number)=>({lat:home.coordinates.lat+(categories.indexOf(category)*2+i)*0.0004,lng:home.coordinates.lng});
  for(const c of categories)for(const i of [1,2])coordinates.set(at(place(c,i)),c+'-'+i);
  const cachedKey=at(place('convenience',1));let serverCache=new Set([cachedKey]);
  await page.addInitScript(a=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[a],selectedId:a.id,saved:[],compare:[],notes:{},radius:500}));},home);
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'mocked off'}}));
  await page.route('**/api/facilities?**',r=>{const category=new URL(r.request().url()).searchParams.get('category')!;
    return r.fulfill({json:{source:'kakao',origin:home.coordinates,radius:2000,category,places:[1,2].map(i=>({id:category+'-'+i,name:category+' '+i,address:'주소',jibunAddress:'주소',category,categoryName:'',coordinates:place(category,i),distanceMeters:Math.round((categories.indexOf(category)*2+i)*0.0004*111195)}))}});});
  await page.route('**/api/transit/nearby?**',r=>r.fulfill({json:{provider:'public',origin:home.coordinates,radius:2000,fetchedAt:iso(0),stations:[]}}));
  await page.route('**/api/routes/walk/cached',r=>r.fulfill({json:{results:r.request().postDataJSON().destinations.map((d:{lat:number;lng:number})=>serverCache.has(at(d))?okRoute(80,95):null)}}));
  const state=await mockWalks(page,()=>({json:okRoute(170,210)}));
  await page.goto('/explore');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});await openDetail(page,'생활편의');
  const rows=page.locator('.facility-result[data-place-id]');await expect(rows).toHaveCount(20);
  await expect(rows.filter({hasText:'convenience 1'}).locator('.walking-label')).toHaveText('도보 2분 · 95m');// server cache hit
  await expect.poll(()=>state.walks.length).toBeGreaterThan(0);await settle(state);
  const walked=()=>state.walks.map(w=>coordinates.get(w.key)!);
  const visible=new Set(await onScreen(rows)),hidden=(await rows.evaluateAll(es=>es.map(e=>e.getAttribute('data-place-id')!))).filter(id=>!visible.has(id));
  expect(hidden.length).toBeGreaterThan(0);// the fixture really has off-screen cards
  for(const id of walked())expect(visible.has(id)||/-1$/.test(id),id).toBe(true);// on-screen rows (or a tile at the top showing that kind's nearest place)
  for(const id of hidden)if(!/-1$/.test(id))expect(walked(),id).not.toContain(id);// off-screen cards wait for scrolling
  expect(walked()).not.toContain('convenience-1');// cache hit: no walking API call
  expect(new Set(walked()).size).toBe(walked().length);expect(state.peak).toBeLessThanOrEqual(2);
  // A second place remains idle even when scrolled into view. The first place of the last kind is eligible.
  const last=rows.last(),lastId=(await last.getAttribute('data-place-id'))!;
  await last.scrollIntoViewIfNeeded();await settle(state);expect(walked()).not.toContain(lastId);
  const firstOfLast=rows.nth(18),firstId=(await firstOfLast.getAttribute('data-place-id'))!;
  await firstOfLast.scrollIntoViewIfNeeded();await expect.poll(walked,{timeout:15000}).toContain(firstId);await settle(state);
  await expect(firstOfLast.locator('.walking-label')).toHaveText('도보 3분 · 210m');
  expect(walked().every(id=>/-1$/.test(id))).toBe(true);
  expect(new Set(walked()).size).toBe(walked().length);expect(state.peak).toBeLessThanOrEqual(2);
  // Reload: routes already looked up come from the tab/server cache, so they are never requested again.
  serverCache=new Set([cachedKey,...state.walks.map(w=>w.key)]);const before=new Set(walked());
  await page.reload();await openDetail(page,'생활편의');await expect(rows.filter({hasText:'convenience 1'}).locator('.walking-label')).toHaveText('도보 2분 · 95m');
  await page.waitForTimeout(1500);await settle(state);
  expect(new Set(walked()).size).toBe(walked().length);for(const id of before)expect(walked().filter(x=>x===id)).toHaveLength(1);
});

test('MOCK quota: after a 한도 초과 answer no further walking request is sent automatically (scroll or tab switch)',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  const home={id:'walk-quota-home',label:'집',address:'집',source:'kakao',coordinates:{lat:37.55,lng:126.91}};
  await page.addInitScript(a=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[a],selectedId:a.id,saved:[],compare:[],notes:{},layers:['convenience','market'],facilityLayerVersion:1,radius:500}));},home);
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'mocked off'}}));
  await page.route('**/api/facilities?**',r=>{const category=new URL(r.request().url()).searchParams.get('category')!,sign=category==='market'?-1:1;
    return r.fulfill({json:{source:'kakao',origin:home.coordinates,radius:2000,category,places:[1,2].map(i=>({id:category+'-'+i,name:category+' '+i,address:'주소',jibunAddress:'주소',category,categoryName:'',coordinates:{lat:home.coordinates.lat+sign*.002*i,lng:home.coordinates.lng},distanceMeters:222*i}))}});});
  await page.route('**/api/transit/nearby?**',r=>r.fulfill({json:{provider:'public',origin:home.coordinates,radius:2000,fetchedAt:iso(0),stations:[]}}));
  await page.route('**/api/routes/walk/cached',r=>r.fulfill({json:{results:r.request().postDataJSON().destinations.map(()=>null)}}));
  const state=await mockWalks(page,()=>({status:429,json:{code:'QUOTA',error:'카카오·TMAP 도보 호출 한도에 도달했습니다.'}}));
  await page.goto('/explore');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});await openDetail(page,'생활편의');
  const rows=page.locator('.facility-result[data-place-id]');await expect(rows).toHaveCount(4);
  await expect.poll(()=>state.walks.length).toBeGreaterThan(0);await settle(state);
  const afterQuota=state.walks.length;expect(afterQuota).toBeLessThanOrEqual(2);// only the requests already in flight (max 2) reach the API
  await rows.last().scrollIntoViewIfNeeded();await openDetail(page,'소음');await openDetail(page,'생활편의');await page.waitForTimeout(1500);
  expect(state.walks.length).toBe(afterQuota);// no automatic retry
  for(const label of await rows.locator('.walking-label').allTextContents())expect(label).not.toMatch(/도보 \d+분/);// no guessed minutes
});

test('MOCK 치안: kinds toggled OFF are never walked automatically; turning one ON walks only its nearest 1',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  const origin={lat:37.55,lng:126.91},home={id:'walk-safety-home',label:'집',address:'집',source:'kakao',coordinates:origin};
  const police=[300,700,1500].map((m,i)=>({id:'police-'+(i+1),name:'검증경찰서'+(i+1),kind:'police',address:'주소',coordinates:{lat:origin.lat+m/111195,lng:origin.lng},distanceMeters:m}));
  const patrol={id:'patrol-1',name:'검증지구대',kind:'patrol',address:'주소',coordinates:{lat:origin.lat-0.003,lng:origin.lng},distanceMeters:334};
  await page.addInitScript(a=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[a],selectedId:a.id,saved:[],compare:[],notes:{},layers:[],facilityLayerVersion:1,radius:500}));},home);
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'mocked off'}}));
  await page.route('**/api/safety/infra?**',r=>r.fulfill({json:{status:'ok',origin,radius:2000,limited:false,fetchedAt:iso(0),source:'카카오 장소 검색(경찰서·지구대·파출소)',places:[patrol,...police]}}));
  await page.route('**/api/routes/walk/cached',r=>r.fulfill({json:{results:r.request().postDataJSON().destinations.map(()=>null)}}));
  const state=await mockWalks(page,()=>({json:okRoute(330,410)}),100);
  await page.goto('/');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});
  await page.getByRole('group',{name:'지도에 보일 종류'}).getByRole('button',{name:'치안',exact:true}).click();
  const toggles=page.getByRole('group',{name:'치안 지도 표시'});
  await toggles.getByRole('button',{name:'경찰서 숨기기'}).click();await toggles.getByRole('button',{name:'지구대·파출소 숨기기'}).click();
  await openDetail(page,'치안');const panel=page.getByRole('region',{name:'주변 안전 인프라'});
  await expect(panel.locator('.facility-result[data-infra-id]')).toHaveCount(4);await page.waitForTimeout(1500);
  expect(state.walks).toHaveLength(0);// both kinds OFF: the list is shown, nothing is walked
  await toggles.getByRole('button',{name:'경찰서 보이기'}).click();
  await expect.poll(()=>state.walks.length).toBe(1);await settle(state);
  expect(state.walks.map(w=>w.key)).toEqual([at(police[0].coordinates)]);// nearest police only; 3rd police and the OFF patrol wait for a selection
  await expect(panel.locator('.facility-result[data-infra-id="police-1"] .walking-label')).toHaveText('도보 6분 · 410m');
  await expect(panel.locator('.facility-result[data-infra-id="police-3"] .walking-label')).toHaveText('선택 시 확인');
});

for(const width of [1440,390])test(`MOCK map shows icons only; popup and 생활편의 list show the same cached walking time at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900});
  const home={id:'walk-home-2',label:'집',address:'집',source:'kakao',coordinates:{lat:37.55,lng:126.91}};
  await page.addInitScript(a=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[a],selectedId:a.id,saved:[],compare:[],notes:{},layers:['convenience','medical'],facilityLayerVersion:1,radius:500}));},home);
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'mocked off'}}));
  await page.route('**/api/facilities?**',r=>{const p=new URL(r.request().url()).searchParams,category=p.get('category')!,o={lat:Number(p.get('lat')),lng:Number(p.get('lng'))},sign=category==='medical'?-1:1;
    return r.fulfill({json:{source:'kakao',origin:o,radius:500,category,places:[1,2].map(i=>({id:category+'-'+i,name:category+' '+i,category,coordinates:{lat:o.lat+sign*.002*i,lng:o.lng+.002*i},distanceMeters:300*i}))}});});
  await page.route('**/api/transit/nearby?**',r=>r.fulfill({json:{provider:'public',origin:home.coordinates,radius:2000,fetchedAt:iso(0),stations:[]}}));
  await page.route('**/api/routes/walk/cached',r=>r.fulfill({json:{results:r.request().postDataJSON().destinations.map(()=>null)}}));
  const state=await mockWalks(page,()=>({json:okRoute(170,210)}),100);
  await page.goto('/explore');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});await openDetail(page,'생활편의');
  // Visible rows are walked automatically, each route once.
  const okRow=page.locator('.facility-result:has(.walking-label[data-walking=ok])');await expect.poll(()=>okRow.count()).toBeGreaterThan(0);await settle(state);
  await expect(okRow.first().locator('.walking-label')).toHaveText('도보 3분 · 210m');
  expect(new Set(state.walks.map(w=>w.key)).size).toBe(state.walks.length);expect(state.peak).toBeLessThanOrEqual(2);const walked=state.walks.length;
  const row=okRow.first(),id=(await row.getAttribute('data-place-id'))!;
  const marker=await selectMarker(page,id);await expect(marker).toHaveClass(/is-selected/);if(width>=1100)await expect(page.locator(`.facility-result[data-place-id="${id}"]`)).toHaveAttribute('aria-pressed','true');// map ↔ list sync (PC; phones close the sheet to show the map)
  await expect(page.getByRole('dialog',{name:'시설 상세 정보'})).toContainText('도보 3분 · 210m');expect(state.walks).toHaveLength(walked);// cached: no new call
  // The map shows the facility icon only: no walking text under any marker (PC and mobile alike).
  await expect(page.locator('.map-pin-label')).toHaveCount(0);await expect(marker).not.toContainText('도보');await expect(marker).not.toContainText('선택 시 확인');
  await expect(marker.locator('.map-icon img, .map-icon .map-icon-text')).toHaveCount(1);
});
