import {installMockMap} from './helpers/mock-map';
installMockMap();
import {test,expect,type Page} from '@playwright/test';
// MOCK only: every /api request is fulfilled here (save box and settings are fixtures; no real DB or external API).
// Existing rule: only saved houses can be in the compare box, so pre-filled compare entries are also saved.
const home={id:'act-home',label:'집',address:'서울특별시 마포구 검증로 1',source:'kakao',coordinates:{lat:37.55,lng:126.91}};
async function setup(page:Page,width:number,compare:string[]=[]){
  await page.setViewportSize({width,height:900});
  const others=compare.filter(id=>id!==home.id).map((id,i)=>({id,label:'비교 '+i,address:'비교 주소 '+i,source:'kakao',coordinates:{lat:37.56+i*.001,lng:126.92}}));
  await page.addInitScript(({home,others,compare})=>{if(!localStorage.getItem('neighborhood-preview-v2'))localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[home,...others],selectedId:home.id,saved:compare,compare,notes:{},layers:[],facilityLayerVersion:1,radius:500}));},{home,others,compare});
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'MOCK off'}}));
  const writes:string[]=[];
  await page.route('**/api/saved',r=>{const m=r.request().method();if(m!=='GET')writes.push(m);return r.fulfill({json:m==='GET'?{entries:[]}:{ok:true}});});
  await page.goto('/');await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-map-ready','true',{timeout:30000});
  return {writes,actions:page.getByRole('group',{name:'선택한 집 저장과 비교'})};
}
for(const width of [1440,390])test(`MOCK map save/compare buttons: short labels, clear pressed state, real count, no clipping at ${width}px`,async({page})=>{
  const {writes,actions}=await setup(page,width);
  const save=actions.locator('button').nth(0),compare=actions.locator('button').nth(1);
  await expect(save).toHaveText('♡집 저장');await expect(save).toBeEnabled();await expect(save).toHaveAttribute('aria-pressed','false');
  await expect(compare).toHaveText('⚖비교함에 담기');await expect(compare).toHaveAttribute('aria-pressed','false');
  // Same height, a real gap, nothing cut off or overlapping.
  const [a,b]=await Promise.all([save.boundingBox(),compare.boundingBox()]);
  expect(Math.abs(a!.height-b!.height)).toBeLessThanOrEqual(1);expect(b!.x-(a!.x+a!.width)).toBeGreaterThanOrEqual(6);
  for(const button of [save,compare])expect(await button.evaluate(n=>n.scrollWidth<=n.clientWidth+1&&n.scrollHeight<=n.clientHeight+1)).toBe(true);
  const notice=await page.locator('.map-home-actions + .notice-line').boundingBox();expect(notice!.y-(a!.y+a!.height)).toBeGreaterThanOrEqual(8);
  await expect(page.locator('.map-home-actions + .notice-line')).toContainText('출처·조회 한계');
  // Save → 저장됨 (pressed, dark), and back.
  await save.click();await expect(save).toHaveText('♥저장됨');await expect(save).toHaveAttribute('aria-pressed','true');
  expect(await save.evaluate(n=>getComputedStyle(n).backgroundColor)).toBe('rgb(42, 42, 40)');expect(writes).toEqual(['PUT']);
  await save.click();await expect(save).toHaveText('♡집 저장');await expect(save).toHaveAttribute('aria-pressed','false');expect(writes).toEqual(['PUT','DELETE']);
  // Compare → 비교함에 담김 (1/3) using the real count, and back.
  await compare.click();await expect(compare).toHaveText('⚖비교함에 담김 (1/3)');await expect(compare).toHaveAttribute('aria-pressed','true');
  await compare.click();await expect(compare).toHaveText('⚖비교함에 담기');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
test('MOCK compare count uses the real number and the 3-address limit is kept',async({page})=>{
  const {actions}=await setup(page,1440,['c-1','c-2']);
  const compare=actions.locator('button').nth(1);await expect(compare).toHaveText('⚖비교함에 담기');
  await compare.click();await expect(compare).toHaveText('⚖비교함에 담김 (3/3)');
  await page.close();
});
test('MOCK a full compare box (3/3) disables adding another address',async({page})=>{
  const {actions}=await setup(page,390,['c-1','c-2','c-3']);
  const compare=actions.locator('button').nth(1);await expect(compare).toBeDisabled();await expect(compare).toHaveText('⚖비교함에 담기');
});
