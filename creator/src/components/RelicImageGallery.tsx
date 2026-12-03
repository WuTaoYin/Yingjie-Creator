import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Asset } from '../types';
import { getSampleAttributionText, getSampleReferenceTags } from '../samples';
import type { SampleSpec } from '../samples';
import { Icon } from './Icon';
import { getCachedAdditionalImages, loadAdditionalImages } from './relicImages';
import { getCultureProfile, getCultureTags } from './cultureDetails';
import './relic-gallery.css';

interface GalleryImage {
  id: string;
  src: string;
  name: string;
}

export default function RelicImageGallery({ sample, primarySrc, references, onToggleReference, onAddReferenceAsset, onClose, initialImageIndex = 0 }: {
  sample: SampleSpec;
  primarySrc: string;
  references: string[];
  onToggleReference: (id: string) => void;
  onAddReferenceAsset: (asset: Asset) => void;
  onClose: () => void;
  initialImageIndex?: number;
}) {
  const [additionalImages, setAdditionalImages] = useState<string[]>(() => sample.extraImages ?? (sample.sourceProvider === 'met' ? getCachedAdditionalImages(sample.objectID) : undefined) ?? []);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>(() => sample.extraImages !== undefined || sample.sourceProvider !== 'met' || getCachedAdditionalImages(sample.objectID) !== undefined ? 'ready' : 'loading');
  const [activeIndex, setActiveIndex] = useState(initialImageIndex);
  const [dimensions, setDimensions] = useState<Record<string, { width: number; height: number }>>({});
  const [activePanel, setActivePanel] = useState<'culture' | 'images'>('culture');
  const [isClosing, setIsClosing] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const galleryTabsRef = useRef<HTMLDivElement>(null);
  const galleryTabsFallbackRef = useRef<HTMLSpanElement>(null);
  const closeTimerRef = useRef<number | undefined>(undefined);
  const isClosingRef = useRef(false);
  const imageCountRef = useRef(1);
  const imageCollectionLabel = sample.sourceProvider === 'met' ? '馆藏图片' : sample.sourceProvider === 'synthetic' ? '示例图片' : '图片';

  const images = useMemo<GalleryImage[]>(() => [
    { id: sample.id, src: primarySrc, name: `${sample.name} · ${sample.sourceProvider === 'met' ? '馆藏主图' : sample.sourceProvider === 'synthetic' ? '示例主图' : '主图'}` },
    ...additionalImages.map((src, index) => ({
      id: `${sample.id}-view-${index + 1}`,
      src,
      name: `${sample.name} · 视图 ${index + 1}`,
    })),
  ], [additionalImages, primarySrc, sample]);
  imageCountRef.current = images.length;
  const activeImage = images[activeIndex] ?? images[0];
  const isReference = references.includes(activeImage.id);
  const cultureProfile = getCultureProfile(sample);
  const cultureTags = getCultureTags(sample);

  const requestClose = useCallback(() => {
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    setIsClosing(true);
    const closeDuration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 160 : 220;
    closeTimerRef.current = window.setTimeout(onClose, closeDuration);
  }, [onClose]);

  useEffect(() => () => window.clearTimeout(closeTimerRef.current), []);

  useEffect(() => {
    const tabs = galleryTabsRef.current;
    if (!tabs) return;
    const liquid = window.__workbenchLiquidMount?.(tabs, galleryTabsFallbackRef.current);
    return () => liquid?.destroy();
  }, []);

  useEffect(() => {
    if (sample.extraImages !== undefined) {
      setAdditionalImages(sample.extraImages);
      setLoadState('ready');
      return;
    }
    if (sample.sourceProvider !== 'met') {
      setAdditionalImages([]);
      setLoadState('ready');
      return;
    }
    const cached = getCachedAdditionalImages(sample.objectID);
    if (cached !== undefined) {
      setAdditionalImages(cached);
      setLoadState('ready');
      return;
    }

    let active = true;
    setLoadState('loading');
    loadAdditionalImages(sample.objectID)
      .then(images => {
        if (!active) return;
        setAdditionalImages(images);
        setLoadState('ready');
      })
      .catch(error => {
        if (!active) return;
        setAdditionalImages([]);
        setLoadState('error');
      });
    return () => { active = false; };
  }, [sample.objectID, sample.extraImages, sample.sourceProvider]);

  useEffect(() => {
    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') requestClose();
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setActiveIndex(index => (index - 1 + imageCountRef.current) % imageCountRef.current);
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        setActiveIndex(index => (index + 1) % imageCountRef.current);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [requestClose]);

  const toggleActiveReference = () => {
    if (isReference) {
      onToggleReference(activeImage.id);
      return;
    }
    if (activeImage.id === sample.id) {
      onToggleReference(activeImage.id);
      return;
    }
    const size = dimensions[activeImage.id] ?? { width: sample.width, height: sample.height };
    onAddReferenceAsset({
      id: activeImage.id,
      name: activeImage.name,
      type: 'image',
      src: activeImage.src,
      width: size.width,
      height: size.height,
      createdAt: new Date().toISOString(),
      favorite: false,
      tags: getSampleReferenceTags(sample),
    });
  };

  return createPortal(<div className={`dialog-overlay relic-gallery-overlay ${isClosing ? 'is-closing' : 'dialog-in'}`} onMouseDown={event => { if (event.target === event.currentTarget) requestClose(); }}>
    <section className="dialog relic-gallery-dialog" role="dialog" aria-modal="true" aria-labelledby="relic-gallery-title">
      <header className="relic-gallery-header">
        <div>
          <h2 id="relic-gallery-title">{sample.name}</h2>
          <p>{sample.category} · {sample.date} · {sample.culture} · {sample.material}</p>
        </div>
        <button ref={closeButtonRef} className="icon-button" type="button" title="关闭图片浏览" aria-label="关闭图片浏览" onClick={requestClose}><Icon name="close" size={17}/></button>
      </header>
      <div className="relic-gallery-body">
        <div className="relic-gallery-main">
          <div className="relic-gallery-image-frame">
            <img
              key={activeImage.id}
              src={activeImage.src}
              alt={activeImage.name}
              onLoad={event => {
                const { naturalWidth, naturalHeight } = event.currentTarget;
                if (!naturalWidth || !naturalHeight) return;
                setDimensions(current => ({
                  ...current,
                  [activeImage.id]: { width: naturalWidth, height: naturalHeight },
                }));
              }}
            />
            {images.length > 1 && <>
              <button className="relic-gallery-arrow previous" type="button" aria-label="上一张图片" onClick={() => setActiveIndex(index => (index - 1 + images.length) % images.length)}><Icon name="arrowLeft" size={16}/></button>
              <button className="relic-gallery-arrow next" type="button" aria-label="下一张图片" onClick={() => setActiveIndex(index => (index + 1) % images.length)}><Icon name="chevronRight" size={16}/></button>
            </>}
            <span className="relic-gallery-counter">{activeIndex + 1} / {images.length}</span>
          </div>
          <div className="relic-gallery-actions">
            <div><strong>{activeImage.name}</strong><span>{loadState === 'loading' ? `正在读取${imageCollectionLabel}…` : `${images.length} 张${imageCollectionLabel}`}</span></div>
            <button className={`primary-button ${isReference ? 'relic-reference-added' : ''}`} type="button" disabled={!isReference && references.length >= 8} onClick={toggleActiveReference}>
              <Icon name={isReference ? 'check' : 'plus'} size={15}/>{isReference ? '移除参考' : references.length >= 8 ? '参考已满' : '添加参考'}
            </button>
          </div>
        </div>
        <aside className="relic-gallery-sidebar">
          <div ref={galleryTabsRef} className="relic-gallery-tabs" role="tablist" aria-label="样本详情面板">
            <span className="ui-nav-glass" aria-hidden="true" />
            <span ref={galleryTabsFallbackRef} className="ui-nav-drop" aria-hidden="true" hidden />
            <button className="ui-nav-link" id="relic-culture-tab" type="button" role="tab" aria-selected={activePanel === 'culture'} aria-controls="relic-culture-panel" onClick={() => setActivePanel('culture')}>设计信息</button>
            <button className="ui-nav-link" id="relic-images-tab" type="button" role="tab" aria-selected={activePanel === 'images'} aria-controls="relic-images-panel" onClick={() => setActivePanel('images')}>{imageCollectionLabel} <span>{loadState === 'loading' ? '…' : images.length}</span></button>
          </div>
          {activePanel === 'culture' ? <section className="relic-culture-panel" id="relic-culture-panel" role="tabpanel" aria-labelledby="relic-culture-tab">
            <div className="relic-culture-section-heading"><strong>设计概览</strong><span>设计参考</span></div>
            <p className="relic-culture-overview">{cultureProfile.overview}</p>
            <div className="relic-culture-tags" aria-label="文化标签">{cultureTags.map(tag => <span key={tag}>{tag}</span>)}</div>
            <div className="relic-culture-section-heading relic-culture-ideas-heading"><strong>创意方向</strong><span>可继续编辑</span></div>
            <div className="relic-culture-ideas">{cultureProfile.productIdeas.map(idea => <article key={idea.name}>
              <strong>{idea.name}</strong><p>{idea.direction}</p>
            </article>)}</div>
            <p className="relic-culture-note">以上为基于样本属性与图像线索整理的创意方向，不代表历史考据或工艺复原。</p>
          </section> : <section className="relic-images-panel" id="relic-images-panel" role="tabpanel" aria-labelledby="relic-images-tab">
            <div className="relic-gallery-list-heading"><strong>{sample.sourceProvider === 'met' ? '馆藏视图' : '图片视图'}</strong><span aria-live="polite">{loadState === 'loading' ? '读取中' : `${images.length} 张`}</span></div>
            {loadState === 'error' && <p className="relic-gallery-status">补充图片暂时无法读取，仍可使用当前主图。</p>}
            {loadState === 'ready' && additionalImages.length === 0 && <p className="relic-gallery-status">暂无其他视图。</p>}
            <div className="relic-gallery-thumbnails" aria-label="图片列表">
              {images.map((image, index) => <button key={image.id} type="button" className={`relic-gallery-thumb ${index === activeIndex ? 'active' : ''} ${references.includes(image.id) ? 'referenced' : ''}`} aria-label={`${image.name}${references.includes(image.id) ? '，已加入参考' : ''}`} aria-pressed={index === activeIndex} onClick={() => setActiveIndex(index)}>
                <img src={image.src} alt="" loading={index === 0 ? 'eager' : 'lazy'}/>
                <span>{index + 1}</span>
                {references.includes(image.id) && <i><Icon name="check" size={12}/></i>}
              </button>)}
            </div>
          </section>}
          {sample.objectUrl && <a className="relic-gallery-record" href={sample.objectUrl} target="_blank" rel="noreferrer">查看来源记录 <Icon name="link" size={13}/></a>}
          <p className="relic-gallery-credit">图片来源：{getSampleAttributionText(sample)}</p>
        </aside>
      </div>
    </section>
  </div>, document.body);
}
