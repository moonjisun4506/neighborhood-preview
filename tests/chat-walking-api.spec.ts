import {installMockMap} from './helpers/mock-map';
installMockMap();
import {test as base,expect} from '@playwright/test';
import {NextRequest} from 'next/server';
import {POST} from '../src/app/api/ai/chat/route';
import {rentMonths} from '../src/lib/rent';
import {walkingIntent} from '../src/lib/chat-walking';
import {rememberChatWalking,walkingStatus} from '../src/lib/route-client';
// Quota guards deliberately survive requests; keep this test's simulated daily blocks in its own worker.
const test=base.extend<{}, {walkingApiWorker:void}>({walkingApiWorker:[async({},use)=>{await use(undefined);},{scope:'worker',auto:true}]});
// Reproduction address/name, with explicit MOCK coordinates/routes. No live provider/AI calls.
const question='가장 가까운 편의점까지 도보 몇 분이야?';
const origin={lat:37.5658,lng:126.9386},destination={lat:37.56689,lng:126.9386};
const name='이마트24 연대제중학사점';
function request(offset=0){
  const coordinates={lat:origin.lat+offset,lng:origin.lng};
  return new NextRequest('http://localhost/api/ai/chat',{method:'POST',headers:{Origin:'http://localhost','Content-Type':'application/json'},body:JSON.stringify({request:{addresses:[{id:'yonsei-'+offset,label:'집',address:'서울 서대문구 연세로 50',source:'kakao',coordinates}],radius:500,destination:null,days:20,roundTrip:true,month:rentMonths()[0],type:'sh',min:0,max:null,transit:[]},messages:[{role:'assistant',text:`${name}까지 도보 시간이 확인되지 않았습니다. 직선거리 약 121m입니다.`},{role:'user',text:question}]})});
}
test('MOCK actual chat handler: Yonsei question → exact coordinates → Kakao quota → TMAP → fresh AI evidence; cache and failures stay truthful',async()=>{
  const saved={...process.env},real=globalThis.fetch;delete process.env.DATABASE_URL;process.env.KAKAO_REST_API_KEY='mock-kakao';process.env.TMAP_APP_KEY='mock-tmap';process.env.OPENAI_API_KEY='mock-openai';
  const calls:string[]=[],aiEvidence:{id:string;text:string;source:string}[][]=[];let tmapFailure=false,aiStale=false;
  globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=new URL(String(input));
    if(url.pathname.includes('/local/search/')){
      calls.push('facilities');expect(url.searchParams.get('category_group_code')).toBe('CS2');expect(url.searchParams.get('x')).toBe(String(origin.lng));
      const lat=Number(url.searchParams.get('y'));
      return Response.json({meta:{is_end:true},documents:[{id:'yonsei-store',place_name:name,address_name:'서울 서대문구 연세로 50',road_address_name:'서울 서대문구 연세로 50',x:String(destination.lng),y:String(lat+(destination.lat-origin.lat)),category_name:'가정,생활 > 편의점',category_group_code:'CS2',place_url:'http://place.map.kakao.com/12345'}]});
    }
    if(url.pathname.endsWith('/routing/walk')){calls.push('kakao');expect(url.searchParams.get('start_x')).toBe(String(origin.lng));expect(url.searchParams.get('start_y')).toBe(String(origin.lat));expect(Number(url.searchParams.get('end_x'))).toBe(destination.lng);expect(Number(url.searchParams.get('end_y'))).toBeCloseTo(destination.lat,8);return Response.json({code:-10,msg:'API limit exceeded'},{status:429});}
    if(url.hostname==='apis.openapi.sk.com'){
      calls.push('tmap');const body=JSON.parse(init!.body as string);expect(Number(body.startX)).toBe(origin.lng);expect(Number(body.endX)).toBe(destination.lng);expect(Number(body.endY)-Number(body.startY)).toBeCloseTo(destination.lat-origin.lat,8);
      return tmapFailure?Response.json({error:{code:'QUOTA_EXCEEDED',message:'quota exceeded'}},{status:429}):Response.json({features:[{properties:{totalTime:240,totalDistance:260}}]});
    }
    if(url.hostname==='api.openai.com'){
      calls.push('ai');const data=JSON.parse(init!.body as string),facts=JSON.parse(data.input).evidence;aiEvidence.push(facts);
      // The provider can repeat an old sentence: the handler must still return the verified route.
      const answer=aiStale?`${name}까지 도보 시간이 확인되지 않았습니다. 직선거리 약 121m입니다.`:facts.map((f:{text:string})=>f.text).join('\n');
      return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({answer,evidence_ids:[facts[0].id,facts[0].id,facts[0].id]})}]}]});
    }
    throw Error('Unexpected real request blocked: '+url);
  }) as typeof fetch;
  try{
    expect(walkingIntent(question)).toMatchObject({type:'convenience',byWalk:false});
    const response=await POST(request());expect(response.status).toBe(200);const answer=await response.json();
    expect(calls).toEqual(['facilities','kakao','tmap','ai']);expect(answer.reply).toContain('도보 4분 · 260m');expect(answer.reply).not.toMatch(/미확인|확인되지/);
    expect(answer.sources).toHaveLength(1);expect(answer.sources[0].source).toContain('TMAP 확인된 도보 경로');expect(answer.sources[0].source).toContain('https://place.map.kakao.com/12345');
    expect(aiEvidence[0]).toHaveLength(1);expect(aiEvidence[0][0].text).toContain('도보 4분 · 260m');expect(answer.walkingErrors).toEqual([]);
    rememberChatWalking(origin,answer.walkingRoutes);expect(walkingStatus(origin,destination)).toMatchObject({state:'ok',route:{seconds:240,distanceMeters:260}});
    aiStale=true;const cached=await (await POST(request())).json();expect(calls).toEqual(['facilities','kakao','tmap','ai','ai']);expect(cached.reply).toContain('도보 4분 · 260m');expect(cached.reply).not.toContain('확인되지');expect(cached.sources).toHaveLength(1);
    aiStale=false;tmapFailure=true;const failed=await (await POST(request(.00001))).json();
    expect(calls.slice(-3)).toEqual(['facilities','tmap','ai']);expect(failed.reply).toContain('직선거리 약 121m');expect(failed.reply).toContain('도보 API 호출 한도 초과');expect(failed.reply).not.toContain('🚶');expect(failed.walkingErrors).toEqual([{placeId:'yonsei-store',code:'QUOTA'}]);
    const before=calls.filter(c=>c==='tmap').length;await POST(request(.00002));expect(calls.filter(c=>c==='tmap')).toHaveLength(before);
  }finally{
    globalThis.fetch=real;for(const key of ['DATABASE_URL','KAKAO_REST_API_KEY','TMAP_APP_KEY','OPENAI_API_KEY']){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];}
  }
});
for(const width of [1440,390])test(`MOCK Yonsei reproduction renders the real chat handler answer and one route source at ${width}px`,async({page})=>{
  const saved={...process.env},real=globalThis.fetch;delete process.env.DATABASE_URL;process.env.KAKAO_REST_API_KEY='mock-kakao';process.env.TMAP_APP_KEY='mock-tmap';process.env.OPENAI_API_KEY='mock-openai';
  globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=new URL(String(input));
    if(url.pathname.includes('/local/search/'))return Response.json({meta:{is_end:true},documents:[{id:'yonsei-store',place_name:name,address_name:'서울 서대문구 연세로 50',x:String(destination.lng),y:String(destination.lat),category_name:'편의점',category_group_code:'CS2',place_url:'http://place.map.kakao.com/12345'}]});
    if(url.pathname.endsWith('/routing/walk'))return Response.json({code:-10,msg:'API limit exceeded'},{status:429});
    if(url.hostname==='apis.openapi.sk.com')return Response.json({features:[{properties:{totalTime:240,totalDistance:260}}]});
    if(url.hostname==='api.openai.com'){const facts=JSON.parse(JSON.parse(init!.body as string).input).evidence;return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({answer:facts[0].text,evidence_ids:[facts[0].id]})}]}]});}
    throw Error('Unexpected real request blocked: '+url);
  }) as typeof fetch;
  try{
    await page.setViewportSize({width,height:1000});
    await page.addInitScript(origin=>localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[{id:'yonsei-0',label:'집',address:'서울 서대문구 연세로 50',source:'kakao',coordinates:origin}],selectedId:'yonsei-0',layers:['convenience'],facilityLayerVersion:1,radius:500})),origin);
    await page.route('https://**/*',r=>r.abort());await page.route('**/api/**',r=>r.fulfill({status:503,json:{code:'NETWORK',error:'MOCK off'}}));
    await page.route('**/api/facilities?**',r=>r.fulfill({json:{source:'kakao',origin,radius:2000,category:'convenience',places:[{id:'yonsei-store',name,category:'convenience',categoryName:'편의점',address:'서울 서대문구 연세로 50',coordinates:destination,distanceMeters:121}]}}));
    await page.route('**/api/transit/nearby?**',r=>r.fulfill({json:{stations:[],origin,radius:2000}}));
    await page.route('**/api/routes/walk/cached',r=>r.fulfill({json:{results:r.request().postDataJSON().destinations.map(()=>null)}}));
    await page.route('**/api/ai/chat',async r=>{const request=new NextRequest('http://localhost/api/ai/chat',{method:'POST',headers:{Origin:'http://localhost','Content-Type':'application/json'},body:r.request().postData()!});const response=await POST(request);await r.fulfill({status:response.status,json:await response.json()});});
    await page.goto('/');const open=page.getByRole('button',{name:'AI 챗봇 열기'});if(await open.isVisible())await open.click();
    await page.getByLabel('AI 챗봇 질문 입력').fill(question);await page.getByRole('button',{name:'질문 보내기'}).click();
    const answer=page.locator('.chat-assistant').last();await expect(answer).toContainText(name);await expect(answer).toContainText('🚶 도보 4분 · 260m');await expect(answer).not.toContainText('확인되지');await expect(answer.locator('.chat-sources summary')).toHaveText('근거 1개');
    await answer.locator('.chat-sources summary').click();await expect(answer.locator('.chat-sources')).toContainText('TMAP 확인된 도보 경로');
    await answer.getByRole('button',{name:name+' · 지도에서 보기'}).click();await expect(page.getByRole('dialog',{name:'시설 상세 정보'})).toContainText('도보 4분 · 260m');
  }finally{globalThis.fetch=real;for(const key of ['DATABASE_URL','KAKAO_REST_API_KEY','TMAP_APP_KEY','OPENAI_API_KEY']){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];}}
});
