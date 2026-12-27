// Operator diagnostic. No wallet, credentials, payment data or signing.
import {checkEthereum} from './exchange-ethereum.mjs';
try{
 const {block,assets,checkedAt}=await checkEthereum();
 console.log(JSON.stringify({network:'Ethereum',chainId:1,block,assets,checkedAt,tradeEnabled:false}));
}catch{
 console.error('Could not verify all three Ethereum contracts with both sources.');
 process.exitCode=1;
}
