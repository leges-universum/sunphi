import {localConfig} from './work-control.mjs';
import {runWork} from './work-loop.mjs';
import {readServerWorkKey} from './reward-services.mjs';
process.once('disconnect',()=>process.exit(0));
try{await runWork(()=>localConfig(process.argv[2]),readServerWorkKey)}
catch{process.exitCode=1}
finally{if(process.connected)process.disconnect()}
