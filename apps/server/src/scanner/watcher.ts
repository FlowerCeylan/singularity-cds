import fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import chokidar, { type FSWatcher } from 'chokidar';
import type { LibraryRootRow } from '../db/client.js';
import { scanLocalLibrary } from './localScanner.js';

export class LibraryWatcher {
  private readonly db: DatabaseSync;
  private readonly coversDir: string;
  private watcher: FSWatcher | null = null;
  private debounceTimer: NodeJS.Timeout | null = null;
  private scanning = false;

  constructor(db: DatabaseSync, coversDir: string) {
    this.db = db;
    this.coversDir = coversDir;
  }

  start(): void {
    void this.restart();
  }

  async restart(): Promise<void> {
    await this.stop();

    const roots = this.db
      .prepare('SELECT id, abs_path, label, created_at FROM library_roots')
      .all() as unknown as LibraryRootRow[];

    const validPaths = roots
      .map((r) => r.abs_path)
      .filter((p) => fs.existsSync(p));

    if (validPaths.length === 0) {
      return;
    }

    this.watcher = chokidar.watch(validPaths, {
      ignoreInitial: true,
      ignored: (targetPath: string) => /(^|[/\\])(\.|node_modules)/.test(targetPath),
      awaitWriteFinish: {
        stabilityThreshold: 800,
        pollInterval: 200,
      },
    });

    const scheduleScan = () => {
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
      }
      this.debounceTimer = setTimeout(() => {
        void this.runIncrementalScan();
      }, 1200);
    };

    this.watcher.on('add', scheduleScan);
    this.watcher.on('change', scheduleScan);
    this.watcher.on('unlink', scheduleScan);
    this.watcher.on('error', (err) => {
      console.warn('[watcher] Error:', err);
    });
  }

  private async runIncrementalScan(): Promise<void> {
    if (this.scanning) return;
    this.scanning = true;
    try {
      const res = await scanLocalLibrary(this.db, this.coversDir, { force: false });
      if (res.added > 0 || res.updated > 0 || res.removed > 0) {
        console.log(
          `[watcher] Incremental scan complete (+${res.added} ~${res.updated} -${res.removed} in ${res.durationMs}ms)`,
        );
      }
    } catch (err) {
      console.warn('[watcher] Scan failed:', err);
    } finally {
      this.scanning = false;
    }
  }

  async stop(): Promise<void> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
  }
}
