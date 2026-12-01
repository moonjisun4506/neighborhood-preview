import {Fragment,type ReactNode} from 'react';

// AI 답변에서 허용한 Markdown(### 소제목, - 목록, **굵게**)만 React 요소로 바꾼다.
// HTML로 해석하지 않고 모두 React 텍스트로 넣으므로 답변 속 태그·스크립트는 글자 그대로만 보인다.
const bold=/(\*\*[^*\n]+?\*\*)/g;
function inline(text:string):ReactNode[]{
  return text.split(bold).filter(Boolean).map((part,i)=>/^\*\*[^*\n]+\*\*$/.test(part)?<strong key={i}>{part.slice(2,-2)}</strong>:<Fragment key={i}>{part.replace(/\*\*/g,'')}</Fragment>);
}

export function ChatMarkdown({text}:{text:string}){
  const blocks:ReactNode[]=[];let list:string[]=[];
  const flushList=()=>{if(list.length){const items=list;blocks.push(<ul key={blocks.length}>{items.map((item,i)=><li key={i}>{inline(item)}</li>)}</ul>);list=[];}};
  for(const raw of text.replace(/\r\n?/g,'\n').split('\n')){
    const line=raw.trim();if(!line){flushList();continue;}
    const heading=line.match(/^#{1,6}\s+(.+?)\s*#*$/),item=line.match(/^[-*•]\s+(.+)$/);
    if(item){list.push(item[1]);continue;}
    flushList();
    blocks.push(heading?<h4 key={blocks.length}>{inline(heading[1].replace(/\*\*/g,''))}</h4>:<p key={blocks.length}>{inline(line)}</p>);
  }
  flushList();
  return <div className="chat-md">{blocks}</div>;
}
