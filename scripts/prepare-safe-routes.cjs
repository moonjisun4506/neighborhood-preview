// Offline: converts the official Seoul 안심귀갓길 SHP (OA-21695, WGS84 polylines) in data/safe-routes/
// into src/data/seoul-safe-routes.json. No network call; only routes and vertices present in the file are kept.
const fs=require('node:fs'),crypto=require('node:crypto');
const dir='data/safe-routes/',meta=JSON.parse(fs.readFileSync(dir+'provenance.json','utf8'));
const shp=fs.readFileSync(dir+'OA-21695.shp'),dbf=fs.readFileSync(dir+'OA-21695.dbf'),prj=fs.readFileSync(dir+'OA-21695.prj','utf8');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
if(sha(shp)!==meta.shpSha256||sha(dbf)!==meta.dbfSha256)throw Error('SHP/DBF bytes differ from provenance; nothing written.');
if(!/GCS_WGS_1984/.test(prj))throw Error('Unexpected coordinate system; nothing written.');
if(shp.readInt32LE(32)!==3)throw Error('Not a polyline shapefile.');
// DBF (EUC-KR)
const decoder=new TextDecoder('euc-kr'),count=dbf.readUInt32LE(4),headerLen=dbf.readUInt16LE(8),recLen=dbf.readUInt16LE(10),fields=[];
for(let off=32;dbf[off]!==0x0d;off+=32)fields.push({name:decoder.decode(dbf.subarray(off,off+11)).replace(/\0.*$/s,''),length:dbf[off+16]});
const rows=[];for(let i=0;i<count;i++){const start=headerLen+i*recLen;if(dbf[start]!==0x20)throw Error('Deleted DBF record found.');let p=start+1;const row={};for(const f of fields){row[f.name]=decoder.decode(dbf.subarray(p,p+f.length)).trim();p+=f.length;}rows.push(row);}
// SHP polylines
const shapes=[];for(let pos=100;pos<shp.length;){const len=shp.readInt32BE(pos+4)*2,type=shp.readInt32LE(pos+8);if(type!==3)throw Error('Non-polyline record.');
  const nParts=shp.readInt32LE(pos+44),nPoints=shp.readInt32LE(pos+48),partsAt=pos+52,pointsAt=partsAt+4*nParts,starts=[];for(let k=0;k<nParts;k++)starts.push(shp.readInt32LE(partsAt+4*k));
  const lines=starts.map((s,k)=>{const end=k+1<nParts?starts[k+1]:nPoints,line=[];for(let j=s;j<end;j++){const lng=shp.readDoubleLE(pointsAt+16*j),lat=shp.readDoubleLE(pointsAt+16*j+8);line.push([Math.round(lng*1e7)/1e7,Math.round(lat*1e7)/1e7]);}return line;});
  shapes.push(lines);pos+=8+len;}
if(shapes.length!==rows.length)throw Error('SHP/DBF record counts differ.');
const date=s=>/^\d{8}$/.test(s)?`${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6)}`:null;
const rad=Math.PI/180,meters=(a,b)=>{const h=Math.sin((b[1]-a[1])*rad/2)**2+Math.cos(a[1]*rad)*Math.cos(b[1]*rad)*Math.sin((b[0]-a[0])*rad/2)**2;return 6371008.8*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));};
const routes=rows.map((r,i)=>{const lines=shapes[i];if(!lines.length||lines.some(l=>l.length<2))throw Error('Route without line geometry: '+r['안심귀갓_3']);
  for(const [lng,lat] of lines.flat())if(!(lng>126.7&&lng<127.3&&lat>37.4&&lat<37.72))throw Error('Vertex outside Seoul: '+r['안심귀갓_3']);
  const geometryLength=lines.reduce((s,l)=>s+l.slice(1).reduce((t,pt,k)=>t+meters(l[k],pt),0),0);
  return {id:r['안심귀갓_3'],name:r['안심귀갓_4'],district:r['시군구명'],dong:r['읍면동명'],detail:r['세부위치']||null,builtYear:r['조성년월']||null,surveyDate:date(r['데이터 기']),lengthMeters:Number(r['길이'])||null,geometryMeters:Math.round(geometryLength*10)/10,lines};});
const ids=new Set(routes.map(r=>r.id));if(ids.size!==routes.length)throw Error('Duplicate route IDs.');
const surveys=routes.map(r=>r.surveyDate).filter(Boolean).sort();
const out={source:{...meta,surveyRange:[surveys[0],surveys.at(-1)]},routes};
fs.writeFileSync('src/data/seoul-safe-routes.json',JSON.stringify(out));
const ratios=routes.filter(r=>r.lengthMeters).map(r=>r.geometryMeters/r.lengthMeters).sort((a,b)=>a-b);
console.log(JSON.stringify({routes:routes.length,parts:routes.reduce((s,r)=>s+r.lines.length,0),vertices:routes.reduce((s,r)=>s+r.lines.flat().length,0),surveyRange:out.source.surveyRange,districts:new Set(routes.map(r=>r.district)).size,lengthRatio:{p5:ratios[Math.floor(ratios.length*.05)].toFixed(3),median:ratios[Math.floor(ratios.length/2)].toFixed(3),p95:ratios[Math.floor(ratios.length*.95)].toFixed(3)},bytes:fs.statSync('src/data/seoul-safe-routes.json').size}));
