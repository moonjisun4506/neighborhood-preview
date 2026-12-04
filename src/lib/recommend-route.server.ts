import type {NextRequest} from 'next/server';
import {hitLimit,ipKey,json,readJson,sameSiteRequest} from './auth.server';
import {validAddress} from './saved.server';
import {isFacilityCategory} from './facilities';
import {hasDistanceCondition,hasTimeCondition,type Conditions} from './recommend';
const finite=(v:unknown)=>typeof v==='number'&&Number.isFinite(v);
export const validPoint=(p:unknown):p is {lat:number;lng:number}=>!!p&&typeof p==='object'&&finite((p as {lat:unknown}).lat)&&finite((p as {lng:unknown}).lng)&&Math.abs((p as {lat:number}).lat)<=90&&Math.abs((p as {lng:number}).lng)<=180;
/** Server-side validation of client-held conditions (the client never chooses API budgets). */
export function validConditions(v:unknown):v is Conditions{
  if(!v||typeof v!=='object')return false;const c=v as Conditions;
  return (c.destination===null||!!c.destination&&typeof c.destination.label==='string'&&c.destination.label.length<=100&&typeof c.destination.address==='string'&&c.destination.address.length<=300&&validPoint(c.destination.coordinates))&&(c.mode===null||c.mode==='transit'||c.mode==='walk'||c.mode==='either')&&(c.maxKm===undefined||c.maxKm===null||finite(c.maxKm)&&c.maxKm>=0.1&&c.maxKm<=20)&&(c.maxMinutes===null||Number.isInteger(c.maxMinutes)&&c.maxMinutes>=5&&c.maxMinutes<=90)&&typeof c.destinationRequired==='boolean'&&Array.isArray(c.facilities)&&c.facilities.length<=6&&c.facilities.every(f=>isFacilityCategory(f?.category)&&Number.isInteger(f.maxWalkMinutes)&&f.maxWalkMinutes>=1&&f.maxWalkMinutes<=30&&typeof f.required==='boolean')&&Number.isInteger(c.count)&&c.count>=1&&c.count<=3;
}
/** Searchable: a destination plus a time condition (mode + minutes) and/or a straight-line distance condition. */
export const ready=(c:Conditions)=>!!c.destination&&(hasTimeCondition(c)||hasDistanceCondition(c));
/** Same-site JSON POST + per-address rate limit. Returns the parsed body or an error response. */
export async function guard(request:NextRequest,kind:string,limit:number,windowSeconds:number,size=60000){
  if(!sameSiteRequest(request))return {error:json({error:'같은 사이트에서 요청해 주세요.'},403)};
  if(await hitLimit(ipKey('recommend-'+kind,request),limit,windowSeconds).catch(()=>0))return {error:json({code:'RATE_LIMIT',error:'요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.'},429)};
  const body=await readJson(request,size);if(!body)return {error:json({error:'요청 형식을 확인해 주세요.'},400)};return {body};
}
export {json,validAddress};
