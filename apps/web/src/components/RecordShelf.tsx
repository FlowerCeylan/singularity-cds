import { useDraggable } from '@dnd-kit/core';
import type { RecordAlbum } from '@vinyl/shared';
import { Disc3, FolderPlus, Music, Search } from 'lucide-react';
import { formatDuration } from '../utils/turntableMath';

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
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onMountAlbum: (album: RecordAlbum) => void;
  onOpenLibraryModal: () => void;
}

export function RecordShelf({
  albums,
  loadedAlbumId,
  searchQuery,
  onSearchChange,
  onMountAlbum,
  onOpenLibraryModal,
}: RecordShelfProps) {
  return (
    <section className="record-shelf-section" aria-label="Record shelf">
      <div className="shelf-toolbar">
        <div className="shelf-heading-wrap">
          <h2>RECORD SHELF</h2>
          <span className="shelf-count">{albums.length} 张黑胶</span>
          <span className="shelf-hint">拖拽唱片封套到转盘上，或直接点击「上盘播放」</span>
        </div>

        <label className="shelf-search">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="搜索专辑或艺术家..."
            aria-label="Search records"
          />
        </label>
      </div>

      {albums.length === 0 ? (
        <div className="shelf-empty-state">
          <Music size={30} />
          <h3>唱片架还是空的</h3>
          <p>
            添加你的本地无损音乐目录（FLAC / WAV / ALAC），系统会自动分组封面并在超过 22 分钟时自动分 A/B 面。
          </p>
          <button type="button" className="primary-btn" onClick={onOpenLibraryModal}>
            <FolderPlus size={15} />
            导入本地音乐目录
          </button>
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
