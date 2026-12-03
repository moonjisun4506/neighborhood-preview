import {facilityCategories} from './facilities';

/** Presentation only: split existing summary text without changing words, numbers or judgments. */
export function formatComparisonText(text:string,groupItems=false){
  const categories=facilityCategories.map(([,label])=>label).join('|');
  const boundary=new RegExp(`(?<=\\.)\\s+|(?=(?:${categories}|버스|지하철):|월 통학비\\(|지역 통계 기반 참고 합계\\()`,'u');
  const labelPattern=new RegExp(`^(주변 대중교통:\\s*)?(${categories}|버스|지하철|월 통학비|지역 월세 통계|지역 통계 기반 참고 합계|가까운 공식 측정지점 기준)(?=[:(\\s])`,'u');
  const lines=text.split(boundary).map(part=>part.trim()).filter(Boolean).map(part=>{
    const label=part.match(labelPattern);
    if(label){const before=label[1]??'';return {before,label:label[2],after:part.slice(before.length+label[2].length)};}
    const journey=part.match(/^(.+?까지 예상)(?=\s+집\s)/u);
    if(journey)return {before:'',label:journey[1],after:part.slice(journey[1].length)};
    // The same-region rent sentence starts with the region rather than the metric name.
    const metric='지역 월세 통계',at=part.indexOf(metric);
    if(at>=0)return {before:part.slice(0,at),label:metric,after:part.slice(at+metric.length)};
    return {before:'',label:'',after:part};
  });
  if(!groupItems)return lines; // Keep the existing noise presentation.
  return lines.reduce<typeof lines>((paragraphs,line)=>{
    const content=line.before+line.label+line.after;
    if(content.trim()==='주변 대중교통:')return paragraphs;
    const previous=paragraphs[paragraphs.length-1];
    if(previous&&(!line.label||line.label===previous.label))previous.after+=' '+content;
    else paragraphs.push({...line});
    return paragraphs;
  },[]);
}
