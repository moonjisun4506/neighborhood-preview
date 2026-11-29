import type {FacilityCategory} from './facilities';

// Visual-only spec shared by map markers and list icons. Colours live in globals.css under [data-icon-key].
// Brand categories use a generic symbol plus a text label, never the brand's own logo.
export type PlaceIconKey=FacilityCategory|'bus'|'subway';
export const placeIcons:Record<PlaceIconKey,{symbol:string;label?:string}>={
  convenience:{symbol:'local_convenience_store'},
  market:{symbol:'shopping_cart'},
  daiso:{symbol:'shopping_basket',label:'다이소'},
  oliveyoung:{symbol:'spa',label:'올리브영'},
  cafe:{symbol:'local_cafe'},
  study:{symbol:'menu_book'},
  print:{symbol:'print'},
  laundry:{symbol:'local_laundry_service'},
  park:{symbol:'park'},
  medical:{symbol:'local_pharmacy'},
  bus:{symbol:'directions_bus'},
  subway:{symbol:'subway'},
};

/** DOM version of <PlaceIcon/> for Kakao CustomOverlay content. */
export function createPlaceIconElement(key:PlaceIconKey):HTMLSpanElement{
  const wrap=document.createElement('span');wrap.className='place-icon';wrap.dataset.iconKey=key;wrap.setAttribute('aria-hidden','true');
  const symbol=document.createElement('span');symbol.className='material-symbols-outlined';symbol.textContent=placeIcons[key].symbol;wrap.appendChild(symbol);
  return wrap;
}
