import {routeFailure,routeInput,routeResponse} from '@/lib/kakao-route.server';
import {transitRoutes} from '@/lib/transit-route.server';
export const runtime='nodejs';
// ODsay 전용 모드(NEXT_PUBLIC_TRANSIT_ROUTE_PROVIDER=odsay, 서버 키): 같은 캐시·하루 호출 제한·한도 차단을 쓴다.
// 가는 편·오는 편을 따로 조회하며 오는 편 요금이 가는 편과 같다고 가정하지 않는다.
export async function POST(request:Request){try{const {origin,destination}=await routeInput(request);return routeResponse(await transitRoutes(origin,destination,{only:'odsay'}));}catch(error){return routeFailure(error);}}
