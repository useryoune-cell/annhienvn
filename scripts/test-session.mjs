import { randomBytes } from 'node:crypto';
export async function testFamily(client, base) {
 const http=client.request||client;
 const suffix=randomBytes(6).toString('hex');
 const credentials={name:'Người kiểm thử',email:`test-${suffix}@example.test`,password:'Test-only-Password-123',familyName:`Gia đình kiểm thử ${suffix}`};
 const response=await http.post(base+'/api/register',{data:{name:credentials.name,email:credentials.email,password:credentials.password}});
 if(response.status()!==201)throw new Error('Cannot create isolated test account: '+await response.text());
 const registered=await response.json();if(registered.family!==null)throw new Error('Registration must not create a family');
 const family=await http.post(base+'/api/family',{data:{name:credentials.familyName,relationship:'Người tạo'}});
 if(family.status()!==201)throw new Error('Cannot create family inside account: '+await family.text());
 return {...await family.json(),credentials};
}
