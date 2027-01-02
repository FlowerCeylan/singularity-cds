const fs = require('node:fs');
const path = require('node:path');

/**
 * electron-builder afterPack hook:
 * Strips unused Chromium locale .pak files (retaining only en-US & zh-CN)
 * and oversized chromium license HTML (~50MB uncompressed savings).
 */
exports.default = async function afterPack(context) {
  const appOutDir = context.appOutDir;
  const localesDir = path.join(appOutDir, 'locales');
  const keepLocales = new Set(['en-US.pak', 'zh-CN.pak']);

  if (fs.existsSync(localesDir)) {
    let removed = 0;
    for (const file of fs.readdirSync(localesDir)) {
      if (!keepLocales.has(file)) {
        fs.rmSync(path.join(localesDir, file), { force: true });
        removed++;
      }
    }
    console.log(`[afterPack] Pruned ${removed} unused Chromium locale packs (kept en-US, zh-CN).`);
  }

  for (const extra of ['LICENSES.chromium.html', 'LICENSE.electron.txt']) {
    const target = path.join(appOutDir, extra);
    if (fs.existsSync(target)) {
      fs.rmSync(target, { force: true });
    }
  }

  // Guarantee pruned server/node_modules is present inside resources/server (electron-builder
  // sometimes filters out nested node_modules inside extraResources even with wildcard filters)
  const stagedNodeModules = path.resolve(__dirname, '..', 'apps', 'desktop', '.bundle', 'server', 'node_modules');
  const targetNodeModules = path.join(appOutDir, 'resources', 'server', 'node_modules');
  if (fs.existsSync(stagedNodeModules) && !fs.existsSync(path.join(targetNodeModules, 'fastify'))) {
    console.log('[afterPack] Copying pruned production server/node_modules into resources/server...');
    fs.cpSync(stagedNodeModules, targetNodeModules, { recursive: true, dereference: true });
  }
};
