import {installMockMap} from './helpers/mock-map';
installMockMap();
import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
import data from '../src/data/seoul-safe-routes.json';
import {distanceToLines,nearbySafeRoutes} from '../src/lib/safe-routes.server';
import {safeRouteSummary,isSeoulAddress} from '../src/lib/safe-routes';
import {openDetail} from './helpers/zip-ui';
// MOCK/offline: only the checked-in official SHP (OA-21695) and its converted JSON are used. No external API call.
const routes=data.routes as unknown as {id:string;name:string;detail:string|null;surveyDate:string|null;lengthMeters:number|null;geometryMeters:number;lines:[number,number][][]}[];
test('MOCK converted routes match the official SHP bytes: 362 WGS84 polylines inside Seoul, lengths agree with the 길이 field',()=>{
  expect(routes).toHaveLength(362);expect(new Set(routes.map(r=>r.id)).size).toBe(362);
  expect(data.source).toMatchObject({datasetId:'OA-21695',portalDataUpdated:'2023-04-21',surveyRange:['2022-07-27','2022-12-03']});
  // Decode the first SHP record directly from the official file and compare with the converted geometry.
  const shp=readFileSync('data/safe-routes/OA-21695.shp');expect(shp.readInt32LE(32)).toBe(3);
  const nParts=shp.readInt32LE(100+44),nPoints=shp.readInt32LE(100+48),pointsAt=100+52+4*nParts;
  const raw=Array.from({length:nPoints},(_,j)=>[shp.readDoubleLE(pointsAt+16*j),shp.readDoubleLE(pointsAt+16*j+8)]);
  const first=routes[0].lines.flat();expect(first).toHaveLength(nPoints);
  raw.forEach(([lng,lat],j)=>{expect(Math.abs(first[j][0]-lng)).toBeLessThan(1e-7);expect(Math.abs(first[j][1]-lat)).toBeLessThan(1e-7);});
  for(const r of routes)for(const [lng,lat] of r.lines.flat()){expect(lng).toBeGreaterThan(126.7);expect(lng).toBeLessThan(127.3);expect(lat).toBeGreaterThan(37.4);expect(lat).toBeLessThan(37.72);}
  const off=routes.filter(r=>r.lengthMeters&&Math.abs(r.geometryMeters/r.lengthMeters-1)>.02);expect(off.length).toBeLessThanOrEqual(5);// coordinates are read correctly (lng/lat, metres)
  expect(routes.find(r=>r.id==='1111011000_04')).toMatchObject({name:'종로안심04',detail:'필운대로5길',surveyDate:'2022-11-09'});
});
test('MOCK nearest straight-line distance and radius filter keep each route whole (no clipping or reshaping)',()=>{
  const line:[number,number][][]=[[[127,37.5],[127.01,37.5]]];
  expect(distanceToLines({lat:37.5,lng:127.005},line)).toBeLessThan(.01);
  expect(distanceToLines({lat:37.5009,lng:127.005},line)).toBeGreaterThan(95);expect(distanceToLines({lat:37.5009,lng:127.005},line)).toBeLessThan(105);
  const r=routes.find(x=>x.id==='1111011000_04')!,[lng,lat]=r.lines[0][0],home={lat:lat+.001,lng};
  const near=nearbySafeRoutes(home,500),hit=near.routes.find(x=>x.id===r.id)!;
  expect(hit.distanceMeters).toBeLessThanOrEqual(112);expect(hit.lines).toEqual(r.lines);expect(near.routes.every(x=>x.distanceMeters<=500)).toBe(true);
  expect(nearbySafeRoutes(home,300).routes.length).toBeLessThanOrEqual(near.routes.length);
  expect(nearbySafeRoutes({lat:35.1796,lng:129.0756},2000).routes).toHaveLength(0);// Busan: nothing invented
});
test('MOCK safe-route wording: straight-line only, never walking minutes or a safe verdict; outside Seoul is unsupported',()=>{
  const r=routes.find(x=>x.id==='1111011000_04')!,[lng,lat]=r.lines[0][0],result=nearbySafeRoutes({lat:lat+.002,lng},500);
  const text=safeRouteSummary({supported:true,result,radius:500});
  expect(text).toMatch(/^집에서 직선거리 약 \d+m 지점에 서울시 안심귀갓길 경로가 확인됩니다/);expect(text).not.toMatch(/도보|분|안전한/);
  expect(safeRouteSummary({supported:true,result:{...result,routes:[]},radius:300})).toBe('집에서 반경 300m 안의 서울시 안심귀갓길은 공식 데이터에서 확인되지 않았습니다.');
  expect(safeRouteSummary({supported:false,radius:500})).toContain('데이터 미지원');
  expect(isSeoulAddress('서울특별시 종로구 필운대로 1')).toBe(true);expect(isSeoulAddress('경기도 성남시 분당구')).toBe(false);
});
const pathStyles=(page:Page)=>page.locator('.address-map svg path').evaluateAll(ps=>ps.map(p=>{const c=getComputedStyle(p);return {width:c.strokeWidth,opacity:c.strokeOpacity,color:c.stroke};}));
const box=(page:Page,selector:string)=>page.locator(selector).first().boundingBox();
const overlaps=(a:{x:number;y:number;width:number;height:number}|null,b:{x:number;y:number;width:number;height:number}|null)=>!!a&&!!b&&a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.height&&b.y<a.y+a.height;
async function setup(page:Page,address:string,coordinates:{lat:number;lng:number},width:number){
  let routeCalls=0;await page.setViewportSize({width,height:900});
  const home={id:'safe-route-home-'+width+address.length,label:'집',address,source:'kakao',coordinates};
  await page.addInitScript(a=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[a],selectedId:a.id,saved:[],compare:[],notes:{},layers:[],facilityLayerVersion:1,radius:500}));},home);
  // The safe-route endpoint only reads the checked-in official file, so it runs for real; everything else is mocked.
  await page.route('**/api/**',r=>{if(r.request().url().includes('/api/safety/routes')){routeCalls++;return r.continue();}return r.fulfill({status:503,json:{error:'mocked off'}});});
  await page.route('**/api/safety/infra?**',r=>r.fulfill({json:{status:'ok',origin:coordinates,radius:2000,limited:false,fetchedAt:new Date().toISOString(),source:'카카오',places:[{id:'patrol-1',name:'검증지구대',kind:'patrol',address:'주소',coordinates:{lat:coordinates.lat+.002,lng:coordinates.lng},distanceMeters:222}]}}));
  await page.route('**/api/routes/walk/cached',r=>r.fulfill({json:{results:r.request().postDataJSON().destinations.map(()=>null)}}));
  return {calls:()=>routeCalls};
}
for(const width of [1440,390])test(`MOCK 치안: official Seoul safe routes drawn as green lines, list ↔ map highlight, toggle, police markers kept at ${width}px`,async({page})=>{
  const r=routes.find(x=>x.id==='1111011000_04')!,[lng,lat]=r.lines[0][0],home={lat:lat+.001,lng};
  const {calls}=await setup(page,'서울특별시 종로구 필운대로 1',home,width);const walks:unknown[]=[];page.on('request',q=>{if(q.url().endsWith('/api/routes/walk'))walks.push(q.postDataJSON().destination);});
  await page.goto('/');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});expect(calls()).toBe(0);
  await openDetail(page,'치안');
  const group=page.locator('.safe-route-group');const row=group.locator(`.facility-result[data-route-id="${r.id}"]`);
  await expect(row).toContainText('종로안심04');await expect(row).toContainText('필운대로5길');await expect(row).toContainText('조사일 2022-11-09');await expect(row.locator('.walking-label')).toHaveText(/^직선 최단 \d+m$/);
  await expect(group).toContainText('서울특별시 서울시 안심귀갓길 경로(OA-21695) · 현장조사 2022-07-27~2022-12-03 · 포털 갱신 2023-04-21');await expect(group).toContainText('도보 시간은 확인하지 않았습니다');
  // The summary covers police offices only; route details (straight-line distance) live in the 안심귀갓길 rows.
  await expect(page.locator('.safety-infra-summary')).toHaveText('집에서 2km 안에 지구대·파출소 1곳이 확인됩니다.');await expect(group).toContainText('직선 최단거리');
  const state=page.getByTestId('safe-routes');await expect(state).not.toHaveAttribute('data-count','0');
  const count=Number(await state.getAttribute('data-count'));expect(count).toBe(await group.locator('.facility-result[data-route-id]').count());
  await expect(page.locator('.safety-infra-marker')).toHaveCount(1);await expect(page.locator('.safety-overlay')).toHaveCount(0);// police kept, crime zones hidden
  // Readability: light thin lines by default, small markers told apart by colour, a small legend that avoids the zoom buttons.
  await expect.poll(async()=>(await pathStyles(page)).length).toBe(Number(await state.getAttribute('data-lines')));
  for(const st of await pathStyles(page))expect(st).toEqual({width:'3px',opacity:'0.55',color:'rgb(95, 191, 133)'});
  const marker=page.locator('.safety-infra-marker').first();await expect(marker).toHaveClass(/safety-kind-patrol/);
  const icon=await marker.locator('.map-icon').evaluate(el=>{const c=getComputedStyle(el);return {w:el.getBoundingClientRect().width,border:c.borderTopColor};});expect(icon.w).toBeLessThanOrEqual(34);expect(icon.border).toBe('rgb(2, 132, 199)');
  const legend=page.getByRole('group',{name:'치안 지도 범례'});await expect(legend).toBeVisible();await expect(legend.locator('[data-legend]')).toHaveText(['🚓경찰서','👮지구대·파출소','안심귀갓길']);
  expect(overlaps(await box(page,'.safety-symbol-legend'),await box(page,'.zip-map-controls'))).toBe(false);expect(overlaps(await box(page,'.safety-symbol-legend'),await box(page,'.facility-map-status'))).toBe(false);
  await row.click();await expect(state).toHaveAttribute('data-focused',r.id);await expect(row).toHaveAttribute('aria-pressed','true');
  // Only the selected route becomes a thick dark line; the others stay light (fainter while one is selected).
  await expect.poll(async()=>(await pathStyles(page)).filter(st=>st.width==='7px').length).toBe(r.lines.length);
  for(const st of await pathStyles(page))expect([JSON.stringify({width:'7px',opacity:'1',color:'rgb(11, 107, 53)'}),JSON.stringify({width:'3px',opacity:'0.35',color:'rgb(95, 191, 133)'})]).toContain(JSON.stringify(st));
  if(width<1100)await page.getByRole('button',{name:'닫고 메인으로'}).click();
  const popup=page.getByRole('dialog',{name:'안심귀갓길 상세 정보'});await expect(popup).toContainText('종로안심04');
  if(width<760)await expect(legend).toBeHidden();else expect(overlaps(await box(page,'.safety-symbol-legend'),await popup.boundingBox())).toBe(false);// the legend never covers a popupawait expect(popup).toContainText('직선 최단거리 약');await expect(popup).toContainText('OA-21695');await expect(popup).toContainText('이 경로 조사일 2022-11-09');await expect(popup).not.toContainText('도보');
  const toggle=page.getByRole('group',{name:'치안 지도 표시'}).getByRole('button',{name:'안심귀갓길 보기'});await expect(toggle).toHaveAttribute('aria-pressed','true');
  await toggle.click();await expect(state).toHaveAttribute('data-count','0');await expect(popup).toHaveCount(0);await toggle.click();await expect(state).toHaveAttribute('data-count',String(count));
  for(const destination of walks)expect(destination).toEqual({lat:home.lat+.002,lng:home.lng});// Only the police facility may auto-fetch; safe routes never request walking.
  expect(calls()).toBe(1);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
test('MOCK 치안 outside Seoul: safe routes are marked as unsupported and never requested',async({page})=>{
  const {calls}=await setup(page,'경기도 성남시 분당구 판교역로 1',{lat:37.3947,lng:127.1112},1440);
  await page.goto('/');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});await openDetail(page,'치안');
  await expect(page.locator('.safe-route-group [data-route-status="unsupported"]')).toContainText('서울 외 지역은 안심귀갓길 공식 데이터를 연동하지 않아 확인하지 않았습니다(데이터 미지원).');
  await expect(page.getByRole('group',{name:'치안 지도 표시'}).getByRole('button',{name:'안심귀갓길 보기'})).toHaveCount(0);expect(calls()).toBe(0);
});
test('MOCK 치안: safe routes stay listed even when the police search fails',async({page})=>{
  const r=routes.find(x=>x.id==='1111011000_04')!,[lng,lat]=r.lines[0][0];
  await setup(page,'서울특별시 종로구 필운대로 1',{lat:lat+.001,lng},1440);
  await page.route('**/api/safety/infra?**',q=>q.fulfill({status:502,json:{status:'error',message:'모의 실패'}}));
  await page.goto('/');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});await openDetail(page,'치안');
  await expect(page.locator('.safety-infra')).toContainText('주변 경찰서·지구대·파출소 정보를 지금 확인하지 못했습니다');
  await expect(page.locator(`.safe-route-group .facility-result[data-route-id="${r.id}"]`)).toBeVisible();
});
