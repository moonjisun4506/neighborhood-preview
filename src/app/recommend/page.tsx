import {redirect} from 'next/navigation';
// The separate AI 동네 추천 tab was removed; recommendations now run in the fixed AI chat. Old links land on the map workspace.
export default function Recommend(){redirect('/explore');}
