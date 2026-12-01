// AI 챗봇의 대중교통 질문 구분(외부 호출 없음). 여기서 정한 범위만 서버가 조회한다:
// 정류장·역 질문 → 주변 정류장 조회만, 경로 질문 → 등록한 주요 장소까지 가는 편 경로만, 종합 질문 → 정류장 조회 + 경로는 캐시만.
export type TransitAsk={stations:boolean;route:boolean;overview:boolean;target:string|null};

const walkOnly=/걸어|도보|걷/;
const routeWords=/(얼마나|몇\s*분|몇\s*시간|시간).{0,8}(걸려|걸리|소요|나와|돼)|소요\s*시간|어떻게\s*(가|갈|가요|가야)|가는\s*(길|방법|법)|환승|갈아타|교통비|차비|요금|통학|출퇴근|통근|경로|대중교통으로|버스\s*(나|이나|로|타고).{0,6}(지하철|가)|지하철\s*(로|타고)/;
const stationWords=/정류장|정류소|지하철\s*역?|전철\s*역?|[가-힣]역(?=$|\s|[은는이가을를도?？])|근처\s*역/;
const stationAsk=/어디|근처|주변|가까|있어|있나|있는|뭐|알려|몇\s*개|노선|무슨|어느/;
const transitOverall=/(대중\s*교통|교통).{0,10}(편리|편해|편한|편하|좋아|좋은|괜찮|어때|어떤가|어떤지)/;
const neighborhoodOverall=/장단점|장점|단점|주변\s*환경|동네.{0,8}(분석|특징|어때|어떤가요|어떤지)/;

/** 질문에서 "…까지"의 목적지 표현만 꺼낸다(없으면 null). */
export function routeTarget(text:string):string|null{
  const m=text.match(/([^?？.!,]{1,40}?)\s*까지/);if(!m)return null;
  let t=m[1];const from=t.lastIndexOf('에서');if(from>=0)t=t.slice(from+2);
  t=t.replace(/^(이\s*집|우리\s*집|집|여기|이|그|저|우리)\s*/,'').trim();
  return t||null;
}

export function transitIntent(text:string):TransitAsk|null{
  const route=!walkOnly.test(text)&&(routeWords.test(text)||/까지/.test(text)&&/대중\s*교통|버스|지하철|전철/.test(text));
  const stations=!route&&stationWords.test(text)&&stationAsk.test(text);
  const overview=transitOverall.test(text)||neighborhoodOverall.test(text);
  if(!route&&!stations&&!overview)return null;
  return {stations:stations||overview,route,overview:overview&&!route,target:route?routeTarget(text):null};
}

const generic:[RegExp,RegExp|null][]=[[/학교|대학|캠퍼스/,/학교|대학|캠퍼스/],[/직장|회사|일터|사무실|출근/,/직장|회사/],[/주요\s*장소|목적지|등록(한|된)?\s*(곳|장소)|거기|그곳|그\s*장소/,null]];
const norm=(s:string)=>s.replace(/[\s·()\-]/g,'').toLowerCase();

/**
 * 질문의 목적지를 등록한 주요 장소 한 곳에 맞춘다. 맞는지 확실하지 않으면 고르지 않는다.
 * registered: 등록 장소 표시 이름(종류·이름·장소명)과 주소. 반환: 'registered' | 'none'(등록 없음) | 'ambiguous'(다른 장소이거나 특정 불가).
 */
export function matchDestination(text:string,target:string|null,registered:{label:string;address:string}|null):'registered'|'none'|'ambiguous'{
  if(!registered)return 'none';
  const candidate=registered.label+' '+registered.address;
  const phrase=target??text;
  for(const [asked,needs] of generic)if(asked.test(phrase)){if(!needs||needs.test(candidate))return 'registered';return 'ambiguous';}
  if(!target)return 'registered';// "환승 몇 번 해?"처럼 목적지를 말하지 않은 통학·경로 질문은 등록한 한 곳 기준
  const words=target.split(/\s+/).map(norm).filter(w=>w.length>=2);
  const hay=norm(candidate);
  return words.length&&words.every(w=>hay.includes(w))?'registered':'ambiguous';
}
