import {test,expect,type Page} from '@playwright/test';
import {openDetail} from './helpers/zip-ui';
// MOCK only: /api routes and the ODsay Web API are fulfilled here; no real Kakao or ODsay request.
// Web mode (NEXT_PUBLIC_TRANSIT_MODE=web with a Web key) is the configuration in which the browser may fall back to ODsay.
const a={id:'tf-home',label:'집',address:'서울특별시 검증로 1',source:'kakao',coordinates:{lat:37.55,lng:126.91}},b={...a,id:'tf-school',label:'학교',address:'학교 주소',coordinates:{lat:37.57,lng:126.94}};
const odsayBody=(out:boolean)=>({result:{searchType:0,path:[{info:{totalTime:out?31:33,payment:out?1450:1650},subPath:[{trafficType:2,sectionTime:out?25:27,lane:[{busNo:'7022'}],startName:'출발',endName:'도착'}]}]}});
async function setup(page:Page,allowed:boolean){
  const counts={kakaoApi:0,allowance:[] as string[],odsay:0};
  await page.addInitScript(({a,b})=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[a,b],selectedId:a.id,saved:[],compare:[],notes:{},layers:[],facilityLayerVersion:1,radius:500,destinationLocation:b,commuteDays:20,commuteRoundTrip:true}));},{a,b});
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'mocked off'}}));
  await page.route('**/api/routes/transit',r=>{counts.kakaoApi++;return r.fulfill({status:503,json:{code:'KAKAO_UNAVAILABLE',error:'카카오 대중교통을 이용할 수 없고 서버에서 쓸 대체 경로(ODsay) 키가 없습니다.'}});});
  await page.route('**/api/routes/transit/odsay-allowance',r=>{const body=r.request().postDataJSON();counts.allowance.push(body.action+(body.calls??''));return r.fulfill({status:allowed?200:429,json:{allowed}});});
  await page.route('https://api.odsay.com/**',r=>{counts.odsay++;const sx=Number(new URL(r.request().url()).searchParams.get('SX'));return r.fulfill({json:odsayBody(Math.abs(sx-a.coordinates.lng)<1e-9)});});
  return counts;
}
for(const width of [1440,390])test(`MOCK 주요 장소: Kakao unavailable → browser ODsay with real one-way fares, monthly cost, and cache reuse after reload at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:950});const counts=await setup(page,true);
  await page.goto('/explore');await openDetail(page,'주요 장소');
  await page.getByRole('button',{name:'대중교통 경로 조회',exact:true}).click();
  const paths=page.locator('.direction-paths');await expect(paths.first()).toContainText('31분');await expect(paths.nth(1)).toContainText('33분');
  expect(counts).toEqual({kakaoApi:1,allowance:['reserve2'],odsay:2});// one reservation for 가는 편 + 오는 편
  const open=page.getByRole('button',{name:'1달 교통비 계산하기',exact:true});if(await open.isVisible())await open.click();// the calculator may already be open (kept across panels)
  await expect(page.locator('.monthly-cost-result')).toHaveText('월 예상 교통비: '+((1450+1650)*20).toLocaleString('ko-KR')+'원');await expect(page.locator('.round-trip-fare')).toContainText('1,450원 + 1,650원');
  await page.getByRole('button',{name:'대중교통 경로 조회',exact:true}).click();expect(counts.odsay).toBe(2);// same tab: cached
  await page.reload();await openDetail(page,'주요 장소');await page.getByRole('button',{name:'대중교통 경로 조회',exact:true}).click();
  await expect(page.locator('.direction-paths').first()).toContainText('31분');expect(counts.odsay).toBe(2);expect(counts.allowance).toEqual(['reserve2']);// reload: tab cache, no new ODsay call or reservation
});
test('MOCK 주요 장소: ODsay daily allowance used up → no ODsay request, clear message',async({page})=>{
  await page.setViewportSize({width:1440,height:950});const counts=await setup(page,false);
  await page.goto('/explore');await openDetail(page,'주요 장소');
  await page.getByRole('button',{name:'대중교통 경로 조회',exact:true}).click();
  await expect(page.locator('.transit-error')).toContainText('대체 경로(ODsay)도 오늘 호출 한도에 도달해 새 경로를 조회하지 않습니다');
  expect(counts.odsay).toBe(0);expect(counts.allowance).toEqual(['reserve2']);
});
