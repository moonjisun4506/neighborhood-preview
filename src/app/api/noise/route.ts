import {nearbyNoise} from '@/lib/noise.server';
import {noiseSupported,noiseUnsupportedResult} from '@/lib/noise';
export const runtime='nodejs';
export async function GET(request:Request){const q=new URL(request.url).searchParams,lat=Number(q.get('lat')),lng=Number(q.get('lng'));
  if(!q.get('lat')||!q.get('lng')||!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180||(q.has('radius')&&q.get('radius')!=='1000'))return Response.json({error:'선택 주소를 확인해 주세요. 소음 조회는 반경 1km로 고정됩니다.'},{status:400});
  // Outside the official networks' coverage: report "unsupported" without calling them.
  if(!noiseSupported({lat,lng}))return Response.json(noiseUnsupportedResult({lat,lng}),{headers:{'Cache-Control':'no-store'}});
  try{return Response.json(await nearbyNoise({lat,lng}),{headers:{'Cache-Control':'no-store'}});}catch{return Response.json({error:'공식 소음 자료 조회에 실패했습니다. 소음 측정자료 없음으로 판단하지 않았습니다.'},{status:502,headers:{'Cache-Control':'no-store'}});}
}
