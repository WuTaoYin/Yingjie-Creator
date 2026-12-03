import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import './SphereLoader.css';

/** 球形加载动画。
 *  用于前景生成请求的等待期：故事稿 / 分镜 / 文创候选图。
 *  portal 挂到 body：避免被带 transform 的祖先困住 fixed 定位。 */
export function SphereLoaderMarkup({ caption, word = 'Generating' }: { caption: string; word?: string }) {
  return (
    <div className="sphere-loader-overlay" role="status" aria-live="polite" aria-label={caption}>
      <div className="sphere-loader-orbit" aria-hidden="true">
        <div className="sphere-loader-ring" />
        <div className="sphere-loader-word">
          {Array.from(word).map((char, index) => <span key={`${char}-${index}`} style={{ '--letter-index': index } as CSSProperties}>{char}</span>)}
        </div>
      </div>
      <p>{caption}</p>
    </div>
  );
}

export function SphereLoader(props: { caption: string; word?: string }) {
  return createPortal(<SphereLoaderMarkup {...props} />, document.body);
}
