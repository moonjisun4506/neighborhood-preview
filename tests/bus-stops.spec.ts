import {openHomeSearch,openDetail,closeDetail,openAiSummary,setFacility,setStation,representedIds,selectMarker,chooseHouse} from './helpers/zip-ui';
import {test,expect} from '@playwright/test';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import snapshot from '../src/data/seoul-bus-stops.json';
import {publicStations} from '../src/lib/nearby-stations';
import type {TransitNearby} from '../src/lib/transit';

test('official snapshot checksum, identity and coordinates exclude river piers',async()=>{
 expect(createHash('sha256').update(await readFile('data/transit/seoul-stops.xlsx')).digest('hex')).toBe(snapshot.sha256);expect(snapshot.rawRows).toBe(11223);expect(snapshot.stations).toHaveLength(11215);expect(snapshot.excluded.river_pier).toBe(8);expect(new Set(snapshot.stations.map(s=>s.stationId)).size).toBe(snapshot.stations.length);expect(snapshot.stations.every(s=>s.gpsX>=124&&s.gpsX<=132&&s.gpsY>=33&&s.gpsY<=39)).toBe(true);expect(snapshot.stations.every(s=>s.stationType!=='한강선착장')).toBe(true);
});


test('LIVE three Seoul addresses show real stops, filters and actual Kakao walking without transit queries',async({page,request},info)=>{
 test.setTimeout(150000);let walkingCalls=0,nearbyCalls=0,transitCalls=0;const walkCounts=new Map<string,number>();const report:unknown[]=[],walks=new Map<string,{status:number;body:any;input:any}>();
 await page.route('**/api/routes/transit',r=>{transitCalls++;return r.fulfill({status:503,json:{error:'Unexpected transit request'}});});
 page.on('request',r=>{if(r.url().endsWith('/api/routes/walk')){walkingCalls++;const input=r.postDataJSON(),key=JSON.stringify([input.origin,input.destination]);walkCounts.set(key,(walkCounts.get(key)??0)+1);}if(r.url().includes('/api/transit/nearby?'))nearbyCalls++;});
 page.on('response',async r=>{if(!r.url().endsWith('/api/routes/walk'))return;try{const input=r.request().postDataJSON();walks.set(JSON.stringify([input.origin,input.destination]),{status:r.status(),body:await r.json(),input});}catch{}});
 for(const [index,q]of ['서울 중구 세종대로 110','서울 마포구 와우산로 94','서울 송파구 올림픽로 300'].entries()){
  const lookup=await request.get('/api/locations/search',{params:{q}});expect(lookup.ok()).toBe(true);const address=(await lookup.json()).results[0],origin=address.coordinates,radius=500;
  const response=await request.get('/api/transit/nearby',{params:{...origin,radius}});expect(response.ok()).toBe(true);const data:TransitNearby=await response.json(),buses=data.stations.filter(s=>s.kind==='bus');
  expect(buses).toEqual(publicStations(snapshot.stations,'bus',origin,radius));expect(buses.length).toBeGreaterThan(0);expect(data.sources?.bus.status).toBe('ok');expect(data.sources?.bus.message).toContain(snapshot.asOf.slice(0,4)+'-'+snapshot.asOf.slice(4,6)+'-'+snapshot.asOf.slice(6,8));
  await page.addInitScript(address=>localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[address],selectedId:address.id,saved:[],compare:[],notes:{},layers:[],radius:500,facilityLayerVersion:1})),address);
  await page.setViewportSize({width:index===1?390:1440,height:1000});await page.goto('/explore');await openDetail(page,'정류장');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});
  await expect.poll(()=>representedIds(page,'station','bus')).toEqual(buses.slice(0,2).map(s=>s.id).sort());
  const callsBefore=nearbyCalls;await closeDetail(page);await setStation(page,'버스정류장',false);await expect.poll(()=>representedIds(page,'station','bus')).toEqual([]);await setStation(page,'버스정류장',true);await expect.poll(()=>representedIds(page,'station','bus')).toEqual(buses.slice(0,2).map(s=>s.id).sort());expect(nearbyCalls).toBe(callsBefore);
  await openDetail(page,'정류장');const stop=buses[0],button=page.locator('.transit-station-list [data-station-id="'+stop.id+'"]'),key=JSON.stringify([origin,stop.coordinates]);
  await button.click();await expect.poll(()=>walks.has(key),{timeout:30000}).toBe(true);const actual=walks.get(key)!,walk=actual.body;
  expect(actual.status,walk.code??'Actual Kakao walking').toBe(200);expect(actual.input).toEqual({origin,destination:stop.coordinates});expect(walk.status).toBe('ok');
  const popup=page.getByRole('dialog',{name:'정류장 상세 정보'});await expect(popup).toContainText(stop.name);await expect(popup).toContainText('도보 '+Math.round(walk.distanceMeters)+'m · 예상 '+Math.ceil(walk.seconds/60)+'분');
  const calls=walkCounts.get(key);await closeDetail(page);await popup.getByRole('button',{name:'정류장 상세 닫기'}).click();await openDetail(page,'정류장');await button.click();await expect(popup).toContainText(Math.round(walk.distanceMeters)+'m');expect(walkCounts.get(key)).toBe(calls);expect(transitCalls).toBe(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);report.push({address:address.address,busCount:buses.length,stop,walk});
  await closeDetail(page);await popup.getByRole('button',{name:'정류장 상세 닫기'}).click();
  if(index===0){await page.reload();await openDetail(page,'정류장');await expect.poll(()=>representedIds(page,'station','bus')).toEqual(buses.slice(0,2).map(s=>s.id).sort());expect(nearbyCalls).toBe(callsBefore);}
 }
 await writeFile(info.outputPath('actual-bus-stops-three-seoul.json'),JSON.stringify(report,null,2));
});
