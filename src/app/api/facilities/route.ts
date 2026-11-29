import {allowedRadii,isFacilityCategory} from '@/lib/facilities';
import {searchFacilities} from '@/lib/facility-search.server';

export const runtime='nodejs';
const respond=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:Request){
  const params=new URL(request.url).searchParams;
  const lat=Number(params.get('lat')),lng=Number(params.get('lng')),radius=Number(params.get('radius')),category=params.get('category')??'';
  if(!params.get('lat')?.trim()||!params.get('lng')?.trim()||!Number.isFinite(lat)||!Number.isFinite(lng)||lat< -90||lat>90||lng< -180||lng>180||!(allowedRadii as readonly number[]).includes(radius)||!isFacilityCategory(category))return respond({error:'기준 좌표, 시설 종류와 반경(300m·500m·1km·2km)을 확인해 주세요.'},400);
  const key=process.env.KAKAO_REST_API_KEY?.trim();if(!key)return respond({error:'시설 검색 서버 설정이 필요합니다.'},503);
  const origin={lat,lng};
  const result=await searchFacilities(origin,radius,category,request.signal);
  if(result.failed)return respond({error:result.rateLimited?'시설 검색 요청 한도를 초과했습니다. 잠시 후 다시 시도해 주세요.':'시설 정보를 조회하지 못했습니다. 잠시 후 다시 시도해 주세요.'},result.rateLimited?429:502);
  return respond({source:'kakao',origin,radius,category,places:result.places,limited:result.limited,...(result.partial?{warning:'일부 검색 요청이 실패했습니다. 성공한 요청에서 조회된 장소만 표시합니다.'}:{}),fetchedAt:new Date().toISOString()});
}
