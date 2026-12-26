// The embedded filesystem is read-only. Store local keys outside the executable.
import { homedir } from 'node:os';
import { join, isAbsolute } from 'node:path';
import { platform } from 'node:process';

const data = platform === 'win32' ? process.env.LOCALAPPDATA : process.env.XDG_DATA_HOME;
const root = data && isAbsolute(data) ? data : join(homedir(), '.local', 'share');
process.env.RELAY_HOME ||= join(root, 'common-room', 'v0.2');
const cmd = process.argv[2];
if (cmd === '--version' || cmd === '-v') {
  console.log('Common Room 2.0.0  |  ' + process.platform + ' ' + process.arch + '  |  Node ' + process.version);
} else if (cmd === '--help' || cmd === '-h' || cmd === 'help') {
  console.log(`Common Room 2.0.0

  common-room                         Open Common Room in your browser
  common-room app --setup             Review setup or change an address
  common-room app --offline           Start with network connections off
  common-room app --no-browser        Print the private link manually
  common-room setup                   Set up your device in a local browser
  common-room demo                    Start three peers on this computer
  common-room mesh                    Try selective routing with 12 local peers
  common-room init NAME LOCAL_IPV4    Create a public peer card
  common-room invite FILE CARDS...    Make a signed invitation from public cards
  common-room inspect FILE            Review an invitation and its member keys
  common-room join FILE ORGANIZER_ID  Pin a verified group on this device
  common-room address FILE            Apply a signed change of address
  common-room start                   Open this device’s saved group
  common-room start --offline         Sign locally without contacting peers
  common-room backup FILE             Encrypt a stopped device profile
  common-room restore FILE            Restore into a fresh profile
  common-room --version               Show build information

On first launch, choose a name and join a group. Use Ctrl+C to stop.
Keep your full link private. Only private messages are encrypted end to end.
Use sample text on a trusted network.
Keep your local data private. Default data directory
${process.env.RELAY_HOME}`);
} else {
  if (!cmd) process.argv.push('app');
  if (process.argv[2] === 'demo') {
    console.log('Common Room 2.0.0  |  Local demo');
    console.log('Open the three URLs below in separate browser tabs. Use sample text only.');
  }
  await import('./peer.mjs');
}
