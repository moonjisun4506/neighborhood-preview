import {test,expect} from '@playwright/test';
import csvData from '../src/data/noise-csv-2025.json';
import {csvComparison,csvPoints} from '../src/lib/noise-public.server';
import {noiseComparisonText,noiseStandardText,type NoisePoint} from '../src/lib/noise';
// MOCK/offline: only the checked-in official CSV snapshot is used. No network request.
type Rec=(typeof csvData.records)[number]&{area?:string;city?:string};
const records=csvData.records as Rec[];
test('MOCK noise comparison: same quarter, same 지역 type and city; day/night kept apart; no home-level claim',()=>{
  const seoul=records.filter(r=>r.city==='서울특별시'&&r.area==='일반'&&r.day!==''),loudest=[...seoul].sort((a,b)=>Number(b.day)-Number(a.day))[0],quietest=[...seoul].sort((a,b)=>Number(a.day)-Number(b.day))[0];
  const high=csvComparison(loudest)!,low=csvComparison(quietest)!;
  expect(high).toMatchObject({area:'일반',scope:'서울특별시',peers:seoul.length+records.filter(r=>r.city==='서울특별시'&&r.area==='일반'&&r.day==='').length,period:'2025년 4분기'});
  expect(high.day!.level).toBe('high');expect(low.day!.level).toBe('low');
  const point=csvPoints(loudest.coordinates,1).find(p=>p.name===loudest.name)!;expect(point.comparison).toEqual(high);
  const text=noiseComparisonText(point);
  expect(text).toContain('서울특별시의 일반지역 공식 측정지점');expect(text).toContain('주간은 비교적 높은 편');expect(text).toContain('이 집의 실제 소음 수준이 아닙니다');
  // A road-side point is only compared with road-side points.
  const road=records.find(r=>r.area==='도로'&&r.city==='서울특별시')!;expect(csvComparison(road)!.area).toBe('도로');
  expect(csvComparison(road)!.peers).toBe(records.filter(r=>r.area==='도로'&&r.city==='서울특별시').length);
  // Small cities fall back to the nationwide same-type group.
  const small=Object.entries(records.reduce<Record<string,number>>((m,r)=>{const k=r.city+'|'+r.area;m[k]=(m[k]??0)+1;return m;},{})).find(([,n])=>n<10)![0].split('|');
  expect(csvComparison(records.find(r=>r.city===small[0]&&r.area===small[1])!)?.scope).toBe('전국');
});
test('MOCK noise without comparable data is never rated; standard text does not judge exceedance',()=>{
  const rail:NoisePoint={id:'r',kind:'rail',network:'manual',name:'철도',address:'',coordinates:{lat:37.5,lng:127},distanceMeters:10,measuredPeriod:'2025년 상반기',metrics:[{label:'지면 위 주간 평균',db:70}],source:'철도',sourceUrl:'https://example.invalid'};
  const text=noiseComparisonText(rail);expect(text).toContain('높고 낮음을 판단하지 않습니다');expect(text).not.toMatch(/높은 편|낮은 편/);
  expect(noiseStandardText).toContain('낮 06~22시·밤 22~06시');expect(noiseStandardText).toContain('기준 초과 여부는 판단하지 않습니다');
});
test('MOCK 소음 tab badges and the AI/chat sentence come from the same comparison result',async()=>{
  const {noiseMetricComparison}=await import('../src/lib/noise');
  const seoul=records.filter(r=>r.city==='서울특별시'&&r.area==='일반'&&r.day!==''&&r.night!=='');
  for(const row of [seoul[0],seoul[seoul.length-1]]){
    const point=csvPoints(row.coordinates,1).find(p=>p.name===row.name)!;const ai=noiseComparisonText(point);
    for(const [label,word] of [['주간 평균','주간'],['야간 평균','야간']] as const){const c=noiseMetricComparison(point,label);if(!c)continue;expect(ai).toContain(`${word}은 ${c.label}(낮은 쪽부터 ${c.percent}% 위치)`);}
  }
  const rail={...csvPoints(seoul[0].coordinates,1)[0],kind:'rail' as const,comparison:undefined};
  expect(noiseMetricComparison(rail,'지면 위 주간 평균')).toBeNull();expect(noiseComparisonText(rail)).toContain('비교할 수 있는 자료가 부족합니다');
});
