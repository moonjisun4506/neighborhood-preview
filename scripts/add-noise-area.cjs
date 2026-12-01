// Offline: adds the official CSV '지역'(일반/도로) and '도시' columns to src/data/noise-csv-2025.json.
// Reads only data/noise/environment-2025.csv (checked in). No network call; coordinates are untouched.
const fs=require('node:fs');const {csv}=require('./prepare-noise-csv.cjs');
const meta=JSON.parse(fs.readFileSync('data/noise/csv-provenance.json','utf8'));
const rows=csv(new TextDecoder(meta.encoding,{fatal:true}).decode(fs.readFileSync('data/noise/environment-2025.csv'))),headers=rows.shift();
const raw=rows.map(row=>Object.fromEntries(headers.map((h,i)=>[h,row[i]])));
const path='src/data/noise-csv-2025.json',data=JSON.parse(fs.readFileSync(path,'utf8'));let joined=0;
for(const record of data.records){
  const hits=raw.filter(r=>r['측정지점']===record.name&&r['측정연도']===record.year&&r['분기']===record.quarter&&r['주간평균']===String(record.day)&&r['야간평균']===String(record.night));
  if(hits.length!==1||!['일반','도로'].includes(hits[0]['지역']))throw Error('CSV join is not unique for one record; nothing written.');
  record.area=hits[0]['지역'];record.city=hits[0]['도시'];joined++;
}
fs.writeFileSync(path,JSON.stringify(data));console.log(JSON.stringify({records:data.records.length,joined}));
