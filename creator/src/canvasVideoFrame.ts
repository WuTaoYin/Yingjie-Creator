type FramePosition = 'current' | 'first' | 'last';

function waitForVideo(video: HTMLVideoElement, event: string): Promise<void> {
  const listeners = new AbortController();
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('读取视频帧超时')), 12000);
    listeners.signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true });
    video.addEventListener(event, () => resolve(), { once: true, signal: listeners.signal });
    video.addEventListener('error', () => reject(new Error('无法读取视频文件')), { once: true, signal: listeners.signal });
  }).finally(() => listeners.abort());
}

export async function canvasVideoFrame(source: HTMLVideoElement, position: FramePosition): Promise<Blob> {
  const video = position === 'current' ? source : document.createElement('video');
  try {
    if (video !== source) {
      video.preload = 'auto';
      video.muted = true;
      const metadata = waitForVideo(video, 'loadedmetadata');
      video.src = source.currentSrc || source.src;
      await metadata;
      if (position === 'last') {
        if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error('无法读取视频时长');
        const end = Math.max(0, video.duration - 0.001);
        if (end > 0) {
          const seek = waitForVideo(video, 'seeked');
          video.currentTime = end;
          await seek;
        }
      }
    }
    if (video.error) throw new Error('无法读取视频文件');
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) await waitForVideo(video, 'loadeddata');
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context || !canvas.width || !canvas.height) throw new Error('当前浏览器无法抽帧');
    context.drawImage(video, 0, 0);
    const image = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', .93));
    if (!image) throw new Error('无法导出视频帧');
    return image;
  } finally {
    if (video !== source) {
      video.removeAttribute('src');
      video.load();
    }
  }
}
