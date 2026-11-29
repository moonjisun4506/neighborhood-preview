import type {NextRequest} from 'next/server';
import {chatTurn,type ChatMessage} from '@/lib/recommend-ai.server';
import {findDestination} from '@/lib/recommend.server';
import {guard,json,ready,validAddress,validConditions} from '@/lib/recommend-route.server';
import {AiError} from '@/lib/ai.server';
import {emptyConditions,hasDistanceCondition} from '@/lib/recommend';
export const runtime='nodejs';
export const maxDuration=60;
export async function POST(request:NextRequest){
  const g=await guard(request,'chat',40,600,40000);if(g.error)return g.error;const body=g.body;
  const messages:ChatMessage[]=(Array.isArray(body.messages)?body.messages:[]).filter((m:ChatMessage)=>(m?.role==='user'||m?.role==='assistant')&&typeof m.text==='string').slice(-16).map((m:ChatMessage)=>({role:m.role,text:m.text.slice(0,1000)}));
  if(!messages.length||messages.at(-1)!.role!=='user')return json({error:'메시지를 입력해 주세요.'},400);
  const previous=body.conditions===undefined||body.conditions===null?emptyConditions:validConditions(body.conditions)?body.conditions:null;
  if(!previous)return json({error:'조건 형식을 확인해 주세요.'},400);
  const saved=validAddress(body.savedDestination)&&body.savedDestination.coordinates?body.savedDestination:null;
  try{
    const turn=await chatTurn(messages,previous,saved?{label:saved.label,address:saved.address}:null);const c=turn.conditions;
    if(turn.useSavedDestination&&saved)c.destination={label:saved.label,address:saved.address,coordinates:saved.coordinates!};
    else if(!c.destination&&c.destinationQuery){
      const found=await findDestination(c.destinationQuery,request.signal).catch(()=>null);
      if(!found)return json({action:'ask',reply:`'${c.destinationQuery}' 위치를 찾지 못했습니다. 학교·직장 이름이나 주소를 조금 더 정확히 알려 주세요.`,options:[],conditions:{...c,destinationQuery:null}});
      c.destination=found;
    }
    // A clear distance condition is enough: do not ask for a travel mode the user never mentioned.
    if(turn.action==='ask'&&c.destination&&hasDistanceCondition(c)&&!c.mode&&c.maxMinutes===null&&/도보|대중교통|이동\s*수단/.test(turn.reply+' '+turn.options.join(' ')))
      return json({action:'search',reply:`${c.destination.label}에서 직선거리 ${c.maxKm}km 이내 동네를 찾아볼게요.`,options:[],conditions:c});
    // Deterministic guard: never search without a destination and a distance or (mode + time) condition, whatever the AI said.
    if(turn.action==='search'&&!ready(c)){
      const reply=!c.destination?(saved?`목적지를 등록한 ${saved.label}(으)로 할까요?`:'학교나 직장 등 목적지를 알려 주세요.'):!c.mode?`${c.destination.label}까지 도보로 가시나요, 대중교통도 괜찮으신가요?`:`${c.destination.label}까지 최대 몇 분 이내를 원하시나요?`;
      const options=!c.destination?(saved?[`네, ${saved.label}`,'다른 곳을 입력할게요']:[]):!c.mode?['도보','대중교통']:['20분','30분','40분'];
      return json({action:'ask',reply,options,conditions:c});
    }
    return json({action:turn.action,reply:turn.reply,options:turn.options,conditions:c});
  }catch(error){return json({error:error instanceof AiError?error.message:'조건을 정리하지 못했습니다.'},error instanceof AiError?error.status:502);}
}
