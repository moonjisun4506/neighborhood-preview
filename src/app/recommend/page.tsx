import type {Metadata} from 'next';
import {DesignScreen} from '@/components/design-screen';
export const metadata:Metadata={title:'AI 동네 추천'};
export default function Recommend(){return <DesignScreen page="recommend"/>;}
