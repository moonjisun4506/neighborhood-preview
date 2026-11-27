import type {Metadata} from 'next';
import {MainScreen} from '@/components/main-screen';
export const metadata:Metadata={title:'교통·소음·치안'};
export default function Transport(){return <MainScreen initialView="commute"/>;}
