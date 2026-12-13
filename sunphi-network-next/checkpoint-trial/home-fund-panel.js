// SPDX-License-Identifier: GPL-3.0-only
import {mountFundControl} from './home-fund-control.js';

export function fundPanel(api){
  const panel=document.getElementById('wallet-fund-control');
  let identity='',version=0,refresh,dialog,lastCheck=0,checking=false;
  function password(){
    dialog=document.createElement('dialog');
    dialog.innerHTML='<form method="dialog"><h2>Confirm Fund decision</h2><label>Management wallet password<input type="password" autocomplete="current-password" required></label><footer><button value="cancel" formnovalidate>Cancel</button><button value="submit">Submit decision</button></footer></form>';
    const current=dialog,input=current.querySelector('input');
    document.body.append(current);current.showModal();input.focus();
    return new Promise(resolve=>{current.onclose=()=>{
      const value=current.returnValue==='submit'?input.value:null;
      input.value='';current.remove();if(dialog===current)dialog=null;resolve(value);
    };});
  }
  return function update(s){
    const id=s.locked?'':[s.activeWallet,s.owner,s.network,Boolean(s.fundManagement)].join('/');
    if(id!==identity){
      identity=id;const generation=++version;dialog?.close();refresh=null;lastCheck=0;checking=false;panel.replaceChildren();
      panel.hidden=!id;
      if(id){
        const call=async(route,body)=>{
          if(version!==generation)throw Error('Wallet session changed.');
          const result=await api('/reserve/fund/'+route,body);
          if(version!==generation)throw Error('Wallet session changed.');return result;
        };
        refresh=mountFundControl({panel,role:s.fundManagement?'company':'fund',
          read:()=>call('status',{}),lookup:text=>call('lookup',{sourceHeight:Number(text)}),
          relay:async ref=>{const pw=await password();return pw===null?{status:'cancelled'}:call('relay',{...ref,password:pw});},
          setFundLocked:locked=>{panel.dataset.saleLocked=String(locked);}
        });
        lastCheck=Date.now();
      }
    }
    if(refresh&&!checking&&Date.now()-lastCheck>15000&&panel.getClientRects().length){
      lastCheck=Date.now();checking=true;const generation=version;
      refresh().finally(()=>{if(version===generation)checking=false;});
    }
  };
}
