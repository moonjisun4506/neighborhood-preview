import {routeFailure,routeInput,routeResponse} from '@/lib/kakao-route.server';
import {walkingRoute} from '@/lib/walk-route.server';
export const runtime='nodejs';
export const maxDuration=30;
// 캐시(24시간) → 카카오 도보 → (카카오 한도 초과 시) TMAP 보행자 순서로 조회한다. 키는 서버에서만 쓴다.
export async function POST(request:Request){try{const {origin,destination}=await routeInput(request);return routeResponse(await walkingRoute(origin,destination));}catch(error){return routeFailure(error);}}
