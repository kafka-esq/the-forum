"""Exercise the terminal relay over local TLS with the two extracted kits.

Linux, Node.js, OpenSSL and the Python relay dependencies are required.
Run python3 -Bu browser-tests/relay-https.py "$kit" "$site".
"""
from contextlib import contextmanager, nullcontext
from importlib import import_module
import os
from pathlib import Path
import re
import select
import subprocess
import sys
from tempfile import TemporaryDirectory
import traceback
from unittest.mock import patch

trial = import_module('relay-terminal')

# Forward only /relay to the exact loopback process. Count failed handshakes
# and requests without recording any host, headers, body or terminal output.
PROXY = """
import {createServer} from 'node:https';
import {request} from 'node:http';
import {readFileSync} from 'node:fs';
import {openMeeting} from './src/meet-server.mjs';

let app, failed=0, requests=0;
const host='127.0.0.1';
const proxy=createServer({
  key:readFileSync(process.env.TEST_KEY), cert:readFileSync(process.env.TEST_CERT)
}, (req,res)=>{
  requests++;
  if (!app || req.method!=='POST' || req.url!=='/relay' ||
      req.headers.origin!==base || req.headers.cookie || req.headers.authorization) {
    res.writeHead(403).end();
    return;
  }
  const upstream=request({host,port:app.server.address().port,path:'/relay',
                          method:'POST',headers:req.headers}, response=>{
    response.on('error',()=>res.destroy());
    res.writeHead(response.statusCode,response.headers);
    response.pipe(res);
  });
  upstream.on('error',()=>res.destroy());
  res.on('close',()=>{if(!res.writableFinished)upstream.destroy();});
  req.pipe(upstream);
});
proxy.on('tlsClientError',()=>failed++);
await new Promise(resolve=>proxy.listen(0,host,resolve));
const base='https://'+host+':'+proxy.address().port;
app=await openMeeting({port:0,base,relay:true});
process.stdin.on('data',()=>console.log(requests,failed));
console.log(base);
"""


@contextmanager
def proxy(site, cert, key):
    env = dict(os.environ, TEST_CERT=str(cert), TEST_KEY=str(key))
    with subprocess.Popen(['node', '--input-type=module', '-e', PROXY], cwd=site, env=env,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
                          stderr=subprocess.DEVNULL) as child:
        try:
            def read():
                if not select.select([child.stdout], [], [], 10)[0]:
                    raise TimeoutError
                return child.stdout.readline().strip()

            def counts():
                print('counts', file=child.stdin, flush=True)
                return tuple(map(int, read().split()))

            origin = read()
            assert re.fullmatch(r'https://127\.0\.0\.1:\d+', origin)
            yield origin, counts
        finally:
            child.terminate()


def run(kit, site):
    with TemporaryDirectory() as tmp, patch.dict(os.environ):
        for name in ('SSL_CERT_FILE', 'SSL_CERT_DIR', 'SSLKEYLOGFILE'):
            os.environ.pop(name, None)
        root = Path(tmp).resolve()
        cert, key, config = root/'local.crt', root/'local.key', root/'test.cnf'
        config.write_text('[req]\ndistinguished_name=subject\n[subject]\nCN=Common Name\n')
        subprocess.run([
            'openssl', 'req', '-config', config, '-new', '-x509', '-newkey', 'rsa:2048',
            '-nodes', '-sha256', '-keyout', key, '-out', cert, '-days', '1',
            '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1',
            '-addext', 'basicConstraints=critical,CA:FALSE', '-addext', 'extendedKeyUsage=serverAuth',
            '-addext', 'keyUsage=critical,digitalSignature,keyEncipherment',
            '-addext', 'subjectKeyIdentifier=hash'
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30)
        with proxy(site, cert, key) as (origin, counts):
            people = trial.profiles(kit, root)
            before = trial.snapshots(people)
            with trial.terminal(people[0], declined=True) as screen:
                trial.disclose(screen, origin)
                screen[1]('connect')
                screen[0]('The site connection ended.')
            requests, failed = counts()
            assert requests == 0 and failed > 0 and trial.snapshots(people) == before
            print('PASS default trust rejected the local certificate before HTTP, profiles unchanged')

            # Scope the trust anchor to the test processes. Both unmodified
            # clients still check the certificate and IP address.
            os.environ['SSL_CERT_FILE'] = str(cert)
            with patch.object(trial, 'host', lambda _: nullcontext((origin, lambda: counts()[0]))):
                trial.run(kit, site)
            assert counts()[0] > 0
            print('PASS verified local HTTPS proxy and packaged relay with process-only trust')


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) != 3:
        sys.exit('Use python3 -Bu browser-tests/relay-https.py protocol-kit website-kit')
    try:
        run(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
    except Exception as error:
        lines = [str(f.lineno) for f in traceback.extract_tb(error.__traceback__)
                 if f.filename in (__file__, trial.__file__)]
        sys.exit(f'FAIL {type(error).__name__} at lines {", ".join(lines)}')
