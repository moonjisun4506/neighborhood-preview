import {kakaoWalking,routeFailure,routeInput,routeResponse} from '@/lib/kakao-route.server';
export const runtime='nodejs';
export const maxDuration=30;
export async function POST(request:Request){try{const {origin,destination}=await routeInput(request);return routeResponse(await kakaoWalking(origin,destination));}catch(error){return routeFailure(error);}}
