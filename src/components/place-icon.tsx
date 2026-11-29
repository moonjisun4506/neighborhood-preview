import {placeIcons,type PlaceIconKey} from '@/lib/place-icons';
export function PlaceIcon({kind}:{kind:PlaceIconKey}){
  return <span className="place-icon" data-icon-key={kind} aria-hidden="true"><span className="material-symbols-outlined">{placeIcons[kind].symbol}</span></span>;
}
