import {routeResponse} from '@/lib/kakao-route.server';
import {blockTransit,reserveTransit,transitBlocked} from '@/lib/transit-route.server';
export const runtime='nodejs';
// 브라우저(Web 키) ODsay 대체 조회도 서버와 같은 하루 호출 제한을 쓰도록, 호출 전에 허용량을 예약하고 한도 응답을 받으면 그날 차단한다.
// ODsay를 직접 부르지 않는다.
export async function POST(request:Request){
  if(request.headers.get('origin')!==new URL(request.url).origin)return routeResponse({error:'같은 사이트에서만 요청할 수 있습니다.'},403);
  let body;try{body=await request.json();}catch{return routeResponse({error:'요청 형식을 확인해 주세요.'},400);}
  if(body?.action==='block'){await blockTransit('odsay');return routeResponse({allowed:false});}
  if(body?.action!=='reserve'||![1,2].includes(body?.calls))return routeResponse({error:'요청 형식을 확인해 주세요.'},400);
  const allowed=!await transitBlocked('odsay')&&await reserveTransit('odsay',body.calls);
  return routeResponse({allowed},allowed?200:429);
}
