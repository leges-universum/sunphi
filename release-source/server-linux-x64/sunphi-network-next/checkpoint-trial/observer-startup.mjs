// Retry only a failed lease allocation. Each attempt re-reads status, canonical
// commit and authenticated state. Never retry registration, submission or signing.
import {setTimeout as wait} from 'node:timers/promises';
export async function startupSummary(ledger, {pause=wait,clock=()=>performance.now(),report=message=>console.error(message)}={}){
 const until=clock()+12000;
 const delays=[1250,2000,3500];
 for(let attempt=0;;attempt++){
  try{return await ledger.summary();}
  catch(e){
   const delay=delays[attempt];
   if(e?.retryObserverLease!==true||delay===undefined||clock()+delay>=until)throw e;
   report('Observer startup: temporary read lease failure. Reading a fresh checkpoint ('+(attempt+2)+'/4).');
   await pause(delay);
   if(clock()>=until)throw e;
  }
 }
}
