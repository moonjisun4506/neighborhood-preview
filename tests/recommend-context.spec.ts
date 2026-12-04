import {test,expect} from '@playwright/test';
import {chatTurn} from '../src/lib/recommend-ai.server';
import {alternativeCheck,conditionText,emptyConditions,type Check,type Conditions,type Zone,type ZoneResult} from '../src/lib/recommend';
import {mergeConfirmed,reuseVerification} from '../src/lib/recommend-context';

const destination={label:'테스트 학교',address:'서울',coordinates:{lat:37.56,lng:126.94}};
const base:Conditions={...emptyConditions,destination,destinationQuery:'테스트 학교',maxMinutes:30,facilities:[{category:'convenience',maxWalkMinutes:5,required:true}]};
// Pure/server tests prohibit all network access, including accidental AI calls.
for(const [input,mode] of [['도보 또는 대중교통','either'],['도보 or 대중교통','either'],['둘 다 가능','either'],['도보','walk'],['대중교통','transit']] as const){
  test(`context: ${input} answers the pending mode question without AI`,async()=>{
    const original=globalThis.fetch;globalThis.fetch=async()=>{throw new Error('Unexpected network request');};
    try{
      const turn=await chatTurn([{role:'assistant',text:'도보인가요, 대중교통도 괜찮으신가요?'},{role:'user',text:input}],base,null);
      expect(turn.action).toBe('search');expect(turn.conditions).toEqual({...base,mode});
      expect(conditionText(turn.conditions).join(' ')).toContain(mode==='either'?'도보 또는 대중교통':input);
    }finally{globalThis.fetch=original;}
  });
}

test('context: follow-ups change only the explicit field and keep required conditions',async()=>{
  const original=globalThis.fetch;globalThis.fetch=async()=>{throw new Error('Unexpected network request');};
  try{
    let conditions:Conditions={...base,mode:'walk',maxKm:5};
    const ask=async(text:string)=>{const turn=await chatTurn([{role:'user',text}],conditions,null);expect(turn.action).toBe('search');conditions=turn.conditions;};
    await ask('대중교통으로 30분 이내인 곳도 찾아줘');expect(conditions).toEqual({...base,mode:'transit',maxKm:5});
    await ask('35분까지 괜찮아');expect(conditions.maxMinutes).toBe(35);expect(conditions.facilities).toEqual(base.facilities);
    await ask('편의점은 10분 이내도 괜찮아');expect(conditions.facilities[0]).toEqual({...base.facilities[0],maxWalkMinutes:10});expect(conditions.maxMinutes).toBe(35);
    const before=conditions;await ask('다른 동네도 찾아줘');expect(conditions).toEqual(before);
  }finally{globalThis.fetch=original;}
});

test('context: AI omissions and unrelated changes preserve confirmed conditions',()=>{
  const previous:Conditions={...base,mode:'either',maxKm:5};
  expect(mergeConfirmed(previous,{...emptyConditions,destinationQuery:'잘못 바뀐 학교',mode:'walk',maxMinutes:90},'다른 동네도 찾아줘')).toEqual(previous);
});

test('either: one verified route passes; unknown routes never become verified failures',async()=>{
  const check=(status:Check['status'],minutes:number|null):Check=>({key:'destination',required:true,limit:30,status,minutes,meters:null,target:'테스트 학교',detail:null});
  let transitCalls=0;
  expect((await alternativeCheck(async()=>check('ok',20),async()=>{transitCalls++;return check('ok',25);})).status).toBe('ok');expect(transitCalls).toBe(0);
  expect((await alternativeCheck(async()=>check('over',40),async()=>check('ok',25))).status).toBe('ok');
  expect((await alternativeCheck(async()=>check('unknown',null),async()=>check('over',40))).status).toBe('unknown');
  expect((await alternativeCheck(async()=>check('over',45),async()=>check('over',40))).status).toBe('over');
});

test('MOCK timeline: old results precede follow-up and new results; unchanged search is reused',async({page})=>{
  // Only localhost documents and assets are allowed. Every API is mocked or aborted.
  await page.route('**/*',route=>new URL(route.request().url()).hostname==='localhost'?route.continue():route.abort());
  await page.route('**/api/**',route=>route.abort());
  const zone:Zone={code:'test-dong',name:'검증 동네',district:'테스트구',cells:[destination.coordinates],spacing:800,centroid:destination.coordinates,hull:[],straightKm:1,anchors:[]};
  const result:ZoneResult={zone,anchors:[{anchorId:'test',verdict:'pass',checks:[{key:'destination',required:true,limit:30,status:'ok',minutes:20,meters:null,target:destination.label,detail:'모의 검증'},{key:'convenience',required:true,limit:5,status:'ok',minutes:3,meters:null,target:'모의 편의점',detail:'모의 검증'}]}],status:'met',quotaHit:false,checkedAt:'2026-12-04T00:00:00Z'};
  let candidates=0,verify=0,explain=0;
  await page.route('**/api/recommend/chat',async route=>{
    const body=route.request().postDataJSON();
    const conditions:Conditions={...body.conditions,mode:'transit',maxMinutes:body.messages.at(-1).text.includes('35분')?35:body.conditions.maxMinutes};
    await route.fulfill({json:{action:'search',reply:'대중교통 조건으로 확인합니다.',options:[],conditions}});
  });
  await page.route('**/api/recommend/candidates',route=>{candidates++;return route.fulfill({json:{zones:[zone],scanned:1,excluded:0}});});
  await page.route('**/api/recommend/verify',route=>{verify++;return route.fulfill({json:result});});
  await page.route('**/api/recommend/explain',route=>{explain++;return route.fulfill({json:{reasons:{'test-dong':'모의 검증 자료입니다.'}}});});
  await page.addInitScript(({base,result})=>sessionStorage.setItem('np-recommend-v1',JSON.stringify({messages:[{role:'user',text:'최초 조건'},{role:'assistant',text:'최초 추천 답변'},{role:'assistant',text:'',result:{conditions:{...base,mode:'walk'},shown:[result],reasons:{}}}],conditions:{...base,mode:'walk'},results:[result],reasons:{},selected:'test-dong'})),{base,result});
  await page.goto('/explore');
  const fab=page.getByRole('button',{name:'AI 챗봇 열기'});if(await fab.isVisible())await fab.click();
  await page.locator('.chat-recommend-start').click();
  const chat=page.getByRole('complementary',{name:'AI 동네 챗봇'}),input=chat.getByLabel('동네 조건 입력');
  await expect(chat.locator('.recommend-results')).toHaveCount(1);
  await input.fill('대중교통으로 30분 이내인 곳도 찾아줘');await chat.getByRole('button',{name:'보내기',exact:true}).click();
  await expect(chat.locator('.recommend-results')).toHaveCount(2);
  const order=await chat.locator('.recommend-messages').evaluate(el=>Array.from(el.children).map(child=>child.classList.contains('recommend-results')?'RESULT':child.textContent));
  expect(order[2]).toBe('RESULT');expect(order[3]).toContain('대중교통으로 30분');expect(order.at(-1)).toBe('RESULT');
  await expect(chat.locator('.recommend-conditions')).toContainText('대중교통 30분');
  await expect(chat.locator('.recommend-results').first()).toContainText('도보');
  await expect(chat.locator('.recommend-results').last()).toContainText('대중교통');
  await input.fill('대중교통');await chat.getByRole('button',{name:'보내기',exact:true}).click();
  await expect(chat.locator('.recommend-results')).toHaveCount(3);expect({candidates,verify,explain}).toEqual({candidates:1,verify:1,explain:1});
  const rescored=reuseVerification(result,{...base,mode:'transit'},{...base,mode:'transit',maxMinutes:35},zone);expect(rescored?.anchors[0].checks[0].limit).toBe(35);
  // Preserve evidence when only a limit changes; do not call the route API again.
  await input.fill('35분까지 괜찮아');await chat.getByRole('button',{name:'보내기',exact:true}).click();
  await expect(chat.locator('.recommend-results')).toHaveCount(4);expect(verify).toBe(1);
  await expect(chat.locator('.recommend-conditions')).toContainText('대중교통 35분');
  await expect.poll(()=>chat.locator('.recommend-messages').evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)).toBeLessThan(5);
  await chat.getByRole('button',{name:'새 대화',exact:true}).click();await expect(chat.locator('.recommend-results')).toHaveCount(0);await expect(chat.locator('.recommend-conditions')).toHaveCount(0);
});
