import {routeFailure,routeResponse} from '@/lib/kakao-route.server';
import {RouteError} from '@/lib/kakao-route';
import {validCoordinates} from '@/lib/transit';
import {peekWalks} from '@/lib/walk-route.server';
export const runtime='nodejs';
// 이미 저장된 도보 경로만 돌려준다. 카카오·TMAP을 부르지 않는다.
export async function POST(request:Request){
  try{
    if(request.headers.get('origin')!==new URL(request.url).origin)throw new RouteError('ORIGIN',403,'같은 사이트에서만 경로를 요청할 수 있습니다.');
    let body;try{body=await request.json();}catch{throw new RouteError('INPUT',400,'출발지와 목적지 JSON을 확인해 주세요.');}
    const destinations=body?.destinations;
    if(!validCoordinates(body?.origin)||!Array.isArray(destinations)||!destinations.length||destinations.length>60||!destinations.every(validCoordinates))throw new RouteError('INPUT',400,'실제 출발지·목적지 좌표를 선택해 주세요.');
    return routeResponse({results:await peekWalks(body.origin,destinations)});
  }catch(error){return routeFailure(error);}
}
