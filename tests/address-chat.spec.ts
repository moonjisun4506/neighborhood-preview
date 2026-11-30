import {test,expect,type Page} from '@playwright/test';
import type {AddressRecord} from '../src/lib/demo-data';
import {ungroundedNumbers} from '../src/lib/address-chat.server';
/** Start recommendation inside the existing chat without a separate card. */
async function startRec(page:Page){const open=page.getByRole('button',{name:'AI 챗봇 열기'});if(await open.isVisible())await open.click();await page.getByRole('complementary',{name:'AI 동네 챗봇'}).locator('.chat-recommend-start').click();}

const houses:AddressRecord[]=[{id:'chat-a',label:'챗봇 집 A',address:'챗봇 집 A 주소',source:'kakao',coordinates:{lat:37.55,lng:126.91}},{id:'chat-b',label:'챗봇 집 B',address:'챗봇 집 B 주소',source:'kakao',coordinates:{lat:37.57,lng:126.98}}];
type Sent={request:{addresses:AddressRecord[]};messages:{role:string;text:string}[]};
async function setup(page:Page,sent:Sent[]){
  await page.addInitScript(houses=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:houses,selectedId:houses[0].id,saved:[],compare:[],notes:{},layers:[],facilityLayerVersion:1,radius:500,destinationLocation:null,commuteDays:20,commuteRoundTrip:true}));},houses);
  await page.route('**/api/locations/search?**',route=>route.fulfill({json:{results:[houses[1]],hasMore:false}}));
  await page.route('**/api/facilities?**',route=>route.fulfill({json:{source:'kakao',category:'convenience',places:[],limited:false}}));
  await page.route('**/api/noise?**',route=>route.fulfill({json:{points:[],warnings:[],period:'테스트',radius:500}}));
  await page.route('**/api/transit/nearby?**',route=>route.fulfill({status:503,json:{error:'테스트'}}));
  await page.route('**/api/routes/**',route=>route.abort());// no real Kakao route calls in these UI tests
  await page.route('**/api/ai/chat',async route=>{const body=route.request().postDataJSON() as Sent;sent.push(body);const a=body.request.addresses[0];return route.fulfill({json:{reply:`${a.label} 기준 모의 답변입니다.`,sources:[{id:'e1',text:'모의 근거',source:'모의 출처'}],addressId:a.id}});});
}

test('numbers not present in evidence or the question are flagged',()=>{
  expect(ungroundedNumbers('편의점은 직선 약 120m, 월세 중앙값 55만원입니다.',['편의점 직선 약 120m','월세 중앙값 55만원'])).toEqual([]);
  expect(ungroundedNumbers('월 교통비는 62,000원입니다.',['월 20일 왕복 교통비 62,000원'])).toEqual([]);
  expect(ungroundedNumbers('평균 월세는 70만원입니다.',['월세 중앙값 55만원'])).toEqual(['70']);
});

test('PC: chat stays beside every tab and keeps history and draft; address change is marked',async({page})=>{
  const sent:Sent[]=[];await setup(page,sent);await page.setViewportSize({width:1440,height:900});
  await page.goto('/explore');const chat=page.getByRole('complementary',{name:'AI 동네 챗봇'});
  await expect(chat).toBeVisible();await expect(page.getByRole('button',{name:'AI 챗봇 열기'})).toBeHidden();
  await expect(chat).toContainText('챗봇 집 A 주소');
  await chat.getByLabel('AI 챗봇 질문 입력').fill('편의점 가까워?');await chat.getByRole('button',{name:'질문 보내기'}).click();
  await expect(chat).toContainText('챗봇 집 A 기준 모의 답변입니다.');
  await chat.getByLabel('AI 챗봇 질문 입력').fill('작성 중인 질문');
  // Detail-sheet tabs of the main window, then a client-side page change and back: history and draft stay.
  for(const name of ['월세','교통','치안']){
    await page.getByRole('tab',{name,exact:true}).click();
    await expect(chat).toBeVisible();await expect(chat).toContainText('챗봇 집 A 기준 모의 답변입니다.');await expect(chat.getByLabel('AI 챗봇 질문 입력')).toHaveValue('작성 중인 질문');
  }
  await page.getByRole('link',{name:/저장한 집/}).first().click();await expect(page).toHaveURL('/saved');await expect(chat).toBeHidden();
  await page.getByRole('link',{name:/미리보기.zip/}).first().click();await expect(page).toHaveURL('/');
  await expect(chat).toContainText('챗봇 집 A 기준 모의 답변입니다.');await expect(chat.getByLabel('AI 챗봇 질문 입력')).toHaveValue('작성 중인 질문');
  await page.locator('.mb-home-btn').click();await page.locator('#address-query').fill('챗봇 집 B');await page.locator('#address-query').press('Enter');await page.locator('.address-option').first().click();
  await expect(chat).toContainText('챗봇 집 B 주소');await expect(chat.locator('.chat-notice')).toContainText('새 주소의 조회 자료로만');
  await chat.getByLabel('AI 챗봇 질문 입력').fill('월세는?');await chat.getByRole('button',{name:'질문 보내기'}).click();
  await expect(chat).toContainText('챗봇 집 B 기준 모의 답변입니다.');
  const last=sent.at(-1)!;expect(last.request.addresses[0].id).toBe('chat-b');expect(last.messages).toEqual([{role:'user',text:'월세는?'}]);
  await expect(chat).toContainText('챗봇 집 A 기준 모의 답변입니다.');
});

test('mobile: map first, floating button opens the chat and closing keeps the conversation',async({page})=>{
  const sent:Sent[]=[];await setup(page,sent);await page.setViewportSize({width:390,height:844});
  await page.goto('/explore');const chat=page.getByRole('complementary',{name:'AI 동네 챗봇'});
  await expect(page.locator('.address-map')).toBeVisible();await expect(chat).toBeHidden();
  await page.getByRole('button',{name:'AI 챗봇 열기'}).click();await expect(chat).toBeVisible();
  await chat.getByLabel('AI 챗봇 질문 입력').fill('소음은?');await chat.getByRole('button',{name:'질문 보내기'}).click();
  await expect(chat).toContainText('챗봇 집 A 기준 모의 답변입니다.');
  await chat.getByRole('button',{name:'챗봇 닫기'}).click();await expect(chat).toBeHidden();
  await page.getByRole('button',{name:'AI 챗봇 열기'}).click();await expect(chat).toContainText('챗봇 집 A 기준 모의 답변입니다.');
});

// --- AI 동네 추천 inside the fixed chat: same session as the 추천 tab (fixtures only, TMAP blocked) ---
import {anchorVerdict,zoneStatus,type Check,type Conditions,type Zone,type ZoneResult} from '../src/lib/recommend';
const okCheck=(key:Check['key'],minutes:number,limit:number):Check=>({key,required:true,limit,status:minutes<=limit?'ok':'over',minutes,meters:minutes*70,target:'모의 '+key,detail:null});
const recDest={label:'연세대학교 신촌캠퍼스',address:'서울 서대문구 연세로 50',coordinates:{lat:37.5658,lng:126.9386}};
const recBase:Conditions={destination:recDest,destinationQuery:'연세대학교',mode:'transit',maxMinutes:30,destinationRequired:true,facilities:[{category:'convenience',maxWalkMinutes:5,required:true},{category:'laundry',maxWalkMinutes:5,required:true}],count:1,unsupported:[]};
const recZone:Zone=(()=>{const c={lat:37.57,lng:126.94};const roles=['center','north','east','south','west'] as const;return {code:'1141058500',name:'연희동',district:'서대문구',cells:[c],spacing:800,centroid:c,hull:[{lat:37.574,lng:126.936},{lat:37.574,lng:126.944},{lat:37.566,lng:126.944},{lat:37.566,lng:126.936}],straightKm:1,anchors:roles.map((role,i)=>({id:`z-${role}`,role,name:`연희동 모의 ${i+1}`,address:`서울 서대문구 연희동 ${i+1}`,coordinates:{lat:37.57+(i-2)*.001,lng:126.94},source:'residential'}))};})();
const recResult=():ZoneResult=>{const anchors=recZone.anchors.map(a=>{const checks=[okCheck('destination',22,30),okCheck('convenience',3,5),okCheck('laundry',4,5)];return {anchorId:a.id,checks,verdict:anchorVerdict(checks)};});return {zone:recZone,anchors,status:zoneStatus(anchors),quotaHit:false,checkedAt:new Date().toISOString()};};
async function mockRecommend(page:Page){
  const log={chat:[] as string[],candidates:0,verify:0};
  await page.route('**/api/routes/**',r=>r.abort());
  await page.route('**/api/recommend/chat',r=>{const msgs=r.request().postDataJSON().messages;log.chat.push(String(msgs.at(-1)?.text));
    return r.fulfill({json:log.chat.length===1?{action:'ask',reply:'대중교통 30분도 괜찮으신가요?',options:['대중교통 30분'],conditions:{...recBase,mode:null}}:{action:'search',reply:'조건으로 찾을게요.',options:[],conditions:recBase}});});
  await page.route('**/api/recommend/candidates',r=>{log.candidates++;return r.fulfill({json:{zones:[recZone],scanned:5,excluded:0}});});
  await page.route('**/api/recommend/verify',r=>{log.verify++;return r.fulfill({json:recResult()});});
  await page.route('**/api/recommend/explain',r=>r.fulfill({json:{reasons:{}}}));
  return log;
}

test('PC: recommendation starts from the guide card, survives tab changes, shows the zone in the workspace map and ends back to address Q&A',async({page})=>{
  const sent:Sent[]=[];await setup(page,sent);const log=await mockRecommend(page);await page.setViewportSize({width:1440,height:900});
  await page.goto('/explore');const chat=page.getByRole('complementary',{name:'AI 동네 챗봇'});
  await expect(page.locator('#ai-recommend-card')).toHaveCount(0);await expect(chat.locator('.chat-recommend-start')).toContainText('나에게 맞는 동네 찾기');
  await startRec(page);await expect(chat).toContainText('AI 동네 추천 중');
  await chat.getByLabel('동네 조건 입력').fill('연세대학교까지 30분, 편의점·세탁소 도보 5분');await chat.getByRole('button',{name:'보내기'}).click();
  await expect(chat).toContainText('대중교통 30분도 괜찮으신가요?');expect(log.candidates).toBe(0);
  await page.getByRole('tab',{name:'교통',exact:true}).click();
  await expect(chat).toContainText('대중교통 30분도 괜찮으신가요?');await expect(chat.locator('.recommend-conditions')).toContainText('편의점');
  await chat.getByRole('button',{name:'대중교통 30분'}).click();
  const card=chat.locator('.recommend-card');await expect(card).toHaveCount(1);await expect(card).toContainText('서대문구 연희동');expect(log.verify).toBe(1);
  // No separate tab: the zone is shown in the current workspace map area and the chat keeps the conversation.
  await card.getByRole('button',{name:'지도에서 보기'}).click();await expect(page).toHaveURL('/explore');
  await expect(page.locator('.recommend-map-banner')).toContainText('서대문구 연희동');await expect(page.locator('.anchor-marker')).toHaveCount(5);await expect(chat).toContainText('대중교통 30분도 괜찮으신가요?');
  await page.getByRole('tab',{name:'생활편의',exact:true}).click();await expect(page.locator('.anchor-marker')).toHaveCount(5);
  await chat.getByRole('button',{name:'추천 종료'}).click();await expect(page.locator('.recommend-map-banner')).toHaveCount(0);await expect(page.locator('.address-map').first()).toBeVisible();
  await expect(chat.locator('.chat-recommend-start')).toBeVisible();
  await chat.getByLabel('AI 챗봇 질문 입력').fill('편의점 가까워?');await chat.getByRole('button',{name:'질문 보내기'}).click();
  await expect(chat).toContainText('챗봇 집 A 기준 모의 답변입니다.');
  expect(sent.at(-1)!.messages).toEqual([{role:'user',text:'편의점 가까워?'}]);expect(sent.at(-1)!.request.addresses[0].id).toBe('chat-a');
  await startRec(page);await expect(chat.locator('.recommend-card')).toContainText('서대문구 연희동');
});

test('a recommendation request typed into the general chat goes to the recommend flow, not address Q&A',async({page})=>{
  const sent:Sent[]=[];await setup(page,sent);const log=await mockRecommend(page);await page.setViewportSize({width:1440,height:900});
  await page.goto('/transport');const chat=page.getByRole('complementary',{name:'AI 동네 챗봇'});
  await chat.getByLabel('AI 챗봇 질문 입력').fill('학교까지 5km 이내이고 편의점과 세탁소가 가까운 동네 추천해 줘');await chat.getByRole('button',{name:'질문 보내기'}).click();
  await expect(chat).toContainText('AI 동네 추천 중');await expect(chat).toContainText('대중교통 30분도 괜찮으신가요?');
  expect(log.chat).toEqual(['학교까지 5km 이내이고 편의점과 세탁소가 가까운 동네 추천해 줘']);expect(sent).toHaveLength(0);
});

test('mobile: the floating chat runs the same recommendation and keeps it after closing',async({page})=>{
  const sent:Sent[]=[];await setup(page,sent);await mockRecommend(page);await page.setViewportSize({width:390,height:844});
  await page.goto('/explore');await page.getByRole('button',{name:'AI 챗봇 열기'}).click();const chat=page.getByRole('complementary',{name:'AI 동네 챗봇'});
  await startRec(page);await chat.getByLabel('동네 조건 입력').fill('연세대 근처 동네');await chat.getByRole('button',{name:'보내기'}).click();
  await expect(chat).toContainText('대중교통 30분도 괜찮으신가요?');
  await chat.getByRole('button',{name:'챗봇 닫기'}).click();await page.getByRole('button',{name:'AI 챗봇 열기'}).click();
  await expect(chat).toContainText('대중교통 30분도 괜찮으신가요?');await expect(chat).toContainText('AI 동네 추천 중');
});

for(const [width,height] of [[1440,900],[390,844]] as const)test(`one bottom input for chat and 동네 추천: same place in both modes, only the conversation scrolls at ${width}px`,async({page})=>{
  const sent:Sent[]=[];await setup(page,sent);await mockRecommend(page);await page.setViewportSize({width,height});
  await page.goto('/explore');const open=page.getByRole('button',{name:'AI 챗봇 열기'});if(await open.isVisible())await open.click();
  const chat=page.getByRole('complementary',{name:'AI 동네 챗봇'}),form=chat.locator('form.chat-input'),box=async()=>(await form.boundingBox())!;
  await expect(form).toHaveCount(1);const general=await box();
  const dock=(await chat.boundingBox())!;expect(dock.y+dock.height-(general.y+general.height)).toBeLessThan(40);// at the bottom (only the short footnote below)
  for(let i=0;i<6;i++){await chat.getByLabel('AI 챗봇 질문 입력').fill('질문 '+i+' 편의점 가까워?');await chat.getByRole('button',{name:'질문 보내기'}).click();await expect(chat.locator('.chat-assistant')).toHaveCount(i+1);}
  expect(await chat.locator('.chat-log').evaluate(n=>n.scrollHeight>n.clientHeight)).toBe(true);// long conversation scrolls inside the log
  expect(Math.abs((await box()).y-general.y)).toBeLessThanOrEqual(1);
  await startRec(page);await expect(chat).toContainText('AI 동네 추천 중');
  await expect(form).toHaveCount(1);const input=chat.getByLabel('동네 조건 입력');await expect(input).toHaveAttribute('placeholder','지역·시설 조건을 입력해 주세요');
  expect(Math.abs((await box()).y-general.y)).toBeLessThanOrEqual(1);// switching modes does not move the input
  await expect(chat.locator('.chat-recommend form, .recommend-input')).toHaveCount(0);// no second input in the middle of the conversation
  await input.fill('연세대 근처 동네');await chat.getByRole('button',{name:'보내기',exact:true}).click();await expect(chat).toContainText('대중교통 30분도 괜찮으신가요?');
  await expect(input).toHaveValue('');expect(Math.abs((await box()).y-general.y)).toBeLessThanOrEqual(1);
  await chat.getByRole('button',{name:'추천 종료'}).click();await expect(chat.getByLabel('AI 챗봇 질문 입력')).toHaveAttribute('placeholder','이 동네에 대해 물어보세요');expect(Math.abs((await box()).y-general.y)).toBeLessThanOrEqual(1);
  if(width<1100){// mobile keyboard: the panel is lifted by the keyboard height so the input stays visible
    await page.locator('.col-ai').evaluate(n=>(n as HTMLElement).style.setProperty('--kb-inset','320px'));
    const lifted=await box();expect(lifted.y+lifted.height).toBeLessThanOrEqual(height-320);expect(lifted.y).toBeGreaterThan(60);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
