import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import type { Asset } from '../types';
import { ensureWallSamples, pickWallSamples, randomizeWallSamplePosition, sampleSpecs } from '../samples';
import { Icon } from './Icon';
import RelicImageGallery from './RelicImageGallery';
import { getCachedAdditionalImages, loadAdditionalImages } from './relicImages';
import { getScatterColumns, makeScatterLayout } from './relicWallLayout';

const filters = ['全部', ...new Set(sampleSpecs.map(sample => sample.category))];
const wallBatchSize = 72;
const featuredPrototypeId = 'demo-prototype-1';

function createWallBatch(pool: typeof sampleSpecs, scope: string) {
  if (!pool.length) return [];
  const count = Math.min(wallBatchSize, pool.length);
  const storageScope = scope === '全部' || scope === 'all' ? 'all' : scope;
  const storageKey = `creator-relic-wall-batch:${storageScope}`;
  let previousIds: string[] = [];
  try {
    previousIds = localStorage.getItem(storageKey)?.split(',').filter(Boolean) ?? [];
  } catch {
    // Random selection still works when storage is unavailable.
  }

  const batch = ensureWallSamples(
    pool,
    pickWallSamples(pool, count, previousIds),
    [...pool.filter(item => item.featured).map(item => item.id), featuredPrototypeId],
  );
  try {
    localStorage.setItem(storageKey, batch.map(sample => sample.id).sort().join(','));
  } catch {
    // Storage is optional; the batch remains random for this opening.
  }
  const wallWidth = Math.min(1800, Math.max(320, window.innerWidth - 24));
  return randomizeWallSamplePosition(batch, featuredPrototypeId, getScatterColumns(wallWidth) * 2);
}

export default function RelicWall({ assets, references, onToggleReference, onAddReferenceAsset, selectedRelicId, onSelectRelic }: {
  assets: Asset[];
  references: string[];
  onToggleReference: (id: string) => void;
  onAddReferenceAsset: (asset: Asset) => void;
  selectedRelicId?: string;
  onSelectRelic?: (id: string) => void;
}) {
  const wallRef = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState('全部');
  const [visibleSamples, setVisibleSamples] = useState(() => createWallBatch(sampleSpecs, 'all'));
  const [wallWidth, setWallWidth] = useState(0);
  const [shuffle, setShuffle] = useState(() => Math.floor(Math.random() * 1_000_000_000));
  const [openSample, setOpenSample] = useState<(typeof sampleSpecs)[number] | null>(null);
  const [galleryStartIndex, setGalleryStartIndex] = useState(0);
  const [flippedCards, setFlippedCards] = useState<Set<string>>(() => new Set());
  const [additionalImagesById, setAdditionalImagesById] = useState<Record<string, string[]>>({});
  const [imageLoadState, setImageLoadState] = useState<Record<string, 'loading' | 'ready' | 'error'>>({});
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());
  const isMounted = useRef(true);
  const pointerFrame = useRef<number | null>(null);
  const pointerPosition = useRef({ x: 0, y: 0 });
  const galleryTriggerRef = useRef<HTMLButtonElement | null>(null);
  const assetMap = useMemo(() => new Map(assets.map(asset => [asset.id, asset])), [assets]);
  const filteredSampleCount = sampleSpecs.filter(sample => filter === '全部' || sample.category === filter).length;
  const wallSourceNote = sampleSpecs.every(sample => sample.sourceProvider === 'synthetic')
    ? '本地合成示例素材'
    : '图片来源与许可见各样本详情';
  const layout = useMemo(() => makeScatterLayout(visibleSamples, wallWidth, shuffle, null), [visibleSamples, wallWidth, shuffle]);

  useEffect(() => {
    const wall = wallRef.current;
    if (!wall) return;
    const updateWidth = () => setWallWidth(wall.clientWidth);
    updateWidth();
    const resizeObserver = new ResizeObserver(updateWidth);
    resizeObserver.observe(wall);
    return () => resizeObserver.disconnect();
  }, []);

  useEffect(() => {
    const wall = wallRef.current;
    if (!wall) return;
    if (!('IntersectionObserver' in window)) {
      setRevealed(new Set(visibleSamples.map(sample => sample.id)));
      return;
    }
    const observer = new IntersectionObserver(entries => {
      const newlyVisible = entries.filter(entry => entry.isIntersecting).map(entry => (entry.target as HTMLElement).dataset.sampleId ?? '');
      if (newlyVisible.length) setRevealed(current => new Set([...current, ...newlyVisible]));
    }, { rootMargin: '90px 0px', threshold: 0.08 });
    wall.querySelectorAll<HTMLElement>('[data-sample-id]').forEach(tile => observer.observe(tile));
    return () => observer.disconnect();
  }, [visibleSamples, layout]);

  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);

  const closeGallery = () => {
    setOpenSample(null);
    setGalleryStartIndex(0);
    requestAnimationFrame(() => galleryTriggerRef.current?.focus());
  };

  const openGallery = (sample: (typeof sampleSpecs)[number], trigger: HTMLButtonElement, startIndex = 0) => {
    galleryTriggerRef.current = trigger;
    setGalleryStartIndex(startIndex);
    setOpenSample(sample);
  };

  const loadCardImages = (sample: (typeof sampleSpecs)[number]) => {
    if (sample.extraImages !== undefined) {
      setAdditionalImagesById(current => ({ ...current, [sample.id]: sample.extraImages! }));
      setImageLoadState(current => ({ ...current, [sample.id]: 'ready' }));
      return;
    }
    if (sample.sourceProvider !== 'met') {
      setAdditionalImagesById(current => ({ ...current, [sample.id]: [] }));
      setImageLoadState(current => ({ ...current, [sample.id]: 'ready' }));
      return;
    }
    const cached = getCachedAdditionalImages(sample.objectID);
    if (cached !== undefined) {
      setAdditionalImagesById(current => ({ ...current, [sample.id]: cached }));
      setImageLoadState(current => ({ ...current, [sample.id]: 'ready' }));
      return;
    }
    if (imageLoadState[sample.id] === 'loading' || imageLoadState[sample.id] === 'ready') return;
    setImageLoadState(current => ({ ...current, [sample.id]: 'loading' }));
    loadAdditionalImages(sample.objectID)
      .then(images => {
        if (!isMounted.current) return;
        setAdditionalImagesById(current => ({ ...current, [sample.id]: images }));
        setImageLoadState(current => ({ ...current, [sample.id]: 'ready' }));
      })
      .catch(() => {
        if (!isMounted.current) return;
        setImageLoadState(current => ({ ...current, [sample.id]: 'error' }));
      });
  };

  const toggleCardFlip = (sample: (typeof sampleSpecs)[number], source?: HTMLButtonElement) => {
    const alreadyFlipped = flippedCards.has(sample.id);
    setFlippedCards(current => {
      const next = new Set(current);
      if (next.has(sample.id)) next.delete(sample.id);
      else next.add(sample.id);
      return next;
    });
    if (!alreadyFlipped) loadCardImages(sample);
    if (source) {
      requestAnimationFrame(() => {
        const tile = source.closest<HTMLElement>('.relic-tile');
        tile?.querySelector<HTMLButtonElement>(alreadyFlipped ? '.relic-tile-select' : '.relic-card-return')?.focus();
      });
    }
  };

  const reshuffle = () => {
    setOpenSample(null);
    setFlippedCards(new Set());
    setVisibleSamples(createWallBatch(sampleSpecs.filter(sample => filter === '全部' || sample.category === filter), filter));
    setShuffle(value => value + 1);
  };

  const changeFilter = (nextFilter: string) => {
    setFilter(nextFilter);
    setVisibleSamples(createWallBatch(sampleSpecs.filter(sample => nextFilter === '全部' || sample.category === nextFilter), nextFilter));
    setOpenSample(null);
    setFlippedCards(new Set());
    setShuffle(value => value + 1);
  };

  const updateWallParallax = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const wall = wallRef.current;
    if (!wall) return;
    const bounds = wall.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / Math.max(bounds.width, 1) * 2 - 1;
    const y = (event.clientY - bounds.top) / Math.max(bounds.height, 1) * 2 - 1;
    pointerPosition.current = { x, y };
    if (pointerFrame.current !== null) return;
    pointerFrame.current = requestAnimationFrame(() => {
      pointerFrame.current = null;
      const position = pointerPosition.current;
      wall.style.setProperty('--wall-pointer-x', `${(position.x + 1) * 50}%`);
      wall.style.setProperty('--wall-pointer-y', `${(position.y + 1) * 50}%`);
      wall.style.setProperty('--wall-pointer-opacity', '1');
      wall.querySelectorAll<HTMLElement>('[data-depth]').forEach(tile => {
        const depth = Number(tile.dataset.depth ?? 0);
        tile.style.setProperty('--relic-drift-x', `${position.x * depth * 28}px`);
        tile.style.setProperty('--relic-drift-y', `${position.y * depth * 28}px`);
      });
    });
  };

  const resetWallParallax = () => {
    const wall = wallRef.current;
    if (!wall) return;
    if (pointerFrame.current !== null) {
      cancelAnimationFrame(pointerFrame.current);
      pointerFrame.current = null;
    }
    wall.style.setProperty('--wall-pointer-opacity', '0');
    wall.querySelectorAll<HTMLElement>('[data-depth]').forEach(tile => {
      tile.style.setProperty('--relic-drift-x', '0px');
      tile.style.setProperty('--relic-drift-y', '0px');
    });
  };

  return <section className="relic-wall-section" aria-labelledby="relic-wall-title">
    <div className="section-heading relic-wall-heading">
      <div><h2 id="relic-wall-title">创作参考墙</h2><p>浏览内置示例素材，也可导入自己的参考图像。</p></div>
      <div className="relic-wall-meta"><span>{visibleSamples.length} / {filteredSampleCount} 张图片</span><span>{wallSourceNote}</span><button className="icon-button" type="button" title="换一批参考素材" aria-label="换一批参考素材" onClick={reshuffle}><Icon name="refresh" size={15}/></button></div>
    </div>
    <div className="relic-wall-filters" role="group" aria-label="按素材类别筛选">
      {filters.map(item => <button key={item} className={filter === item ? 'selected' : ''} aria-pressed={filter === item} onClick={() => changeFilter(item)}>{item}</button>)}
    </div>
    <div className="relic-wall-grid relic-scatter" ref={wallRef} style={{ height: `${layout.height}px` }} onPointerMove={updateWallParallax} onPointerDown={event => { if (event.pointerType === 'touch') updateWallParallax(event); }} onPointerUp={resetWallParallax} onPointerCancel={resetWallParallax} onPointerLeave={resetWallParallax}>
      {visibleSamples.map((sample, index) => {
        const asset = assetMap.get(sample.id);
        const selected = selectedRelicId === sample.id || references.includes(sample.id) || references.some(id => id.startsWith(`${sample.id}-view-`));
        const isFlipped = flippedCards.has(sample.id);
        const additionalImages = additionalImagesById[sample.id] ?? [];
        const imageState = imageLoadState[sample.id];
        const metRecord = sample.sourceProvider === 'met';
        const placement = layout.positions.get(sample.id);
        if (!placement) return null;
        const style = {
          left: `${placement.left}px`,
          top: `${placement.top}px`,
          width: `${placement.width}px`,
          height: `${placement.height}px`,
          zIndex: placement.zIndex,
          '--relic-aspect': `${sample.width} / ${sample.height}`,
          '--relic-angle': `${placement.angle}deg`,
          '--relic-delay': `${Math.min(index % 8 * 38, 266)}ms`,
          '--relic-depth': `${0.25 + ((index * 7) % 6) / 8}`,
        } as CSSProperties;
        return <article className={`relic-tile ${sample.featured ? 'relic-tile-featured' : ''} ${revealed.has(sample.id) ? 'relic-tile-visible' : ''} ${selected ? 'relic-tile-selected' : ''}`} key={sample.id} data-sample-id={sample.id} data-depth={0.25 + ((index * 7) % 6) / 8} style={style}>
          <div className={`relic-card ${isFlipped ? 'relic-card-flipped' : ''}`}>
            <div className="relic-card-face relic-card-front" aria-hidden={isFlipped}>
              <button className="relic-tile-select" type="button" aria-expanded={isFlipped} aria-label={`${isFlipped ? '翻回' : '翻转查看'}${sample.name}的其他图片`} tabIndex={isFlipped ? -1 : 0} onClick={event => toggleCardFlip(sample, event.currentTarget)}>
                <span className="relic-artwork">
                  <span className="relic-artwork-image"><img src={asset?.src ?? `/samples/${sample.file}`} alt={sample.name} loading="lazy" decoding="async" width={sample.width} height={sample.height}/></span>
                  <span className="relic-category">{sample.category}</span>{selected && <i className="relic-selected-mark"><Icon name="check" size={14}/></i>}<span className="relic-gallery-hint"><Icon name="flipH" size={13}/>翻面看图</span>
                </span>
                <span className="relic-caption"><strong>{sample.name}</strong><span>{sample.date} · {sample.culture}</span><small>{sample.material}</small></span>
              </button>
              {sample.objectUrl && <a className="relic-record-link" href={sample.objectUrl} target="_blank" rel="noreferrer" tabIndex={isFlipped ? -1 : 0}>查看来源记录 <Icon name="link" size={12}/></a>}
            </div>
            <div className="relic-card-face relic-card-back" aria-hidden={!isFlipped}>
              <span className="relic-card-back-category">{sample.category} · {sample.date}</span>
              <button className="relic-card-return" type="button" aria-label={`翻回${sample.name}`} title="翻回正面" tabIndex={isFlipped ? 0 : -1} onClick={event => toggleCardFlip(sample, event.currentTarget)}><Icon name="rotate" size={14}/></button>
              <strong>{sample.name}</strong>
              <span className="relic-card-back-material">{sample.material} · {sample.culture}</span>
              {sample.description && <p className="relic-card-description">{sample.description}</p>}
              <div className="relic-card-extra-heading"><span>{metRecord ? '其他馆藏图片' : '其他图片'}</span><small>{imageState === 'loading' ? '读取中' : imageState === 'ready' ? `${additionalImages.length} 张` : ''}</small></div>
              {imageState === 'loading' && <p className="relic-card-image-status" role="status">正在读取补充图片…</p>}
              {imageState === 'error' && <div className="relic-card-image-error"><span>补充图片暂时无法读取</span><button type="button" tabIndex={isFlipped ? 0 : -1} onClick={() => loadCardImages(sample)}>重试</button></div>}
              {imageState === 'ready' && additionalImages.length === 0 && <p className="relic-card-image-status">暂无其他视图。</p>}
              {additionalImages.length > 0 && <div className="relic-card-back-images" role="group" aria-label={`${sample.name}的其他图片`}>
                {additionalImages.map((src, imageIndex) => <button className="relic-card-back-image" key={src} style={{ '--relic-thumb-index': imageIndex } as CSSProperties} type="button" aria-label={`查看${sample.name}补充图片 ${imageIndex + 1}`} title="打开大图并加入创作参考" tabIndex={isFlipped ? 0 : -1} onClick={event => openGallery(sample, event.currentTarget, imageIndex + 1)}>
                  <img src={src} alt="" loading="lazy" decoding="async"/>
                  <span>{imageIndex + 1}</span>
                </button>)}
              </div>}
              {onSelectRelic && <button className="relic-card-choose" type="button" aria-pressed={selectedRelicId === sample.id} tabIndex={isFlipped ? 0 : -1} onClick={() => onSelectRelic(sample.id)}>
                <Icon name={selectedRelicId === sample.id ? 'check' : 'plus'} size={14}/>{selectedRelicId === sample.id ? '已选为创作原型' : '选择为创作原型'}
              </button>}
              <button className="relic-card-back-gallery" type="button" tabIndex={isFlipped ? 0 : -1} onClick={event => openGallery(sample, event.currentTarget)}>打开图片图库</button>
            </div>
          </div>
        </article>;
      })}
    </div>
    <p className="relic-wall-credit">本页参考图为合成示例。可以导入自己的项目素材。</p>
    {openSample && <RelicImageGallery
      sample={openSample}
      primarySrc={assetMap.get(openSample.id)?.src ?? `/samples/${openSample.file}`}
      references={references}
      onToggleReference={onToggleReference}
      onAddReferenceAsset={onAddReferenceAsset}
      onClose={closeGallery}
      initialImageIndex={galleryStartIndex}
    />}
  </section>;
}
