export type EntityRole = 'document' | 'node' | 'component' | 'engine' | 'script' | 'method' | 'asset' | 'resource';

export interface EntityDisplayMeta {
  label: string;
  icon: string;
  tone: string;
  accent: string;
  quiet: string;
}

export const entityDisplayMeta: Record<EntityRole, EntityDisplayMeta> = {
  document: { label: '场景 / 预制体', icon: '✧', tone: 'silver', accent: '#F2F5FA', quiet: 'rgba(242,245,250,0.54)' },
  node: { label: '节点', icon: '✦', tone: 'moon', accent: '#CDD6E6', quiet: 'rgba(205,214,230,0.48)' },
  component: { label: '组件', icon: '◆', tone: 'steel', accent: '#A8AFBC', quiet: 'rgba(168,175,188,0.44)' },
  engine: { label: '引擎', icon: '◇', tone: 'engine-silver', accent: '#A8AFBC', quiet: 'rgba(168,175,188,0.42)' },
  script: { label: '脚本', icon: '⌁', tone: 'script-violet', accent: '#B9B7FF', quiet: 'rgba(185,183,255,0.48)' },
  method: { label: '方法', icon: '↯', tone: 'dim-violet', accent: '#8F8DD6', quiet: 'rgba(143,141,214,0.38)' },
  asset: { label: '资产', icon: '◇', tone: 'teal', accent: '#8FD3C7', quiet: 'rgba(143,211,199,0.46)' },
  resource: { label: '资源路径', icon: '○', tone: 'mist', accent: '#9FB8C8', quiet: 'rgba(159,184,200,0.38)' },
};

export function displayRoleForGraphNode(node: { kind: string; label?: string }): EntityRole {
  if (node.kind === 'component' && node.label?.startsWith('cc.')) return 'engine';
  if (node.kind === 'component') return 'script';
  if (node.kind === 'resourcePath') return 'resource';
  if (node.kind in entityDisplayMeta) return node.kind as EntityRole;
  return 'node';
}

export function displayKindLabel(kind: string): string {
  if (kind === 'resourcePath') return entityDisplayMeta.resource.label;
  return entityDisplayMeta[(kind in entityDisplayMeta ? kind : 'node') as EntityRole].label;
}

export function displayMetaForGraphNode(node: { kind: string; label?: string }): EntityDisplayMeta {
  return entityDisplayMeta[displayRoleForGraphNode(node)];
}
