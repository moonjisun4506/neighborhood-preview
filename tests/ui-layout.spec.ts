import {representedIds,selectMarker} from './helpers/zip-ui';
import {test,expect,type Page} from '@playwright/test';
import type {AddressRecord} from '../src/lib/demo-data';
// MOCK: facilities/stops/noise/saved are fixtures; Kakao route and AI calls are blocked. Checks the reorganised main screen.
const house:AddressRecord={id:'ui-house',label:'레이아웃 집',address:'레이아웃 집 주소',source:'kakao',coordinates:{lat:37.55,lng:126.92}};
const north=(m:number)=>({lat:house.coordinates!.lat+m/111320,lng:house.coordinates!.lng});
const place=(id:string,name:string,m:number)=>({id,name,address:name+' 주소',jibunAddress:'',category:'convenience',categoryName:'편의점',distanceMeters:m,coordinates:north(m)});
async function setup(page:Page){
  // Anything not mocked below never reaches a real API (bus-routes reads only the checked-in Seoul snapshot).
  await page.route('**/api/**',r=>r.request().url().includes('/api/transit/bus-routes')?r.continue():r.fulfill({status:503,json:{error:'mocked off'}}));
  await page.addInitScript(h=>{localStorage.setItem('neighborhood-preview-memo-intro-v1','seen');if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[h],selectedId:h.id,saved:[],compare:[],notes:{},layers:['convenience'],facilityLayerVersion:1,radius:500,destinationLocation:null,commuteDays:20,commuteRoundTrip:true}));},house);
  await page.route('**/api/routes/**',r=>r.abort());await page.route('**/api/ai/**',r=>r.abort());
  await page.route('**/api/saved',r=>r.request().method()==='GET'?r.fulfill({json:{entries:[]}}):r.abort());
  await page.route('**/api/noise?**',r=>r.fulfill({json:{points:[],warnings:[],period:'테스트',radius:1000}}));
  await page.route('**/api/rent?**',r=>r.fulfill({status:503,json:{error:'테스트'}}));
  await page.route('**/api/facilities?**',r=>{const u=new URL(r.request().url());return r.fulfill({json:{source:'kakao',origin:house.coordinates,radius:Number(u.searchParams.get('radius')),category:u.searchParams.get('category'),places:u.searchParams.get('category')==='convenience'?[place('near','가까운 편의점',150),place('mid','중간 편의점',420),place('far','먼 편의점',820)]:[],limited:false}});});
  await page.route('**/api/transit/nearby?**',r=>r.fulfill({json:{provider:'public',origin:house.coordinates,radius:2000,stations:[{id:'seoul-bus-ui',kind:'bus',name:'검증 정류장',coordinates:north(-250),distanceMeters:250,lineName:null,arsId:'01001',source:'서울시'}],sources:{bus:{status:'ok',source:'서울시',sourceUrl:'',message:''},subway:{status:'empty',source:'카카오',sourceUrl:'',message:''}},fetchedAt:new Date().toISOString()}}));
}
const tight=(card:import('@playwright/test').Locator)=>card.evaluate(el=>{const s=getComputedStyle(el),last=el.lastElementChild!.getBoundingClientRect(),box=el.getBoundingClientRect();return box.bottom-last.bottom-parseFloat(s.paddingBottom)-parseFloat(s.borderBottomWidth);});
const rows=(page:Page)=>page.locator('.facility-result[data-place-id]');
// 스크롤과 무관한 카드의 배치 크기·위치(선택 전후 비교용).
const layoutBox=(card:import('@playwright/test').Locator)=>card.evaluate((e:HTMLElement)=>({x:e.offsetLeft,y:e.offsetTop,width:e.offsetWidth,height:e.offsetHeight}));
const markers=(page:Page)=>page.locator('.facility-map-marker');

test('mobile facility and station cards stay inside the map without a details button; overlapping buses remain selectable',async({page})=>{
  await setup(page);await page.setViewportSize({width:390,height:844});
  await page.route('**/api/transit/nearby?**',r=>r.fulfill({json:{provider:'public',origin:house.coordinates,radius:500,stations:[0,1].map(i=>({id:'overlap-'+i,kind:'bus',name:'겹친 정류장 '+i,coordinates:north(-100),distanceMeters:100,lineName:null,arsId:i?'01002':'01001',source:'서울시'})),fetchedAt:new Date().toISOString()}}));
  await page.route('**/api/transit/bus-routes?**',r=>r.fulfill({json:{routes:[]}}));
  await page.goto('/');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});
  await selectMarker(page,'near');
  const card=page.getByRole('dialog',{name:'시설 상세 정보'});await expect(card).toContainText('가까운 편의점');
  const map=await page.locator('.address-map').boundingBox(),box=await card.boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(map!.y);expect(box!.y+box!.height).toBeLessThanOrEqual(map!.y+map!.height);
  // Facility popup: name, type, walking info and the X button only; no '상세 정보 열기' button, and no empty space below the content.
  await expect(page.locator('#detail')).toBeHidden();await expect(card.getByRole('button',{name:'상세 정보 열기'})).toHaveCount(0);await expect(card.locator('.facility-popup-type')).toHaveText('편의점');await expect(card.locator('.facility-walking')).toBeVisible();
  expect(await tight(card)).toBeLessThanOrEqual(1);
  await card.getByRole('button',{name:'시설 상세 닫기'}).click();await expect(card).toHaveCount(0);
  await page.getByRole('group',{name:'지도에 보일 종류'}).getByRole('button',{name:'교통',exact:true}).click();
  await expect.poll(()=>representedIds(page,'station','bus')).toEqual(['overlap-0','overlap-1']);await expect(page.locator('.map-cluster[data-count="2"]')).toHaveCount(1);await selectMarker(page,'overlap-1','station');
  const stationCard=page.getByRole('dialog',{name:'정류장 상세 정보'}),chooser=stationCard.getByRole('group',{name:'겹친 버스정류장 선택'});
  await chooser.getByRole('button',{name:'겹친 정류장 0',exact:true}).click();await expect(stationCard.locator('h3')).toHaveText('겹친 정류장 0');
  await expect(page.locator('.transit-map-marker[data-station-id="overlap-0"]')).toHaveClass(/is-selected/);
  // Station popup: walking info, stop chooser and X only; no '상세 정보 열기' button; ends right after its content.
  await expect(stationCard.getByRole('button',{name:'상세 정보 열기'})).toHaveCount(0);await expect(stationCard.locator('.facility-popup-type')).toHaveText('버스정류장');await expect(stationCard.locator('.facility-walking')).toBeVisible();
  expect(await tight(stationCard)).toBeLessThanOrEqual(1);await stationCard.getByRole('button',{name:'정류장 상세 닫기'}).click();await expect(stationCard).toHaveCount(0);
});

test('PC: logo + AI area left, chat shown, AI 동네 추천 / AI 요약 folded and independent, no AI 요약 tab',async({page})=>{
  await setup(page);await page.setViewportSize({width:1440,height:900});await page.goto('/explore');
  const area=page.locator('.col-ai'),chat=page.getByRole('complementary',{name:'AI 동네 챗봇'});
  await expect(chat).toBeVisible();await expect(chat.getByLabel('AI 챗봇 질문 입력')).toBeVisible();
  const logo=await page.locator('.col-logo .big-logo').boundingBox(),box=await area.boundingBox(),map=await page.locator('.map-wrap').boundingBox();
  expect(box!.y).toBeGreaterThan(logo!.y+logo!.height-2);expect(box!.x+box!.width).toBeLessThanOrEqual(map!.x+1);// under the logo, left of the map
  const rec=page.locator('#ai-recommend-card'),sum=page.locator('#ai-summary-card');
  await expect(rec.locator('.ai-fold-head')).toHaveAttribute('aria-expanded','false');await expect(sum.locator('.ai-fold-head')).toHaveAttribute('aria-expanded','false');
  await expect(rec.getByRole('button',{name:'AI 동네 추천 시작'})).toBeHidden();await expect(sum.getByRole('button',{name:'AI 요약하기'})).toBeHidden();
  await rec.locator('.ai-fold-head').click();await expect(rec.getByText('나에게 맞는 동네를 찾고 있나요?')).toBeVisible();await expect(sum.locator('.ai-fold-body')).toBeHidden();
  await sum.locator('.ai-fold-head').click();await expect(sum.getByRole('button',{name:'AI 요약하기'})).toBeVisible();await expect(rec.getByRole('button',{name:'AI 동네 추천 시작'})).toBeVisible();
  // Summary content is kept while folded (component stays mounted).
  const wish=sum.getByPlaceholder(/스터디카페 가까운 곳/);await wish.fill('조용한 곳');await sum.locator('.ai-fold-head').click();await expect(wish).toBeHidden();await sum.locator('.ai-fold-head').click();await expect(wish).toHaveValue('조용한 곳');
  await rec.locator('.ai-fold-head').click();await expect(rec.locator('.ai-fold-body')).toBeHidden();await expect(sum.locator('.ai-fold-body')).toBeVisible();
  await expect(page.getByRole('tab',{name:'AI 요약'})).toHaveCount(0);
  // Chat draft survives moving between detail tabs.
  await chat.getByLabel('AI 챗봇 질문 입력').fill('작성 중');for(const name of ['월세','교통','치안'])await page.getByRole('tab',{name,exact:true}).click();await expect(chat.getByLabel('AI 챗봇 질문 입력')).toHaveValue('작성 중');
  // Former /summary links open the AI 요약 card.
  await page.goto('/summary');await expect(page.locator('#ai-summary-card .ai-fold-head')).toHaveAttribute('aria-expanded','true');
});

test('fixed 500m radius: no radius buttons or dashed circle; markers and list stay within 500m even if 1km was saved before',async({page})=>{
  // An older saved setting (radius 1km) must not widen the fixed search range.
  await page.addInitScript(h=>{localStorage.setItem('neighborhood-preview-memo-intro-v1','seen');if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[h],selectedId:h.id,saved:[],compare:[],notes:{},layers:['convenience'],facilityLayerVersion:1,radius:1000}));},house);
  await setup(page);await page.setViewportSize({width:1440,height:900});await page.goto('/explore');
  await expect(page.getByRole('group',{name:'검색 반경'})).toHaveCount(0);await expect(page.locator('.map-radius-btn')).toHaveCount(0);
  await expect(rows(page)).toHaveCount(2);await expect(markers(page)).toHaveCount(2);// nearest 2 inside 500m: 150m, 420m
  await expect(rows(page).filter({hasText:'먼 편의점'})).toHaveCount(0);
  await expect.poll(()=>page.locator('.address-map svg ellipse').evaluateAll(es=>es.some(e=>/stroke-dasharray/.test(e.getAttribute('style')??'')))).toBe(false);
  await expect(page.getByRole('group',{name:'지도에 보일 종류'}).locator('.map-seg-btn')).toHaveText(['생활','교통','소음','치안']);
  // 선택은 목록의 해당 카드에만 표시된다: 상단 선택 카드 없이, 편의점 타일이 고른 장소로 갱신되고 크기·위치는 그대로다.
  const tile=page.locator('.life-tiles .tile[data-category="convenience"]'),tileBefore=await layoutBox(tile);
  await rows(page).filter({hasText:'중간 편의점'}).click();
  await expect(rows(page).filter({hasText:'중간 편의점'})).toHaveAttribute('aria-pressed','true');await expect(rows(page).filter({hasText:'가까운 편의점'})).toHaveAttribute('aria-pressed','false');
  await expect(tile).toHaveClass(/is-selected/);await expect(tile.locator('.tile-name')).toHaveText('중간 편의점');await expect(page.locator('.picked-place')).toHaveCount(0);
  expect(await layoutBox(tile)).toEqual(tileBefore);
});

test('PC: marker ↔ 생활편의 list selection sync, station selection with bus badges',async({page})=>{
  await setup(page);await page.setViewportSize({width:1440,height:900});await page.goto('/explore');
  const nearMarker=page.locator('.facility-map-marker[data-place-id="near"]');await expect.poll(()=>representedIds(page)).toContain('near');
  await selectMarker(page,'near');
  await expect(page.getByRole('tab',{name:'생활편의',exact:true})).toHaveAttribute('aria-selected','true');
  const convenienceTile=page.locator('.life-tiles .tile[data-category="convenience"]');
  await expect(convenienceTile).toHaveClass(/is-selected/);await expect(convenienceTile.locator('.tile-name')).toHaveText('가까운 편의점');await expect(convenienceTile.locator('.tile-type')).toHaveText('편의점');await expect(page.locator('.picked-place')).toHaveCount(0);
  await expect(rows(page).filter({hasText:'가까운 편의점'})).toHaveAttribute('aria-pressed','true');await expect(nearMarker).toHaveClass(/is-selected/);
  await rows(page).filter({hasText:'중간 편의점'}).click();await expect(page.locator('.facility-map-marker.is-selected[data-place-id="near"]')).toHaveCount(0);await expect(page.locator('.facility-map-marker[data-place-id="mid"]')).toHaveClass(/is-selected/);
  await page.getByRole('group',{name:'지도에 보일 종류'}).getByRole('button',{name:'교통',exact:true}).click();
  await page.locator('.facility-station-marker[data-station-id="seoul-bus-ui"]').dispatchEvent('click');
  await expect(page.getByRole('tab',{name:'교통',exact:true})).toHaveAttribute('aria-selected','true');
  // 정류장 선택도 목록의 해당 카드 안에서만: 이름과 정차 노선 번호가 같은 카드에 표시되고 상단 선택 카드는 없다.
  const stationRow=page.locator('.facility-result[data-station-id="seoul-bus-ui"]');
  await expect(stationRow).toHaveAttribute('aria-pressed','true');await expect(stationRow).toContainText('검증 정류장');await expect(stationRow.locator('.bus-route-badge',{hasText:'470'})).toBeVisible();
  await expect(page.locator('.picked-place')).toHaveCount(0);await expect(page.locator('.facility-result[data-kind][aria-pressed="true"]')).toHaveCount(1);
  const popup=page.getByRole('dialog',{name:'정류장 상세 정보'});await expect(popup.getByRole('button',{name:'상세 정보 열기'})).toHaveCount(0);
  await expect(popup.locator('.facility-walking')).toBeVisible();await expect(popup.locator('.bus-route-badge',{hasText:'470'})).toBeVisible();expect(await tight(popup)).toBeLessThanOrEqual(1);
  // 선택한 카드를 다시 누르면 해제되고, 해제 전후 카드 크기·위치가 같다.
  const selectedBox=await layoutBox(stationRow);await stationRow.click();
  await expect(stationRow).toHaveAttribute('aria-pressed','false');await expect(stationRow.locator('.bus-route-badge')).toHaveCount(0);
  expect(await layoutBox(stationRow)).toEqual(selectedBox);
});

test('memo: hidden by default, PC side column opens/closes from the map button and saves; mobile opens as a bottom sheet',async({page})=>{
  await setup(page);await page.setViewportSize({width:1440,height:900});await page.goto('/explore');
  const memo=page.locator('#memo-panel'),button=page.getByRole('button',{name:'📝 메모'});
  await expect(memo).toBeHidden();await button.click();await expect(page.locator('.page3')).toHaveClass(/memo-open/);await expect(memo).toBeVisible();
  const memoBox=await memo.boundingBox(),info=await page.locator('.col-mid').boundingBox();expect(memoBox!.x).toBeGreaterThan(info!.x);// opens on the right, info column pushed left
  await memo.getByLabel('✏️ 내 메모').fill('밤에 조용했어요');await memo.getByRole('button',{name:'메모 저장'}).click();await expect(memo.locator('.memo-dirty')).toHaveCount(0);
  await button.click();await expect(memo).toBeHidden();await button.click();await expect(memo.getByLabel('✏️ 내 메모')).toHaveValue('밤에 조용했어요');
  await memo.getByRole('button',{name:'메모장 닫기'}).click();await expect(memo).toBeHidden();
  await page.reload();await page.getByRole('button',{name:'📝 메모'}).click();await expect(page.locator('#memo-panel').getByLabel('✏️ 내 메모')).toHaveValue('밤에 조용했어요');
  await page.setViewportSize({width:390,height:844});const sheet=await page.locator('#memo-panel').boundingBox();expect(sheet!.y+sheet!.height).toBeGreaterThan(830);// bottom sheet
  await page.getByRole('button',{name:'메모장 닫기'}).click();await expect(page.locator('#memo-panel')).toBeHidden();
});

test('mobile: map first, floating chat holds the same chat and both folded cards',async({page})=>{
  await setup(page);await page.setViewportSize({width:390,height:844});await page.goto('/explore');
  await expect(page.locator('.map-wrap')).toBeVisible();await expect(page.getByRole('complementary',{name:'AI 동네 챗봇'})).toBeHidden();
  await page.getByRole('button',{name:'AI 챗봇 열기'}).click();const chat=page.getByRole('complementary',{name:'AI 동네 챗봇'});await expect(chat).toBeVisible();
  await expect(page.locator('#ai-recommend-card .ai-fold-head')).toHaveAttribute('aria-expanded','false');await page.locator('#ai-summary-card .ai-fold-head').click();await expect(page.getByRole('button',{name:'AI 요약하기'})).toBeVisible();
  await chat.getByLabel('AI 챗봇 질문 입력').fill('초안');await chat.getByRole('button',{name:'챗봇 닫기'}).click();await page.getByRole('button',{name:'AI 챗봇 열기'}).click();
  await expect(chat.getByLabel('AI 챗봇 질문 입력')).toHaveValue('초안');await expect(page.locator('#ai-summary-card .ai-fold-head')).toHaveAttribute('aria-expanded','true');
});
