#!/usr/bin/env node
const fs = require('fs');
const path = require('path');

const target = path.join(
  __dirname,
  '..',
  'node_modules',
  '@rushstack',
  'eslint-patch',
  'lib-commonjs',
  '_patch-base.js'
);

if (!fs.existsSync(target)) {
  console.log('[patch-eslint-patch] skipped, file not found:', target);
  process.exit(0);
}

const original = fs.readFileSync(target, 'utf8');
const needle = 'require("node:path")';
const replacement = 'require("path")';

if (!original.includes(needle)) {
  console.log('[patch-eslint-patch] already patched, skip.');
  process.exit(0);
}

fs.writeFileSync(target, original.replace(needle, replacement));
console.log('[patch-eslint-patch] patched node:path -> path in', target);
