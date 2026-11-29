// Routes stopping at a Seoul bus stop (official OA-1095 snapshot). Not real-time arrival or operation data.
export type BusKind='trunk'|'branch'|'express'|'circular'|'village'|'night'|'custom'|'airport'|'other';
export type BusRoute={name:string;kind:BusKind};
export type BusRoutesResult={status:'ok'|'empty';arsId:string;routes:BusRoute[];asOf:string;source:string;sourceUrl:string};
export const busKindLabels:Record<BusKind,string>={trunk:'간선',branch:'지선',express:'광역',circular:'순환',village:'마을',night:'심야',custom:'맞춤',airport:'공항',other:'기타'};
const order:BusKind[]=['trunk','branch','express','circular','night','village','custom','airport','other'];
/** Seoul route-numbering system: 3 digits 간선, 4 digits 지선 (9xxx 광역, 8xxx 맞춤, 60xx 공항), 2 digits 순환, N 심야, 구 이름+번호 마을. */
export function busKind(name:string):BusKind{
  if(/^N\d/.test(name)||name.startsWith('심야'))return 'night';
  if(/^\d{2}[A-Z]?$/.test(name))return 'circular';
  if(/^\d{3}(?!\d)/.test(name))return 'trunk';
  if(/^9\d{3}/.test(name))return 'express';
  if(/^8\d{3}/.test(name))return 'custom';
  if(/^60\d{2}(?!\d)/.test(name))return 'airport';
  if(/^\d{4}/.test(name))return 'branch';
  if(/^[가-힣]{2,4}\d{2}/.test(name)&&!name.startsWith('새벽'))return 'village';
  return 'other';
}
export const sortRoutes=(routes:BusRoute[])=>[...routes].sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind)||a.name.localeCompare(b.name,'ko',{numeric:true}));
export const validArsId=(value:string|null):value is string=>!!value&&/^\d{5}$/.test(value);
