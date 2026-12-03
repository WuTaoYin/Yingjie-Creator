import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import './creator-settings.css';

type ModelOption = { id: string; label: string; priceLabel: string; priceNote: string };
type ProviderSettings = {
  imageConfigured: boolean;
  imageEditConfigured: boolean;
  videoConfigured: boolean;
  textConfigured: boolean;
  imageBaseUrl: string;
  videoBaseUrl: string;
  textBaseUrl: string;
  environmentKeys: string[];
  imageModel: string;
  imageEditBaseUrl: string;
  imageEditModel: string;
  videoModel: string;
  textModel: string;
  imageProvider: string;
  videoProvider: string;
  dreaminaAvailable: boolean;
};

const emptySettings: ProviderSettings = {
  imageConfigured: false, imageEditConfigured: false, videoConfigured: false, textConfigured: false,
  imageBaseUrl: '', videoBaseUrl: '', textBaseUrl: '', environmentKeys: [],
  imageModel: '', imageEditBaseUrl: '', imageEditModel: '', videoModel: '', textModel: '',
  imageProvider: 'gateway', videoProvider: 'gateway', dreaminaAvailable: false,
};

async function responseMessage(response: Response): Promise<string> {
  const payload = await response.json().catch(() => ({})) as { message?: string; detail?: string };
  return payload.message || payload.detail || `请求失败（HTTP ${response.status}）`;
}

export default function CreatorSettings({ onNotify }: { onNotify: (message: string) => void }) {
  const [settings, setSettings] = useState(emptySettings);
  const [imageKey, setImageKey] = useState('');
  const [imageEditKey, setImageEditKey] = useState('');
  const [videoKey, setVideoKey] = useState('');
  const [textKey, setTextKey] = useState('');
  const [remove, setRemove] = useState<string[]>([]);
  const [imageModels, setImageModels] = useState<ModelOption[]>([]);
  const [videoModels, setVideoModels] = useState<ModelOption[]>([]);
  const [textModels, setTextModels] = useState<ModelOption[]>([]);
  const [busy, setBusy] = useState<'save' | 'image-models' | 'video-models' | 'text-models' | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/creator/settings', { credentials: 'same-origin' })
      .then(async response => {
        if (!response.ok) throw new Error(await responseMessage(response));
        return response.json() as Promise<ProviderSettings>;
      })
      .then(value => { if (active) setSettings(value); })
      .catch(error => { if (active) onNotify(error instanceof Error ? error.message : '读取本地接口配置失败'); });
    return () => { active = false; };
  }, [onNotify]);

  const loadModels = async (kind: 'image' | 'video' | 'text') => {
    setBusy(`${kind}-models`);
    try {
      const response = await fetch(`/api/creator/models/${kind}`, { credentials: 'same-origin' });
      if (!response.ok) throw new Error(await responseMessage(response));
      const payload = await response.json() as { models: ModelOption[] };
      if (kind === 'image') {
        setImageModels(payload.models);
        if (!settings.imageModel && payload.models.length === 1) setSettings(current => ({ ...current, imageModel: payload.models[0].id }));
      } else if (kind === 'video') {
        setVideoModels(payload.models);
        if (!settings.videoModel && payload.models.length === 1) setSettings(current => ({ ...current, videoModel: payload.models[0].id }));
      } else {
        setTextModels(payload.models);
        if (!settings.textModel && payload.models.length === 1) setSettings(current => ({ ...current, textModel: payload.models[0].id }));
      }
      onNotify(`已读取 ${payload.models.length} 个${kind === 'image' ? '图片' : kind === 'video' ? '视频' : '文本'}模型`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '读取模型列表失败');
    } finally { setBusy(null); }
  };

  const save = async () => {
    setBusy('save');
    try {
      const response = await fetch('/api/creator/settings', {
        method: 'PUT', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          imageApiKey: remove.includes('image') ? null : imageKey,
          videoApiKey: remove.includes('video') ? null : videoKey,
          textApiKey: remove.includes('text') ? null : textKey,
          imageEditApiKey: remove.includes('imageEdit') ? null : imageEditKey,
          imageBaseUrl: settings.imageBaseUrl,
          videoBaseUrl: settings.videoBaseUrl,
          textBaseUrl: settings.textBaseUrl,
          imageEditBaseUrl: settings.imageEditBaseUrl,
          imageEditModel: settings.imageEditModel,
          imageModel: settings.imageModel, videoModel: settings.videoModel, textModel: settings.textModel,
          imageProvider: settings.imageProvider || 'gateway', videoProvider: settings.videoProvider || 'gateway',
        }),
      });
      if (!response.ok) throw new Error(await responseMessage(response));
      setSettings(await response.json() as ProviderSettings);
      setImageKey('');
      setImageEditKey('');
      setVideoKey('');
      setTextKey('');
      setRemove([]);
      onNotify('创作接口配置已保存在本机私密目录');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '保存接口配置失败');
    } finally { setBusy(null); }
  };

  const credentialControl = (kind: string, configured: boolean) => {
    if (settings.environmentKeys?.includes(kind)) return <p>密钥由服务进程环境变量提供。</p>;
    if (!configured) return null;
    return <label><input type="checkbox" checked={remove.includes(kind)}
      onChange={event => setRemove(current => event.target.checked ? [...current, kind] : current.filter(item => item !== kind))}/>
      保存时清除已有密钥
    </label>;
  };

  const imageModel = imageModels.find(model => model.id === settings.imageModel);
  const videoModel = videoModels.find(model => model.id === settings.videoModel);
  const textModel = textModels.find(model => model.id === settings.textModel);
  const configuredCount = [settings.imageConfigured, settings.imageEditConfigured, settings.videoConfigured, settings.textConfigured].filter(Boolean).length;

  return <div className="settings-block creator-provider-settings">
    <div className="settings-block-head">
      <div><h2>创作接口</h2><p>密钥只由本机后端保存和调用；编辑接口使用 OpenAI Images Edits 兼容协议。</p></div>
      <span className={`settings-tag ${configuredCount ? 'configured' : ''}`}>
        {configuredCount === 4 ? '四类接口已配置' : configuredCount ? `${configuredCount} 类接口已配置` : '未配置'}
      </span>
    </div>
    <div className="creator-provider-grid">
      <section className="creator-provider-panel">
        <div className="creator-provider-title"><Icon name="image" size={17}/><strong>图片生成</strong><span className={settings.imageConfigured ? 'provider-ready' : ''}>{settings.imageConfigured ? '密钥已保存' : '未配置'}</span></div>
        <label className="field"><span>图片 API Base URL</span><input type="url" value={settings.imageBaseUrl} onChange={event => setSettings(current => ({ ...current, imageBaseUrl: event.target.value }))} placeholder="https://api.example.com/v1" autoComplete="url" spellCheck={false}/></label>
        <label className="field"><span>图片 API Key</span><input type="password" value={imageKey} onChange={event => setImageKey(event.target.value)} placeholder={settings.imageConfigured ? '已配置，留空保留' : '粘贴图片 API Key'} autoComplete="new-password" spellCheck={false}/></label>
        <label className="field"><span>图片模型 ID</span><input value={settings.imageModel} onChange={event => setSettings(current => ({ ...current, imageModel: event.target.value }))} list="image-model-list" autoComplete="off" spellCheck={false}/></label><datalist id="image-model-list">{imageModels.map(model => <option key={model.id} value={model.id}>{model.label}</option>)}</datalist>
        {credentialControl('image', settings.imageConfigured)}
        {imageModel && <p className="creator-model-cost-note">{imageModel.priceNote}</p>}
        <button type="button" className="quiet-button" disabled={busy !== null || !settings.imageConfigured} onClick={() => void loadModels('image')}><Icon name="refresh" size={15}/>{busy === 'image-models' ? '读取中…' : '读取图片模型'}</button>
      </section>
      <section className="creator-provider-panel creator-image-edit-provider">
        <div className="creator-provider-title"><Icon name="image" size={17}/><strong>修图 / 局部重绘 / 扩图</strong><span className={settings.imageEditConfigured ? 'provider-ready' : ''}>{settings.imageEditConfigured ? '密钥已保存' : '未配置'}</span></div>
        <label className="field"><span>图片编辑 API Base URL</span><input type="url" value={settings.imageEditBaseUrl || ''} onChange={event => setSettings(current => ({ ...current, imageEditBaseUrl: event.target.value }))} placeholder="https://api.example.com/v1" autoComplete="url" spellCheck={false}/></label>
        <label className="field"><span>图片编辑 API Key</span><input type="password" value={imageEditKey} onChange={event => setImageEditKey(event.target.value)} placeholder={settings.imageEditConfigured ? '已配置，留空保留' : '粘贴兼容 /images/edits 的 API Key'} autoComplete="new-password" spellCheck={false}/></label>
        <label className="field"><span>图片编辑模型 ID</span><input value={settings.imageEditModel || ''} onChange={event => setSettings(current => ({ ...current, imageEditModel: event.target.value }))} placeholder="填写服务商提供的图像编辑模型 ID" autoComplete="off" spellCheck={false}/></label>
        {credentialControl('imageEdit', settings.imageEditConfigured)}
        <p className="creator-model-cost-note">服务端请求该地址下的 <code>/images/edits</code>，支持 PNG 透明蒙版。密钥不会返回浏览器。</p>
      </section>
      <section className="creator-provider-panel">
        <div className="creator-provider-title"><Icon name="video" size={17}/><strong>图生视频</strong><span className={settings.videoConfigured ? 'provider-ready' : ''}>{settings.videoConfigured ? '密钥已保存' : '未配置'}</span></div>
        <label className="field"><span>视频 API Base URL</span><input type="url" value={settings.videoBaseUrl} onChange={event => setSettings(current => ({ ...current, videoBaseUrl: event.target.value }))} placeholder="https://api.example.com/v1" autoComplete="url" spellCheck={false}/></label>
        <label className="field"><span>视频 API Key</span><input type="password" value={videoKey} onChange={event => setVideoKey(event.target.value)} placeholder={settings.videoConfigured ? '已配置，留空保留' : '粘贴视频 API Key'} autoComplete="new-password" spellCheck={false}/></label>
        <label className="field"><span>视频模型 ID</span><input value={settings.videoModel} onChange={event => setSettings(current => ({ ...current, videoModel: event.target.value }))} list="video-model-list" autoComplete="off" spellCheck={false}/></label><datalist id="video-model-list">{videoModels.map(model => <option key={model.id} value={model.id}>{model.label}</option>)}</datalist>
        {credentialControl('video', settings.videoConfigured)}
        {videoModel && <p className="creator-model-cost-note">{videoModel.priceNote}</p>}
        <button type="button" className="quiet-button" disabled={busy !== null || !settings.videoConfigured} onClick={() => void loadModels('video')}><Icon name="refresh" size={15}/>{busy === 'video-models' ? '读取中…' : '读取视频模型'}</button>
      </section>
      <section className="creator-provider-panel">
        <div className="creator-provider-title"><Icon name="text" size={17}/><strong>剧本与分镜</strong><span className={settings.textConfigured ? 'provider-ready' : ''}>{settings.textConfigured ? '密钥已保存' : '未配置'}</span></div>
        <label className="field"><span>文本 API Base URL</span><input type="url" value={settings.textBaseUrl} onChange={event => setSettings(current => ({ ...current, textBaseUrl: event.target.value }))} placeholder="https://api.example.com/v1" autoComplete="url" spellCheck={false}/></label>
        <label className="field"><span>文本 API Key</span><input type="password" value={textKey} onChange={event => setTextKey(event.target.value)} placeholder={settings.textConfigured ? '已配置，留空保留' : '粘贴文本 API Key'} autoComplete="new-password" spellCheck={false}/></label>
        <label className="field"><span>文本模型 ID</span><input value={settings.textModel} onChange={event => setSettings(current => ({ ...current, textModel: event.target.value }))} list="text-model-list" autoComplete="off" spellCheck={false}/></label><datalist id="text-model-list">{textModels.map(model => <option key={model.id} value={model.id}>{model.label}</option>)}</datalist>
        {credentialControl('text', settings.textConfigured)}
        {textModel && <p className="creator-model-cost-note">{textModel.priceNote}</p>}
        <button type="button" className="quiet-button" disabled={busy !== null || !settings.textConfigured} onClick={() => void loadModels('text')}><Icon name="refresh" size={15}/>{busy === 'text-models' ? '读取中…' : '读取文本模型'}</button>
      </section>
      <section className="creator-provider-panel">
        <div className="creator-provider-title"><Icon name="canvas" size={17}/><strong>生成通道（即梦工作流）</strong><span className={settings.dreaminaAvailable ? 'provider-ready' : ''}>{settings.dreaminaAvailable ? '检测到即梦 CLI' : '未检测到即梦 CLI'}</span></div>
        <label className="field"><span>生图通道</span><select value={settings.imageProvider || 'gateway'} onChange={event => setSettings(current => ({ ...current, imageProvider: event.target.value }))}><option value="gateway">中转站（SRAI 兼容 API）</option><option value="dreamina">即梦 CLI（text2image）</option></select></label>
        <label className="field"><span>生视频通道</span><select value={settings.videoProvider || 'gateway'} onChange={event => setSettings(current => ({ ...current, videoProvider: event.target.value }))}><option value="gateway">中转站（SRAI 兼容 API）</option><option value="dreamina">即梦 CLI（image2video）</option></select></label>
        <p className="creator-model-cost-note">中转站通道在上方选择 seedream / seedance 系列模型即对接即梦工作流；即梦 CLI 通道直连本机 dreamina 官方 CLI，需先完成登录，生成消耗即梦积分。画布节点的生图/生视频按此通道分发。</p>
      </section>
    </div>
    <div className="creator-provider-footer"><span>剧本用文本模型生成，已有剧本可在本机转换为分镜。</span><button type="button" className="primary-button" disabled={busy !== null} onClick={() => void save()}><Icon name="save" size={16}/>{busy === 'save' ? '保存中…' : '保存配置'}</button></div>
  </div>;
}
