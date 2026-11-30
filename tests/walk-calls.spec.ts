import {test,expect} from '@playwright/test';
// MOCK only: every /api request is fulfilled here, so no real Kakao/TMAP/DB call is made.
test('MOCK page entry: cache peek first, at most 3 walking lookups, same values on reload, unavailable without guessing',async({page})=>{
  const home={id:'walk-home',label:'집',address:'집',source:'kakao',coordinates:{lat:37.55,lng:126.91}};
  const iso=(ms:number)=>new Date(Date.now()+ms).toISOString();
  const walks:{lat:number;lng:number}[]=[],peeks:number[]=[];
  await page.addInitScript(a=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[a],selectedId:a.id,saved:[],compare:[],notes:{},radius:500}));},home);
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'mocked off'}}));
  await page.route('**/api/facilities?**',r=>{const p=new URL(r.request().url()).searchParams,category=p.get('category')!,o={lat:Number(p.get('lat')),lng:Number(p.get('lng'))},step=category.length*.0001;
    return r.fulfill({json:{source:'kakao',origin:o,radius:500,category,places:[1,2].map(i=>({id:category+'-'+i,name:category+' '+i,category,coordinates:{lat:o.lat+step*i,lng:o.lng},distanceMeters:Math.round(step*i*111000)}))}});});
  await page.route('**/api/transit/nearby?**',r=>r.fulfill({json:{provider:'public',origin:home.coordinates,radius:2000,fetchedAt:iso(0),stations:[
    {id:'bus-1',kind:'bus',name:'정류장 1',coordinates:{lat:37.5505,lng:126.9105},distanceMeters:70},{id:'sub-1',kind:'subway',name:'역 1',coordinates:{lat:37.553,lng:126.913},distanceMeters:400}]}}));
  // Server cache already holds one route: it must be shown without calling the walking API.
  const cached={lat:37.5505,lng:126.9105};
  await page.route('**/api/routes/walk/cached',r=>{const body=r.request().postDataJSON();peeks.push(body.destinations.length);
    return r.fulfill({json:{results:body.destinations.map((d:{lat:number;lng:number})=>d.lat===cached.lat&&d.lng===cached.lng?{provider:'tmap',status:'ok',distanceMeters:95,seconds:80,fetchedAt:iso(0),expiresAt:iso(86_000_000)}:null)}});});
  await page.route('**/api/routes/walk',r=>{const d=r.request().postDataJSON().destination;walks.push(d);
    return d.lat===37.553?r.fulfill({status:429,json:{code:'QUOTA',error:'카카오·TMAP 도보 호출 한도에 도달했습니다.'}}):r.fulfill({json:{provider:'tmap',status:'ok',distanceMeters:210,seconds:170,fetchedAt:iso(0),expiresAt:iso(86_000_000)}});});
  await page.goto('/');
  await expect(page.locator('.near-row[data-kind="bus"] .walk-time')).toHaveText('도보 2분');// cached TMAP route, 80s
  await expect(page.locator('.near-row[data-kind="subway"] .walk-time')).toHaveText('도보 확인 불가');// both APIs over quota: no guessed time
  await expect.poll(()=>walks.length).toBeGreaterThan(0);await page.waitForTimeout(1500);
  expect(walks.length).toBeLessThanOrEqual(3);expect(walks).not.toContainEqual(cached);expect(peeks.length).toBeGreaterThan(0);
  const before=walks.length;await page.reload();
  await expect(page.locator('.near-row[data-kind="bus"] .walk-time')).toHaveText('도보 2분');await page.waitForTimeout(1500);
  expect(walks.length-before).toBeLessThanOrEqual(1);// only the never-resolved subway may be tried again; resolved routes come from cache
});
