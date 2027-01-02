import { useDraggable } from '@dnd-kit/core';
import type { RecordAlbum } from '@vinyl/shared';
import { Cloud, Disc3, FolderPlus, Music, Search } from 'lucide-react';
import { foleyEngine } from '../audio/FoleyEngine';
import { formatDuration } from '../utils/turntableMath';

export type ShelfSourceFilter = 'all' | 'local' | 'netease';

interface DraggableSleeveProps {
  album: RecordAlbum;
  isLoaded: boolean;
  onInspectAlbum: (album: RecordAlbum) => void;
}

function DraggableSleeve({ album, isLoaded, onInspectAlbum }: DraggableSleeveProps) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: album.id,
    data: { album },
  });

  const style: React.CSSProperties = {
    transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
    opacity: isDragging ? 0.35 : 1,
  };

  const primaryFormat = album.tracks[0]?.quality.format ?? 'AUDIO';
  const isLossless = album.tracks.some((t) => t.quality.lossless);

  return (
    <article
      ref={setNodeRef}
      style={style}
      className={`record-sleeve ${isLoaded ? 'is-loaded' : ''}`}
      {...listeners}
      {...attributes}
      onClick={() => {
        foleyEngine.playCrateFlip();
        onInspectAlbum(album);
      }}
    >
      <div className="sleeve-artwork-stage">
        {/* Rice-paper inner sleeve & vinyl disc peeking from jacket opening */}
        <div className="sleeve-inner-paper-peek" aria-hidden="true" />
        <div
          className="sleeve-vinyl-peek"
          style={{ '--wax-color': album.pressing?.vinylColor || '#111113' } as React.CSSProperties}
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
              <Disc3 size={28} />
              <span>{album.title}</span>
            </div>
          )}
          {album.source === 'netease' && (
            <span className="sleeve-source-tag" title="网易云音乐云端黑胶">
              网易云
            </span>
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
        <div className="sleeve-footer">
          <span>
            {album.tracks.length} 首 · {formatDuration(album.totalDuration)}
          </span>
          <button
            type="button"
            className="mount-btn"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              foleyEngine.playCrateFlip();
              onInspectAlbum(album);
            }}
          >
            {isLoaded ? '查看封套' : '取出抽碟'}
          </button>
        </div>
      </div>
    </article>
  );
}

interface RecordShelfProps {
  albums: RecordAlbum[];
  loadedAlbumId: string | null;
  sourceFilter: ShelfSourceFilter;
  searchQuery: string;
  onSourceFilterChange: (source: ShelfSourceFilter) => void;
  onSearchChange: (q: string) => void;
  onInspectAlbum: (album: RecordAlbum) => void;
  onOpenLibraryModal: () => void;
  onOpenNeteaseModal: () => void;
}

export function RecordShelf({
  albums,
  loadedAlbumId,
  sourceFilter,
  searchQuery,
  onSourceFilterChange,
  onSearchChange,
  onInspectAlbum,
  onOpenLibraryModal,
  onOpenNeteaseModal,
}: RecordShelfProps) {
  return (
    <section className="wooden-crate-section" aria-label="Wooden vinyl record crate">
      {/* Top walnut crate rail with brass divider tabs */}
      <div className="crate-top-rail">
        <div className="crate-heading-group">
          <div className="brass-crate-plaque">
            <h2>VINYL ARCHIVE CRATE</h2>
            <span className="shelf-count">{albums.length} LPs</span>
          </div>

          <div className="crate-divider-tabs" role="tablist" aria-label="筛选唱片来源">
            {(
              [
                { id: 'all', label: '全部藏碟' },
                { id: 'local', label: '本地母带' },
                { id: 'netease', label: '网易云黑胶' },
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
        </div>

        <label className="crate-search-holder">
          <Search size={13} aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="在木箱中翻找专辑、艺术家..."
            aria-label="Search records"
          />
        </label>
      </div>

      {/* Slatted wood interior bay */}
      <div className="crate-interior">
        {albums.length === 0 ? (
          <div className="shelf-empty-state">
            <Music size={30} />
            <h3>
              {sourceFilter === 'netease'
                ? '木箱里还没有网易云黑胶'
                : sourceFilter === 'local'
                  ? '木箱里还没有本地无损唱片'
                  : '实木唱片箱还是空的'}
            </h3>
            <p>
              导入本地无损母带目录（FLAC / WAV / ALAC）或同步网易云黑胶 VIP，每一张唱片都会装入 12 寸纸质封套，点开抽碟或拖至转盘按真实步骤放盘聆听。
            </p>
            <div className="empty-cta-row">
              <button type="button" className="primary-btn" onClick={onOpenNeteaseModal}>
                <Cloud size={15} />
                同步网易云 VIP 唱片
              </button>
              <button type="button" className="secondary-btn" onClick={onOpenLibraryModal}>
                <FolderPlus size={15} />
                导入本地无损目录
              </button>
            </div>
          </div>
        ) : (
          <div className="shelf-grid">
            {albums.map((album) => (
              <DraggableSleeve
                key={album.id}
                album={album}
                isLoaded={album.id === loadedAlbumId}
                onInspectAlbum={onInspectAlbum}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
