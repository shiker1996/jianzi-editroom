import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

test('isolated backup and database restore round trip', async () => {
  const socket=net.createServer();
  await new Promise(r=>socket.listen(0,'127.0.0.1',r));
  const port=socket.address().port;
  await new Promise(r=>socket.close(r));
  const dir=mkdtempSync(path.join(os.tmpdir(),'jianzi-backup-test-'));
  const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,WORKBENCH_PORT:String(port),WORKBENCH_CONFIG_ROOT:dir,WORKBENCH_WORKSPACE_ROOT:dir},stdio:'ignore'});
  const exited=new Promise(r=>child.once('exit',r));
  const origin='http://127.0.0.1:'+port;
  let db;
  try {
    let csrf;
    for(let i=0;i<100;i++){
      try { const r=await fetch(origin+'/api/security/session'); if(r.ok){csrf=(await r.json()).csrfToken;break;} } catch {}
      await new Promise(r=>setTimeout(r,100));
    }
    assert.ok(csrf);
    db=new DatabaseSync(path.join(dir,'data','workbench.db'));
    db.exec("CREATE TABLE test_backup_marker (value TEXT); INSERT INTO test_backup_marker VALUES ('before')");
    const backup=await fetch(origin+'/api/system/backup');
    assert.equal(backup.status,200);
    const zip=Buffer.from(await backup.arrayBuffer());
    const headers={'x-csrf-token':csrf};
    const validation=await fetch(origin+'/api/system/backup/validate',{method:'POST',headers,body:zip});
    assert.equal(validation.status,200);
    assert.equal((await validation.json()).valid,true);
    db.exec("UPDATE test_backup_marker SET value='after'");
    const confirmation=await fetch(origin+'/api/security/confirmation',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({action:'backup-restore'})});
    assert.equal(confirmation.status,201);
    const token=(await confirmation.json()).token;
    const restore=await fetch(origin+'/api/system/backup/restore',{method:'POST',headers:{...headers,'x-action-confirm':token},body:zip});
    assert.equal(restore.status,200,await restore.text());
    assert.equal(db.prepare('SELECT value FROM test_backup_marker').get().value,'before');
  } finally {
    db?.close(); child.kill(); await exited;
    rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});
  }
});
