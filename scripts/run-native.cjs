const { spawnSync } = require('node:child_process');
const { readdirSync, existsSync } = require('node:fs');
const { join, resolve } = require('node:path');

const root = resolve(__dirname, '..');
const runtime = process.env.DSH_NODE_EXECUTABLE;
const installDir = process.env.DSH_INSTALL_DIR;
if (!runtime || !installDir) {
  console.error('Set DSH_NODE_EXECUTABLE to the installed DSH Electron executable and DSH_INSTALL_DIR to its @deepseek-ai/dsh package directory. See README.md.');
  process.exit(1);
}
if (!existsSync(runtime)) {
  console.error('DSH_NODE_EXECUTABLE does not point to an existing executable.');
  process.exit(1);
}
const files = readdirSync(join(root, 'test')).filter(name => /\.test\.(?:c?js)$/.test(name)).sort().map(name => join(root, 'test', name));
const script = `
if(!process.versions.electron)throw Error('Native tests require the installed ASAR-aware Electron runtime.');
const fs=require('node:fs'),path=require('node:path');
const manifest=JSON.parse(fs.readFileSync(path.join(process.env.DSH_INSTALL_DIR,'package.json'),'utf8'));
if(manifest.name!=='@deepseek-ai/dsh'||manifest.version!=='0.2.2-rc.5')throw Error('Native tests require DSH 0.2.2-rc.5.');
let failed=0,skipped=0,passed=0;
const stream=require('node:test').run({files:${JSON.stringify(files)},isolation:'none'});
stream.on('test:fail',()=>failed++);
stream.on('test:pass',data=>{if(data.skip)skipped++;else passed++;});
stream.compose(require('node:test/reporters').spec).pipe(process.stdout);
stream.on('end',()=>{if(skipped){console.error('Native tests skipped: '+skipped);failed++;}if(!passed){console.error('No native tests passed.');failed++;}process.exitCode=failed?1:0;});
`;
const result = spawnSync(runtime, ['-e', script], {
  cwd: root,
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  stdio: 'inherit',
  windowsHide: true,
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
