#!/usr/bin/env node
// 每次构建前 bump package.json 的 patch 版本号。
// 由 predist / predist:mac / predist:win / predist:all 自动触发,
// 产物 (.dmg / .exe) 文件名和安装器元数据里 electron-builder 会自动用新版本号。

const fs = require('fs');
const path = require('path');

const pkgPath = path.resolve(__dirname, '..', 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

const parts = pkg.version.split('.').map(Number);
if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
  console.error(`❌ package.json version 格式不对,期待 X.Y.Z,实际: "${pkg.version}"`);
  process.exit(1);
}

const [major, minor, patch] = parts;
const next = `${major}.${minor}.${patch + 1}`;

pkg.version = next;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

console.log(`✅ version: ${major}.${minor}.${patch} → ${next}`);
