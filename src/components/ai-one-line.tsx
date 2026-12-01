'use client';
import type {AiSummary} from '@/lib/ai-summary';
export function OneLineContent({summary}:{summary:AiSummary}){
  const sentence=summary.sections[0]?.items[0]?.text;
  return <div className="one-line-content"><p className="one-line-sentence">{sentence}</p><details><summary>근거와 조회 시점</summary><small>{new Date(summary.generatedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} 조회 기준</small>{summary.evidence.length?summary.evidence.map(e=><p key={e.id}>{e.text}<small>{e.source}</small></p>):<p>장단점을 판단할 검증 자료가 부족해 평가를 보류했습니다.</p>}</details></div>;
}
