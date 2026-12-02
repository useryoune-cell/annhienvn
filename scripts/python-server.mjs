import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
export function pythonCommand() {
 const local=resolve(process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python');
 return process.env.PYTHON_BINARY||(existsSync(local)?local:process.platform==='win32'?'python':'python3');
}
export async function stopPython(child){
 if(!child||child.exitCode!==null)return;
 const ended=once(child,'exit');
 if(process.platform==='win32'){
  const stop=spawn('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});await once(stop,'exit');
 }else child.kill();
 await ended;
}
