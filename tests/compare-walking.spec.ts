import {test,expect} from '@playwright/test';
import {facilityCategories} from '../src/lib/facilities';
const key=(p:{lat:number;lng:number})=>`${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
const school={id:'compare-school',label:'연세대학교 신촌캠퍼스',address:'검증 학교',source:'kakao',coordinates:{lat:37.62,lng:126.97}};
const iso=()=>new Date().toISOString();
const route=(seconds:number)=>({provider:'tmap',status:'ok',seconds,distanceMeters:seconds,fetchedAt:iso(),expiresAt:new Date(Date.now()+3600000).toISOString()});
for(const width of [1440,390])for(const count of [2,3])test(`MOCK comparison representatives and reactive summary ${count} houses ${width}px`,async({page},info)=>{
  test.setTimeout(90000);
  const houses=Array.from({length:count},(_,i)=>({id:'cmp-'+i,label:'후보 '+String.fromCharCode(65+i),address:'서울 검증 주소 '+i,source:'kakao',coordinates:{lat:37.55+i*.02,lng:126.91+i*.02}}));
  const index=(origin:{lat:number;lng:number})=>houses.findIndex(h=>key(h.coordinates)===key(origin));
  type Target={name:string;kind:string;rank:number};const targets=new Map<string,Target>();
  const place=(i:number,kind:string,rank:number)=>{
    const n=facilityCategories.findIndex(c=>c[0]===kind),d=n<0?(kind==='bus'?.0013:.0015):(n+1)*.0001;
    const coordinates={lat:houses[i].coordinates.lat+d*rank,lng:houses[i].coordinates.lng+(kind==='subway'?-.0002:.0002)*rank};
    const p={id:String.fromCharCode(65+i)+'-'+kind+'-'+rank,name:String.fromCharCode(65+i)+'-'+kind+'-'+rank,coordinates,distanceMeters:rank*100};targets.set(key(coordinates),{name:p.name,kind,rank});return p;
  };
  // Populate a complete, deliberately unsorted response with second/third places that must never be queried.
  const facilities=houses.map((_,i)=>Object.fromEntries(facilityCategories.map(([category])=>[category,[place(i,category,3),place(i,category,2),place(i,category,1)].map(p=>({...p,category,categoryName:category,address:'주소',jibunAddress:''}))])));
  const stations=houses.map((_,i)=>['bus','subway'].flatMap(kind=>[3,2,1].map(rank=>({...place(i,kind,rank),kind,lineName:null,arsId:null}))));
  const walks:{house:number;target:Target}[]=[],cacheTargets:Target[]=[],unknown:string[]=[];let active=0,peak=0,release:()=>void=()=>{};const gate=new Promise<void>(r=>release=r);
  await page.setViewportSize({width,height:850});
  await page.addInitScript(({houses,school})=>{
    localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:houses,selectedId:houses[houses.length-1].id,saved:houses.map(h=>h.id),compare:houses.map(h=>h.id),notes:Object.fromEntries(houses.map(h=>[h.id,'보존할 메모'])),layers:[],facilityLayerVersion:1,radius:500,destinationLocation:school,destination:school.label,commuteDays:20,commuteRoundTrip:true}));
    const seen=new Set<string>();(window as unknown as {cmpSeen:Set<string>}).cmpSeen=seen;const Native=IntersectionObserver;
    window.IntersectionObserver=class extends Native{constructor(callback:IntersectionObserverCallback,options?:IntersectionObserverInit){super((entries,observer)=>{for(const entry of entries)if(entry.isIntersecting&&entry.target.classList.contains('cmp-walk')){const name=entry.target.closest('.cmp-place')?.firstChild?.textContent?.split(' · ')[0];if(name)seen.add(name);}callback(entries,observer);},options);}};
  },{houses,school});
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'MOCK unrelated API blocked'}}));
  await page.route('**/api/saved',r=>r.fulfill({json:{entries:[],account:null}}));
  await page.route('**/api/auth/me',r=>r.fulfill({json:{user:null}}));
  await page.route('**/api/facilities?**',r=>{const p=new URL(r.request().url()).searchParams,i=index({lat:Number(p.get('lat')),lng:Number(p.get('lng'))}),category=p.get('category')!;return r.fulfill({json:{source:'kakao',origin:houses[i].coordinates,radius:2000,category,places:facilities[i][category],limited:false,fetchedAt:iso()}});});
  await page.route('**/api/transit/nearby?**',r=>{const p=new URL(r.request().url()).searchParams,i=index({lat:Number(p.get('lat')),lng:Number(p.get('lng'))});return r.fulfill({json:{provider:'public',origin:houses[i].coordinates,radius:2000,stations:stations[i],fetchedAt:iso()}});});
  await page.route('**/api/routes/transit',r=>{const {origin,destination}=r.request().postDataJSON(),i=index(origin),direction=i===0?{status:'ok',paths:[{id:'out',minutes:59,transfers:1,fare:1650,legs:[{mode:'bus',minutes:59,lines:['검증노선'],startName:null,endName:null,direction:null,wayCode:null}]}]}:{status:'no_route',paths:[]};return r.fulfill({json:{provider:'kakao',origin,destination,outbound:direction,inbound:direction,fetchedAt:iso(),expiresAt:new Date(Date.now()+600000).toISOString()}});});
  await page.route('**/api/rent?**',r=>{const p=new URL(r.request().url()).searchParams,i=index({lat:Number(p.get('lat')),lng:Number(p.get('lng'))});return r.fulfill({json:{region:{code:String(i),name:['관악구','서대문구','마포구'][i]},month:p.get('month'),type:p.get('type'),minDeposit:0,maxDeposit:null,statistics:{medianRent:i===0?50:58+i,meanRent:60,medianDeposit:1000,count:12,smallSample:false},fetchedCount:12,excludedCount:0,retrievedAt:iso()}});});
  await page.route('**/api/noise?**',r=>{const p=new URL(r.request().url()).searchParams;return r.fulfill({json:{origin:{lat:Number(p.get('lat')),lng:Number(p.get('lng'))},radius:1000,points:[],warnings:[],period:'',fetchedAt:iso(),limited:false}});});
  await page.route('**/api/routes/walk/cached',r=>{const {origin,destinations}=r.request().postDataJSON(),i=index(origin);return r.fulfill({json:{results:destinations.map((d:{lat:number;lng:number})=>{
    if(key(d)===key(school.coordinates))return i>0?route(720):null;
    const target=targets.get(key(d));if(target)cacheTargets.push(target);else unknown.push(key(d));return i===0&&target?.rank===1?route(120):null;
  })}});});
  await page.route('**/api/routes/walk',async r=>{const {origin,destination}=r.request().postDataJSON(),i=index(origin),target=targets.get(key(destination));if(!target){unknown.push(key(destination));return r.fulfill({status:502,json:{code:'UPSTREAM',error:'unexpected mock destination'}});}
    walks.push({house:i,target});active++;peak=Math.max(peak,active);if(i===1&&target.kind==='convenience'&&target.rank===1)await gate;
    await new Promise(resolve=>setTimeout(resolve,70));active--;return r.fulfill({json:route(i===1?480:600)});
  });
  await page.goto('/compare');await page.getByRole('button',{name:'같은 조건으로 비교 조회',exact:true}).click();
  const table=page.locator('.comparison-matrix'),life=table.locator('tbody tr').filter({has:page.locator('th',{hasText:'주변 생활시설'})}),transit=table.locator('tbody tr').filter({has:page.locator('th',{hasText:'주변 대중교통'})});
  await expect(life.locator('.cmp-place')).toHaveCount(10*count);await expect(transit.locator('.cmp-place')).toHaveCount(2*count);await expect(life.locator('details')).toHaveCount(0);
  for(const group of facilities)for(const places of Object.values(group))for(const p of places.filter(p=>!p.id.endsWith('-1')))await expect(table.getByText(p.name,{exact:false})).toHaveCount(0);
  const row=(name:string)=>table.locator('.cmp-place').filter({hasText:name});const summary=page.getByRole('region',{name:'AI 집 비교 요약'});
  await row('B-convenience-1').scrollIntoViewIfNeeded();await expect.poll(()=>walks.filter(w=>w.house===1&&w.target.kind==='convenience').length).toBe(1);
  await expect(row('B-convenience-1')).toContainText('도보 확인 중');await expect(summary.locator('.cmp-summary-conclusion')).toContainText('잠정 비교');release();
  for(let i=0;i<count;i++)for(const kind of [...facilityCategories.map(c=>c[0]),'bus','subway']){
    const target=targets.get(key(place(i,kind,1).coordinates))!;await row(target.name).scrollIntoViewIfNeeded();await expect(row(target.name)).toContainText(i===0?'도보 2분':i===1?'도보 8분':'도보 10분');
  }
  await expect(summary.locator('.cmp-summary-conclusion')).not.toContainText('잠정');await expect(summary.locator('.cmp-summary-conclusion')).toContainText('집 A는');const conclusion=summary.locator('.cmp-summary-conclusion');await expect(conclusion.locator('strong')).toHaveText(houses.map((_,i)=>'집 '+String.fromCharCode(65+i)));await expect(conclusion).toHaveCSS('font-weight','400');
  for(let i=0;i<count;i++){const line=conclusion.locator('span').filter({has:page.locator('strong',{hasText:'집 '+String.fromCharCode(65+i)})});await expect(line).toHaveCSS('display','block');await expect(line.locator('strong')).toHaveCSS('font-weight','700');expect((await line.innerText()).match(/유리해요\./g)).toHaveLength(1);if(i>0){await expect(line).toContainText('도보 12분');await expect(line).toContainText('도보 통학 교통비(0원)');}}
  for(const label of ['주변 생활시설 접근성','주변 대중교통 접근성','지역 월세 통계','도보 12분','도보 통학 교통비(0원)'])await expect(summary.locator('.cmp-summary-conclusion')).toContainText(label);
  const commuteLines=summary.locator('[data-summary-key=commute] .cmp-summary-line');for(const label of ['월 통학비','버스','지하철'])await expect(commuteLines.locator('strong',{hasText:label})).toHaveCount(1);
  await expect(commuteLines).toHaveCount(4);await expect(summary.locator('[data-summary-key=commute]')).not.toContainText('주변 대중교통:');
  for(const label of ['버스','지하철'])await expect(commuteLines.filter({has:page.locator('strong',{hasText:label})})).toContainText(count===3?'집 A가 가장 가까워요.':'집 A가 더 가까워요.');
  for(const key of ['commute','facilities','rent']){const lines=summary.locator(`[data-summary-key=${key}] .cmp-summary-line`);await expect(lines.nth(1)).toHaveCSS('margin-top','8px');await expect(lines.locator('br')).toHaveCount(0);}
  for(const key of ['commute','facilities','rent']){const section=summary.locator(`[data-summary-key=${key}]`);expect(await section.locator('.cmp-summary-line').count()).toBeGreaterThan(1);await expect(section.locator('.cmp-summary-line').first()).toHaveCSS('font-weight','400');expect(await section.locator('.cmp-summary-line strong').allTextContents()).not.toEqual(expect.arrayContaining([expect.stringMatching(/집 [ABC] \d/)]));}
  expect(walks).toHaveLength((count-1)*12);expect(walks.filter(w=>w.house===0)).toHaveLength(0);expect(walks.every(w=>w.target.rank===1)).toBe(true);expect(cacheTargets.every(t=>t.rank===1)).toBe(true);expect(unknown).toEqual([]);expect(peak).toBe(2);
  const seen=await page.evaluate(()=>[...(window as unknown as {cmpSeen:Set<string>}).cmpSeen]);for(const w of walks)expect(seen).toContain(w.target.name);
  const keys=walks.map(w=>w.house+':'+w.target.name);expect(new Set(keys).size).toBe(keys.length);
  await expect(table.locator('tbody tr').filter({has:page.locator('th',{hasText:'월세 참고 통계'})}).locator('details')).toHaveCount(count);await expect(table.getByText('메모 보기',{exact:true})).toHaveCount(count);await expect(table.getByText('경로 자세히 보기',{exact:true})).toHaveCount(1);await expect(summary.getByText('ⓘ 요약 근거 보기',{exact:true})).toHaveCount(1);
  const before=walks.length;await page.getByRole('button',{name:'같은 조건으로 비교 조회',exact:true}).click();await expect(life.locator('.cmp-place')).toHaveCount(10*count);
  for(let i=0;i<count;i++)for(const kind of ['convenience','medical','bus','subway']){const target=place(i,kind,1);await row(target.name).scrollIntoViewIfNeeded();await expect(row(target.name)).toContainText(i===0?'도보 2분':i===1?'도보 8분':'도보 10분');}
  await page.waitForTimeout(350);expect(walks).toHaveLength(before);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await info.attach('comparison-walking-counts',{body:JSON.stringify({width,count,liveWalkingRequests:walks.length,cacheOnlyFirstHouseRequests:walks.filter(w=>w.house===0).length,peak,representatives:12*count}),contentType:'application/json'});
  await page.screenshot({path:info.outputPath(`compare-${count}-${width}.png`),fullPage:true});
});


test('MOCK comparison failed representative keeps straight distance and does not compare it with walking time',async({page})=>{
  const homes=[0,1].map(i=>({id:'failed-'+i,label:'실패 검증 '+i,address:'서울 검증 '+i,source:'kakao',coordinates:{lat:37.5+i*.02,lng:126.9}})),calls:number[]=[];
  await page.setViewportSize({width:1440,height:900});await page.addInitScript(homes=>localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:homes,saved:homes.map(h=>h.id),compare:homes.map(h=>h.id),selectedId:homes[0].id,layers:[],notes:{},facilityLayerVersion:1})),homes);
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'MOCK blocked'}}));
  await page.route('**/api/saved',r=>r.fulfill({json:{entries:[],account:null}}));
  await page.route('**/api/facilities?**',r=>{const p=new URL(r.request().url()).searchParams,origin={lat:Number(p.get('lat')),lng:Number(p.get('lng'))};if(p.get('category')!=='convenience')return r.fulfill({status:503,json:{error:'facility unavailable'}});return r.fulfill({json:{source:'kakao',origin,radius:2000,category:'convenience',places:[1,2].map(i=>({id:origin.lat+'-'+i,name:'실패 검증 시설 '+origin.lat+'-'+i,category:'convenience',categoryName:'편의점',coordinates:{lat:origin.lat+.001*i,lng:origin.lng},distanceMeters:111*i}))}});});
  await page.route('**/api/transit/nearby?**',r=>r.fulfill({json:{provider:'public',origin:homes[0].coordinates,radius:2000,stations:[],fetchedAt:iso()}}));
  await page.route('**/api/routes/walk/cached',r=>r.fulfill({json:{results:r.request().postDataJSON().destinations.map(()=>null)}}));
  await page.route('**/api/routes/walk',r=>{const body=r.request().postDataJSON();calls.push(body.origin.lat);return body.origin.lat===homes[0].coordinates.lat?r.fulfill({json:route(120)}):r.fulfill({status:502,json:{code:'UPSTREAM',error:'mock route unavailable'}});});
  await page.goto('/compare');await page.getByRole('button',{name:'같은 조건으로 비교 조회',exact:true}).click();
  const row=page.locator('.comparison-matrix tbody tr').filter({has:page.locator('th',{hasText:'주변 생활시설'})});await row.scrollIntoViewIfNeeded();
  await expect(row.locator('td').nth(0)).toContainText('도보 2분');await expect(row.locator('td').nth(1)).toContainText('직선거리 111m');await expect(row.locator('td').nth(1).getByRole('button',{name:'도보 확인',exact:true})).toHaveCount(0);
  const summary=page.getByRole('region',{name:'AI 집 비교 요약'});await expect(summary.locator('.cmp-summary-conclusion')).not.toContainText('잠정');await expect(summary.locator('.cmp-summary-conclusion')).not.toContainText('유리해요');await expect(summary.locator('[data-summary-key=facilities]')).toContainText('단위가 다른');
  expect(calls).toHaveLength(2);await page.getByRole('button',{name:'같은 조건으로 비교 조회',exact:true}).click();await expect(row.locator('td').nth(1)).toContainText('직선거리 111m');await page.waitForTimeout(300);expect(calls).toHaveLength(2);
});
