import {nearbySafeRoutes} from '@/lib/safe-routes.server';
import {safeRouteRadii} from '@/lib/safe-routes';
export const runtime='nodejs';
// 서울시 안심귀갓길(OA-21695) 정적 자료에서 집 반경 안의 경로만 돌려준다. 외부 API를 부르지 않는다.
export function GET(request:Request){
  const p=new URL(request.url).searchParams,lat=Number(p.get('lat')),lng=Number(p.get('lng')),radius=Number(p.get('radius'));
  if(!p.get('lat')?.trim()||!p.get('lng')?.trim()||!Number.isFinite(lat)||!Number.isFinite(lng)||lat<33||lat>39||lng<124||lng>132||!(safeRouteRadii as readonly number[]).includes(radius))return Response.json({error:'실제 집 좌표와 반경을 확인해 주세요.'},{status:400});
  return Response.json(nearbySafeRoutes({lat,lng},radius),{headers:{'Cache-Control':'public, max-age=3600'}});
}
