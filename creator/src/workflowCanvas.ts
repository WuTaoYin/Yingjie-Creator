import type { ReactNode } from 'react';
import type { JmEdge, JmNode } from './jimengDemo';

export interface WorkflowCanvasAction {
  label: string;
  run: () => void;
  disabled?: boolean;
  primary?: boolean;
  kind?: 'image-to-video';
}

export interface WorkflowCanvasModel {
  id: string;
  title: string;
  stage: string;
  stageLabel: string;
  nodes: JmNode[];
  edges: JmEdge[];
  actions: WorkflowCanvasAction[];
  nodeActions?: Record<string, WorkflowCanvasAction[]>;
  nodePrompts?: Record<string, { value: string; change: (value: string) => void; placeholder?: string }>;
  focusId?: string;
  busyLabel?: string;
  summary?: string;
  onDetails?: () => void;
  mediaLayout?: boolean;
  editableExample?: boolean;
  projectAction?: WorkflowCanvasAction;
  promptLibrary?: ReactNode;
  manualCreation?: boolean;
  videoModel?: string;
  /** Editable seed restored only when this canvas has no saved local graph. */
  initialGraph?: { nodes: JmNode[]; edges: JmEdge[] };
}

export type RenderWorkflowCanvas = (model: WorkflowCanvasModel) => ReactNode;
