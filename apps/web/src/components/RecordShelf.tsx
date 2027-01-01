import { useDraggable } from '@dnd-kit/core';
import type { RecordAlbum } from '@vinyl/shared';
import { Cloud, Disc3, FolderPlus, Music, Search } from 'lucide-react';
import { formatDuration } from '../utils/turntableMath';

export type ShelfSourceFilter = 'all' | 'local' | 'netease';

interface DraggableSleeveProps {
  album: RecordAlbum;
  isLoaded: boolean;
  onMountAlbum: (album: RecordAlbum) => void;
}

function DraggableSleeve({ album, isLoaded, onMountAlbum }: DraggableSleeveProps) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: album.id,
    data: { album },
  });

  const style: React.CSSProperties = {
    transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
    opacity: isDragging ? 0.4 : 1,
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
      onDoubleClick={() => onMountAlbum(album)}
    >
      <div className="sleeve-artwork-stage">
        {/* Vinyl disc peeking out from right edge of outer jacket */}
        <div
          className="sleeve-vinyl-peek"
          style={{ '--wax-color': album.pressing?.vinylColor || '#111113' } as React.CSSProperties}
          aria-hidden="true"
        />
        <div className="sleeve-jacket">
          {album.coverUrl ? (
            <img src={album.coverUrl} alt={`${album.title} album cover`} loading="lazy" draggable={false} />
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
              onMountAlbum(album);
            }}
          >
            {isLoaded ? '已上架' : '上盘播放'}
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
  onMountAlbum: (album: RecordAlbum) => void;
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
  onMountAlbum,
  onOpenLibraryModal,
  onOpenNeteaseModal,
}: RecordShelfProps) {
  return (
    <section className="record-shelf-section" aria-label="Record shelf">
      <div className="shelf-toolbar">
        <div className="shelf-heading-wrap">
          <h2>RECORD SHELF</h2>
          <span className="shelf-count">{albums.length} 张黑胶</span>

          <div className="shelf-source-tabs" role="tablist" aria-label="筛选唱片来源">
            {(
              [
                { id: 'all', label: '全部唱片' },
                { id: 'local', label: '本地无损' },
                { id: 'netease', label: '网易云 VIP' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={sourceFilter === tab.id}
                className={`source-tab-btn ${sourceFilter === tab.id ? 'is-active' : ''}`}
                onClick={() => onSourceFilterChange(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <label className="shelf-search">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="搜索专辑、歌单或艺术家..."
            aria-label="Search records"
          />
        </label>
      </div>

      {albums.length === 0 ? (
        <div className="shelf-empty-state">
          <Music size={30} />
          <h3>
            {sourceFilter === 'netease'
              ? '还没有同步网易云唱片'
              : sourceFilter === 'local'
                ? '还没有导入本地无损曲库'
                : '唱片架还是空的'}
          </h3>
          <p>
            支持导入本地无损目录（FLAC / WAV / ALAC）或登录你的网易云音乐黑胶 VIP，所有歌曲都会压制成 3D 黑胶唱片，拖动至转盘即可播放。
          </p>
          <div className="empty-cta-row">
            <button type="button" className="primary-btn" onClick={onOpenNeteaseModal}>
              <Cloud size={15} />
              登录网易云 VIP 同步歌曲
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
              onMountAlbum={onMountAlbum}
            />
          ))}
        </div>
      )}
    </section>
  );
}
