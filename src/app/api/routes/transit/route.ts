import {routeFailure,routeInput,routeResponse} from '@/lib/kakao-route.server';
import {transitRoutes} from '@/lib/transit-route.server';
export const runtime='nodejs';
export const maxDuration=30;
// 캐시(30분) → 카카오 대중교통 → (카카오 한도 초과·키/권한 문제일 때만) ODsay. 키는 서버에서만 쓴다.
export async function POST(request:Request){try{const {origin,destination}=await routeInput(request);return routeResponse(await transitRoutes(origin,destination));}catch(error){return routeFailure(error);}}
