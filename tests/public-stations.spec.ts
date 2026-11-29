import {openHomeSearch,openDetail,closeDetail,openAiSummary,setFacility,setStation,representedIds,selectMarker,chooseHouse} from './helpers/zip-ui';
import snapshot from '../src/data/seoul-bus-stops.json';
import {test,expect} from '@playwright/test';
import {loadEnvConfig} from '@next/env';
import {XMLParser} from 'fast-xml-parser';
import {publicStations,seoulBusRows,nearbyKindFact,busSource,subwaySource} from '../src/lib/nearby-stations';
import {nearbyStations} from '../src/lib/nearby-stations.server';
import type {TransitNearby} from '../src/lib/transit';
test.use({actionTimeout:10000});
test('official row adapters reject bad coordinates and preserve station IDs, sources and straight distances',()=>{
 const origin={lat:37.55,lng:126.91};const rows=[{stationId:'0001',stationNm:'모의 버스',arsId:'00123',gpsX:'126.91',gpsY:'37.5501',dist:'9999'},{stationId:'0001',stationNm:'중복',gpsX:'126.91',gpsY:'37.5501'},{stationId:'2',stationNm:'범위 밖',gpsX:'127.5',gpsY:'37.5'},{stationId:'3',stationNm:'좌표 없음',gpsX:null,gpsY:null}];const result=publicStations(rows,'bus',origin,500);expect(result).toHaveLength(1);expect(result[0].arsId).toBe('00123');expect(result[0].distanceMeters).toBeCloseTo(11.12,1);expect(result[0].source).toBe(busSource.source);
 const xml='<ServiceResult><msgHeader><headerCd>0</headerCd></msgHeader><msgBody><itemList><stationId>0001</stationId><stationNm>모의 버스</stationNm><arsId>00123</arsId><gpsX>126.91</gpsX><gpsY>37.5501</gpsY></itemList></msgBody></ServiceResult>';expect(publicStations(seoulBusRows(new XMLParser({parseTagValue:false}).parse(xml)),'bus',origin,500)[0].id).toBe('seoul-bus-0001');expect(()=>seoulBusRows({msgHeader:{headerCd:'7',headerMsg:'인증키 확인'}})).toThrow();expect(seoulBusRows({msgHeader:{headerCd:'0'},msgBody:{}})).toEqual([]);
 const data:TransitNearby={provider:'public',origin,radius:500,stations:[],sources:{bus:{...busSource,status:'auth_error',message:'모의 인증 오류'},subway:{...subwaySource,status:'empty',message:'모의 빈 결과'}},fetchedAt:new Date().toISOString()};expect(nearbyKindFact(data,'bus').text).toContain('미확인');expect(nearbyKindFact(data,'subway').text).toContain('반환된 결과가 없습니다');
});
test('MOCK: official snapshot needs no bus key, coalesces requests, preserves subway and unsupported states',async()=>{
 const previous=globalThis.fetch,oldKakao=process.env.KAKAO_REST_API_KEY;process.env.KAKAO_REST_API_KEY='mock-snapshot-kakao';let state='ok',calls=0,forbidden=0;
 globalThis.fetch=async(input)=>{const url=new URL(String(input));calls++;if(/sk.com|odsay.com|ws.bus.go.kr/.test(url.host)){forbidden++;throw new Error('Unexpected transport call');}if(url.pathname.includes('coord2regioncode'))return Response.json({documents:[{region_1depth_name:state==='outside'?'경기도':'서울특별시'}]});return Response.json({documents:[{id:'s1',place_name:'mock subway',category_group_code:'SW8',x:'126.977918',y:'37.566571'}],meta:{is_end:true}});};
 try{const origin={lat:37.566371,lng:126.977918};const [a,b]=await Promise.all([nearbyStations(origin,500,true),nearbyStations(origin,500)]);expect(a).toEqual(b);expect(calls).toBe(2);expect(a.sources?.bus.status).toBe('ok');expect(a.stations.filter(s=>s.kind==='bus')).toEqual(publicStations(snapshot.stations,'bus',origin,500));await nearbyStations(origin,500);expect(calls).toBe(2);state='outside';const outside=await nearbyStations(origin,500,true);expect(outside.sources?.bus.status).toBe('unsupported');expect(outside.stations.map(s=>s.kind)).toEqual(['subway']);expect(forbidden).toBe(0);}finally{globalThis.fetch=previous;if(oldKakao===undefined)delete process.env.KAKAO_REST_API_KEY;else process.env.KAKAO_REST_API_KEY=oldKakao;}
});


test('LIVE three houses: Kakao SW8 matches real data, map filters preserve house, no TMAP or ODsay call',async({page,request},info)=>{
 test.setTimeout(150000);loadEnvConfig(process.cwd());const secret=process.env.KAKAO_REST_API_KEY!.trim();let forbidden=0;const observations:unknown[]=[];
 await page.route(/api\.odsay\.com|\/api\/tmap\/|\/api\/routes\/transit/,r=>{forbidden++;return r.fulfill({status:503,json:{error:'Forbidden during nearby-only verification'}});});
 await page.route('**/api/routes/walk',r=>r.fulfill({status:503,json:{error:'Nearby-only UI fixture; actual walking is checked separately'}}));
 for(const [index,q]of ['서울 중구 세종대로 110','서울 마포구 와우산로 94','서울 송파구 올림픽로 300'].entries()){
  const lookup=await request.get('/api/locations/search',{params:{q}});expect(lookup.ok()).toBe(true);const address=(await lookup.json()).results[0],origin=address.coordinates,radius=1000;
  const response=await request.get('/api/transit/nearby',{params:{...origin,radius}});expect(response.ok()).toBe(true);const data:TransitNearby=await response.json();
  expect(data.provider).toBe('public');expect(data.origin).toEqual(origin);expect(['ok','partial']).toContain(data.sources?.subway.status);
  const docs=[];for(let n=1;n<=3;n++){const url=new URL('https://dapi.kakao.com/v2/local/search/category.json');url.search=new URLSearchParams({category_group_code:'SW8',x:String(origin.lng),y:String(origin.lat),radius:String(radius),sort:'distance',size:'15',page:String(n)}).toString();const raw=await fetch(url,{headers:{Authorization:'KakaoAK '+secret}});expect(raw.ok).toBe(true);const body=await raw.json();docs.push(...body.documents);if(body.meta?.is_end!==false)break;}
  const expected=publicStations(docs,'subway',origin,radius);expect(data.stations.filter(s=>s.kind==='subway')).toEqual(expected);expect(expected.length).toBeGreaterThan(0);
  expect(data.sources?.bus.status).toBe('ok');expect(data.stations.filter(s=>s.kind==='bus')).toEqual(publicStations(snapshot.stations,'bus',origin,radius));
  await page.addInitScript(address=>localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[address],selectedId:address.id,saved:[],compare:[],notes:{},layers:[],facilityLayerVersion:1,radius:1000})),address);
  await page.setViewportSize({width:index===2?390:1440,height:1000});await page.goto('/explore');await openDetail(page,'정류장');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});
  const listed=[...data.stations].sort((a,b)=>a.distanceMeters-b.distanceMeters).slice(0,30),ids=listed.filter(s=>listed.filter(t=>t.kind===s.kind).indexOf(s)<2).map(s=>s.id).sort();
  await expect.poll(()=>representedIds(page,'station')).toEqual(ids);
  const panel=page.getByRole('region',{name:'주변 대중교통'});for(const stop of listed.slice(0,8))await expect(panel).toContainText(stop.name);
  await closeDetail(page);await setStation(page,'버스정류장',false);await expect.poll(()=>representedIds(page,'station','bus')).toEqual([]);await setStation(page,'버스정류장',true);await expect.poll(()=>representedIds(page,'station')).toEqual(ids);
  await expect(page.getByTestId('selected-address')).toHaveAttribute('data-address-id',address.id);expect(forbidden).toBe(0);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  observations.push({address:address.address,subway:expected.length,bus:data.stations.filter(s=>s.kind==='bus').length,sources:data.sources});
 }await info.attach('actual-public-stations.json',{body:JSON.stringify(observations),contentType:'application/json'});
});
