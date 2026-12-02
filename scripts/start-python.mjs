import {spawn} from 'node:child_process';
import {pythonCommand} from './python-server.mjs';
const child=spawn(pythonCommand(),process.argv.slice(2).length?process.argv.slice(2):['server.py'],{stdio:'inherit',windowsHide:true});
child.on('error',error=>{console.error(error.message);process.exitCode=1;});
child.on('exit',code=>{process.exitCode=code??1;});
