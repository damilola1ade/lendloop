// Standard HMAC authentication only; signing material is never sent to workflows.
export const MAX_BODY=32768;
export class TransportError extends Error {constructor(public status:number,public code:string){super(code);}}
const encoder=new TextEncoder();
const base64=(b:Uint8Array)=>btoa(String.fromCharCode(...b));
const decode=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const input=(id:string,time:string,nonce:string,path:string,body:Uint8Array)=>{
 const prefix=encoder.encode(`v1\n${id}\n${time}\n${nonce}\nPOST\n${path}\n`);
 const bytes=new Uint8Array(prefix.length+body.length);bytes.set(prefix);bytes.set(body,prefix.length);return bytes;
};
const key=(secret:string,usage:KeyUsage[])=>crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,usage);
export async function sign(path:string,body:Uint8Array,id:string,secret:string,now=Date.now()) {
 if(secret.length<32)throw new Error('SIGNING_KEY_MISSING');
 const timestamp=String(Math.floor(now/1000)),nonce=base64(crypto.getRandomValues(new Uint8Array(24))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 const mac=await crypto.subtle.sign('HMAC',await key(secret,['sign']),input(id,timestamp,nonce,path,body));
 return {'Content-Type':'application/json','X-LL-Key-Id':id,'X-LL-Timestamp':timestamp,'X-LL-Nonce':nonce,'X-LL-Signature':'v1='+base64(new Uint8Array(mac))};
}
export async function verify(path:string,body:Uint8Array,headers:Headers,keys:Record<string,string>,now=Date.now()) {
 const id=headers.get('x-ll-key-id')||'',timestamp=headers.get('x-ll-timestamp')||'',nonce=headers.get('x-ll-nonce')||'',signature=headers.get('x-ll-signature')||'';
 if(!/^[A-Za-z0-9_-]{1,64}$/.test(id)||!/^\d{1,12}$/.test(timestamp)||! /^[A-Za-z0-9_-]{22,128}$/.test(nonce)||!/^v1=[A-Za-z0-9+/]{43}=$/.test(signature)||!keys[id]||keys[id].length<32||Math.abs(Math.floor(now/1000)-Number(timestamp))>300||body.length>MAX_BODY)throw new TransportError(401,'AUTHENTICATION_FAILED');
 const valid=await crypto.subtle.verify('HMAC',await key(keys[id],['verify']),decode(signature.slice(3)),input(id,timestamp,nonce,path,body));
 if(!valid)throw new TransportError(401,'AUTHENTICATION_FAILED');
 return `${id}:${nonce}`;
}
export async function readBody(request:Request){
 if(request.method!=='POST'||new URL(request.url).search||request.headers.has('content-encoding')||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw new TransportError(400,'INVALID_REQUEST');
 const reader=request.body?.getReader();if(!reader)throw new TransportError(400,'INVALID_BODY');
 const chunks:Uint8Array[]=[];let length=0;
 while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>MAX_BODY){await reader.cancel();throw new TransportError(413,'BODY_TOO_LARGE');}chunks.push(value);}
 const result=new Uint8Array(length);let offset=0;for(const c of chunks){result.set(c,offset);offset+=c.length;}return result;
}
