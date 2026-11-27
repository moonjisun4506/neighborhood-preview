// 메인 한 화면(지도·동네정보·주요장소·메모장)을 쓰는 주소들. 예전 탭 주소도 같은 화면으로 연다.
export const workspacePaths=['/','/explore','/transport','/summary'] as const;
export function isWorkspacePath(path:string|null){return workspacePaths.includes((path??'') as typeof workspacePaths[number]);}
