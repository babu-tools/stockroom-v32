import {z} from "zod";
import {DAY, isDay} from "./domain.ts";
import {storageKey} from "./namespace.ts";

// This is only a short-lived editor buffer. It can never commit an order or receipt.
const clock=z.string().regex(/^(?:|(?:[01]\d|2[0-3]):[0-5]\d)$/);
const fields=z.discriminatedUnion("type",[
  z.object({
    type:z.literal("quantity"), id:z.number().int().positive(),
    cases:z.number().finite().nullable(), loose:z.number().finite().nullable()
  }).strict(),
  z.object({
    type:z.literal("time"),date:z.string().refine(isDay), start:clock,end:clock
  }).strict()
]);
export type PendingInput=z.infer<typeof fields>;
const entry=z.object({
  revision:z.number().int().nonnegative(), until:z.number().int(), fields
}).strict();
const key=storageKey("stockroom-unconfirmed");

export function readInput(revision:number|undefined,now=Date.now()):PendingInput|null{
  if(revision===undefined)return null;
  try{
    const value=sessionStorage.getItem(key);
    if(!value)return null;
    const parsed=entry.safeParse(JSON.parse(value));
    if(parsed.success && parsed.data.revision===revision && parsed.data.until>now)
      return parsed.data.fields;
    sessionStorage.removeItem(key);
  }catch{/* Saving the confirmed list in IndexedDB still works. */}
  return null;
}
export function rememberInput(revision:number,fields:PendingInput,now=Date.now()){
  try{
    sessionStorage.setItem(key,JSON.stringify({revision,until:now+DAY,fields}));
  }catch{/* Session storage can be unavailable in private browsing. */}
}
export function forgetInput(){
  try{sessionStorage.removeItem(key)}catch{/* No session storage. */}
}
