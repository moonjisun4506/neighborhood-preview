import {test,expect,type Page} from '@playwright/test';
import {nearbyNoise} from '../src/lib/noise.server';
import {csvPoints} from '../src/lib/noise-public.server';
import {noiseAvailability,noiseEmptyMessage,noiseErrorMessage,type NoiseResult} from '../src/lib/noise';
import {openDetail} from './helpers/zip-ui';

// Regression addresses (Kakao geocodes of the sample addresses) and one address with no official point within 1km.
const ujeong={id:'noise-ujeong',label:'우정국로 55',address:'서울 종로구 우정국로 55',source:'kakao' as const,coordinates:{lat:37.5738931410856,lng:126.981881684461}};
const gyeongin={id:'noise-gyeongin',label:'경인로82길 3-4',address:'서울 영등포구 경인로82길 3-4',source:'kakao' as const,coordinates:{lat:37.5120642984872,lng:126.896894656994}};
const empty={id:'noise-empty',label:'덕적도',address:'인천 옹진군 덕적면 진리',source:'kakao' as const,coordinates:{lat:37.2265,lng:126.1453}};
const abroad={id:'noise-abroad',label:'국외 좌표',address:'국외 좌표',source:'kakao' as const,coordinates:{lat:35.68,lng:139.76}};

/** MOCK of the official noise network (국가소음정보시스템): no request leaves the test process. */
type Mode='offline'|'online';
async function withNetwork<T>(mode:Mode,work:()=>Promise<T>):Promise<T>{
  const real=globalThis.fetch;const calls:string[]=[];
  globalThis.fetch=(async(input:string|URL|Request)=>{
    const url=new URL(String(input instanceof Request?input.url:input));calls.push(url.hostname);
    if(mode==='offline'||url.hostname!=='www.noiseinfo.or.kr')throw new TypeError('MOCK network off');
    const type=url.searchParams.get('noiseType');
    if(url.pathname.endsWith('getSpot.dojson')){
      // A far spot keeps every catalog non-empty; only 영등포 센터플러스 (real official rail spot) is near the samples.
      const far={regnName:'일반',localCode:'00',spotCode:'FAR',spotName:'먼 지점',divName:'먼 주소',wgs84Lat:35.1,wgs84Lon:129.0};
      const output=type==='R'?[far,{lineName:'경부선',localCode:'11',spotCode:'E11156001',spotName:'영등포 센터플러스',divName:'서울 영등포구 경인로82길 3-4',wgs84Lat:gyeongin.coordinates.lat,wgs84Lon:gyeongin.coordinates.lng}]:[far];
      return Response.json({output,totalCnt:output.length});
    }
    // Values recorded from the official 2026 상반기 rail measurement for E11156001.
    const output2=type==='R'&&url.searchParams.get('spotCode')==='E11156001'?[{spotCode:'E11156001',measYear:'2026',measHalf:'1',groundDayAvg:66,groundHour22:64,buildingDayAvg:71,buildingHour22:70}]:[];
    return Response.json({output:[],output2,totalCnt:output2.length});
  }) as typeof fetch;
  try{return await work();}finally{globalThis.fetch=real;expect(calls.every(h=>h==='www.noiseinfo.or.kr'||h==='apis.data.go.kr')).toBe(true);}
}

/** The server caches successful catalogs for 6h, so offline (failed) lookups run first, then the online MOCK, in one fixed order per worker. */
let computed:Promise<{ujeongOffline:NoiseResult;emptyFailed:NoiseResult;gyeongin:NoiseResult;emptyNone:NoiseResult}>|null=null;
const results=()=>computed??=(async()=>{
  const ujeongOffline=await withNetwork('offline',()=>nearbyNoise(ujeong.coordinates)),emptyFailed=await withNetwork('offline',()=>nearbyNoise(empty.coordinates));
  const gyeongin_=await withNetwork('online',()=>nearbyNoise(gyeongin.coordinates)),emptyNone=await withNetwork('online',()=>nearbyNoise(empty.coordinates));
  return {ujeongOffline,emptyFailed,gyeongin:gyeongin_,emptyNone};
})();

test('MOCK 우정국로 55: bundled 환경소음 CSV values reach the result even when every network call fails',async()=>{
  const csv=csvPoints(ujeong.coordinates,1000);
  expect(csv[0]).toMatchObject({name:'조계사 후문 앞',address:'서울특별시 종로구 우정국로 55',metrics:[{label:'주간 평균',db:60},{label:'야간 평균',db:49}]});
  expect(csv[0].measuredPeriod).toContain('2025년 4분기');expect(csv[0].comparison).toMatchObject({area:'일반',scope:'서울특별시',period:'2025년 4분기'});
  expect(csv.every(p=>p.distanceMeters<=1000)).toBe(true);
  const result=(await results()).ujeongOffline;
  expect(noiseAvailability(result)).toBe('measured');expect(result.availability).toBe('measured');
  expect(result.points[0]).toMatchObject({name:'조계사 후문 앞',metrics:[{db:60},{db:49}]});expect(Math.round(result.points[0].distanceMeters)).toBe(46);
  expect(result.sources?.find(s=>s.id==='noise_network')?.status).toBe('error');expect(result.sources?.find(s=>s.id==='environment_csv')?.status).toBe('ok');
  // CSV 도로변 측정지점은 측정값이 아닌 '도로변 관측 위치' 참고로만 쓰인다.
  expect(result.references?.map(r=>[r.kind,r.name])).toEqual([['roadside','동덕빌딩 앞'],['roadside','우정에쉐르']]);
});

test('MOCK 경인로82길: official rail measurement is displayed with its own labels, no CSV value is invented',async()=>{
  const result=(await results()).gyeongin;
  expect(csvPoints(gyeongin.coordinates,1000)).toHaveLength(0);
  expect(result.availability).toBe('measured');expect(result.points).toHaveLength(1);
  expect(result.points[0]).toMatchObject({id:'R-E11156001',kind:'rail',name:'영등포 센터플러스',metrics:[{label:'지면 위 주간 평균',db:66},{label:'지면 위 야간 22시',db:64},{label:'최고소음도 예상층 주간 평균',db:71},{label:'최고소음도 예상층 야간 22시',db:70}]});
  expect(result.points[0].measuredPeriod).toContain('2026년 상반기');expect(result.sources?.find(s=>s.id==='noise_network')?.status).toBe('ok');
});

test('MOCK address without data: "none" only when every network answered; a failed lookup is "error", never invented dB',async()=>{
  expect(csvPoints(empty.coordinates,1000)).toHaveLength(0);
  const {emptyNone:none,emptyFailed:failed}=await results();
  expect(none.points).toHaveLength(0);expect(none.availability).toBe('none');expect(noiseAvailability(none)).toBe('none');
  expect(failed.points).toHaveLength(0);expect(failed.availability).toBe('error');expect(failed.sources?.find(s=>s.id==='noise_network')?.status).toBe('error');
  // Older responses without the network status keep the previous "no data" meaning.
  expect(noiseAvailability({...failed,availability:undefined,sources:[]})).toBe('none');
});

async function openNoise(page:Page,house:typeof ujeong,result:NoiseResult|null){
  let calls=0;
  await page.addInitScript(a=>localStorage.setItem('neighborhood-preview-v2',JSON.stringify({addresses:[a],selectedId:a.id,saved:[],compare:[],notes:{},layers:[],facilityLayerVersion:1,radius:500})),house);
  await page.route('https://**/*',r=>r.abort());await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'MOCK off'}}));
  await page.route('**/api/noise?**',r=>{calls++;return result?r.fulfill({json:result}):r.fulfill({status:502,json:{error:'MOCK 조회 실패'}});});
  await page.goto('/');await openDetail(page,'소음');
  return {panel:page.getByRole('region',{name:'공식 소음 측정자료'}),calls:()=>calls};
}

for(const width of [1440,390])test(`MOCK UI shows day/night dB, distance, period, source and same-condition comparison at ${width}px`,async({page},info)=>{
  await page.setViewportSize({width,height:1000});
  const result=(await results()).ujeongOffline;
  // Same shape as the live response: the newer official 2026 value for the same spot replaces the 2025 CSV value.
  const latest={...result.points[0],id:'EM-A11111001',periodSort:20260600,measuredPeriod:'2026년 2분기 (주간 09시 기록 2026-05-22 / 야간 23시 기록 2026-05-22)',metrics:[{label:'주간 평균',db:63},{label:'야간 평균',db:51}],comparison:undefined,source:'국가소음정보시스템 · 한국환경공단',sourceUrl:'https://www.noiseinfo.or.kr/noise/data.do'};
  const live:NoiseResult={...result,points:[latest,...result.points.slice(1)],historicalPoints:[result.points[0]]};
  const {panel}=await openNoise(page,ujeong,live);const overview=panel.locator('.noise-overview');
  await expect(overview).toHaveAttribute('data-noise-availability','measured');
  await expect(overview.locator('[data-metric="주간 평균"]')).toContainText('63');await expect(overview.locator('[data-metric="야간 평균"]')).toContainText('51');
  await expect(overview.locator('.noise-point-meta')).toContainText('조계사 후문 앞');await expect(overview.locator('.noise-point-meta')).toContainText('직선 약 46m');
  await expect(overview.locator('.noise-point-meta')).toContainText('2026년 2분기');await expect(overview.locator('.noise-point-meta a')).toHaveText('국가소음정보시스템 · 한국환경공단');
  await expect(overview.locator('.noise-easy-note')).toContainText('2025년 4분기 환경소음 CSV');await expect(overview.locator('.noise-easy-note')).toContainText('주간 ');await expect(overview.locator('.noise-easy-note')).toContainText('최신 측정값의 순위가 아닙니다');
  // Factors are a separate, labelled block; unconfirmed ones collapse into one line.
  const factors=panel.locator('.noise-factor-summary');await expect(factors).toContainText('측정값 아님');await expect(factors).toContainText('주요 도로·대로변');await expect(factors.locator('.noise-factor-missing')).toHaveCount(1);
  await expect(factors).not.toContainText('확인 자료 부족');expect(await factors.textContent()).not.toMatch(/\d+\s*dB/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.screenshot({path:info.outputPath(`noise-measured-${width}.png`),fullPage:true});
});

test('MOCK UI keeps no data, lookup error, request failure and unsupported region distinct without any dB value',async({page})=>{
  const {emptyNone:none,emptyFailed:failed}=await results();
  let view=await openNoise(page,empty,none);let overview=view.panel.locator('.noise-overview');
  await expect(overview).toHaveAttribute('data-noise-availability','none');await expect(overview).toContainText('실제 측정자료 없음');await expect(overview).toContainText(noiseEmptyMessage);
  expect(await overview.textContent()).not.toMatch(/\d+\s*dB/);await expect(page.locator('#card-noise')).toContainText('자료 없음');

  await page.unrouteAll();view=await openNoise(page,empty,failed);overview=view.panel.locator('.noise-overview');
  await expect(overview).toHaveAttribute('data-noise-availability','error');await expect(overview).toContainText('데이터 조회 오류');await expect(overview).toContainText(noiseErrorMessage);
  await expect(view.panel).not.toContainText(noiseEmptyMessage);await expect(overview.getByRole('button',{name:'소음 자료 다시 조회'})).toBeVisible();expect(await overview.textContent()).not.toMatch(/\d+\s*dB/);
  await expect(page.locator('#card-noise')).toContainText('조회 오류');

  await page.unrouteAll();view=await openNoise(page,empty,null);
  await expect(view.panel.getByRole('alert')).toContainText('MOCK 조회 실패');await expect(view.panel.getByRole('alert')).toContainText('데이터 조회 오류');await expect(view.panel).not.toContainText(noiseEmptyMessage);

  await page.unrouteAll();await page.evaluate(()=>localStorage.clear());view=await openNoise(page,abroad,null);
  overview=view.panel.locator('.noise-overview');await expect(overview).toHaveAttribute('data-noise-availability','unsupported');await expect(overview).toContainText('해당 지역 미지원');
  expect(view.calls()).toBe(0);expect(await overview.textContent()).not.toMatch(/\d+\s*dB/);await expect(page.locator('#card-noise')).toContainText('미지원');
});
