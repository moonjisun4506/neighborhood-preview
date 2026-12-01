import {openAiModel,structuredResponse} from './openai.server';
import type {AiSummary,Evidence,SummaryFact,SummaryRequest} from './ai-summary';
type Candidate={id:string;evidenceId:string;fact:SummaryFact};
type Plan={primary:string|null;caution:string|null};
const safeLabel=(value:string)=>value.replace(/[\r\n.!?。！？]/g,' ').trim().slice(0,65);
export async function oneLineSummary(id:string,input:SummaryRequest,evidence:Evidence[],choose:(candidates:Candidate[])=>Promise<Plan>=chooseFacts):Promise<AiSummary>{
  const candidates:Candidate[]=evidence.flatMap(e=>(e.summaryFacts??[]).flatMap((fact,i)=>{
    if(e.expiresAt&&Date.parse(e.expiresAt)<=Date.now())return [];
    if(!safeLabel(fact.label)||(fact.kind==='walk'&&(!Number.isFinite(fact.minutes)||fact.minutes<1)))return [];
    return [{id:`${e.id}:${i}`,evidenceId:e.id,fact:{...fact,label:safeLabel(fact.label)}}];
  }));
  const walks=candidates.filter(c=>c.fact.kind==='walk'),primary=walks.find(c=>c.fact.kind==='walk'&&c.fact.feature==='facility')??walks[0]??candidates.find(c=>c.fact.kind==='location');
  const caution=candidates.find(c=>c.fact.kind==='noise'&&c.fact.level==='high');
  let selected=primary,warning=caution;
  if(candidates.length>1){
    const plan=await choose(candidates);
    selected=candidates.find(c=>c.id===plan.primary&&(walks.length?c.fact.kind==='walk':c.fact.kind==='location'))??primary;
    warning=candidates.find(c=>c.id===plan.caution&&c.fact.kind==='noise'&&c.fact.level==='high')??caution;
  }
  let sentence:string;
  if(selected?.fact.kind==='walk'){
    const base=`조회된 ${selected.fact.label}은 도보 ${selected.fact.minutes}분 거리로 확인됐으며`;
    sentence=warning?`${base}, 주변 측정지점의 ${warning.fact.label}은 비교적 높은 편이어서 집 내부 소음은 별도 확인이 필요해요.`:`${base}, 확인되지 않은 주변 환경의 장단점은 추가 확인이 필요해요.`;
  }else if(warning)sentence=`주변 측정지점의 ${warning.fact.label}은 비교적 높은 편으로 나타났지만, 이 자료만으로 집 내부 소음을 판단할 수는 없어요.`;
  else if(selected?.fact.kind==='location')sentence=`${selected.fact.label} 위치가 조회됐지만, 실제 도보 시간과 거주 환경을 평가할 자료는 아직 부족해요.`;
  else sentence=`선택한 집 반경 ${input.radius}m의 환경을 평가할 검증 자료가 부족해, 장단점을 판단하려면 추가 확인이 필요해요.`;
  const ids=new Set([selected?.evidenceId,warning?.evidenceId].filter(Boolean));
  const sources=ids.size?evidence.filter(e=>ids.has(e.id)):evidence.filter(e=>e.section==='overview'||/미확인|근거 부족|조회 실패/.test(e.source)).slice(0,2);
  return {id,mode:'address',style:'oneLine',addressIds:input.addresses.map(a=>a.id),generatedAt:new Date().toISOString(),model:openAiModel(),conditions:{radius:input.radius,destination:input.destination?.address??null,days:input.days,roundTrip:input.roundTrip,month:input.month,type:input.type,min:input.min,max:input.max},sections:[{key:'overview',title:'AI 한줄 요약',items:[{evidenceId:sources[0]?.id??'limited',text:sentence,source:'검증된 근거 선택 · 한 문장 요약'}]}],evidence:sources};
}
async function chooseFacts(candidates:Candidate[]):Promise<Plan>{
  return structuredResponse<Plan>({name:'one_line_evidence_choice',maxTokens:200,instructions:'선택한 집 주변 환경의 한줄 요약에 쓸 핵심 근거를 고른다. primary는 확인된 도보 시간 또는 위치 정보 ID, caution은 같은 기준의 비교에서 높은 편인 주변 측정지점 소음 ID만 선택한다. 자료가 없으면 null로 둔다. 임의 단점·소음·안전 판단이나 대부분 시설이 가깝다는 판단을 만들지 않는다. 문장은 작성하지 않고 ID만 반환한다.',input:{candidates},schema:{type:'object',additionalProperties:false,required:['primary','caution'],properties:{primary:{type:['string','null'],enum:[null,...candidates.filter(c=>c.fact.kind!=='noise').map(c=>c.id)]},caution:{type:['string','null'],enum:[null,...candidates.filter(c=>c.fact.kind==='noise'&&c.fact.level==='high').map(c=>c.id)]}}}});
}
