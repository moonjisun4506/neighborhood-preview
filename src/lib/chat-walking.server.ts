import type {SummaryRequest,Evidence} from './ai-summary';
import {answerWalkingQuestion,walkingIntent,walkingErrorText} from './chat-walking';
import {searchFacilities} from './facility-search.server';
import {nearestFacilities,searchRadius,type FacilityPlace} from './facilities';
import {nearbyStations} from './nearby-stations.server';
import {walkingRoute} from './walk-route.server';
import type {TransitStation} from './transit';
import {AiError} from './ai.server';

// Cache only the official search candidates, never a completed answer or a "walking unknown" fact.
const candidates=new Map<string,{until:number;task:Promise<{facilities:FacilityPlace[];stations:TransitStation[]}>}>();
export async function walkingChatContext(input:SummaryRequest,question:string,signal?:AbortSignal){
  const intent=walkingIntent(question);if(!intent)return null;
  const origin=input.addresses[0].coordinates!,key=JSON.stringify([origin,input.radius,intent.type]);
  let hit=candidates.get(key);
  if(!hit||hit.until<=Date.now()){
    const task=(async()=>{
      if(intent.type==='bus'||intent.type==='subway'){
        const nearby=await nearbyStations(origin,input.radius),status=nearby.sources?.[intent.type];
        if(status&&!['ok','empty','partial'].includes(status.status))throw new AiError(status.message,503);
        return {facilities:[],stations:nearby.stations.filter(s=>s.distanceMeters<=input.radius)};
      }
      if(!process.env.KAKAO_REST_API_KEY?.trim())throw new AiError('시설 검색 서버 키 설정이 필요합니다.',503);
      const result=await searchFacilities(origin,searchRadius,intent.type,AbortSignal.timeout(30000));
      if(result.failed)throw new AiError(result.rateLimited?'시설 검색 호출 한도에 도달했습니다.':'시설 검색 제공사 응답 오류입니다.',result.rateLimited?429:502);
      return {facilities:nearestFacilities(origin,result.places,intent.type,searchRadius),stations:[]};
    })();
    hit={until:Date.now()+3*60*1000,task};if(candidates.size>=40)candidates.delete(candidates.keys().next().value!);candidates.set(key,hit);
    task.catch(()=>{if(candidates.get(key)?.task===task)candidates.delete(key);});
  }
  const places=await hit.task;signal?.throwIfAborted();
  // Exactly the same cache, pending-request sharing, limits and Kakao → TMAP fallback as /api/routes/walk.
  const result=await answerWalkingQuestion(question,origin,places.facilities,places.stations,destination=>walkingRoute(origin,destination),signal);
  if(!result)return null;
  const evidence:Evidence[]=result.sources.map(s=>({...s,section:intent.type==='bus'||intent.type==='subway'?'transit':'facilities'}));
  if(!evidence.length)evidence.push({id:'walk-empty',section:'facilities',text:result.reply,source:'카카오·공식 정류장 조회 결과'});
  return {...result,evidence,byWalk:intent.byWalk};
}

/** Keep verified minutes/distances and failure reasons even if the model repeats an older unknown-time answer. */
export function verifiedWalkingReply(reply:string,context:NonNullable<Awaited<ReturnType<typeof walkingChatContext>>>){
  if(!context.places.length||context.byWalk)return context.reply;
  const required=context.sources.map(s=>s.text.match(/도보 \d+분 · \d+m/)?.[0]).filter((s):s is string=>!!s);
  // 답변의 굵게(**) 표시는 검증할 때만 빼고 비교한다(표시는 그대로 둔다).
  const plain=reply.replace(/\*\*/g,'');
  const missing=required.some(s=>!plain.includes(s))||context.places.some(p=>!plain.includes(p.name));
  const stale=!context.errors.length&&required.length>0&&/미확인|확인되지|확인할 수 없|직선(?:거리)?\s*(?:약\s*)?\d+\s*m/.test(plain);
  const errors=context.errors.some(e=>!plain.includes(walkingErrorText[e.code]??'도보 조회 오류'));
  const overclaim=context.errors.length>0&&/가장 (?:빠른|짧은) 곳은/.test(plain);
  return missing||stale||errors||overclaim?context.reply:reply;
}
