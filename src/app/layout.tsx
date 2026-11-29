import type {Metadata} from 'next';
import {AppProvider} from '@/components/app-provider';
import {AuthProvider} from '@/components/auth-provider';
import {FacilitiesProvider} from '@/components/facilities-provider';
import {SafetyProvider} from '@/components/safety-provider';
import {NoiseProvider} from '@/components/noise-provider';
import {TransitProvider} from '@/components/transit-provider';
import {SelectionProvider} from '@/components/selection-provider';
import {Header} from '@/components/shell';
import {RentProvider} from '@/components/rent-provider';
import {WishesProvider} from '@/components/wishes-provider';
import {RecommendProvider} from '@/components/recommend-provider';
import {AddressChatDock} from '@/components/address-chat';
import './globals.css';
import './zip.css';
export const metadata:Metadata={title:{default:'미리보기.zip > 동네 미리보기',template:'%s | 미리보기.zip'},icons:{icon:'/icons/favicon.png'},description:'직접 선택한 집 주소 주변의 생활환경을 지도에서 살펴보고 후보 주소를 저장·메모·비교하는 웹앱.'};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="ko"><body><AuthProvider><AppProvider><SelectionProvider><FacilitiesProvider><TransitProvider><NoiseProvider><SafetyProvider><RentProvider><WishesProvider><RecommendProvider><a href="#content" className="skip-link">본문으로 이동</a><Header/><div className="app-body"><main id="content">{children}</main><AddressChatDock/></div></RecommendProvider></WishesProvider></RentProvider></SafetyProvider></NoiseProvider></TransitProvider></FacilitiesProvider></SelectionProvider></AppProvider></AuthProvider></body></html>;}
