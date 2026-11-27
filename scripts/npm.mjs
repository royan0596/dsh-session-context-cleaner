import { spawnSync } from 'node:child_process';

/** Run a fixed set of npm arguments on Windows, macOS, or Linux. */
export function npmJson(args, cwd) {
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error('Run this helper through npm run check or npm run pack:release.');
  const result = spawnSync(process.env.npm_node_execpath || process.execPath, [npm, ...args], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, npm_config_update_notifier: 'false' },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`npm ${args.join(' ')} failed (${result.status}): ${result.stderr || result.stdout}`);
  return JSON.parse(result.stdout);
}
