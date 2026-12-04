import {facilityCategories} from './facilities';
import {anchorVerdict,zoneStatus,hasDistanceCondition,hasTimeCondition,type Conditions,type TravelMode,type Zone,type ZoneResult} from './recommend';

type TurnMessage={role:'user'|'assistant';text:string};
/** Explicit, small follow-ups are patches, never replacements of the confirmed state. */
export function contextPatch(messages:TurnMessage[],previous:Conditions):Partial<Conditions>|null{
  const text=messages.at(-1)?.text.trim()??'';
  const question=messages.slice(0,-1).reverse().find(m=>m.role==='assistant')?.text??'';
  const patch:Partial<Conditions>={};
  const facilityNames=facilityCategories.flatMap(([id,label])=>label.split('·').map(name=>({id,name})));
  const mentioned=facilityNames.filter(f=>text.includes(f.name));
  if(mentioned.length&&/대중교통|둘\s*다/.test(text))return null;
  const both=/도보\s*(?:또는|or|혹은|\/|와|과)\s*대중교통|대중교통\s*(?:또는|or|혹은|\/|와|과)\s*도보|둘\s*다\s*가능/i.test(text);
  // A facility's walking time is independent of the destination travel mode.
  const mode:TravelMode|null=both?'either':!mentioned.length?(/대중교통/.test(text)?'transit':/도보/.test(text)?'walk':null):null;
  if(mode)patch.mode=mode;
  if((text.match(/\d+\s*분/g)??[]).length>1||/\d+\s*(?:곳|개|km|m|킬로|미터)/i.test(text))return null;
  const time=text.match(/(\d+)\s*분/);
  if(time){const n=Number(time[1]);
    if(mentioned.length===1&&n>=1&&n<=30){
      const category=mentioned[0].id,old=previous.facilities.find(f=>f.category===category);
      patch.facilities=[...previous.facilities.filter(f=>f.category!==category),{category,maxWalkMinutes:n,required:old?.required??true}];
    }else if(!mentioned.length&&n>=5&&n<=90)patch.maxMinutes=n;
  }
  if(!time&&!mentioned.length&&/^(\d+)\s*$/.test(text)&&/몇\s*분|시간/.test(question)){const n=Number(text);if(n>=5&&n<=90)patch.maxMinutes=n;}
  if(!Object.keys(patch).length&&!/다른\s*동네|추가\s*후보|다시\s*찾/.test(text))return null;
  // Only bypass AI for a bounded follow-up; complex initial requests still use extraction.
  if(!(previous.destination||previous.destinationQuery)||text.length>65||/목적지|까지.*까지|빼|제외|삭제|선호|필수|에서|역|학교|회사/.test(text))return null;
  if(mentioned.length>1)return null;
  if(!mentioned.length&&!/^(?:도보|대중교통|둘|[\d]|다른|추가|다시)/.test(text))return null;
  return patch;
}

export function confirmedTurn(conditions:Conditions){
  const ready=!!conditions.destination&&(hasDistanceCondition(conditions)||hasTimeCondition(conditions));
  const reply=ready?'현재 조건으로 동네를 찾아볼게요.':!conditions.destination?'학교나 직장 등 목적지를 알려 주세요.':!conditions.mode?'목적지까지 도보로 가시나요, 대중교통도 괜찮으신가요?':'목적지까지 최대 몇 분 이내를 원하시나요?';
  return {action:ready?'search' as const:'ask' as const,reply,options:ready?[]:!conditions.mode?['도보','대중교통','둘 다 가능']:['20분','30분','40분'],conditions,useSavedDestination:false};
}

/** AI omissions must not erase confirmed fields. Changes require an explicit mention. */
export function mergeConfirmed(previous:Conditions,next:Conditions,text:string):Conditions{
  const facilities=[...previous.facilities];
  for(const f of next.facilities){const index=facilities.findIndex(old=>old.category===f.category);const label=facilityCategories.find(c=>c[0]===f.category)![1];
    if(label.split('·').some(name=>text.includes(name))){if(index<0)facilities.push(f);else facilities[index]=f;}
  }
  const destinationChanged=!!next.destinationQuery&&(!previous.destination||text.includes(next.destinationQuery));
  const facilityIndex=facilityCategories.flatMap(([,label])=>label.split('·')).map(name=>text.indexOf(name)).filter(i=>i>=0);
  const destinationText=facilityIndex.length?text.slice(0,Math.min(...facilityIndex)):text;
  return {...previous,...next,destination:next.destination??previous.destination,
    destinationQuery:destinationChanged?next.destinationQuery:previous.destinationQuery,
    mode:previous.mode&&!/대중교통|도보|둘\s*다/.test(destinationText)?previous.mode:next.mode??previous.mode,
    maxMinutes:previous.maxMinutes!==null&&!/\d+\s*분/.test(destinationText)?previous.maxMinutes:next.maxMinutes??previous.maxMinutes,
    maxKm:/\d+\s*(?:km|킬로|키로|미터|m)/i.test(text)?next.maxKm??previous.maxKm:previous.maxKm,
    destinationRequired:/선호|필수|가능하면/.test(text)?next.destinationRequired:previous.destinationRequired,
    facilities:facilities.filter(f=>!(/빼|제외|삭제/.test(text)&&facilityCategories.find(c=>c[0]===f.category)![1].split('·').some(name=>text.includes(name)))),count:/\d+\s*(?:곳|개)/.test(text)?next.count:previous.count,unsupported:[...new Set([...previous.unsupported,...next.unsupported])]};
}

/** Re-score verified values when only limits/required flags change. Missing evidence is never reused. */
export function reuseVerification(result:ZoneResult,previous:Conditions,next:Conditions,zone:Zone):ZoneResult|null{
  if(JSON.stringify(result.zone)!==JSON.stringify(zone)||JSON.stringify(previous.destination)!==JSON.stringify(next.destination)||previous.mode!==next.mode||result.quotaHit)return null;
  const keys=[...(hasDistanceCondition(next)?['distance']:[]),...(hasTimeCondition(next)?['destination']:[]),...next.facilities.map(f=>f.category)];
  const anchors=result.anchors.map(a=>{
    const checks=keys.map(key=>{
      const old=a.checks.find(check=>check.key===key),facility=next.facilities.find(f=>f.category===key);
      const limit=key==='distance'?next.maxKm!*1000:key==='destination'?next.maxMinutes!:facility!.maxWalkMinutes;
      const required=facility?.required??next.destinationRequired;
      if(!old||!['ok','over'].includes(old.status))return null;
      if(facility&&old.limit!==limit&&(old.status!=='ok'||old.minutes===null||old.minutes>limit))return null;
      const value=key==='distance'?old.meters:old.minutes;
      if(value===null)return null;
      return {...old,limit,required,status:value<=limit?'ok' as const:'over' as const};
    });
    if(checks.some(check=>!check))return null;
    const verified=checks.filter(check=>check!==null);
    return {...a,checks:verified,verdict:anchorVerdict(verified)};
  });
  if(anchors.some(a=>!a))return null;
  const verified=anchors.filter(a=>a!==null);
  return {...result,anchors:verified,status:zoneStatus(verified)};
}
