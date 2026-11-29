// Downloads the official Seoul bus route files (no API key): routes-per-stop (OA-1095). Route types follow the Seoul numbering system (the official route-ID file has no type column).
const fs=require('node:fs/promises'),{createHash}=require('node:crypto');
const files=[
 {inf:'OA-1095',page:'https://data.seoul.go.kr/dataList/OA-1095/F/1/datasetView.do',title:/title="(서울시버스노선별정류소정보\((\d{8})\)\.xlsx)"[^>]*onclick="javascript:downloadFile\('(\d+)'\)/,out:'data/transit/seoul-route-stops.xlsx'},
];
async function main(){
 const provenance=[];await fs.mkdir('data/transit',{recursive:true});
 for(const f of files){
  const html=await(await fetch(f.page,{signal:AbortSignal.timeout(30000)})).text(),match=html.match(f.title),infSeq=html.match(/name="frmFile"[\s\S]*?name="infSeq" value="(\d+)"/)?.[1];if(!match||!infSeq)throw Error('Official file reference missing: '+f.inf);
  const r=await fetch('https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?useCache=false',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({infId:f.inf,infSeq,seq:match[3],seqNo:''}),signal:AbortSignal.timeout(60000)}),bytes=Buffer.from(await r.arrayBuffer());
  if(!r.ok||bytes[0]!==0x50||bytes[1]!==0x4b)throw Error('Official XLSX not returned: '+f.inf);await fs.writeFile(f.out,bytes);
  provenance.push({infId:f.inf,sourceUrl:f.page,provider:'서울특별시 · 서울 열린데이터광장',fileName:match[1],asOf:match[2],downloadedAt:new Date().toISOString(),bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),license:'공공누리 제1유형 · 출처표시'});
 }
 await fs.writeFile('data/transit/seoul-bus-routes-provenance.json',JSON.stringify(provenance,null,2));console.log(JSON.stringify(provenance));
}
main().catch(e=>{console.error('Official Seoul route download failed. No keys used.',e.message);process.exitCode=1;});
