// Server-side, optional one-time reconciliation of earlier local receipts.
// Source files stay local; never return paths, hashes or credentials to clients.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
export function readLegacyAudit(file){
  if(!file)return undefined;
  try{
    const audit=JSON.parse(readFileSync(file,'utf8'));
    if(audit?.version!==1||!Array.isArray(audit.files)||!audit.files.length||audit.files.length>100)return undefined;
    const root=path.dirname(file);
    const contents=new Map();
    for(const entry of audit.files){
      if(typeof entry.path!=='string'||typeof entry.sha256!=='string')return undefined;
      const bytes=readFileSync(path.resolve(root,entry.path));
      if(createHash('sha256').update(bytes).digest('hex')!==entry.sha256)return undefined;
      contents.set(entry.path,bytes.toString('utf8'));
    }
    if(!Array.isArray(audit.calls)||new Set(audit.calls.map(c=>c.responseFile)).size!==audit.calls.length)return undefined;
    const receipts=new Set();
    for(const c of audit.calls){
      const key=c.receiptFile+':'+c.receiptIndex;
      if(receipts.has(key)||!contents.has(c.receiptFile)||!contents.has(c.responseFile))return undefined;
      receipts.add(key);
      const saved=contents.get(c.receiptFile);
      const records=c.receiptFile.endsWith('.jsonl')?saved.trim().split('\n').map(line=>JSON.parse(line)):JSON.parse(saved);
      const receipt=records[c.receiptIndex], response=JSON.parse(contents.get(c.responseFile));
      const neurons=(response.result||response).usage?.neurons;
      const timestamp=receipt?.at||receipt?.started;
      if(!receipt||!['completed','responded'].includes(receipt.state||receipt.status)||
        (receipt.http_status??receipt.httpStatus)!==200||timestamp!==c.finished||
        !Number.isFinite(neurons)||neurons<0||neurons!==c.neurons)return undefined;
    }
    return audit;
  }catch{return undefined;}
}
export function parseAccountSnapshot(value){
  try{return JSON.parse(value||'null');}catch{return null;}
}
