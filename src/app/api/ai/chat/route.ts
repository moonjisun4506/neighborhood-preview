import type {NextRequest} from 'next/server';
import {hitLimit,ipKey,json,readJson,sameSiteRequest} from '@/lib/auth.server';
import {validateSummaryRequest} from '@/lib/ai-evidence.server';
import {AiError} from '@/lib/ai.server';
import {addressChat,chatEvidence,invalidateChatEvidence,type ChatTurn} from '@/lib/address-chat.server';
import {walkingChatContext,verifiedWalkingReply} from '@/lib/chat-walking.server';
export const runtime='nodejs';
export const maxDuration=120;
export async function POST(request:NextRequest){
  if(!sameSiteRequest(request))return json({error:'같은 사이트에서 요청해 주세요.'},403);
  if(await hitLimit(ipKey('address-chat',request),30,600).catch(()=>0))return json({error:'질문이 너무 많습니다. 잠시 후 다시 시도해 주세요.'},429);
  const body=await readJson(request,250000);if(!body)return json({error:'요청 형식을 확인해 주세요.'},400);
  const input=body.request;if(!validateSummaryRequest(input)||input.addresses.length!==1)return json({error:'실제 검색으로 선택한 집 주소가 필요합니다.'},400);
  const messages:ChatTurn[]=(Array.isArray(body.messages)?body.messages:[]).filter((m:ChatTurn)=>(m?.role==='user'||m?.role==='assistant')&&typeof m.text==='string'&&m.text.trim()).slice(-12).map((m:ChatTurn)=>({role:m.role,text:m.text.slice(0,1500)}));
  if(!messages.length||messages.at(-1)!.role!=='user')return json({error:'질문을 입력해 주세요.'},400);
  try{
    if(!process.env.OPENAI_API_KEY?.trim())throw new AiError('OpenAI 서버 인증키 설정이 필요합니다.',503);
    const walking=await walkingChatContext(input,messages.at(-1)!.text,request.signal);
    if(walking?.walkingRoutes.length)invalidateChatEvidence(input);
    const evidence=walking?.evidence??await chatEvidence(input);if(request.signal.aborted)return json({error:'요청이 취소되었습니다.'},499);
    const result=await addressChat(input,messages,evidence,walking?.reply);
    return json({...result,...(walking?{reply:verifiedWalkingReply(result.reply,walking),sources:walking.sources.length?walking.sources:walking.evidence,places:walking.places,walkingRoutes:walking.walkingRoutes,walkingErrors:walking.errors}:{}),addressId:input.addresses[0].id});
  }catch(e){return json({error:e instanceof AiError?e.message:'답변을 만들지 못했습니다. 잠시 후 다시 시도해 주세요.'},e instanceof AiError?e.status:503);}
}
