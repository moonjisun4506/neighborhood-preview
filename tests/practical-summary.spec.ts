import {expectGroundedFriendly} from './helpers/summary';
import {openHomeSearch,openDetail,closeDetail,openAiSummary,setFacility,setStation,representedIds,selectMarker,chooseHouse} from './helpers/zip-ui';
import {test,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import {addressSummarySections,renderAddressPlan,type AiSummary} from '../src/lib/ai-summary';
import {practicalEvidence,verifiedWalkingGroups} from '../src/lib/practical-evidence.server';
import type {SummaryRequest} from '../src/lib/ai-summary';
import type {TransitRoutes} from '../src/lib/transit';
import type {WalkingRoute} from '../src/lib/kakao-route';
import type {NoiseResult} from '../src/lib/noise';

test('MOCK noise uses nearest coordinates within 1km and never relabels 22h rail measurements',async()=>{
  const address={id:'noise-house',label:'집',address:'테스트 주소',source:'kakao' as const,coordinates:{lat:37.5,lng:127}};
  const input:SummaryRequest={addresses:[address],destination:null,radius:500,days:20,roundTrip:true,month:'202610',type:'sh',min:0,max:null,transit:[]};
  const point={id:'near',kind:'rail' as const,name:'실제 좌표 검증용 모의 측정소',address:'모의 주소',coordinates:{lat:37.501,lng:127},distanceMeters:9000,measuredPeriod:'2025년 4분기',metrics:[{label:'22시 측정값',db:60}],source:'모의 공식 출처',sourceUrl:'https://example.com/noise'};
  const noise:NoiseResult={origin:address.coordinates,radius:1000,points:[{...point,id:'far',name:'범위 밖 모의 지점',coordinates:{lat:37.52,lng:127},distanceMeters:1},point],warnings:[],fetchedAt:new Date().toISOString(),period:'2025년',limited:false};
  const facts=await practicalEvidence(input,address,[],null,null,noise),text=facts.find(f=>f.section==='noise')!.text;
  expect(text).toContain(point.name);expect(text).toContain(point.measuredPeriod);expect(text).toContain('22시 측정값 60 dB(A)');expect(text).not.toContain('야간 평균');expect(text).not.toContain('범위 밖');
  expect(text).toContain('높고 낮음을 판단하지 않습니다');expect(text).not.toMatch(/높은 편|낮은 편/);// rail: no comparable data
  const compared=await practicalEvidence(input,address,[],null,null,{...noise,points:[{...point,kind:'environment',comparison:{area:'일반',scope:'서울특별시',peers:90,period:'2025년 4분기',day:{level:'high',percent:80}}}]});
  expect(compared.find(f=>f.section==='noise')!.text).toContain('일반지역 공식 측정지점 90곳과 비교하면 주간은 비교적 높은 편(낮은 쪽부터 80% 위치)입니다. 측정지점끼리의 상대 비교이며 이 집의 실제 소음 수준이 아닙니다.');
  noise.points.shift();noise.points[0].coordinates={lat:37.52,lng:127};
  expect((await practicalEvidence(input,address,[],null,null,noise)).find(f=>f.section==='noise')!.text).toContain('측정자료가 없습니다');
});

test('MOCK verified walking buckets use seconds, deduplicate categories and exclude expired cache',()=>{
  const walk=(seconds:number,expired=false):WalkingRoute=>({provider:'kakao',status:'ok',seconds,distanceMeters:100,fetchedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+(expired?-1000:60000)).toISOString()});
  const groups=verifiedWalkingGroups([{label:'편의점',walks:[walk(300),walk(600)]},{label:'약국',walks:[walk(600)]},{label:'세탁소',walks:[walk(601)]},{label:'카페',walks:[walk(60,true),null]}]);
  expect(groups.map(g=>g.entries.map(e=>e.label))).toEqual([['편의점'],['약국'],['세탁소']]);
});

test('MOCK monthly fare requires explicit calculation and matching selected route IDs',async()=>{
  const address={id:'house',label:'집',address:'서울 테스트 주소',source:'kakao' as const,coordinates:{lat:37.5,lng:127}};
  const destination={...address,id:'school',label:'등록 학교'};
  const input:SummaryRequest={addresses:[address],destination,radius:500,days:20,roundTrip:true,month:'202610',type:'sh',min:0,max:null,transit:[]};
  const routes:TransitRoutes={provider:'odsay',origin:address.coordinates,destination:destination.coordinates,fetchedAt:new Date().toISOString(),outbound:{status:'ok',paths:[{id:'out',minutes:35,fare:1500,transfers:1,legs:[]}]},inbound:{status:'ok',paths:[{id:'back',minutes:40,fare:1600,transfers:0,legs:[]}]}};
  const generate=async()=> (await practicalEvidence(input,address,[],null,routes)).filter(f=>f.section==='commute').map(f=>f.text).join(' ');
  expect(await generate()).not.toContain('60,000원');
  input.monthlyCalculation={addressId:address.id,destinationId:destination.id,outboundId:'out',inboundId:'back',days:20};
  expect(await generate()).toContain('60,000원');expect(await generate()).toContain('1,500원 × 2 × 20일');expect(await generate()).toContain('등록 학교');
  input.monthlyCalculation.inboundId='wrong';expect(await generate()).toContain('60,000원');// return route is not needed
  input.monthlyCalculation.outboundId='wrong';expect(await generate()).not.toContain('60,000원');input.monthlyCalculation.outboundId='out';
  input.monthlyCalculation.addressId='old-house';expect(await generate()).not.toContain('60,000원');
});

test('seven cards reject invented facts and keep contract checks short',()=>{
  const facts=Object.keys(addressSummarySections).map((section,i)=>({id:String(i),section:section as keyof typeof addressSummarySections,text:'확인된 자료',source:'주소 카드 · 공식 자료'}));
  const plan=Object.fromEntries(facts.map(f=>[f.section,[f.id]]));
  expect(renderAddressPlan(plan,facts)).toHaveLength(7);
  expect(()=>renderAddressPlan({...plan,facilities:['invented']},facts)).toThrow('근거');
  expect(()=>renderAddressPlan({...plan,checks:['1','2','3']},facts)).toThrow();
});

test('LIVE three Seoul addresses: grounded seven cards, no additional routing, responsive readability',async({page},info)=>{
  test.setTimeout(300000);const report:unknown[]=[];let routes=0,aiRouting=0,lastRouting=0;const pendingRoutes=new Set<unknown>();
  page.on('request',r=>{if(/\/api\/(routes\/(walk|transit)|transit\/routes)/.test(r.url())){routes++;lastRouting=Date.now();pendingRoutes.add(r);}});
  page.on('requestfinished',r=>pendingRoutes.delete(r));page.on('requestfailed',r=>pendingRoutes.delete(r));
  for(const [index,q] of ['서울 중구 세종대로 110','서울 마포구 와우산로 94','서울 송파구 올림픽로 300'].entries()){
    await page.setViewportSize(index===1?{width:390,height:844}:{width:1440,height:1000});
    await page.emulateMedia({colorScheme:index===1?'dark':'light'});
    await page.goto('/');
    await openHomeSearch(page);await page.getByLabel('관심 있는 집 주소, 건물명 또는 지역').fill(q);
    const lookup=page.waitForResponse(r=>r.url().includes('/api/locations/search?'));
    await page.locator('.home-drop').getByRole('button',{name:'검색',exact:true}).click();
    const address=(await (await lookup).json()).results[0];
    await page.locator('.home-drop .address-option').first().click();
    await expect(page.getByTestId('selected-address')).toHaveAttribute('data-address-id',address.id);
    await openAiSummary(page);
    await expect(page.locator('.friendly-part')).toHaveCount(0);
    await openDetail(page,'생활편의');await expect(page.locator('.facility-results [role=status]')).toHaveCount(0);await closeDetail(page);await expect.poll(()=>pendingRoutes.size===0&&Date.now()-lastRouting>500,{timeout:30000}).toBe(true);await openAiSummary(page);const routesBeforeAi=routes;
    const response=page.waitForResponse(r=>r.url().endsWith('/api/ai/summary'),{timeout:160000});
    await page.getByRole('button',{name:'AI 요약하기',exact:true}).click();
    const raw=await response,body=await raw.json();aiRouting+=routes-routesBeforeAi;expect(raw.ok(),body.error).toBe(true);
    const summary:AiSummary=body.summary;
    expect(summary.addressIds).toEqual([address.id]);expectGroundedFriendly(summary);
    const text=summary.sections.flatMap(s=>s.items.map(i=>i.text)).join(' ');
    expect(text).not.toMatch(/안전한 동네|조용한 동네|추천 순위|야간 평균 22/);
    expect(summary.sections.find(s=>s.key==='commute')!.items.map(i=>i.text).join(' ')).not.toMatch(/교통비는 [\d,]+원/);
    await expect(page.locator('.friendly-part')).toHaveCount(6);
    const noiseResponse=await page.request.get('/api/noise',{params:{...address.coordinates,radius:1000}});
    expect(noiseResponse.ok()).toBe(true);const noise=await noiseResponse.json();
    const noiseText=summary.evidence.filter(e=>e.section==='noise').map(e=>e.text).join(' ');
    if(noise.points.length){const nearest=noise.points[0];expect(noiseText).toContain(nearest.name);expect(noiseText).toContain(nearest.measuredPeriod);for(const metric of nearest.metrics)expect(noiseText).toContain(`${metric.label} ${metric.db} dB(A)`);}else expect(noiseText).toContain('측정자료가 없습니다');
    const colors=await page.locator('.friendly-part p').evaluateAll(elements=>elements.map(el=>getComputedStyle(el).color));
    expect(colors.length).toBeGreaterThan(0);expect(colors).not.toContain('rgb(255, 255, 255)');
    if(index===0){
      await page.getByRole('button',{name:'관심 주소에 AI 요약 저장',exact:true}).click();
      await expect(page.getByRole('button',{name:'관심 주소에 요약 저장됨',exact:true})).toBeVisible();
      const stored=await (await page.request.get('/api/saved')).json();
      expect(stored.entries.find((e:{address:{id:string}})=>e.address.id===address.id).ai_summary.addressIds).toEqual([address.id]);
      await page.reload();await expect(page.locator('.friendly-part')).toHaveCount(0);
      const reloaded=await (await page.request.get('/api/saved')).json();
      expect(reloaded.entries.find((e:{address:{id:string}})=>e.address.id===address.id).ai_summary.id).toBe(summary.id);
      expect((await page.request.delete('/api/saved',{headers:{Origin:'http://localhost:3000'},data:{id:address.id}})).ok()).toBe(true);
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    await page.screenshot({path:info.outputPath(`address-${index+1}.png`),fullPage:true});
    report.push({address:address.address,summary});
  }
  expect(aiRouting).toBe(0);await writeFile(info.outputPath('actual-summaries.json'),JSON.stringify(report,null,2));
});
