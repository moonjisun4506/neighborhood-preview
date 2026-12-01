
import {expect,type Page} from '@playwright/test';

/** Navigate the current zip UI through the same controls available to a user. */
export async function openHomeSearch(page:Page){
  const input=page.getByLabel('관심 있는 집 주소, 건물명 또는 지역');
  if(!await input.isVisible())await page.locator('.mb-home-btn').click();
  await expect(input).toBeVisible();
}
export async function chooseHouse(page:Page,query:string){
  await openHomeSearch(page);await page.getByLabel('관심 있는 집 주소, 건물명 또는 지역').fill(query);
  const pending=page.waitForResponse(r=>r.url().includes('/api/locations/search?'));
  await page.locator('.home-drop').getByRole('button',{name:'검색',exact:true}).click();
  const response=await pending;expect(response.ok()).toBe(true);const address=(await response.json()).results[0];
  await page.locator('.home-drop .address-option').first().click();
  await expect(page.getByTestId('selected-address')).toHaveAttribute('data-address-id',address.id);
  return address;
}
export async function openDetail(page:Page,name:'생활편의'|'정류장'|'소음'|'치안'|'월세'|'주요 장소'){
  const chatClose=page.getByRole('button',{name:'챗봇 닫기'});if(await chatClose.isVisible())await chatClose.click();
  const tabs=page.locator('#detail .detail-tabs');
  if(!await tabs.isVisible()){
    const entry:Record<string,string>={'생활편의':'#card-life','정류장':'.near-row[data-kind="bus"]','소음':'#card-noise','치안':'#card-safety','월세':'#card-rent','주요 장소':'.win-plus[aria-label="주요 장소 등록하기"]'};
    await page.locator(entry[name]).click();
  }
  const tab=name==='정류장'?'교통':name;
  await tabs.getByRole('tab',{name:tab,exact:true}).click();
  await expect(tabs.getByRole('tab',{name:tab,exact:true})).toHaveAttribute('aria-selected','true');
}
export async function closeDetail(page:Page){
  if(await page.locator('#detail').getAttribute('aria-hidden')==='false'){
    await page.getByRole('button',{name:'닫고 메인으로'}).click();
    await expect(page.locator('#detail')).toBeHidden();
  }
}
export async function setFacility(page:Page,label:string,on:boolean){
  if((page.viewportSize()?.width??1440)<1100)await closeDetail(page);
  const group=page.getByRole('group',{name:'지도에 보일 종류'});
  if(!await group.getByRole('button',{name:new RegExp('^'+label+' (숨기기|보이기)$')}).isVisible()){
    await group.getByRole('button',{name:'생활',exact:true}).click();
  }
  const button=group.getByRole('button',{name:label+(on?' 보이기':' 숨기기'),exact:true});
  if(await button.count())await button.click();
  await expect(group.getByRole('button',{name:label+(on?' 숨기기':' 보이기'),exact:true})).toHaveAttribute('aria-pressed',String(on));
}
export async function setStation(page:Page,label:'버스정류장'|'지하철역',on:boolean){
  const group=page.getByRole('group',{name:'지도에 보일 종류'});
  if(!await group.getByRole('button',{name:label,exact:true}).isVisible())await group.getByRole('button',{name:'생활',exact:true}).click();
  const button=group.getByRole('button',{name:label,exact:true});
  if(await button.getAttribute('aria-pressed')!==String(on))await button.click();
  await expect(button).toHaveAttribute('aria-pressed',String(on));
}
/** Count the actual places represented by both individual pins and clustered pins. */
export async function representedIds(page:Page,kind:'facility'|'station'='facility',category?:string){
  return page.locator('.facility-map-marker,.transit-map-marker,.map-cluster').evaluateAll((nodes,{kind,category})=>{
    const ids=new Set<string>();
    for(const node of nodes){
      const data=(node as HTMLElement).dataset;
      if(data.members){
        for(const member of JSON.parse(data.members))if(member.kind===kind&&(!category||member.category===category||member.stationKind===category))ids.add(member.id);
      }else if(kind==='facility'&&data.placeId&&(!category||data.category===category))ids.add(data.placeId);
      else if(kind==='station'&&data.stationId&&(!category||data.kind===category))ids.add(data.stationId);
    }
    return [...ids].sort();
  },{kind,category});
}
export async function selectMarker(page:Page,id:string,kind:'facility'|'station'='facility'){
  if((page.viewportSize()?.width??1440)<1100)await closeDetail(page);
  const selector=kind==='facility'?'.facility-map-marker[data-place-id="'+id+'"]':'.transit-map-marker[data-station-id="'+id+'"]';
  for(let attempt=0;attempt<8;attempt++){
    const marker=page.locator(selector);
    if(await marker.count()){await marker.dispatchEvent('click');return marker;}
    const clusters=page.locator('.map-cluster');
    const index=await clusters.evaluateAll((nodes,id)=>nodes.findIndex(node=>JSON.parse((node as HTMLElement).dataset.members??'[]').some((m:{id:string})=>m.id===id)),id);
    if(index>=0)await clusters.nth(index).click();
    await expect.poll(async()=>await marker.count()||await clusters.count(),{timeout:3000}).toBeGreaterThan(0);
    await page.waitForTimeout(500); // The map's existing cluster zoom/spread animation lasts 450ms.
  }
  throw new Error('Marker did not become selectable after expanding its cluster: '+id);
}

export async function openAiSummary(page:Page){
  const head=page.locator('#ai-summary-card .ai-fold-head');
  if(!await head.isVisible())await page.getByRole('button',{name:'AI 챗봇 열기'}).click();
  if(await head.getAttribute('aria-expanded')!=='true')await head.click();
  await expect(page.getByRole('button',{name:'AI 요약하기',exact:true})).toBeVisible();
}
