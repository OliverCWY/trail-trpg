#!/usr/bin/env node
/**
 * 热更新自动重启守护进程（Node.js / Bun 通用）
 * 用法：npm run serve:watch  或  bun run serve:watch
 * 当服务端应用热更新并以退出码 42 退出时，自动在 0.8 秒后拉起新版本进程。
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverEntry = path.resolve(__dirname, '..', 'server.mjs');
const RESTART_EXIT_CODE = 42;

function start() {
  const child = spawn(process.execPath, [serverEntry], {
    stdio: 'inherit',
    env: { ...process.env, TRAIL_TRPG_SUPERVISED: '1' }
  });
  child.on('exit', (code, signal) => {
    if (code === RESTART_EXIT_CODE) {
      console.log('\n🔄 [热更新守护] 检测到新版本已落盘，正在自动重启服务端…\n');
      setTimeout(start, 800);
      return;
    }
    if (signal) process.kill(process.pid, signal);
    process.exit(code ?? 0);
  });
}

start();
