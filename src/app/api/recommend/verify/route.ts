import type {NextRequest} from 'next/server';
import {verifyZone} from '@/lib/recommend.server';
import {guard,json,ready,validConditions,validPoint} from '@/lib/recommend-route.server';
import type {Zone} from '@/lib/recommend';
export const runtime='nodejs';
export const maxDuration=60;
function validZone(z:unknown):z is Zone{const v=z as Zone;return !!v&&typeof v.code==='string'&&/^\d{10}$/.test(v.code)&&typeof v.name==='string'&&typeof v.district==='string'&&Array.isArray(v.anchors)&&v.anchors.length>=1&&v.anchors.length<=5&&v.anchors.every(a=>typeof a.id==='string'&&a.id.length<=40&&validPoint(a.coordinates))&&Array.isArray(v.cells)&&v.cells.length<=400&&Array.isArray(v.hull)&&v.hull.length<=1600;}
// Kakao walking/transit routes (shared in-flight requests, per-zone call budget, 429 pause). Nothing is stored.
export async function POST(request:NextRequest){
  const g=await guard(request,'verify',40,600,200000);if(g.error)return g.error;
  if(!validConditions(g.body.conditions)||!ready(g.body.conditions)||!validZone(g.body.zone))return json({error:'검증할 동네와 조건을 확인해 주세요.'},400);
  try{return json(await verifyZone(g.body.zone,g.body.conditions,request.signal));}
  catch{return request.signal.aborted?json({error:'검색을 취소했습니다.'},499):json({error:'동네 검증에 실패했습니다.'},502);}
}
