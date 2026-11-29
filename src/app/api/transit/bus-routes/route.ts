import snapshot from '@/data/seoul-bus-routes.json';
import {busKind,sortRoutes,validArsId,type BusRoutesResult} from '@/lib/bus-routes';
export const runtime='nodejs';
const stops=snapshot.stops as Record<string,number[]>;
// Server-side lookup in the official snapshot, called only when the user selects a bus stop. No external API call.
export function GET(request:Request){
  const arsId=new URL(request.url).searchParams.get('arsId');
  if(!validArsId(arsId))return Response.json({error:'정류소 번호(ARS-ID 5자리)를 확인해 주세요.'},{status:400});
  const ids=stops[arsId]??[];
  const body:BusRoutesResult={status:ids.length?'ok':'empty',arsId,routes:sortRoutes(ids.map(i=>{const name=snapshot.routes[i];return {name,kind:busKind(name)};})),asOf:snapshot.source.asOf,source:'서울특별시 · 서울시 버스노선별 정류소 정보',sourceUrl:snapshot.source.sourceUrl};
  return Response.json(body,{headers:{'Cache-Control':'public, max-age=86400'}});
}
