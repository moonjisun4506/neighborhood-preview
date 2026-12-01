import {test,expect} from '@playwright/test';

for(const width of [1440,390,320])test(`memo introduction and address-specific edits at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900});
  await page.addInitScript(()=>{
    if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[{id:'memo-a',label:'집 A',address:'서울 집 A',source:'manual',coordinates:null},{id:'memo-b',label:'집 B',address:'서울 집 B',source:'manual',coordinates:null}],selectedId:'memo-a',saved:[],compare:[],notes:{'memo-a':'기존 메모 A','memo-b':'기존 메모 B'},layers:[],radius:500}));
  });
  await page.route('**/api/auth/me',r=>r.fulfill({json:{user:null}}));
  await page.route('**/api/saved',r=>r.fulfill({json:{entries:[]}}));
  await page.route('**/api/ai/**',r=>r.abort());
  await page.route('**/api/locations/search?**',r=>r.fulfill({json:{results:[{id:'memo-b',label:'집 B',address:'서울 집 B',source:'manual',coordinates:null}],hasMore:false}}));
  await page.goto('/');
  const intro=page.getByRole('complementary',{name:'이 동네, 어떤가요? 🏡'});
  await expect(intro).toBeVisible();await expect(intro).toContainText('마음에 드는 점이나 궁금한 점을 메모해 보세요!');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  const bubble=await intro.boundingBox(),button=await page.locator('.map-memo-btn').boundingBox(),map=await page.locator('.address-map').boundingBox();
  expect(bubble!.x).toBeGreaterThanOrEqual(0);expect(bubble!.x+bubble!.width).toBeLessThanOrEqual(button!.x);
  expect(button!.x+button!.width).toBeLessThanOrEqual(width);expect(bubble!.y+bubble!.height).toBeLessThanOrEqual(map!.y);
  expect(Math.abs(bubble!.y+bubble!.height/2-button!.y-button!.height/2)).toBeLessThan(2);
  // Map idle/resize may update mapCenter; saved content must remain unchanged.
  const savedContent=()=>page.evaluate(()=>{const {mapCenter,...data}=JSON.parse(localStorage.getItem('neighborhood-preview-v2')!);return data;});
  const before=await savedContent();
  if(width===390){await page.getByRole('button',{name:'📝 메모',exact:true}).click();await expect(page.locator('#memo-panel')).toBeVisible();await page.getByRole('button',{name:'메모장 닫기'}).click();}
  else await intro.getByRole('button',{name:'메모 안내 닫기'}).click();
  await expect(intro).toBeHidden();
  expect(await savedContent()).toEqual(before);
  await page.reload();await expect(intro).toBeHidden();
  await page.getByRole('button',{name:'📝 메모',exact:true}).click();
  const memo=page.locator('#memo-panel'),input=memo.getByLabel('✏️ 내 메모');
  await expect(input).toHaveValue('기존 메모 A');await expect(memo).toContainText('서울 집 A');
  await expect(memo.getByText('🎯 내 조건')).toHaveCount(0);await expect(memo.getByText('✨ AI가 만든 요약')).toHaveCount(0);
  // Compare CSS pixels without DOMRect floating-point noise at narrow widths.
  expect(Math.round((await input.boundingBox())!.height)).toBeGreaterThanOrEqual(200);
  await input.fill('수정한 메모 A');await expect(memo.getByRole('status')).toHaveText('저장 안 됨');
  await memo.getByRole('button',{name:'메모 저장'}).click();await expect(memo.getByRole('status')).toHaveText('저장됨');
  await memo.getByRole('button',{name:'메모장 닫기'}).click();
  await page.locator('.mb-home-btn').click();await page.getByLabel('관심 있는 집 주소, 건물명 또는 지역').fill('집 B');
  await page.getByRole('button',{name:'검색',exact:true}).click();await page.locator('.address-option').click();
  await page.getByRole('button',{name:'📝 메모',exact:true}).click();
  await expect(input).toHaveValue('기존 메모 B');await input.fill('수정한 메모 B');await memo.getByRole('button',{name:'메모 저장'}).click();await expect(memo.getByRole('status')).toHaveText('저장됨');
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('neighborhood-preview-v2')!).notes)).toMatchObject({'memo-a':'수정한 메모 A','memo-b':'수정한 메모 B'});
  await page.reload();await expect(intro).toBeHidden();await page.getByRole('button',{name:'📝 메모',exact:true}).click();await expect(input).toHaveValue('수정한 메모 B');
  await memo.getByRole('button',{name:'메모장 닫기'}).click();
  if(width<1100)await page.getByRole('button',{name:'AI 챗봇 열기'}).click();
  // AI 요약 is now part of the chatbot: after the memo closes, the chat and its starters stay usable (no separate summary card).
  const chat=page.getByRole('complementary',{name:'AI 동네 챗봇'});await expect(chat).toBeVisible();await expect(page.locator('#ai-summary-card')).toHaveCount(0);
  // These fixture houses are manual records without coordinates: starters are shown but disabled (no answer for an unconfirmed address); the recommendation card still works.
  await expect(chat.locator('.chat-suggestions button')).toHaveCount(3);for(const b of await chat.locator('.chat-suggestions button').all())await expect(b).toBeDisabled();await expect(chat.locator('.chat-recommend-start')).toBeEnabled();
});

test('reuses the existing memo introduction dismissal record',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('neighborhood-preview-memo-intro-v1','seen'));
  await page.route('**/api/auth/me',r=>r.fulfill({json:{user:null}}));await page.route('**/api/saved',r=>r.fulfill({json:{entries:[]}}));
  await page.goto('/');await expect(page.locator('.map-memo-btn')).toBeVisible();await expect(page.locator('.memo-intro')).toHaveCount(0);
  await page.locator('.map-memo-btn').click();await expect(page.locator('#memo-panel')).toBeVisible();
});
