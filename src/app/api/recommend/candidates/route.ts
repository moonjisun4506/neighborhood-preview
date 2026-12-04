import type {NextRequest} from 'next/server';
import {candidateZones} from '@/lib/recommend.server';
import {guard,json,ready,validConditions} from '@/lib/recommend-route.server';
export const runtime='nodejs';
export const maxDuration=60;
// Kakao only (region lookups, facility coordinates, residential anchors). No route API is called here.
export async function POST(request:NextRequest){
  const g=await guard(request,'candidates',12,600);if(g.error)return g.error;
  if(!validConditions(g.body.conditions)||!ready(g.body.conditions))return json({error:'목적지·이동수단·최대 시간을 먼저 정해 주세요.'},400);
  try{return json(await candidateZones(g.body.conditions,request.signal,Array.isArray(g.body.exclude)?g.body.exclude.filter((code:unknown)=>typeof code==='string').slice(0,100):[]));}
  catch{return request.signal.aborted?json({error:'검색을 취소했습니다.'},499):json({error:'후보 동네를 찾지 못했습니다. 잠시 후 다시 시도해 주세요.'},502);}
}
