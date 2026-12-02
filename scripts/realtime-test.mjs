import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {scryptSync} from 'node:crypto';
import {pythonCommand} from './python-server.mjs';
const password='Legacy-Test-Only-123',salt='0123456789abcdef0123456789abcdef';
const fixture={password,salt,hash:scryptSync(password,salt,64).toString('hex')};
const child=spawn(pythonCommand(),['scripts/test_realtime.py'],{env:{...process.env,LEGACY_SCRYPT_FIXTURE:JSON.stringify(fixture)},stdio:'inherit',windowsHide:true});
const [code]=await once(child,'exit');process.exitCode=code??1;
