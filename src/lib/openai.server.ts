// OpenAI Responses API를 JSON 스키마(strict)로 부르는 작은 도우미. 입력 내용은 로그에 남기지 않는다.
export class OpenAiError extends Error{constructor(message:string,public status=502){super(message);}}
export async function structuredResponse<T>(options:{instructions:string;input:unknown;name:string;schema:Record<string,unknown>;maxTokens?:number;signal?:AbortSignal}):Promise<T>{
  const key=process.env.OPENAI_API_KEY?.trim();if(!key)throw new OpenAiError('OpenAI 서버 인증키 설정이 필요합니다.',503);
  const model=process.env.OPENAI_SUMMARY_MODEL?.trim()||'gpt-4.1-mini';
  let response:Response;
  try{response=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},signal:options.signal??AbortSignal.timeout(45000),
    body:JSON.stringify({model,store:false,max_output_tokens:options.maxTokens??1200,instructions:options.instructions,input:typeof options.input==='string'?options.input:JSON.stringify(options.input),text:{format:{type:'json_schema',name:options.name,strict:true,schema:options.schema}}})});}
  catch{throw new OpenAiError('AI 응답이 지연되거나 연결에 실패했습니다. 다시 시도해 주세요.');}
  if(!response.ok)throw new OpenAiError(response.status===429?'OpenAI 요청 한도 또는 사용 가능 잔액을 확인해 주세요.':response.status===401||response.status===403?'OpenAI 인증키·모델 사용 권한을 확인해 주세요.':'AI 제공사 오류로 응답을 만들지 못했습니다.',response.status===429?429:502);
  const body=await response.json();if(body.status!=='completed')throw new OpenAiError('AI 응답이 완료되지 않았습니다. 다시 시도해 주세요.');
  const text=body.output?.flatMap((o:{content?:{type:string;text?:string}[]})=>o.content??[]).filter((c:{type:string})=>c.type==='output_text').map((c:{text:string})=>c.text).join('');
  try{return JSON.parse(text??'') as T;}catch{throw new OpenAiError('AI 응답 형식을 확인하지 못했습니다.');}
}
export const openAiModel=()=>process.env.OPENAI_SUMMARY_MODEL?.trim()||'gpt-4.1-mini';
