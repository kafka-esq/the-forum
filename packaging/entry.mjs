// The embedded filesystem is read-only. Store local keys outside the executable.
import { homedir } from 'node:os';
import { join, isAbsolute } from 'node:path';
import { platform } from 'node:process';

const data = platform === 'win32' ? process.env.LOCALAPPDATA : process.env.XDG_DATA_HOME;
const root = data && isAbsolute(data) ? data : join(homedir(), '.local', 'share');
process.env.RELAY_HOME ||= join(root, 'common-room', 'v0.2');
const cmd = process.argv[2];
if (cmd === '--version' || cmd === '-v') {
  console.log('Common Room 0.5.0  |  ' + process.platform + ' ' + process.arch + '  |  Node ' + process.version);
} else if (cmd === '--help' || cmd === '-h' || cmd === 'help') {
  console.log(`Common Room 0.5.0

  common-room demo                    Start three peers on this computer
  common-room mesh                    Try selective routing with 12 local peers
  common-room init NAME LOCAL_IPV4    Create a public peer card
  common-room start [*.peer.json]     Supply the other public cards on first run
  common-room --version               Show build information

Running with no arguments starts the local demo. Use Ctrl+C to stop.
Keep your full link private. Only private messages are encrypted.
Use sample text on a trusted network.
Keep your local data private. Default data directory
${process.env.RELAY_HOME}`);
} else {
  if (!cmd) process.argv.push('demo');
  if (process.argv[2] === 'demo') {
    console.log('Common Room 0.5.0  |  Local demo');
    console.log('Open the three URLs below in separate browser tabs. Use sample text only.');
  }
  await import('./peer.mjs');
}
