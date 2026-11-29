import {test,expect,type Page} from '@playwright/test';
import {anchorVerdict,conditionText,emptyConditions,zoneStatus,type Check,type Conditions,type Zone,type ZoneResult} from '../src/lib/recommend';
import {verifyZone} from '../src/lib/recommend.server';
import {ready,validConditions} from '../src/lib/recommend-route.server';
import {chatTurn} from '../src/lib/recommend-ai.server';
/** The AI 동네 추천 card is folded by default: unfold it if needed, then start the recommendation in the chat. */
async function startRec(page:Page){const head=page.locator('#ai-recommend-card .ai-fold-head');if(await head.getAttribute('aria-expanded')!=='true')await head.click();await page.locator('#ai-recommend-card').getByRole('button',{name:'AI 동네 추천 시작'}).click();}

// MOCK only: no provider is called. Distance conditions are straight-line checks on coordinates.
const dest={label:'모의 학교',address:'서울 모의구 학교로 1',coordinates:{lat:37.56,lng:126.94}};
const distanceOnly:Conditions={...emptyConditions,destination:dest,destinationQuery:'모의 학교',maxKm:1,count:1};
function zone():Zone{const c={lat:37.565,lng:126.94};const roles=['center','north','east','south','west'] as const;
  // Anchors ~0.56km, 0.67km, 0.9km, 1.45km and 0.9km from the destination.
  const points=[{lat:37.565,lng:126.94},{lat:37.566,lng:126.94},{lat:37.565,lng:126.947},{lat:37.573,lng:126.94},{lat:37.565,lng:126.933}];
  return {code:'1100000001',name:'모의동',district:'모의구',cells:[c],spacing:700,centroid:c,hull:[c],straightKm:.6,anchors:roles.map((role,i)=>({id:'a-'+role,role,name:'기준점 '+i,address:'주소 '+i,coordinates:points[i],source:'grid'}))};}

test('distance-only conditions are searchable without a travel mode and validate km bounds',()=>{
  expect(ready(distanceOnly)).toBe(true);expect(validConditions(distanceOnly)).toBe(true);
  expect(ready({...distanceOnly,maxKm:null})).toBe(false);
  expect(validConditions({...distanceOnly,maxKm:50})).toBe(false);
  expect(validConditions({...distanceOnly,maxKm:undefined})).toBe(true);// older sessions without the field
  expect(conditionText(distanceOnly)).toEqual(['모의 학교에서 직선거리 1km 이내']);
  expect(conditionText({...distanceOnly,mode:'transit',maxMinutes:30})).toEqual(['모의 학교에서 직선거리 1km 이내','모의 학교까지 대중교통 30분 이내']);
});

test('distance is checked on coordinates per anchor with zero route/API calls when no facility is requested',async()=>{
  const original=globalThis.fetch;let calls=0;globalThis.fetch=(async()=>{calls++;throw new Error('no network in this test');}) as typeof fetch;
  try{
    const r=await verifyZone(zone(),distanceOnly,new AbortController().signal);
    expect(calls).toBe(0);
    for(const a of r.anchors){expect(a.checks).toHaveLength(1);expect(a.checks[0].key).toBe('distance');expect(a.checks[0].minutes).toBeNull();}
    const byId=Object.fromEntries(r.anchors.map(a=>[a.anchorId,a.checks[0]]));
    expect(byId['a-center'].status).toBe('ok');expect(byId['a-south'].status).toBe('over');expect(byId['a-south'].meters).toBeGreaterThan(1000);
    expect(r.status).toBe('partial');
    // Facility checks are skipped (not routed) at points outside the required radius.
    const withFacility=await verifyZone({...zone(),anchors:zone().anchors.filter(a=>a.role==='south')},{...distanceOnly,facilities:[{category:'convenience',maxWalkMinutes:5,required:true}]},new AbortController().signal);
    expect(calls).toBe(0);expect(withFacility.anchors[0].checks.map(c=>[c.key,c.status])).toEqual([['distance','over'],['convenience','skipped']]);
  }finally{globalThis.fetch=original;}
});

test('a "5km 이내" message keeps the distance even if the AI omits it, and no mode is invented',async()=>{
  const original=globalThis.fetch,key=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='test-key';
  globalThis.fetch=(async()=>new Response(JSON.stringify({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({action:'search',reply:'찾아볼게요.',options:[],destination_query:null,use_saved_destination:true,mode:null,max_minutes:null,max_km:null,destination_required:true,facilities:[{category:'convenience',max_walk_minutes:5,required:true}],unsupported:[],count:3})}]}]}))) as typeof fetch;
  try{
    const turn=await chatTurn([{role:'user',text:'학교에서 5km 이내이고 편의점이 가까운 동네 추천해 줘'}],emptyConditions,{label:'등록 학교',address:'서울 등록구'});
    expect(turn.conditions.maxKm).toBe(5);expect(turn.conditions.mode).toBeNull();expect(turn.conditions.maxMinutes).toBeNull();expect(turn.useSavedDestination).toBe(true);
    const m=await chatTurn([{role:'user',text:'학교에서 800m 안'}],emptyConditions,null);expect(m.conditions.maxKm).toBe(.8);
  }finally{globalThis.fetch=original;process.env.OPENAI_API_KEY=key;}
});

const ok=(key:Check['key'],minutes:number|null,limit:number,meters:number|null=null):Check=>({key,required:true,limit,status:(key==='distance'?meters!<=limit:minutes!<=limit)?'ok':'over',minutes,meters,target:'모의',detail:null});
const result=():ZoneResult=>{const z=zone();const anchors=z.anchors.map((a,i)=>{const checks=[ok('distance',null,5000,1200+i*300),ok('convenience',3,5)];return {anchorId:a.id,checks,verdict:anchorVerdict(checks)};});return {zone:{...z,straightKm:1.2},anchors,status:zoneStatus(anchors),quotaHit:false,checkedAt:new Date().toISOString()};};
for(const where of ['explore','transport'] as const)test(`UI (chat on /${where}): distance search shows straight-line km and never asks for a travel mode`,async({page})=>{
  await page.setViewportSize({width:1440,height:900});await page.route('**/api/routes/**',r=>r.abort());
  const log={chat:0,candidates:[] as Conditions[]};
  await page.route('**/api/recommend/chat',r=>{log.chat++;return r.fulfill({json:{action:'search',reply:'모의 학교에서 직선거리 5km 이내 동네를 찾아볼게요.',options:[],conditions:{...distanceOnly,maxKm:5,facilities:[{category:'convenience',maxWalkMinutes:5,required:true}]}}});});
  await page.route('**/api/recommend/candidates',r=>{log.candidates.push(r.request().postDataJSON().conditions);return r.fulfill({json:{zones:[zone()],scanned:3,excluded:0}});});
  await page.route('**/api/recommend/verify',r=>r.fulfill({json:result()}));
  await page.route('**/api/recommend/explain',r=>r.fulfill({json:{reasons:{}}}));
  await page.goto('/'+where);
  const root=page.getByRole('complementary',{name:'AI 동네 챗봇'});
  await startRec(page);
  await root.getByLabel('동네 조건 입력').fill('학교에서 5km 이내이고 편의점이 가까운 동네');await root.getByRole('button',{name:'보내기',exact:true}).click();
  const scope=root;const card=scope.locator('.recommend-card');
  await expect(card).toHaveCount(1);await expect(card).toContainText('주요 장소(모의 학교)에서 직선거리 약 1.2km');
  await expect(card).toContainText('모의 학교에서 직선거리 (5km 이내)');await expect(card).toContainText('1.2km~2.4km (5곳 확인)');
  await expect(card).not.toContainText('대중교통');await expect(scope.locator('.recommend-conditions')).toContainText('모의 학교에서 직선거리 5km 이내');
  await expect(scope.locator('.recommend-conditions')).not.toContainText('이동수단 미정');
  expect(log.chat).toBe(1);expect(log.candidates[0].maxKm).toBe(5);expect(log.candidates[0].mode).toBeNull();
});
