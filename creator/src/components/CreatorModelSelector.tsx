import { useEffect, useState } from 'react';
import SelectMenu from './SelectMenu';
import './creator-model-selector.css';

type ModelOption = { id: string; label: string; priceLabel: string; priceNote: string };
type ProviderSettings = { imageModel: string; videoModel: string; textModel: string };
type Kind = 'image' | 'video' | 'text';

async function readError(response: Response) {
  const body = await response.json().catch(() => ({})) as { message?: string; detail?: string };
  return body.message || body.detail || `模型请求失败（HTTP ${response.status}）`;
}

export default function CreatorModelSelector({ kind, value, onChange, onNotify, localSelection = false }: {
  kind: Kind;
  value: string;
  onChange: (model: string) => void;
  onNotify: (message: string) => void;
  localSelection?: boolean;
}) {
  const [models, setModels] = useState<ModelOption[]>([]);
  const [loading, setLoading] = useState(true);
  const field = kind === 'image' ? 'imageModel' : kind === 'video' ? 'videoModel' : 'textModel';
  const fieldLabel = kind === 'image' ? '图片模型' : kind === 'video' ? '视频模型' : '文本模型';
  const selected = models.find(model => model.id === value);
  const options = [
    ...(localSelection && value && !selected ? [{ value, label: value }] : []),
    ...models.map(model => ({ value: model.id, label: `${model.label} · ${model.priceLabel}` })),
  ];

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/api/creator/settings', { credentials: 'same-origin' }),
      fetch(`/api/creator/models/${kind}`, { credentials: 'same-origin' }),
    ]).then(async ([settingsResponse, modelsResponse]) => {
      if (!settingsResponse.ok) throw new Error(await readError(settingsResponse));
      if (!modelsResponse.ok) throw new Error(await readError(modelsResponse));
      const settings = await settingsResponse.json() as ProviderSettings;
      const payload = await modelsResponse.json() as { models: ModelOption[] };
      if (!active) return;
      setModels(payload.models);
      const current = settings[field];
      if (current && current !== value && (!localSelection || !value)) onChange(current);
    }).catch(error => {
      if (active) onNotify(error instanceof Error ? error.message : `读取${fieldLabel}失败`);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [field, fieldLabel, kind, onChange, onNotify, localSelection]);

  const change = async (model: string) => {
    if (localSelection) { onChange(model); return; }
    try {
      const response = await fetch('/api/creator/settings', {
        method: 'PUT', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ [field]: model }),
      });
      if (!response.ok) throw new Error(await readError(response));
      onChange(model);
      const selectedModel = models.find(item => item.id === model);
      onNotify(`已切换到 ${selectedModel?.label || model}`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : `切换${fieldLabel}失败`);
    }
  };

  return <div className="creator-model-picker">
    {options.length ? <SelectMenu label={fieldLabel} value={value || options[0].value} options={options} onChange={next => void change(next)} className="creator-model-menu" />
      : <div className="creator-model-empty" role="status">{loading ? `读取${fieldLabel}…` : `未找到可用${fieldLabel}`}</div>}
    {selected && <small className="creator-model-price-note">{selected.priceNote}</small>}
  </div>;
}
