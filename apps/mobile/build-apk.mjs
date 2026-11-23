// Сборка Voxly.apk (отладочная подпись — ставится на телефон напрямую, без Google Play).
// Нужны: Android SDK (ANDROID_HOME или %LOCALAPPDATA%\Android\Sdk) и JDK 21+ (JAVA_HOME).
// Результат: apps/mobile/dist/Voxly-<версия>.apk
import { execSync } from 'child_process';
import { existsSync, writeFileSync, mkdirSync, copyFileSync, readFileSync, statSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ANDROID = join(HERE, 'android');
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');
if (!existsSync(join(sdk, 'platforms'))) {
  console.error(`Не найден Android SDK (${sdk}). Укажите ANDROID_HOME.`);
  process.exit(1);
}

// JDK: JAVA_HOME, если он новее 17; иначе первый JDK 21+ в Program Files
function javaHome() {
  const ok = (home) => {
    try {
      const v = execSync(`"${join(home, 'bin', 'java')}" -version 2>&1`, { encoding: 'utf8' });
      return Number((v.match(/version "(\d+)/) || [])[1]) >= 21;
    } catch { return false; }
  };
  if (process.env.JAVA_HOME && ok(process.env.JAVA_HOME)) return process.env.JAVA_HOME;
  for (const base of ['C:\\Program Files\\Java', 'C:\\Program Files\\Eclipse Adoptium', 'C:\\Program Files\\Microsoft']) {
    if (!existsSync(base)) continue;
    for (const name of execSync(`dir /b "${base}"`, { encoding: 'utf8', shell: 'cmd.exe' }).split(/\r?\n/).filter(Boolean).reverse()) {
      if (/jdk/i.test(name) && ok(join(base, name))) return join(base, name);
    }
  }
  console.error('Нужен JDK 21 или новее (JAVA_HOME).');
  process.exit(1);
}

const env = { ...process.env, JAVA_HOME: javaHome(), ANDROID_HOME: sdk };
writeFileSync(join(ANDROID, 'local.properties'), `sdk.dir=${sdk.replace(/\\/g, '\\\\').replace(/:/g, '\\:')}\n`);

const run = (cmd, cwd = HERE) => execSync(cmd, { cwd, env, stdio: 'inherit' });
run('node prepare.mjs');
run('npx cap sync android');
run(`"${join(ANDROID, 'gradlew.bat')}" assembleDebug --console=plain`, ANDROID);

const version = (readFileSync(join(ANDROID, 'app', 'build.gradle'), 'utf8').match(/versionName "([^"]+)"/) || [])[1] || 'dev';
const apk = join(ANDROID, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
mkdirSync(join(HERE, 'dist'), { recursive: true });
const out = join(HERE, 'dist', `Voxly-${version}.apk`);
copyFileSync(apk, out);
console.log(`APK: ${out} (${(statSync(out).size / 1048576).toFixed(1)} МБ)`);
