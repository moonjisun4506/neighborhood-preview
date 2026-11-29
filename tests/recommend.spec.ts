import {test,expect,type Page} from '@playwright/test';
import {anchorVerdict,zoneStatus,minuteRange,type Check,type Conditions,type Zone,type ZoneResult} from '../src/lib/recommend';
test.use({actionTimeout:15000});
/** The AI 동네 추천 card is folded by default: unfold it if needed, then start the recommendation in the chat. */
async function startRec(page:Page){const head=page.locator('#ai-recommend-card .ai-fold-head');if(await head.getAttribute('aria-expanded')!=='true')await head.click();await page.locator('#ai-recommend-card').getByRole('button',{name:'AI 동네 추천 시작'}).click();}

// Safety net: any recommend/Kakao route request not answered by a fixture is aborted instead of reaching real providers.
test.beforeEach(async({page})=>{if(process.env.RUN_RECOMMEND_LIVE==='1')return;await page.route('**/api/routes/**',r=>r.abort());});
// MOCK: /api/recommend/* responses are fixtures. LIVE tests below are opt-in (RUN_RECOMMEND_LIVE=1).
const ok=(key:Check['key'],minutes:number,limit:number):Check=>({key,required:true,limit,status:minutes<=limit?'ok':'over',minutes,meters:minutes*70,target:key==='destination'?'연세대학교':'모의 '+key,detail:null});
test('MOCK unit: verdicts never count unverified points as met',()=>{
  expect(anchorVerdict([ok('destination',25,30),ok('convenience',3,5)])).toBe('pass');
  expect(anchorVerdict([ok('destination',25,30),{...ok('laundry',1,5),status:'none',minutes:null}])).toBe('fail');
  expect(anchorVerdict([{...ok('destination',1,30),status:'quota',minutes:null},ok('convenience',3,5)])).toBe('unknown');
  expect(anchorVerdict([ok('destination',25,30),{...ok('cafe',30,5),required:false}])).toBe('pass');
  const a=(v:'pass'|'fail'|'unknown')=>({anchorId:v+Math.random(),checks:[],verdict:v});
  expect(zoneStatus([a('pass'),a('pass')])).toBe('met');expect(zoneStatus([a('pass'),a('unknown')])).toBe('partial');expect(zoneStatus([a('fail'),a('unknown')])).toBe('unmet');expect(zoneStatus([a('unknown')])).toBe('unknown');
  expect(minuteRange([{anchorId:'x',verdict:'pass',checks:[ok('destination',25,30)]},{anchorId:'y',verdict:'fail',checks:[ok('destination',32,30),{...ok('destination',1,30),status:'unknown',minutes:null}]}],'destination')?.text).toBe('25~32분');
});
const dest={label:'연세대학교 신촌캠퍼스',address:'서울 서대문구 연세로 50',coordinates:{lat:37.5658,lng:126.9386}};
const base:Conditions={destination:dest,destinationQuery:'연세대학교',mode:'transit',maxMinutes:30,destinationRequired:true,facilities:[{category:'convenience',maxWalkMinutes:5,required:true},{category:'laundry',maxWalkMinutes:5,required:true}],count:2,unsupported:[]};
function zone(code:string,name:string,lat:number):Zone{const c={lat,lng:126.94};const roles=['center','north','east','south','west'] as const;
  return {code,name,district:'서대문구',cells:[c],spacing:800,centroid:c,hull:[{lat:lat+.004,lng:126.936},{lat:lat+.004,lng:126.944},{lat:lat-.004,lng:126.944},{lat:lat-.004,lng:126.936}],straightKm:1,anchors:roles.map((role,i)=>({id:`${code}-${role}`,role,name:`${name} 모의 아파트 ${i+1}`,address:`서울 서대문구 ${name} ${i+1}`,coordinates:{lat:lat+(i-2)*.001,lng:126.94+(i%2)*.001},source:'residential'}))};}
const zA=zone('1141058500','연희동',37.57),zB=zone('1141058000','신촌동',37.56);
function verified(z:Zone,c:Conditions,laundry:number[]):ZoneResult{const anchors=z.anchors.map((a,i)=>{const checks=[ok('destination',22+i,c.maxMinutes!),ok('convenience',2+i%2,5),ok('laundry',laundry[i],c.facilities.find(f=>f.category==='laundry')!.maxWalkMinutes)];return {anchorId:a.id,checks,verdict:anchorVerdict(checks)};});return {zone:z,anchors,status:zoneStatus(anchors),quotaHit:false,checkedAt:new Date().toISOString()};}
async function mock(page:Page){
  // Handlers never throw: a throwing handler can let the request reach the real server (and real TMAP).
  const log={chat:0,candidates:0,verify:[] as Conditions[],lastMessages:[] as string[]};let release:(()=>void)|null=null;
  await page.route('**/api/recommend/chat',async r=>{log.chat++;const msgs=r.request().postDataJSON().messages;
    if(log.chat===1)return r.fulfill({json:{action:'ask',reply:'연세대학교까지 도보 20분을 원하시나요, 대중교통 30분도 괜찮으신가요?',options:['대중교통 30분','도보 20분'],conditions:{...base,mode:null}}});
    log.lastMessages.push(String(msgs.at(-1)?.text));return r.fulfill({json:{action:'search',reply:'연세대학교까지 대중교통 30분, 편의점·세탁소 도보 5분으로 찾을게요.',options:[],conditions:base}});});
  await page.route('**/api/recommend/candidates',r=>{log.candidates++;return r.fulfill({json:{zones:[zA,zB],scanned:12,excluded:3}});});
  await page.route('**/api/recommend/verify',async r=>{const {zone:z,conditions:c}=r.request().postDataJSON();log.verify.push(c);
    if(log.verify.length===5){await new Promise<void>(res=>release=res);}
    const relaxed=c.facilities.find((f:{category:string})=>f.category==='laundry').maxWalkMinutes===10;
    return r.fulfill({json:z.code===zA.code?verified(zA,c,[3,4,4,5,4]):verified(zB,c,relaxed?[6,7,8,9,6]:[4,6,7,3,8])});});
  await page.route('**/api/recommend/explain',r=>r.fulfill({json:{reasons:{[zA.code]:'검증한 기준점 5곳 모두에서 편의점과 세탁소를 도보로 이용할 수 있었습니다.'}}}));
  return {log,release:()=>release?.()};
}
for(const width of [1440,390])test(`MOCK chat: question with options, search, cards, relax only on consent, cancel, map points and preview at ${width}px`,async({page},info)=>{
  await page.setViewportSize({width,height:950});const {log,release}=await mock(page);
  // The separate tab is gone; old links redirect to the map workspace and recommendations run in the fixed AI chat.
  await page.goto('/recommend');await expect(page).toHaveURL(/\/explore$/);await page.goto('/summary');await expect(page.getByRole('tab',{name:'AI 동네 추천'})).toHaveCount(0);
  const chat=page.getByRole('complementary',{name:'AI 동네 챗봇'}),fab=page.getByRole('button',{name:'AI 챗봇 열기'});
  const openChat=async()=>{await expect(async()=>{if(!await chat.isVisible())await fab.click({timeout:2000});await expect(chat).toBeVisible();}).toPass({timeout:10000});};
  const closeChat=async()=>{const close=chat.getByRole('button',{name:'챗봇 닫기'});if(await close.isVisible())await close.click();};
  await openChat();await startRec(page);
  const input=chat.getByLabel('동네 조건 입력');await input.fill('연세대학교까지 30분, 편의점이랑 세탁소 도보 5분인 동네 2곳');await chat.getByRole('button',{name:'보내기',exact:true}).click();
  await expect(chat).toContainText('대중교통 30분도 괜찮으신가요?');expect(log.candidates).toBe(0);
  await chat.getByRole('button',{name:'대중교통 30분'}).click();await expect.poll(()=>log.lastMessages[0]).toBe('대중교통 30분');
  // Cards: 연희동 meets everything; 신촌동 is an alternative with laundry failing at some points.
  const cards=chat.locator('.recommend-card');await expect(cards).toHaveCount(2);await expect(cards.first()).toContainText('서대문구 연희동');await expect(cards.first()).toContainText('조건 충족');
  await expect(cards.first()).toContainText('22~26분');await expect(cards.first()).toContainText('5개 기준점 중 5개에서 조건 충족');await expect(cards.first()).toContainText('검증한 기준점 5곳 모두에서');
  await expect(cards.nth(1)).toContainText('대안 추천');await expect(cards.nth(1)).toContainText('위치에 따라 충족');await expect(cards.nth(1)).toContainText('충족하지 못한 조건: 세탁소 5분 이내 (3곳)');
  await expect(chat.locator('.recommend-conditions')).toContainText('연세대학교 신촌캠퍼스까지 대중교통 30분 이내');
  // The relax question is only a question: nothing is re-run until the user agrees.
  await expect(chat).toContainText('세탁소 조건을 5분에서 10분으로 늘려볼까요?');expect(log.verify).toHaveLength(2);await expect(chat.locator('.recommend-conditions')).toContainText('세탁소 도보 5분');
  // Map: "지도에서 보기" shows the zone polygon + 5 verification points in the existing workspace map area.
  await expect(page.getByTestId('recommend-map')).toHaveCount(0);
  await cards.first().getByRole('button',{name:'지도에서 보기'}).click();await expect(page).toHaveURL(/\/summary$/);
  await expect(page.getByTestId('recommend-map')).toHaveAttribute('data-map-ready','true',{timeout:30000});await expect(page.locator('.recommend-map-banner')).toContainText('서대문구 연희동');
  await expect(page.locator('.anchor-marker')).toHaveCount(5);await expect(page.locator('.anchor-marker[data-verdict=pass]')).toHaveCount(5);
  await openChat();await cards.nth(1).getByRole('button',{name:'지도에서 보기'}).click();await expect(page.locator('.anchor-marker[data-verdict=fail]')).toHaveCount(3);
  await page.locator('.anchor-marker[data-verdict=fail]').first().click();const popup=page.getByRole('dialog',{name:'기준점 검증 결과'});await expect(popup).toContainText('세탁소');await expect(popup).toContainText('기준 5분');
  await page.screenshot({path:info.outputPath('recommend-'+width+'.png'),fullPage:true});await popup.getByRole('button',{name:'기준점 결과 닫기'}).click();
  // Tab moves keep the conversation, conditions and the zone map.
  // Switch the detail view (PC: sheet tab; mobile: the sheet was closed for the map, so open it from the info card).
  const stopTab=page.getByRole('tab',{name:'정류장',exact:true});if(await stopTab.isVisible())await stopTab.click();else await page.getByRole('button',{name:/가까운 버스정류장/}).click();
  await expect(page.locator('.anchor-marker[data-verdict=fail]')).toHaveCount(3);
  await openChat();await chat.getByRole('button',{name:/세탁소 10분으로 다시 찾기/}).click();await expect.poll(()=>log.verify.length).toBe(4);expect(log.verify[2].facilities.find(f=>f.category==='laundry')!.maxWalkMinutes).toBe(10);expect(log.verify[2].maxMinutes).toBe(30);
  await expect(chat.locator('.recommend-conditions')).toContainText('세탁소 도보 10분');await expect(cards.nth(1)).toContainText('조건 충족');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  // Back to the house map, then preview: the existing address search receives the zone name; the conversation is kept.
  await closeChat();await page.locator('.recommend-map-banner').getByRole('button',{name:'집 주소 지도로 돌아가기'}).click();await expect(page.getByTestId('recommend-map')).toHaveCount(0);
  await openChat();await cards.first().getByRole('button',{name:'동네 미리보기'}).click();await expect(page.locator('#address-query')).toBeVisible();await expect(page.getByLabel('관심 있는 집 주소, 건물명 또는 지역')).toHaveValue('서울 서대문구 연희동');await page.keyboard.press('Escape');
  await openChat();await expect(cards).toHaveCount(2);await expect(chat.locator('.recommend-conditions')).toContainText('세탁소 도보 10분');
  // Cancel during a search: the run stops and says so; no further zones are verified.
  await chat.getByLabel('동네 조건 입력').fill('다시 찾아 줘');await chat.getByRole('button',{name:'보내기',exact:true}).click();await expect(chat.getByRole('button',{name:'검색 취소'})).toBeVisible();await expect.poll(()=>log.verify.length).toBe(5);
  await chat.getByRole('button',{name:'검색 취소'}).click();release();await expect(chat).toContainText('검색을 취소했습니다.');await expect(chat.getByRole('button',{name:'검색 취소'})).toHaveCount(0);expect(log.verify).toHaveLength(5);
  // Ending the recommendation returns to address Q&A.
  await chat.getByRole('button',{name:'추천 종료'}).click();await expect(page.locator('#ai-recommend-card').getByRole('button',{name:'AI 동네 추천 시작'})).toBeVisible();await expect(chat.getByLabel('AI 챗봇 질문 입력')).toBeVisible();
});

// LIVE: OpenAI + Kakao search + Kakao walking routes.
test('LIVE walk-mode recommendation: real parse, real 행정동 zones and Kakao-verified walking times',async({page},info)=>{
  test.skip(process.env.RUN_RECOMMEND_LIVE!=='1','Opt-in: real OpenAI, Kakao search and Kakao walking route calls');test.setTimeout(300000);
  const verify:ZoneResult[]=[];page.on('response',async r=>{if(r.url().endsWith('/api/recommend/verify')&&r.ok())verify.push(await r.json());});
  await page.setViewportSize({width:1440,height:950});await page.goto('/explore');const chat=page.getByRole('complementary',{name:'AI 동네 챗봇'});await startRec(page);
  await chat.getByLabel('동네 조건 입력').fill('연세대학교까지 도보 20분 이내이고 편의점은 도보 5분, 세탁소는 도보 10분 이내인 동네 3곳 추천해 줘');await page.getByRole('button',{name:'보내기',exact:true}).click();
  await expect(page.locator('.recommend-card').first()).toBeVisible({timeout:240000});await expect(page.getByRole('button',{name:'검색 취소'})).toHaveCount(0,{timeout:240000});
  expect(verify.length).toBeGreaterThan(0);
  for(const r of verify)for(const a of r.anchors)for(const c of a.checks)if(c.minutes!==null){expect(['ok','over']).toContain(c.status);expect(c.status==='ok').toBe(c.minutes<=c.limit);}
  const first=page.locator('.recommend-card').first();await first.getByRole('button',{name:'지도에서 보기'}).click();await expect(page.locator('.anchor-marker').first()).toBeVisible();
  await page.screenshot({path:info.outputPath('live-walk.png'),fullPage:true});
  console.log('LIVE_WALK '+JSON.stringify(verify.map(r=>({zone:r.zone.district+' '+r.zone.name,status:r.status,anchors:r.anchors.map(a=>({v:a.verdict,checks:a.checks.map(c=>[c.key,c.status,c.minutes,c.target])}))}))));
});
