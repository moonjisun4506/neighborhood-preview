import {test,expect,type Page} from '@playwright/test';
import type {AddressRecord} from '../src/lib/demo-data';
import {busKind} from '../src/lib/bus-routes';
import {GET} from '../src/app/api/transit/bus-routes/route';

test('route type follows the Seoul route-numbering system',()=>{
  const cases:[string,string][]=[['470','trunk'],['110A고려대','trunk'],['7011','branch'],['5522A난곡','branch'],['9401-1','express'],['01A','circular'],['N37','night'],['심야A21','night'],['마포08','village'],['강남06-1','village'],['8762출근','custom'],['6009','airport'],['한강버스(서부)','other']];
  for(const [name,kind] of cases)expect(busKind(name),name).toBe(kind);
});

test('official snapshot lookup: known stop, unknown stop and invalid id',async()=>{
  const ok=await (await GET(new Request('http://localhost/api/transit/bus-routes?arsId=01001'))).json();
  expect(ok.status).toBe('ok');expect(ok.routes.map((r:{name:string})=>r.name)).toEqual(expect.arrayContaining(['470','741','N37']));
  expect(ok.routes.find((r:{name:string})=>r.name==='N37').kind).toBe('night');expect(ok.asOf).toMatch(/^\d{8}$/);
  const none=await (await GET(new Request('http://localhost/api/transit/bus-routes?arsId=99999'))).json();expect(none).toMatchObject({status:'empty',routes:[]});
  expect((await GET(new Request('http://localhost/api/transit/bus-routes?arsId=1A'))).status).toBe(400);
});

const house:AddressRecord={id:'bus-routes-house',label:'노선 검증 집',address:'노선 검증 집 주소',source:'kakao',coordinates:{lat:37.5698,lng:126.9877}};
async function setup(page:Page){
  await page.addInitScript(h=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[h],selectedId:h.id,saved:[],compare:[],notes:{},layers:[],facilityLayerVersion:1,radius:500,destinationLocation:null,commuteDays:20,commuteRoundTrip:true}));},house);
  await page.route('**/api/facilities?**',r=>r.fulfill({json:{source:'kakao',category:'convenience',places:[],limited:false}}));
  await page.route('**/api/noise?**',r=>r.fulfill({json:{points:[],warnings:[],period:'테스트',radius:500}}));
  await page.route('**/api/routes/**',r=>r.abort());await page.route('**/api/ai/chat',r=>r.abort());// no real Kakao route / AI calls
  await page.route('**/api/transit/nearby?**',r=>{const origin=house.coordinates!;return r.fulfill({json:{provider:'public',origin,radius:500,stations:[
    {id:'seoul-bus-100000001',kind:'bus',name:'종로2가사거리',coordinates:{lat:origin.lat+.002,lng:origin.lng+.001},distanceMeters:240,lineName:null,arsId:'01001',source:'서울시'},
    {id:'seoul-bus-none',kind:'bus',name:'노선 없는 정류장',coordinates:{lat:origin.lat-.002,lng:origin.lng-.0015},distanceMeters:260,lineName:null,arsId:'99999',source:'서울시'}],
    sources:{bus:{status:'ok',source:'서울시',sourceUrl:'',message:''},subway:{status:'empty',source:'카카오',sourceUrl:'',message:''}},fetchedAt:new Date().toISOString()}});});
}

test('route badges appear only for the selected stop, on the map card and in the list',async({page})=>{
  await setup(page);const requests:string[]=[];page.on('request',r=>{if(r.url().includes('/api/transit/bus-routes'))requests.push(new URL(r.url()).searchParams.get('arsId')!);});
  await page.setViewportSize({width:1440,height:900});await page.goto('/explore');
  await page.getByRole('group',{name:'지도에 보일 종류'}).getByRole('button',{name:'교통',exact:true}).click();// map shows stops in the 교통 view
  const marker=page.locator('.facility-station-marker[data-station-id="seoul-bus-100000001"]');await expect(marker).toBeVisible({timeout:30000});
  await page.waitForTimeout(500);expect(requests).toEqual([]);
  await marker.click();await expect(marker).toHaveClass(/is-selected/);
  const badges=page.locator('.address-map .bus-route-badge');await expect(badges.filter({hasText:'470'})).toHaveAttribute('data-kind','trunk');await expect(badges.filter({hasText:'N37'})).toHaveAttribute('data-kind','night');
  await page.getByRole('tab',{name:'교통',exact:true}).click();
  const row=page.locator('.facility-result[data-station-id="seoul-bus-100000001"]');await expect(row).toHaveAttribute('aria-pressed','true');await expect(row.locator('.bus-route-badge',{hasText:'741'})).toBeVisible();
  expect(requests).toEqual(['01001']);// shared by the map card and the list row
  // Source/date/real-time notes are not repeated on cards; they appear once in the 교통 tab's 상세 정보.
  await expect(page.locator('.address-map .bus-routes-note')).toHaveCount(0);await expect(page.locator('.address-map .bus-routes[data-as-of]')).toHaveAttribute('data-as-of',/^\d{8}$/);
  const details=page.locator('.nearby-details');await details.locator('summary').click();await expect(details.locator('.bus-routes-note')).toContainText(/공식 데이터 기준일 \d{4}\.\d{2}\.\d{2}/);await expect(details).toContainText('실시간 도착 정보는 제공하지 않습니다');
  await expect(page.locator('.facility-result[data-station-id="seoul-bus-none"] .bus-routes')).toHaveCount(0);
  await page.locator('.facility-result[data-station-id="seoul-bus-none"]').click();
  await expect(page.locator('.facility-result[data-station-id="seoul-bus-none"] .bus-routes')).toHaveText('노선 정보 확인 불가');
  await expect(page.locator('.address-map .bus-routes')).toHaveText('노선 정보 확인 불가');
});
