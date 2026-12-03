import {test,expect} from '@playwright/test';
import {formatComparisonText} from '../src/lib/compare-summary-format';
const content=(text:string)=>formatComparisonText(text).map(l=>l.before+l.label+l.after).join(' ');
const normal=(text:string)=>text.replace(/\s+/g,' ').trim();
test('MOCK presentation preserves all values, ties and cautions while separating commute metrics',()=>{
  const text='검증 학교까지 예상 집 A 대중교통 35분, 집 B 도보 12분. 집 B가 23분 더 짧아요. 월 통학비(왕복 20일): 집 A 66,000원, 집 B 0원. 주변 대중교통: 버스: 집 A 도보 2분, 집 B 도보 2분. 확인된 수치가 모두 같아요. 지하철: 집 A 도보 3분, 집 B 도보 5분. 집 A가 더 가까워요.';
  const lines=formatComparisonText(text);expect(lines.filter(l=>l.label).map(l=>l.label)).toEqual(['검증 학교까지 예상','월 통학비','버스','지하철']);expect(lines[1].after).toBe('집 B가 23분 더 짧아요.');expect(normal(content(text))).toBe(normal(text));
});
test('MOCK facility labels are dynamic and do not merge comparison values and judgments',()=>{
  const text='편의점: 집 A 도보 2분, 집 B 도보 4분. 집 A가 더 가까워요. 올리브영: 집 A 직선 100m, 집 B 직선 100m. 확인된 수치가 모두 같아요. 세탁소: 집 A 자료 없음, 집 B 도보 3분. 단위가 다른 값은 우열을 비교하지 않았어요.';
  const lines=formatComparisonText(text);expect(lines.filter(l=>l.label).map(l=>l.label)).toEqual(['편의점','올리브영','세탁소']);expect(normal(content(text))).toBe(normal(text));
});
test('MOCK regional rent, reference totals and noise cautions keep their original text and decimals',()=>{
  for(const text of ['지역 월세 통계 중위값: 집 A 50.5만원, 집 B 60만원. 9.5만원 차이가 나요. 개별 집의 실제 월세는 아니에요. 지역 통계 기반 참고 합계(월세 중위값+월 통학비): 집 A 505,000원, 집 B 600,000원.','모두 같은 지역(검증구)이라 지역 월세 통계 중위값이 50.5만원으로 같아요. 개별 집의 실제 월세는 아니에요.','가까운 공식 측정지점 기준: 집 A 주간 65.5dB, 집 B 측정자료 없음. 측정지점 값이라 집 안 소음과는 달라요.']){
    expect(normal(content(text))).toBe(normal(text));const lines=formatComparisonText(text);expect(lines.length).toBeGreaterThan(1);expect(lines.some(l=>!l.label)).toBe(true);expect(lines.filter(l=>l.label).every(l=>!/[0-9]/.test(l.label))).toBe(true);
  }
});


test('MOCK grouped presentation keeps judgments in their metric paragraph and removes only the transit heading',()=>{
  const text='검증 학교까지 예상 집 A 대중교통 59분, 집 B 도보 12분. 집 B가 47분 더 짧아요. 월 통학비(왕복 20일): 집 A 66,000원, 집 B 0원. 집 B의 월 통학비가 가장 적어요. 주변 대중교통: 버스: 집 A 도보 2분, 집 B 도보 3분. 집 A가 더 가까워요. 지하철: 집 A 도보 9분, 집 B 도보 19분. 집 A가 더 가까워요.';
  const lines=formatComparisonText(text,true);expect(lines.map(l=>l.label)).toEqual(['검증 학교까지 예상','월 통학비','버스','지하철']);expect(lines).toHaveLength(4);
  for(const line of lines)expect(line.after).toMatch(/(?:짧아요|적어요|가까워요)\.$/);
  expect(normal(lines.map(l=>l.before+l.label+l.after).join(' '))).toBe(normal(text.replace('주변 대중교통: ','')));
  const facilities='편의점: 집 A 도보 2분, 집 B 도보 6분. 집 A가 더 가까워요. 올리브영: 집 A 도보 9분, 집 B 도보 9분. 확인된 수치가 모두 같아요.';
  expect(formatComparisonText(facilities,true)).toHaveLength(2);expect(normal(formatComparisonText(facilities,true).map(l=>l.before+l.label+l.after).join(' '))).toBe(normal(facilities));
});
test('MOCK rent caution stays with regional statistics and noise retains its existing paragraph breaks',()=>{
  const rent='지역 월세 통계 중위값: 집 A 50.5만원, 집 B 58만원. 7.5만원 차이가 나요. 개별 집의 실제 월세는 아니에요. 지역 통계 기반 참고 합계(월세 중위값+월 통학비): 집 A 566,000원, 집 B 580,000원.';
  const lines=formatComparisonText(rent,true);expect(lines.map(l=>l.label)).toEqual(['지역 월세 통계','지역 통계 기반 참고 합계']);expect(lines[0].after).toContain('개별 집의 실제 월세는 아니에요.');expect(normal(lines.map(l=>l.before+l.label+l.after).join(' '))).toBe(normal(rent));
  const noise='가까운 공식 측정지점 기준: 집 A 주간 65.5dB. 측정지점 값이라 집 안 소음과는 달라요.';expect(formatComparisonText(noise)).toHaveLength(2);
});
