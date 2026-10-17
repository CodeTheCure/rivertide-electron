import { useState } from 'react';
import { useConfigStore } from '../stores/configStore';
import { useTranslation } from '../i18n';
import type { KnowledgeNode } from '../types/config';
import riverLogo from '../assets/logo.png';

const CATEGORIES = ['personal', 'work', 'tech', 'health', 'social', 'other'];

function NodeForm({
  initial,
  onSave,
  onCancel,
}: {
  initial?: KnowledgeNode;
  onSave: (data: { label: string; content: string; category: string }) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [label, setLabel] = useState(initial?.label ?? '');
  const [content, setContent] = useState(initial?.content ?? '');
  const [category, setCategory] = useState(initial?.category ?? 'personal');

  return (
    <div className="rt-card p-5">
      <div>
        <label className="block text-xs font-medium text-surface-500 dark:text-surface-400 mb-1">{t('knowledgeGraph.label')}</label>
        <input
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className="rt-input w-full px-3 py-2 rounded-lg bg-white dark:bg-surface-800 text-surface-800 dark:text-surface-200 border border-surface-200 dark:border-surface-700/60 text-sm"
          placeholder={t('knowledgeGraph.labelPlaceholder')}
        />
      </div>
      <div>
        <label className="block text-xs font-medium text-surface-500 dark:text-surface-400 mb-1">{t('knowledgeGraph.content')}</label>
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={3}
          className="rt-input w-full px-3 py-2 rounded-lg bg-white dark:bg-surface-800 text-surface-800 dark:text-surface-200 border border-surface-200 dark:border-surface-700/60 text-sm resize-none"
          placeholder={t('knowledgeGraph.contentPlaceholder')}
        />
      </div>
      <div>
        <label className="block text-xs font-medium text-surface-500 dark:text-surface-400 mb-1">{t('knowledgeGraph.category')}</label>
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                category === cat
                  ? 'bg-brand-500 text-white'
                  : 'bg-surface-200 dark:bg-surface-700 text-surface-500 dark:text-surface-400 hover:bg-surface-300 dark:hover:bg-surface-600'
              }`}
            >
              {t(`knowledgeGraph.cat_${cat}`)}
            </button>
          ))}
        </div>
      </div>
      <div className="flex gap-2 pt-1">
        <button
          onClick={() => onSave({ label, content, category })}
          disabled={!label.trim() || !content.trim()}
          className="px-4 py-1.5 rounded-lg bg-brand-500 text-white text-xs font-medium hover:bg-brand-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {t('knowledgeGraph.save')}
        </button>
        <button
          onClick={onCancel}
          className="px-4 py-1.5 rounded-lg bg-surface-200 dark:bg-surface-700 text-surface-600 dark:text-surface-300 text-xs font-medium hover:bg-surface-300 dark:hover:bg-surface-600 transition-colors"
        >
          {t('knowledgeGraph.cancel')}
        </button>
      </div>
    </div>
  );
}

function GraphView({ nodes, t, onDelete }: { nodes: KnowledgeNode[]; t: (key: string) => string; onDelete: (id: string) => void }) {
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const CATEGORY_COLORS: Record<string, string> = {
    personal: '#3b82f6',
    work: '#8b5cf6',
    tech: '#06b6d4',
    health: '#10b981',
    social: '#f59e0b',
    other: '#94a3b8',
  };

  const filtered = nodes.filter((node) => node.label.trim());
  const size = Math.min(1100, Math.max(440, 300 + 100 * Math.sqrt(filtered.length)));
  const center = size / 2;
  const radius = size / 2 - 78;
  const positions: Array<{ x: number; y: number }> = [];
  filtered.forEach((_, i) => {
    const baseAngle = i * 2.399963229728653 - Math.PI / 2;
    for (let attempt = 0; attempt < 180; attempt++) {
      const angle = baseAngle + attempt * 2.399963229728653;
      const ring = 0.58 + (((i * 0.61803398875 + attempt * 0.38196601125) % 1) * 0.4);
      const radial = radius * ring;
      const candidate = { x: center + radial * Math.cos(angle), y: center + radial * Math.sin(angle) };
      if (positions.every((point) => Math.hypot(point.x - candidate.x, point.y - candidate.y) >= 76)) {
        positions.push(candidate);
        return;
      }
    }
    const angle = baseAngle;
    positions.push({ x: center + radius * 0.9 * Math.cos(angle), y: center + radius * 0.9 * Math.sin(angle) });
  });

  if (filtered.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center">
        <svg width="42" height="42" viewBox="0 0 48 48" fill="none" className="mb-4 text-brand-400" aria-hidden="true"><circle cx="24" cy="24" r="5" stroke="currentColor" strokeWidth="2"/><circle cx="8" cy="10" r="3" stroke="currentColor" strokeWidth="2"/><circle cx="40" cy="10" r="3" stroke="currentColor" strokeWidth="2"/><circle cx="8" cy="38" r="3" stroke="currentColor" strokeWidth="2"/><circle cx="40" cy="38" r="3" stroke="currentColor" strokeWidth="2"/><path d="m12 12 8 8m16-8-8 8m-16 16 8-8m16 8-8-8" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
        <p className="text-sm text-surface-400 dark:text-surface-500">{t('knowledgeGraph.noNodes')}</p>
        <p className="text-xs text-surface-400 dark:text-surface-500 mt-1">{t('knowledgeGraph.noNodesHint')}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center h-full p-4">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="max-w-full max-h-full">
        {/* Center node */}
        <circle cx={center} cy={center} r={28} fill="#3b82f6" stroke="var(--graph-stroke, #1e1e1c)" strokeWidth="2" />
        <text x={center} y={center + 4} textAnchor="middle" fontSize="11" fontWeight="600" fill="#fff">You</text>

        {/* Connections + nodes */}
        {filtered.map((node, i) => {
          const { x, y } = positions[i];
          const color = CATEGORY_COLORS[node.category] || '#94a3b8';
          const shortLabel = node.label.length > 14 ? `${node.label.slice(0, 13)}…` : node.label;
          const tooltipX = Math.max(8, Math.min(size - 238, x < center ? x + 22 : x - 251));
          const tooltipY = Math.max(8, Math.min(size - 128, y + 20));
          return (
            <g key={node.id} onMouseEnter={() => setHoveredNodeId(node.id)} onMouseLeave={() => setHoveredNodeId(null)} style={{ cursor: 'pointer' }}>
              <line x1={center} y1={center} x2={x} y2={y} stroke={color} strokeWidth="1.5" opacity="0.35" />
              <circle cx={x} cy={y} r={27} fill={color} stroke="var(--graph-stroke, #1e1e1c)" strokeWidth="2" />
              <text
                x={x}
                y={y + 4}
                textAnchor="middle"
                fontSize="8.5"
                fontWeight="600"
                fill="#fff"
                textLength="48"
                lengthAdjust="spacingAndGlyphs"
                style={{ pointerEvents: 'none' }}
              >
                {shortLabel}
              </text>
              {hoveredNodeId === node.id && <foreignObject x={tooltipX} y={tooltipY} width="230" height="120" style={{ overflow: 'visible' }}>
                <div className="rounded-xl border border-surface-200 bg-white p-3 text-left shadow-xl dark:border-surface-700 dark:bg-surface-900">
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold text-surface-800 dark:text-surface-100">{node.label}</span>
                    <button type="button" onClick={() => onDelete(node.id)} aria-label={`Delete ${node.label}`} title="Delete node" className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-surface-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/></svg>
                    </button>
                  </div>
                  <p className="max-h-[72px] overflow-y-auto whitespace-normal text-[11px] leading-relaxed text-surface-600 dark:text-surface-300">{node.content}</p>
                </div>
              </foreignObject>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function KnowledgeGraphPage() {
  const { t } = useTranslation();
  const knowledgeGraph = useConfigStore((s) => s.config.knowledgeGraph);
  const addKnowledgeNode = useConfigStore((s) => s.addKnowledgeNode);
  const updateKnowledgeNode = useConfigStore((s) => s.updateKnowledgeNode);
  const removeKnowledgeNode = useConfigStore((s) => s.removeKnowledgeNode);
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showGraph, setShowGraph] = useState(false);

  const filtered = knowledgeGraph.filter((node) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      node.label.toLowerCase().includes(q) ||
      node.content.toLowerCase().includes(q) ||
      node.category.toLowerCase().includes(q)
    );
  });

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-3 border-b border-surface-200 dark:border-surface-800/60">
        <div className="flex items-center gap-3">
          <h1 className="text-[17px] font-semibold text-surface-900 dark:text-surface-100 rt-text-glow">
            {t('knowledgeGraph.title')}
          </h1>
          <span className="text-xs text-surface-400 dark:text-surface-500 font-medium">
            {knowledgeGraph.length} item{knowledgeGraph.length !== 1 ? 's' : ''}
            {knowledgeGraph.length > 0 && (
              <>
                {' · '}
                {knowledgeGraph.filter(n => n.source === 'auto-llm').length} auto
                {' · '}
                {knowledgeGraph.filter(n => n.source === 'manual').length} manual
              </>
            )}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowGraph((v) => !v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              showGraph
                ? 'bg-brand-500 text-white hover:bg-brand-600'
                : 'bg-surface-200 dark:bg-surface-700 text-surface-600 dark:text-surface-400 hover:bg-surface-300 dark:hover:bg-surface-600'
            }`}
            title={t('knowledgeGraph.graphView')}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline-block mr-1.5 align-middle">
              <circle cx="5" cy="6" r="3"/><circle cx="19" cy="6" r="3"/><circle cx="12" cy="18" r="3"/><line x1="7" y1="8" x2="11" y2="16"/><line x1="17" y1="8" x2="13" y2="16"/>
            </svg>
            {t('knowledgeGraph.graph')}
          </button>
          <button
            onClick={() => setShowAdd(true)}
            className="px-3 py-1.5 rounded-lg bg-brand-500 text-white text-xs font-medium hover:bg-brand-600 transition-colors"
          >
            {t('knowledgeGraph.add')}
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="px-6 py-3 border-b border-surface-200 dark:border-surface-800/60">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('knowledgeGraph.search')}
          className="rt-input w-full px-3 py-2 rounded-lg bg-white dark:bg-surface-800 text-surface-800 dark:text-surface-200 placeholder-surface-400 dark:placeholder-surface-500 border border-surface-200 dark:border-surface-700/60 text-sm"
        />
      </div>

      {/* Graph view or List view */}
      {showGraph ? (
        <div className="flex-1 overflow-hidden">
          <GraphView nodes={knowledgeGraph} t={t} onDelete={removeKnowledgeNode} />
        </div>
      ) : (
      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
        {/* Add form */}
        {showAdd && (
          <NodeForm
            onSave={(data) => {
              addKnowledgeNode(data);
              setShowAdd(false);
            }}
            onCancel={() => setShowAdd(false)}
          />
        )}

        {filtered.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <img src={riverLogo} alt="Rivertide" className="mb-3 h-10 w-10 object-contain" />
            <p className="text-sm text-surface-400 dark:text-surface-500">{t('knowledgeGraph.noNodes')}</p>
            <p className="text-xs text-surface-400 dark:text-surface-500 mt-1">{t('knowledgeGraph.noNodesHint')}</p>
          </div>
        )}

        {filtered.map((node) => (
          <div
            key={node.id}
            className="rt-node-card overflow-hidden"
          >
            {editingId === node.id ? (
              <NodeForm
                initial={node}
                onSave={(data) => {
                  updateKnowledgeNode(node.id, data);
                  setEditingId(null);
                }}
                onCancel={() => setEditingId(null)}
              />
            ) : (
              <div className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <h3 className="font-medium text-sm text-surface-900 dark:text-surface-100 truncate">{node.label}</h3>
                    </div>
                    <p className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed whitespace-pre-wrap line-clamp-3">{node.content}</p>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <button
                      onClick={() => setEditingId(node.id)}
                      className="w-7 h-7 flex items-center justify-center rounded-lg text-surface-400 hover:text-surface-700 dark:hover:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
                      title={t('knowledgeGraph.edit')}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                      </svg>
                    </button>
                    <button
                      onClick={() => setDeletingId(node.id)}
                      className="w-7 h-7 flex items-center justify-center rounded-lg text-surface-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                      title={t('knowledgeGraph.delete')}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                      </svg>
                    </button>
                  </div>
                </div>

                {/* Delete confirmation */}
                {deletingId === node.id && (
                  <div className="mt-3 pt-3 border-t border-surface-200 dark:border-surface-700/60 flex items-center justify-between">
                    <span className="text-xs text-surface-500 dark:text-surface-400">{t('knowledgeGraph.confirmDelete')}</span>
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          removeKnowledgeNode(node.id);
                          setDeletingId(null);
                        }}
                        className="px-3 py-1 rounded-lg bg-red-500 text-white text-xs font-medium hover:bg-red-600 transition-colors"
                      >
                        {t('knowledgeGraph.delete')}
                      </button>
                      <button
                        onClick={() => setDeletingId(null)}
                        className="px-3 py-1 rounded-lg bg-surface-200 dark:bg-surface-700 text-surface-600 dark:text-surface-300 text-xs font-medium transition-colors"
                      >
                        {t('knowledgeGraph.cancel')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      )}
    </div>
  );
}
