import assert from 'node:assert/strict';

export class WalletLaneTimeout extends Error {}

// Only background reads may be overtaken. Never queue a second payment or
// cross an operation that can change wallet state.
export class WalletPaymentLane {
 active=false;
 queue=[];
 get pending(){return !!this.active||this.queue.length>0;}
 get readsOnly(){return (!this.active||this.active.background)&&this.queue.every(t=>t.background);}
 // Wait outside the payment queue. The caller must recheck the normal
 // admission guard after this await. Never claim a payment or lock slot.
 async waitForInbox(valid,now=()=>performance.now(),pause=ms=>new Promise(r=>setTimeout(r,ms))){
  const end=now()+5000;
  while(this.pending&&this.readsOnly&&now()<end){
   assert(valid(),'Wallet session changed.');
   await pause(50);
  }
  assert(valid(),'Wallet session changed.');
 }
 async run({busy,valid,execute,waitForCurrent=false,background=false,payment=false,timeoutMs=10000,timeoutMessage='Verification is still finishing. No new payment was created. Try again shortly.',pause=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now}){
  const end=now()+timeoutMs;
  const ticket={background};
  const check=()=>{
   assert(valid(),'Wallet session or confirmation changed. Review again.');
   if(now()>=end)throw new WalletLaneTimeout(timeoutMessage);
  };
  if(this.pending){
   assert(payment?this.readsOnly:waitForCurrent,'A wallet operation is already in progress.');
   // The single priority slot does not consume any of the eight ordinary places.
   if(payment)this.queue.unshift(ticket);
   else{
    assert(this.queue.length<8,'Wallet review queue is full. Please try again shortly.');
    this.queue.push(ticket);
   }
   try{
    while(this.active||this.queue[0]!==ticket){check();await pause(50);}
   }finally{this.queue.splice(this.queue.indexOf(ticket),1);}
  }
  this.active=ticket;
  try{
   while(busy()){check();await pause(50);}
   check();
   return await execute();
  }finally{this.active=false;}
 }
}

// Reserve a session change before waiting, so periodic verification cannot
// start another operation between completion of the old one and locking.
export class WalletSessionDrain {
 pending=false;
 async run({busy,valid,close,timeoutMs=10000,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now}){
  assert(!this.pending,'Wallet switching is already in progress.');
  this.pending=true;
  try{
   const end=now()+timeoutMs;
   while(busy()){
    assert(valid(),'Wallet session changed.');
    assert(now()<end,'The current wallet operation is still finishing. Your wallet remains open. Try switching again shortly.');
    await pause(50);
   }
   assert(valid(),'Wallet session changed.');
   return close();
  }finally{this.pending=false;}
 }
}
