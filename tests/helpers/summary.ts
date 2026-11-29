
import {expect} from '@playwright/test';
import {allowedNumbers,checkText} from '../../src/lib/friendly-summary.server';
import type {AiSummary} from '../../src/lib/ai-summary';

/** Friendly copy may paraphrase evidence, but must retain verified numbers and provenance. */
export function expectGroundedFriendly(summary:AiSummary){
  expect(summary.style).toBe('friendly');
  expect(summary.sections.map(s=>s.key)).toEqual(['overview','rent','facilities','commute','noise','checks']);
  expect(summary.sections.map(s=>s.title)).toEqual(['한마디로','월세','생활','통학·교통','소음','집 보러 갈 때']);
  const allowed=allowedNumbers([...summary.evidence.filter(e=>e.section!=='safety'&&!/생활안전지도|치안/.test(e.source)).map(e=>e.text),...(summary.wishes??[])]);
  for(const section of summary.sections){
    expect(section.items).toHaveLength(1);
    for(const item of section.items){
      if(item.evidenceId.startsWith('ai-')){
        expect(item.source).toBe('AI 정리 · 조회 자료와 코드 계산 수치 기반');
        expect(checkText(item.text,allowed,section.key==='overview'?160:220)).toBeNull();
      }else{
        const fact=summary.evidence.find(e=>e.id===item.evidenceId);
        expect(fact).toBeDefined();expect(item.text).toBe(fact!.text);
        expect(fact!.section===section.key||(section.key==='commute'&&fact!.section==='accessibility')).toBe(true);
      }
    }
  }
}
