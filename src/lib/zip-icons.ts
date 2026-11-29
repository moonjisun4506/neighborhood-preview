import type {FacilityCategory} from './facilities';
// my-area(미리보기.zip)의 3D 아이콘. 아이콘이 없는 종류는 짧은 글자로 표시한다.
const facility:Partial<Record<FacilityCategory,string>>={cafe:'/icons/cafe.png',convenience:'/icons/convenience.png',market:'/icons/mart.png',daiso:'/icons/living.png',oliveyoung:'/icons/cosmetics.png',study:'/icons/studycafe.png',print:'/icons/printcafe.png',laundry:'/icons/laundry.png',park:'/icons/park.png',medical:'/icons/pharmacy.png'};
const short:Record<FacilityCategory,string>={convenience:'편의',market:'마트',daiso:'다이소',oliveyoung:'올영',cafe:'카페',study:'스터디',print:'프린트',laundry:'세탁',park:'공원',medical:'병원'};
export const stationIcon={bus:'/icons/bus.png',subway:'/icons/subway.png'} as const;
export const homeIcon='/icons/home.png';
export const noiseIcon='/icons/noise.png';
export function facilityIcon(category:FacilityCategory){return facility[category]??null;}
export function facilityShort(category:FacilityCategory){return short[category];}
/** Builds the white round icon used on the map and in lists (DOM, for Kakao overlays). */
export function iconNode(src:string|null,text:string,className='map-icon'){
  const box=document.createElement('span');box.className=className;
  if(src){const img=document.createElement('img');img.src=src;img.alt='';img.width=30;img.height=30;box.appendChild(img);}
  else{const label=document.createElement('span');label.className='map-icon-text';label.textContent=text;box.appendChild(label);}
  return box;
}
