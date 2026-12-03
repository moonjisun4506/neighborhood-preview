import {installMockMap} from './helpers/mock-map';
installMockMap();
import {test,expect} from '@playwright/test';
import {oneLineSummary} from '../src/lib/one-line-summary.server';
import {anchorVerdict,zoneStatus,type Zone,type Conditions,type Check,type ZoneResult} from '../src/lib/recommend';
const mapSdk=`(()=>{class LatLng{constructor(lat,lng){this.lat=lat;this.lng=lng;}getLat(){return this.lat;}getLng(){return this.lng;}}class Map{constructor(root,o){this.root=root;this.center=o.center;this.level=o.level;}getCenter(){return this.center;}setCenter(p){this.center=p;}panTo(p){this.center=p;}getLevel(){return this.level;}setLevel(n){this.level=n;}setBounds(){}relayout(){}getProjection(){return{pointFromCoords:()=>({x:100,y:100}),containerPointFromCoords:()=>({x:100,y:100}),coordsFromContainerPoint:()=>this.center}}}class CustomOverlay{constructor(o){this.content=o.content;this.setMap(o.map);}setMap(map){this.content.remove();if(map){const i=map.root.childElementCount;Object.assign(this.content.style,{position:'absolute',left:(40+i%3*65)+'px',top:(40+Math.floor(i/3)*65)+'px'});map.root.append(this.content);}}}window.kakao={maps:{load:cb=>cb(),Map,LatLng,CustomOverlay,LatLngBounds:class{extend(){}},event:{addListener(){},removeListener(){}}}};})();`;
const home={id:'ai-home',label:'집',address:'검증 주소',source:'kakao',coordinates:{lat:37.55,lng:126.91}};
const destination={label:'학교',address:'검증 학교 주소',coordinates:{lat:37.57,lng:126.94}};
const conditions:Conditions={destination,destinationQuery:'학교',mode:'transit',maxMinutes:30,destinationRequired:true,facilities:[{category:'convenience',maxWalkMinutes:8,required:true}],count:3,unsupported:[]};
const zones:Zone[]=Array.from({length:4},(_,i)=>({code:'11410585'+i+'0',name:'검증동'+i,district:'서대문구',cells:[destination.coordinates],spacing:800,centroid:destination.coordinates,hull:[destination.coordinates],straightKm:1,anchors:(['center','north','east','south','west'] as const).map((role,j)=>({id:`a${i}-${j}`,role,name:'검증 기준점'+j,address:'검증 주소',coordinates:destination.coordinates,source:'residential'}))}));
const result=(zone:Zone):ZoneResult=>{const anchors=zone.anchors.map(a=>{const checks:Check[]=[{key:'destination',required:true,limit:30,status:'ok',minutes:24,meters:null,target:'학교',detail:null},{key:'convenience',required:true,limit:8,status:'ok',minutes:4,meters:260,target:'편의점',detail:null}];return {anchorId:a.id,checks,verdict:anchorVerdict(checks)};});return {zone,anchors,status:zoneStatus(anchors),quotaHit:false,checkedAt:new Date().toISOString()};};
for(const width of [1440,390])test(`MOCK integrated chat, three recommendation candidates, map return and one unified chatbot at ${width}px`,async({page},info)=>{
  await page.setViewportSize({width,height:1000});await page.addInitScript({content:mapSdk});
  await page.addInitScript(home=>localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[home],selectedId:home.id,layers:[],facilityLayerVersion:1,radius:500})),home);
  await page.route('https://**/*',r=>r.abort());await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'MOCK off'}}));await page.route('**/api/saved',r=>r.fulfill({json:{entries:[]}}));
  let recommendations=0,verifications=0,questions=0,summaries=0;
  await page.route('**/api/ai/chat',r=>{questions++;return r.fulfill({json:{reply:'확인된 도보 경로는 도보 4분 · 260m예요.',sources:[{id:'walk',text:'도보 4분 · 260m',source:'TMAP 확인된 도보 경로'}]}});});
  await page.route('**/api/ai/summary',async r=>{summaries++;const input=r.request().postDataJSON();expect(input.summaryStyle).toBe('oneLine');const summary=await oneLineSummary('s',input,[{id:'walk',section:'facilities',text:'편의점 실제 도보 4분',source:'TMAP 확인된 도보 경로',summaryFacts:[{kind:'walk',label:'편의점',minutes:4,feature:'facility'}]}]);await r.fulfill({json:{summary}});});
  await page.route('**/api/recommend/chat',r=>{recommendations++;return r.fulfill({json:{action:'search',reply:'입력한 조건으로 찾을게요.',options:[],conditions}});});
  await page.route('**/api/recommend/candidates',r=>r.fulfill({json:{zones,scanned:4,excluded:0}}));await page.route('**/api/recommend/verify',r=>{verifications++;return r.fulfill({json:result(r.request().postDataJSON().zone)});});await page.route('**/api/recommend/explain',r=>r.fulfill({json:{reasons:{}}}));
  await page.goto('/');if(width<1100)await page.getByRole('button',{name:'AI 챗봇 열기'}).click();const chat=page.getByRole('complementary',{name:'AI 동네 챗봇'});
  await expect(page.locator('#ai-recommend-card')).toHaveCount(0);await expect(chat.locator('.chat-recommend-start')).toContainText('학교·직장 거리');expect(recommendations).toBe(0);expect(verifications).toBe(0);expect(summaries).toBe(0);
  await expect(page.locator('#ai-summary-card,.one-line-panel')).toHaveCount(0);await expect(chat.locator('.chat-suggestions button')).toHaveText(['이 동네 장단점 알려줘','가장 가까운 편의점까지 몇 분이야?','이 동네 어떤지 한 줄로 요약해줘']);
  await chat.locator('.chat-recommend-start').click();await expect(chat).toContainText('AI 동네 추천 중');await chat.getByRole('button',{name:'추천 종료',exact:true}).click();
  await chat.getByRole('button',{name:'이 동네 장단점 알려줘',exact:true}).click();await expect(chat).toContainText('도보 4분 · 260m');expect(questions).toBe(1);expect(summaries).toBe(0);
  await chat.locator('.chat-recommend-start').click();await expect(chat).toContainText('AI 동네 추천 중');expect(recommendations).toBe(0);
  await chat.getByLabel('동네 조건 입력').fill('학교까지 30분 이내, 편의점이 가까운 동네 3곳 찾아줘');await chat.getByRole('button',{name:'보내기',exact:true}).click();await expect(chat.locator('.recommend-card')).toHaveCount(3);expect(verifications).toBe(3);
  await chat.locator('.recommend-card').first().getByRole('button',{name:'지도에서 보기',exact:true}).click();await expect(page.locator('.recommend-map-banner')).toContainText('검증동0');await expect(page.locator('.anchor-marker')).toHaveCount(5);
  await page.getByRole('button',{name:'집 주소 지도로 돌아가기',exact:true}).click();await expect(page.locator('.recommend-map-banner')).toHaveCount(0);
  if(width<1100)await page.getByRole('button',{name:'AI 챗봇 열기'}).click();await chat.getByRole('button',{name:'추천 종료',exact:true}).click();
  await chat.getByLabel('AI 챗봇 질문 입력').fill('가장 가까운 편의점까지 도보 몇 분이야?');await chat.getByRole('button',{name:'질문 보내기'}).click();await expect(chat.locator('.chat-assistant').last()).toContainText('도보 4분 · 260m');await expect(chat.locator('.chat-sources summary').last()).toHaveText('근거 1개');expect(questions).toBe(2);expect(recommendations).toBe(1);
  await chat.locator('.chat-recommend-start').click();await expect(chat.locator('.recommend-card')).toHaveCount(3);expect(recommendations).toBe(1);expect(verifications).toBe(3);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await page.screenshot({path:info.outputPath(`ai-integrated-${width}.png`),fullPage:true});
});

for(const width of [1440,390])test(`MOCK compact three starters and one-line question at ${width}px`,async({page},info)=>{
  await page.setViewportSize({width,height:900});await page.addInitScript(home=>localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[home],selectedId:home.id,layers:[],facilityLayerVersion:1,radius:500})),home);
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'MOCK'}}));const calls:string[]=[];
  page.on('request',r=>{if(/\/api\/(ai|recommend)\//.test(r.url()))calls.push(new URL(r.url()).pathname);});
  await page.route('**/api/ai/chat',r=>{expect(r.request().postDataJSON().messages.at(-1).text).toBe('이 동네 어떤지 한 줄로 요약해줘');return r.fulfill({json:{reply:'조회된 편의점은 실제 도보 4분 거리로 확인됐어요.',sources:[{id:'walk',text:'실제 도보 4분',source:'TMAP'}]}});});
  await page.goto('/');if(width<1100)await page.getByRole('button',{name:'AI 챗봇 열기'}).click();const chat=page.getByRole('complementary',{name:'AI 동네 챗봇'});
  await expect(chat.getByRole('button',{name:'동네 추천',exact:true})).toHaveCount(0);await expect(chat.locator('.chat-suggestions button')).toHaveText(['이 동네 장단점 알려줘','가장 가까운 편의점까지 몇 분이야?','이 동네 어떤지 한 줄로 요약해줘']);await expect(chat.locator('.chat-recommend-start strong')).toHaveText('🏡 나에게 맞는 동네 찾기');await expect(chat.locator('.chat-recommend-start span')).toHaveText('학교·직장 거리, 주변 편의시설 등 원하는 조건을 알려주세요.');expect(calls).toEqual([]);
  // Order: chat header → recommendation card → three starters → conversation/input.
  const order=await Promise.all(['.chat-head','.chat-recommend-start','.chat-suggestions','.chat-input'].map(s=>chat.locator(s).first().boundingBox()));for(let i=1;i<order.length;i++)expect(order[i]!.y).toBeGreaterThanOrEqual(order[i-1]!.y+order[i-1]!.height-1);
  const boxes=await chat.locator('.chat-suggestions button').evaluateAll(nodes=>nodes.map(n=>({width:n.getBoundingClientRect().width,scroll:n.scrollWidth,client:n.clientWidth})));expect(boxes.every(b=>b.width>0&&b.scroll<=b.client+1)).toBe(true);expect(await chat.locator('.chat-recommend-start').evaluate(n=>n.getBoundingClientRect().height)).toBeLessThan(105);await page.screenshot({path:info.outputPath(`chat-starters-${width}.png`),fullPage:true});
  await chat.getByRole('button',{name:'이 동네 어떤지 한 줄로 요약해줘',exact:true}).click();await expect(chat.locator('.chat-assistant')).toContainText('실제 도보 4분');await expect(chat.locator('.chat-sources summary')).toHaveText('근거 1개');expect(calls).toEqual(['/api/ai/chat']);
  await chat.locator('.chat-recommend-start').click();await expect(chat).toContainText('AI 동네 추천 중');expect(calls).toEqual(['/api/ai/chat']);
});

for(const width of [1440,390])test(`MOCK walking starter executes directly without summary or recommendation calls at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900});await page.addInitScript(home=>localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[home],selectedId:home.id,layers:[],facilityLayerVersion:1,radius:500})),home);
  await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'MOCK'}}));const calls:string[]=[];
  page.on('request',r=>{if(/\/api\/(ai|recommend)\//.test(r.url()))calls.push(new URL(r.url()).pathname);});
  await page.route('**/api/ai/chat',r=>{expect(r.request().postDataJSON().messages.at(-1).text).toBe('가장 가까운 편의점까지 몇 분이야?');return r.fulfill({json:{reply:'확인된 도보 4분 · 260m예요.',sources:[{id:'walk',text:'실제 도보 경로',source:'TMAP'}]}});});
  await page.goto('/');if(width<1100)await page.getByRole('button',{name:'AI 챗봇 열기'}).click();await expect(page.locator('#ai-summary-card,#ai-recommend-card')).toHaveCount(0);expect(calls).toEqual([]);
  await page.getByRole('button',{name:'가장 가까운 편의점까지 몇 분이야?',exact:true}).click();await expect(page.locator('.chat-assistant')).toContainText('도보 4분 · 260m');expect(calls).toEqual(['/api/ai/chat']);
});
