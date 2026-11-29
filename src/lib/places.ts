// 주요 장소: the one registered place (school, work or any frequently visited place) used for routes.
export const placeTypes={school:'학교',work:'직장',place:'자주 가는 곳'} as const;
export type PlaceType=keyof typeof placeTypes;
export const placeTypeLabel=(type:string)=>placeTypes[(type in placeTypes?type:'school') as PlaceType];
/** User-given name first, otherwise the Kakao place name. */
export const placeDisplayName=(name:string,location:{label:string}|null)=>name.trim()||location?.label||'';
