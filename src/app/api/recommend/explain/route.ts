import type {NextRequest} from 'next/server';
import {explainZones} from '@/lib/recommend-ai.server';
import {guard,json} from '@/lib/recommend-route.server';
export const runtime='nodejs';
export const maxDuration=60;
export async function POST(request:NextRequest){
  const g=await guard(request,'explain',30,600,20000);if(g.error)return g.error;
  const raw:unknown[]=Array.isArray(g.body.zones)?g.body.zones:[];
  const zones=raw.slice(0,3).filter((z):z is {code:string;facts:unknown[]}=>!!z&&typeof (z as {code?:unknown}).code==='string'&&Array.isArray((z as {facts?:unknown}).facts)).map(z=>({code:z.code.slice(0,20),facts:z.facts.filter((f):f is string=>typeof f==='string').slice(0,12).map(f=>f.slice(0,200))}));
  if(!zones.length)return json({reasons:{}});
  return json({reasons:await explainZones(zones)});
}
