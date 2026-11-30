import {openDetail} from './helpers/zip-ui';
import {test,expect} from '@playwright/test';
const home={id:'walk-home',label:'검증 집',address:'검증 집 주소',source:'kakao',coordinates:{lat:37.55,lng:126.91}};
const destination={id:'walk-work',label:'검증 직장',address:'검증 직장 주소',source:'kakao',coordinates:{lat:37.57,lng:126.98}};
const cases=[
  {name:'short walk',body:{status:'ok',distanceMeters:1234,seconds:1090},text:'약 19분 · 1.2km'},
  {name:'long walk',body:{status:'ok',distanceMeters:7400,seconds:6600},text:'약 1시간 50분 · 7.4km'},
  {name:'too far',body:{status:'no_route',distanceMeters:null,seconds:null,message:'걸어가기에는 너무 먼 거리입니다.'},text:'걸어가기에는 너무 먼 거리입니다.'},
  {name:'upstream failure',body:null,text:'정보 확인 불가'}
];
for(const c of cases)test(`MOCK 주요 장소 detail shows the Kakao walking route: ${c.name}`,async({page})=>{
  let calls=0;
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(({home,destination})=>localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[home,destination],selectedId:home.id,saved:[],compare:[],notes:{},layers:[],facilityLayerVersion:1,radius:500,destinationLocation:destination,commuteDays:20,commuteRoundTrip:true})),{home,destination});
  await page.route('**/api/noise?**',r=>r.fulfill({json:{origin:home.coordinates,radius:500,points:[],warnings:[],period:'검증',limited:false,fetchedAt:new Date().toISOString()}}));
  await page.route('**/api/facilities?**',r=>r.fulfill({json:{source:'kakao',origin:home.coordinates,radius:500,category:'convenience',places:[],limited:false}}));
  await page.route('**/api/transit/nearby?**',r=>r.fulfill({json:{stations:[],provider:'public',origin:home.coordinates,radius:2000,fetchedAt:new Date().toISOString()}}));
  await page.route('**/api/routes/walk',r=>{
    calls++;const {origin,destination:to}=r.request().postDataJSON();expect(origin).toEqual(home.coordinates);expect(to).toEqual(destination.coordinates);
    if(!c.body)return r.fulfill({status:502,json:{code:'UPSTREAM',error:'fixture failure'}});
    return r.fulfill({json:{provider:'kakao',...c.body,fetchedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+600000).toISOString()}});
  });
  await page.goto('/explore');await openDetail(page,'주요 장소');
  const walk=page.getByLabel('주요 장소까지 도보');await expect(walk).toContainText(c.text);
  if(c.body?.status!=='ok')await expect(walk).not.toContainText('분 ·');
  expect(calls).toBe(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
