import type { RecordAlbum } from '@vinyl/shared';
import { Cloud, Disc3, FolderPlus, Music, Search, X } from 'lucide-react';
import { foleyEngine } from '../audio/FoleyEngine';
import { formatDuration } from '../utils/turntableMath';

export type ShelfSourceFilter = 'all' | 'local' | 'netease';

interface RecordShelfProps {
  open: boolean;
  albums: RecordAlbum[];
  loadedAlbumId: string | null;
  sourceFilter: ShelfSourceFilter;
  searchQuery: string;
  onClose: () => void;
  onSourceFilterChange: (source: ShelfSourceFilter) => void;
  onSearchChange: (q: string) => void;
  onInspectAlbum: (album: RecordAlbum) => void;
  onOpenLibraryModal: () => void;
  onOpenNeteaseModal: () => void;
}

/**
 * On-demand Crate Digging Drawer triggered by clicking the 3D wooden crate on the desk
 * or pressing [C]. Dissolves completely when closed so the panoramic 3D room stays uncluttered.
 */
export function RecordShelf({
  open,
  albums,
  loadedAlbumId,
  sourceFilter,
  searchQuery,
  onClose,
  onSourceFilterChange,
  onSearchChange,
  onInspectAlbum,
  onOpenLibraryModal,
  onOpenNeteaseModal,
}: RecordShelfProps) {
  if (!open) return null;

  return (
    <div
      className="immersive-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="实木唱片箱翻碟"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="crate-drawer">
        <header className="drawer-header">
          <div>
            <span className="drawer-eyebrow">VINYL ARCHIVE CRATE · {albums.length} LPs</span>
            <h2>实木黑胶唱片箱</h2>
          </div>
          <button type="button" className="drawer-close-btn" onClick={onClose} aria-label="关闭唱片箱">
            <X size={16} />
          </button>
        </header>

        <div className="crate-drawer-controls">
          <div className="crate-divider-tabs" role="tablist" aria-label="筛选唱片来源">
            {(
              [
                { id: 'all', label: '全部藏碟' },
                { id: 'local', label: '本地无损' },
                { id: 'netease', label: '网易云 VIP' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={sourceFilter === tab.id}
                className={`crate-tab-btn ${sourceFilter === tab.id ? 'is-active' : ''}`}
                onClick={() => {
                  foleyEngine.playCrateFlip();
                  onSourceFilterChange(tab.id);
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <label className="crate-search-holder">
            <Search size={13} aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="搜索专辑、歌单或艺术家..."
              aria-label="Search records"
            />
          </label>
        </div>

        <div className="crate-drawer-body">
          {albums.length === 0 ? (
            <div className="shelf-empty-state">
              <Music size={28} />
              <h3>
                {sourceFilter === 'netease'
                  ? '木箱里还没有网易云黑胶'
                  : sourceFilter === 'local'
                    ? '木箱里还没有本地无损唱片'
                    : '实木唱片箱还是空的'}
              </h3>
              <p>
                导入本地无损目录（FLAC / WAV / ALAC）或登录网易云黑胶 VIP，选碟后可亲手抽碟放上 3D 转盘。
              </p>
              <div className="empty-cta-row">
                <button type="button" className="primary-btn" onClick={onOpenNeteaseModal}>
                  <Cloud size={14} />
                  登录网易云 VIP
                </button>
                <button type="button" className="secondary-btn" onClick={onOpenLibraryModal}>
                  <FolderPlus size={14} />
                  导入本地无损目录
                </button>
              </div>
            </div>
          ) : (
            <div className="shelf-grid">
              {albums.map((album) => {
                const isLoaded = album.id === loadedAlbumId;
                const primaryFormat = album.tracks[0]?.quality.format ?? 'AUDIO';
                const isLossless = album.tracks.some((t) => t.quality.lossless);
                return (
                  <button
                    key={album.id}
                    type="button"
                    className={`record-sleeve ${isLoaded ? 'is-loaded' : ''}`}
                    onClick={() => {
                      foleyEngine.playCrateFlip();
                      onInspectAlbum(album);
                    }}
                  >
                    <div className="sleeve-artwork-stage">
                      <div className="sleeve-inner-paper-peek" aria-hidden="true" />
                      <div
                        className="sleeve-vinyl-peek"
                        style={
                          {
                            '--wax-color': album.pressing?.vinylColor || '#111113',
                          } as React.CSSProperties
                        }
                        aria-hidden="true"
                      />
                      <div className="sleeve-jacket">
                        <div className="sleeve-spine-edge" aria-hidden="true" />
                        {album.coverUrl ? (
                          <img
                            src={album.coverUrl}
                            alt={`${album.title} album cover`}
                            loading="lazy"
                            draggable={false}
                          />
                        ) : (
                          <div className="sleeve-fallback-art">
                            <Disc3 size={26} />
                            <span>{album.title}</span>
                          </div>
                        )}
                        {album.source === 'netease' && (
                          <span className="sleeve-source-tag">网易云</span>
                        )}
                        <span className={`sleeve-format-tag ${isLossless ? 'is-lossless' : ''}`}>
                          {primaryFormat}
                        </span>
                        {album.hasSideB && <span className="sleeve-side-tag">A/B</span>}
                        {isLoaded && <span className="sleeve-spinning-stamp">ON PLATTER</span>}
                      </div>
                    </div>

                    <div className="sleeve-meta">
                      <h3 className="sleeve-title" title={album.title}>
                        {album.title}
                      </h3>
                      <p className="sleeve-artist" title={album.artist}>
                        {album.artist}
                      </p>
                      <span className="sleeve-sub-meta">
                        {album.tracks.length} 首 · {formatDuration(album.totalDuration)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
