import {test,expect,type Locator} from '@playwright/test';
import {openDetail,closeDetail} from './helpers/zip-ui';

// A local SDK double renders the real map overlay buttons; no map or route provider is called.
const mapSdk=`(()=>{
class LatLng{constructor(lat,lng){this.lat=lat;this.lng=lng;}getLat(){return this.lat;}getLng(){return this.lng;}}
const project=p=>({x:200+(p.getLng()-126.91)*100000,y:200-(p.getLat()-37.55)*100000});
class Map{constructor(root,o){this.root=root;this.center=o.center;this.level=o.level;}getCenter(){return this.center;}setCenter(p){this.center=p;}panTo(p){this.center=p;}getLevel(){return this.level;}setLevel(n){this.level=n;}setBounds(){}relayout(){}getProjection(){return{pointFromCoords:project,containerPointFromCoords:project,coordsFromContainerPoint:p=>new LatLng(37.55-(p.y-200)/100000,126.91+(p.x-200)/100000)}}}
class CustomOverlay{constructor(o){this.content=o.content;this.position=o.position;this.setMap(o.map);}setMap(map){this.content.remove();if(map){const p=project(this.position);Object.assign(this.content.style,{position:'absolute',left:p.x+'px',top:p.y+'px'});map.root.append(this.content);}}}
window.kakao={maps:{load:cb=>cb(),Map,LatLng,CustomOverlay,LatLngBounds:class{extend(){}},Point:class{constructor(x,y){this.x=x;this.y=y;}},event:{addListener(){},removeListener(){}}}};
})();`;

async function readable(node:Locator){
  const result=await node.evaluate(el=>{
    const rgb=(s:string)=>(s.match(/[\d.]+/g)??[]).map(Number);
    const luminance=(c:number[])=>c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((v,n,i)=>v+n*[.2126,.7152,.0722][i],0);
    let parent:Element|null=el,bg=[255,255,255];
    while(parent){const c=rgb(getComputedStyle(parent).backgroundColor);if(c.length===3||c[3]===1){bg=c;break;}parent=parent.parentElement;}
    const ink=luminance(rgb(getComputedStyle(el).color)),paper=luminance(bg);
    return {ratio:(Math.max(ink,paper)+.05)/(Math.min(ink,paper)+.05),paper};
  });
  expect(result.ratio).toBeGreaterThanOrEqual(4.5);
  expect(result.paper).toBeGreaterThan(.7);
}

for(const width of [1440,390])for(const colorScheme of ['light','dark'] as const)test(`MOCK transit selection contrast and map sync at ${width}px in ${colorScheme} mode`,async({page},info)=>{
  await page.setViewportSize({width,height:1000});await page.emulateMedia({colorScheme,reducedMotion:'reduce'});
  await page.addInitScript({content:mapSdk});
  await page.addInitScript(()=>localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[{id:'style-home',label:'집',address:'검증 주소',source:'kakao',coordinates:{lat:37.55,lng:126.91}}],selectedId:'style-home',layers:[],facilityLayerVersion:1,radius:500})));
  await page.route('https://**/*',r=>r.abort());
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'MOCK only'}}));
  await page.route('**/api/transit/nearby?**',r=>r.fulfill({json:{provider:'public',origin:{lat:37.55,lng:126.91},radius:2000,stations:[{id:'style-bus',name:'검증 버스정류장',kind:'bus',coordinates:{lat:37.551,lng:126.91},distanceMeters:111,lineName:null,arsId:'01001'},{id:'style-subway',name:'검증 지하철역',kind:'subway',coordinates:{lat:37.549,lng:126.91},distanceMeters:111,lineName:'2호선',arsId:null}]}}));
  const walk={provider:'tmap',status:'ok',distanceMeters:260,seconds:240,fetchedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+3600000).toISOString()};
  await page.route('**/api/routes/walk/cached',r=>r.fulfill({json:{results:r.request().postDataJSON().destinations.map(()=>walk)}}));
  await page.route('**/api/transit/bus-routes?**',r=>r.fulfill({json:{asOf:'20261130',routes:[{name:'470',kind:'trunk'},{name:'7016',kind:'branch'},{name:'N37',kind:'night'},{name:'02',kind:'circular'},{name:'마포01',kind:'village'}]}}));
  await page.goto('/transport');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true');
  if(colorScheme==='dark')await page.evaluate(()=>document.documentElement.classList.add('dark'));
  await openDetail(page,'정류장');
  const bus=page.locator('.transit-station-list [data-station-id="style-bus"]'),subway=page.locator('.transit-station-list [data-station-id="style-subway"]');
  await expect(bus.locator('.walking-label')).toHaveText('도보 4분 · 260m');
  const normal=await bus.evaluate(el=>getComputedStyle(el).backgroundColor);await readable(bus.locator('strong'));
  await bus.hover();await expect.poll(()=>bus.evaluate(el=>getComputedStyle(el).backgroundColor)).not.toBe(normal);
  const hover=await bus.evaluate(el=>getComputedStyle(el).backgroundColor);await readable(bus.locator('strong'));
  await bus.click();await expect(bus).toHaveAttribute('aria-pressed','true');await expect(bus.locator('.bus-route-badge')).toHaveCount(5);
  await page.mouse.move(0,0);const selected=await bus.evaluate(el=>getComputedStyle(el).backgroundColor);expect(selected).not.toBe(normal);expect(selected).not.toBe(hover);
  for(const node of [bus.locator('strong'),bus.locator('.walking-label'),...await bus.locator('small,.bus-route-badge').all()])await readable(node);
  expect(await bus.evaluate(el=>getComputedStyle(el).boxShadow)).toContain('inset');
  await bus.hover();await expect.poll(()=>bus.evaluate(el=>getComputedStyle(el).backgroundColor)).not.toBe(selected);await readable(bus.locator('strong'));
  await closeDetail(page);await page.locator('.transit-map-marker[data-station-id="style-subway"]').click();await openDetail(page,'정류장');
  await expect(subway).toHaveAttribute('aria-pressed','true');await expect(bus).toHaveAttribute('aria-pressed','false');await page.mouse.move(0,0);
  expect(await subway.evaluate(el=>getComputedStyle(el).backgroundColor)).toBe(selected);await readable(subway.locator('strong'));await readable(subway.locator('.walking-label'));await readable(subway.locator('small'));
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.screenshot({path:info.outputPath(`transit-${width}-${colorScheme}.png`),fullPage:true});
});
