import data from '@/data/seoul-safe-routes.json';
import type {Coordinates} from './demo-data';
import type {SafeRoute,SafeRouteResult,SafeRouteSource} from './safe-routes';
// 정적 공식 자료(scripts/prepare-safe-routes.cjs로 변환)만 읽는다. 외부 API 호출 없음.
type Raw=Omit<SafeRoute,'distanceMeters'>&{geometryMeters:number};
const routes=data.routes as unknown as Raw[],source=data.source as unknown as SafeRouteSource;
const R=6371008.8,rad=Math.PI/180;
/** Shortest straight-line distance (m) from a point to a WGS84 polyline, using a local equirectangular projection around the point. */
export function distanceToLines(origin:Coordinates,lines:[number,number][][]):number{
  const kx=R*rad*Math.cos(origin.lat*rad),ky=R*rad;let best=Infinity;
  for(const line of lines)for(let i=1;i<line.length;i++){
    const ax=(line[i-1][0]-origin.lng)*kx,ay=(line[i-1][1]-origin.lat)*ky,bx=(line[i][0]-origin.lng)*kx,by=(line[i][1]-origin.lat)*ky;
    const dx=bx-ax,dy=by-ay,len=dx*dx+dy*dy,t=len?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/len)):0;best=Math.min(best,Math.hypot(ax+t*dx,ay+t*dy));
  }
  return best;
}
/** Routes whose nearest point is within the radius; each route keeps its full official geometry (never clipped or simplified). */
export function nearbySafeRoutes(origin:Coordinates,radius:number):SafeRouteResult{
  const near=routes.flatMap(({geometryMeters:_g,...route})=>{const distanceMeters=distanceToLines(origin,route.lines);return distanceMeters<=radius?[{...route,distanceMeters:Math.round(distanceMeters)}]:[];})
    .sort((a,b)=>a.distanceMeters-b.distanceMeters||a.id.localeCompare(b.id));
  return {status:'ok',origin,radius,routes:near,source:{datasetId:source.datasetId,title:source.title,provider:source.provider,pageUrl:source.pageUrl,portalDataUpdated:source.portalDataUpdated,surveyRange:source.surveyRange,license:source.license}};
}
