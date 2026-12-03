import { useId, useLayoutEffect, useRef } from 'react';
import { Icon } from './Icon';
import './image-preview-dialog.css';

export default function ImagePreviewDialog({ images, activeId, onActiveChange, imageLabel }: {
  images: { id: string; name: string; src: string }[];
  activeId: string | null;
  onActiveChange: (id: string | null) => void;
  imageLabel: string;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const activeIndex = images.findIndex(image => image.id === activeId);
  const activeImage = images[activeIndex];
  const hasActiveImage = Boolean(activeImage);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (hasActiveImage && dialog && !dialog.open) dialog.showModal();
    if (!hasActiveImage && dialog?.open) dialog.close();
  }, [hasActiveImage]);

  const changeImage = (direction: number) => {
    const next = (activeIndex + direction + images.length) % images.length;
    onActiveChange(images[next].id);
  };

  return <dialog ref={dialogRef} className="image-preview-dialog" aria-labelledby={titleId}
    onClose={() => onActiveChange(null)}
    onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
    onKeyDown={event => {
      if (images.length < 2 || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
      event.preventDefault();
      changeImage(event.key === 'ArrowLeft' ? -1 : 1);
    }}>
    <div className="image-preview-dialog-content">
      <header>
        <h2 id={titleId}>{activeImage?.name}</h2>
        <button type="button" className="icon-button" autoFocus aria-label="关闭预览" title="关闭预览"
          onClick={() => dialogRef.current?.close()}><Icon name="close" size={17} /></button>
      </header>
      {activeImage && <img src={activeImage.src} alt={activeImage.name} />}
      {images.length > 1 && <div className="image-preview-dialog-controls">
        <button type="button" className="icon-button" aria-label={'上一张' + imageLabel} title={'上一张' + imageLabel}
          onClick={() => changeImage(-1)}><Icon name="arrowLeft" size={17} /></button>
        <span aria-live="polite">{activeIndex + 1} / {images.length}</span>
        <button type="button" className="icon-button" aria-label={'下一张' + imageLabel} title={'下一张' + imageLabel}
          onClick={() => changeImage(1)}><Icon name="chevronRight" size={17} /></button>
      </div>}
    </div>
  </dialog>;
}
