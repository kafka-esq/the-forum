// Acquire before reading or writing a profile. The zero-byte file is a stable
// lock target. Only the OS lock matters, so no process ever removes this file.
import { lstatSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import * as sqlite from 'node:sqlite';

const Database = sqlite.Database ?? sqlite.DatabaseSync;
const held = new Set(); // Keep live handles rooted until explicit release or exit.

export async function lockDevice(home, scope = 'device') {
  if (!['device','demo','mesh','board'].includes(scope)) throw Error('Unknown storage scope.');
  mkdirSync(home,{recursive:true,mode:0o700});
  const file = resolve(home,'.common-room-'+scope+'.lock');
  const existing = lstatSync(file,{throwIfNoEntry:false});
  if (existing && (!existing.isFile() || existing.nlink!==1 || existing.size!==0))
    throw Error('Unexpected lock file. Check the Common Room data directory before starting.');
  let db;
  try {
    db = new Database(file);
    // This transaction never writes data. A second writer fails immediately.
    db.exec('PRAGMA busy_timeout=0; PRAGMA journal_mode=MEMORY; BEGIN EXCLUSIVE');
  } catch (error) {
    db?.close();
    // SQLITE_BUSY or SQLITE_LOCKED, including extended result codes.
    if (![5,6].includes(error.errcode & 255)) throw error;
    const busy = Error('This Common Room '+scope+' is busy. Stop its other process and retry.');
    busy.code = 'ERR_DEVICE_BUSY';
    throw busy;
  }
  held.add(db);
  return async () => {
    if (!held.has(db)) return;
    db.close(); // Closing rolls back the empty transaction and releases its lock.
    held.delete(db);
  };
}
