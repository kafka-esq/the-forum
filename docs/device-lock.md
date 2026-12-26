# One writer per profile

A running peer owns its local storage until it shuts down. If a second command reports that the device is busy, stop the first process with Ctrl+C, wait for it to exit and retry. Closing the browser tab leaves the peer running. Changing a port cannot give another process permission to use the same store.

After an abrupt exit, retry the original command. The operating system releases the writer lock automatically. Leave the hidden lock files in place. Removing or replacing one while a writer is running can allow a second writer to open the same profile.

## How it works

The lock lives directly under `RELAY_HOME`. Each independent store has its own target.

| Store | Lock file |
| --- | --- |
| Personal peer, setup and backup operations | `.common-room-device.lock` |
| Three-peer demo | `.common-room-demo.lock` |
| Twelve-peer mesh | `.common-room-mesh.lock` |

The program creates the root directory with private permissions when needed. It uses [Node’s built-in SQLite module](https://nodejs.org/api/sqlite.html) to hold an [exclusive transaction](https://sqlite.org/lang_transaction.html) on the appropriate empty file. The file contains no participant data. Opening a second transaction fails immediately with `ERR_DEVICE_BUSY`. An unexpected nonempty file, link or directory in its place blocks startup and is preserved.

Keep active profiles on a local filesystem that supports locking. Use a separate data root for each participant. Keep the directory tree together and avoid linking individual stores into multiple roots. Exclude the lock files from backups. Older clients and outside programs that skip the lock may still alter the same files. The lock prevents competing writes by cooperating clients. A backup remains necessary to recover lost or damaged files.

## For client developers

Acquire the lock before reading or changing a store. Keep it until all writes and shutdown operations have finished.

```js
import { lockDevice } from './src/device-lock.mjs';

const release = await lockDevice(home, 'device');
try {
  await operateOnProfile();
} finally {
  await release();
}
```

Repeated calls to the same release function are harmless. The lock itself does not keep the Node process running. Never open the lock file with ordinary file readers in the same process. On some operating systems, closing another descriptor for a locked file may release the process’s locks.

Run `node --test test/device-lock.test.mjs` to check competing owners, directory aliases, distinct stores, graceful release and recovery after forced termination.
