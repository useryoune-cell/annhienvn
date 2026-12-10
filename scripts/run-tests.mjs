import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { once } from 'node:events';
import {pythonCommand,stopPython} from './python-server.mjs';
const artifacts=resolve('artifacts');mkdirSync(artifacts,{recursive:true});const root=mkdtempSync(join(artifacts,'test-suite-'));const port=33000+Math.floor(Math.random()*10000);
const env={...process.env,APP_ENV:'test',NODE_ENV:'test',PORT:String(port),DATA_DIR:root,TEST_URL:`http://localhost:${port}`};delete env.TEST_RESUME;
const server=spawn(pythonCommand(),['server.py'],{env,stdio:['ignore','pipe','pipe'],windowsHide:true});let output='';server.stdout.on('data',chunk=>{output+=chunk;});server.stderr.on('data',chunk=>{output+=chunk;});
try{
 for(let n=0;!output.includes('Hieu AI running');n++){if(n>100||server.exitCode!==null)throw Error('Test server failed: '+output);await new Promise(r=>setTimeout(r,100));}
 const all=['production-test','family-test','smoke','voice-smoke','voice-fallback-test','cough-test','error-ui-test','system-test','mobile-ui-test','health-test','community-reply-test','read-aloud-test','camera-pulse-browser-test','pillars-browser-test','image-source-test','realtime-test'];const selected=process.argv.slice(2);if(selected.some(t=>!all.includes(t)))throw Error('Unknown test group');
 for(const test of selected.length?selected:all){
  console.log(`\nTesting ${test} ...`);const child=spawn(process.execPath,[`scripts/${test}.mjs`],{env,stdio:'inherit',windowsHide:true});const [code]=await once(child,'exit');if(code!==0)throw Error(`${test} failed with exit code ${code}`);
 }
 console.log(process.argv.length>2?'\nPASS: selected test groups.':'\nPASS: full family and care regression suite. Live Voice remains subject to provider scopes.');
}catch(error){console.error(error.message);process.exitCode=1;}
finally{
 await stopPython(server);
 if(dirname(root)===artifacts&&root.startsWith(join(artifacts,'test-suite-')))rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:100});
}
