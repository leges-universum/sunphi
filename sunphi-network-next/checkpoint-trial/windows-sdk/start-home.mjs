import { app, dialog } from 'electron';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Keep the native dialog and its RTF close to the package root on Windows.
const sdkDirectory = join(app.getAppPath(), 'sdk');
const terms = join(sdkDirectory, 'Windows-SDK-License.rtf');
const agreement = 'windows-sdk-d3d-x64-v1';
const digest = 'dd07eb178e00c6bba4148457fc00ff77cd4887eb521d504186fe59c9ec8bbe62';
const profile = app.commandLine.hasSwitch('user-data-dir')
  ? app.getPath('userData') : join(app.getPath('appData'), 'Duebyte', 'checkpoint-node');
const directory = join(profile, 'license-acceptance');
const receipt = join(directory, agreement + '.json');

function accepted() {
  try {
    const saved = JSON.parse(readFileSync(receipt, 'utf8'));
    return saved.agreement === agreement && saved.sha256 === digest &&
      saved.accepted === true && Number.isFinite(Date.parse(saved.at));
  } catch { return false; }
}

function review() {
  if (createHash('sha256').update(readFileSync(terms)).digest('hex') !== digest)
    throw Error('The packaged Microsoft license failed verification.');
  if (accepted()) return true;
  const args = [String(process.pid)];
  if (app.commandLine.hasSwitch('duebyte-update-ticket')) args.push('update');
  const result = spawnSync(join(sdkDirectory, 'ReviewSdkTerms.exe'), args, { windowsHide: false });
  if (result.error) throw result.error;
  if (result.status === 10) return false;
  if (result.status !== 20) throw Error('The Microsoft license review window could not finish.');
  mkdirSync(directory, { recursive: true });
  const temp = join(directory, randomUUID() + '.tmp');
  try {
    writeFileSync(temp, JSON.stringify({ agreement, sha256: digest, accepted: true, at: new Date().toISOString() }), { flag: 'wx', flush: true });
    renameSync(temp, receipt);
  } finally { rmSync(temp, { force: true }); }
  return true;
}

let start = false;
try { start = review(); }
catch (error) { dialog.showErrorBox('DueByte Home setup', error.message); }
if (start) await import('../consumer-main.mjs');
else app.exit(1);
