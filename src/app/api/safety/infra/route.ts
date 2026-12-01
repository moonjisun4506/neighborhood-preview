import {safetyInfra} from '@/lib/safety-infra.server';
export const runtime='nodejs';
// 선택한 집 주변 경찰서·지구대·파출소(카카오 장소 검색, 실제 위치 확인분만). 안전 점수는 만들지 않는다.
export async function GET(request:Request){
  const p=new URL(request.url).searchParams,lat=Number(p.get('lat')),lng=Number(p.get('lng'));
  if(!p.get('lat')?.trim()||!p.get('lng')?.trim()||!Number.isFinite(lat)||!Number.isFinite(lng)||lat<33||lat>39||lng<124||lng>132)return Response.json({error:'실제 집 좌표를 선택해 주세요.'},{status:400});
  const result=await safetyInfra({lat,lng});
  return Response.json(result,{status:result.status==='ok'?200:502,headers:{'Cache-Control':'private, no-store'}});
}
