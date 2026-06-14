import React, { useEffect, useRef, useState } from 'react';
import cytoscape from 'cytoscape';

// Color map for node types
const TYPE_COLORS = {
  Model: '#ff2a85',        // Hot Pink
  Algorithm: '#a855f7',    // Vibrant Violet
  Metric: '#06b6d4',       // Cyan
  Dataset: '#10b981',      // Emerald Green
  Concept: '#ec4899',      // Rose Pink
  Technology: '#f59e0b',   // Amber
  Organization: '#3b82f6', // Blue
  Person: '#6366f1',       // Indigo
  Default: '#c2b5c6'       // Muted Lavender
};

const LAYOUT_CONFIGS = {
  cose: {
    name: 'cose',
    idealEdgeLength: 130,     // Spreads nodes further apart (default is 32)
    nodeOverlap: 40,          // Prevents overlaps
    refresh: 20,
    fit: true,
    padding: 50,
    randomize: false,
    componentSpacing: 160,    // Spacing between disconnected components
    nodeRepulsion: 1200000,    // Strong repulsion forces nodes away from each other
    edgeElasticity: 80,
    nestingFactor: 5,
    gravity: 10,              // Low gravity lets nodes drift further apart
    numIter: 1000,
    initialTemp: 200,
    coolingFactor: 0.95,
    minTemp: 1.0,
    animate: true,
    animationDuration: 600
  },
  concentric: {
    name: 'concentric',
    concentric: function(node) {
      return node.degree();
    },
    levelWidth: function(nodes) {
      return 2;
    },
    padding: 50,
    animate: true,
    animationDuration: 500
  },
  grid: {
    name: 'grid',
    padding: 60,
    animate: true,
    animationDuration: 500
  }
};

export default function GraphVisualizer({ 
  nodes, 
  edges, 
  highlightedNodes = [], 
  highlightedEdges = [], 
  onNodeSelect,
  theme = 'dark'
}) {
  const containerRef = useRef(null);
  const cyRef = useRef(null);
  const [layoutName, setLayoutName] = useState('cose');

  useEffect(() => {
    if (!containerRef.current) return;

    // Map data to Cytoscape elements
    const elements = [
      ...nodes.map(node => ({
        data: {
          id: node.id,
          label: node.label,
          type: node.type || 'Concept',
          description: node.description || ''
        }
      })),
      ...edges.map((edge, idx) => ({
        data: {
          id: `edge-${idx}`,
          source: edge.source,
          target: edge.target,
          label: edge.type,
          description: edge.description || ''
        }
      }))
    ];

    // Initialize cytoscape
    const cy = cytoscape({
      container: containerRef.current,
      elements: elements,
      boxSelectionEnabled: false,
      autounselectify: true,
      style: [
        {
          selector: 'node',
          style: {
            'label': 'data(label)',
            'font-family': 'Space Grotesk',
            'font-size': '11px',
            'font-weight': '600',
            'color': '#f8f6f9',
            'text-valign': 'center',
            'text-halign': 'center',
            'text-wrap': 'wrap',
            'text-max-width': '80px',
            'width': '65px',
            'height': '65px',
            'background-color': (ele) => {
              const type = ele.data('type');
              return TYPE_COLORS[type] || TYPE_COLORS.Default;
            },
            'border-width': '2px',
            'border-color': '#0a050b',
            'text-outline-color': '#0a050b',
            'text-outline-width': '1.5px',
            'transition-property': 'background-color, border-color, border-width',
            'transition-duration': '0.2s',
            'ghost': 'yes',
            'ghost-offset-y': '2px',
            'ghost-opacity': '0.15'
          }
        },
        {
          selector: 'node:selected',
          style: {
            'border-color': '#fff',
            'border-width': '3px'
          }
        },
        {
          selector: 'edge',
          style: {
            'label': 'data(label)',
            'font-family': 'Space Grotesk',
            'font-size': '8px',
            'color': theme === 'light' ? '#4b3650' : '#c2b5c6',
            'text-background-opacity': 0.8,
            'text-background-color': theme === 'light' ? '#ffffff' : '#140b17',
            'text-background-padding': '2px',
            'text-background-shape': 'roundrectangle',
            'width': '1.5px',
            'line-color': theme === 'light' ? 'rgba(224, 26, 112, 0.2)' : 'rgba(255, 60, 140, 0.25)',
            'target-arrow-color': theme === 'light' ? 'rgba(224, 26, 112, 0.2)' : 'rgba(255, 60, 140, 0.25)',
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
            'control-point-step-size': '35px',
            'transition-property': 'line-color, target-arrow-color, width',
            'transition-duration': '0.2s'
          }
        },
        // Highlight states
        {
          selector: '.highlighted-node',
          style: {
            'border-color': '#fff',
            'border-width': '4px',
            'shadow-color': '#ff2a85',
            'shadow-blur': 10,
            'shadow-opacity': 0.8,
            'shadow-offset-x': 0,
            'shadow-offset-y': 0,
            'ghost-opacity': '0.4'
          }
        },
        {
          selector: '.dimmed',
          style: {
            'opacity': 0.15
          }
        },
        {
          selector: '.highlighted-edge',
          style: {
            'line-color': '#ff2a85',
            'target-arrow-color': '#ff2a85',
            'width': '3.5px',
            'color': '#ff2a85',
            'text-background-color': theme === 'light' ? '#f3ebf6' : '#1e1124'
          }
        }
      ],
      layout: LAYOUT_CONFIGS[layoutName]
    });

    cyRef.current = cy;

    // Node click handler
    cy.on('tap', 'node', (evt) => {
      const node = evt.target;
      const data = {
        id: node.id(),
        label: node.data('label'),
        type: node.data('type'),
        description: node.data('description')
      };
      if (onNodeSelect) {
        onNodeSelect(data);
      }
    });

    // Fit layout when ready
    cy.ready(() => {
      cy.center();
      cy.fit();
    });

    return () => {
      if (cyRef.current) {
        cyRef.current.destroy();
        cyRef.current = null;
      }
    };
  }, [nodes, edges, theme]); // Reinitialize when nodes/edges/theme change

  // Trigger layout refresh when layoutName changes
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    const config = LAYOUT_CONFIGS[layoutName] || LAYOUT_CONFIGS.cose;
    cy.layout(config).run();
  }, [layoutName]);

  // Handle highlighting nodes and edges dynamically based on search QA
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;

    cy.elements().removeClass('highlighted-node highlighted-edge dimmed');

    const hasHighlight = highlightedNodes.length > 0 || highlightedEdges.length > 0;

    if (hasHighlight) {
      // Dim everything first
      cy.elements().addClass('dimmed');

      // Highlight specified nodes
      highlightedNodes.forEach(nodeId => {
        const node = cy.getElementById(nodeId);
        if (node.length) {
          node.removeClass('dimmed').addClass('highlighted-node');
        }
      });

      // Highlight specified edges
      cy.edges().forEach(edge => {
        const source = edge.data('source');
        const target = edge.data('target');
        const label = edge.data('label');
        
        const isExplicit = highlightedEdges.some(he => 
          he.source === source && 
          he.target === target && 
          (!he.type || he.type === label)
        );
        const isImplicit = highlightedNodes.includes(source) && highlightedNodes.includes(target);

        if (isExplicit || isImplicit) {
          edge.removeClass('dimmed').addClass('highlighted-edge');
        }
      });
    }
  }, [highlightedNodes, highlightedEdges, nodes, edges]);

  // Function to reset layout
  const handleResetLayout = () => {
    const cy = cyRef.current;
    if (!cy) return;
    const config = LAYOUT_CONFIGS[layoutName] || LAYOUT_CONFIGS.cose;
    cy.layout(config).run();
  };

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      
      {/* Layout Selection Control */}
      <div 
        style={{ 
          position: 'absolute', 
          bottom: '15px', 
          left: '15px', 
          zIndex: 10,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          backgroundColor: 'var(--bg-glass)',
          backdropFilter: 'blur(8px)',
          padding: '6px 12px',
          borderRadius: '6px',
          border: '1px solid var(--border-subtle)'
        }}
      >
        <span style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: '600' }}>Layout:</span>
        <select 
          value={layoutName} 
          onChange={(e) => setLayoutName(e.target.value)}
          style={{ 
            backgroundColor: 'transparent',
            border: 'none',
            color: 'var(--color-pink-500)',
            fontWeight: '600',
            fontSize: '11px',
            cursor: 'pointer',
            padding: '2px 6px',
            outline: 'none'
          }}
        >
          <option value="cose" style={{ backgroundColor: 'var(--bg-surface)' }}>Spaced (Force)</option>
          <option value="concentric" style={{ backgroundColor: 'var(--bg-surface)' }}>Circular</option>
          <option value="grid" style={{ backgroundColor: 'var(--bg-surface)' }}>Grid</option>
        </select>
      </div>

      <div 
        style={{ 
          position: 'absolute', 
          bottom: '15px', 
          right: '15px', 
          zIndex: 10,
          display: 'flex',
          gap: '8px'
        }}
      >
        <button 
          onClick={handleResetLayout}
          className="btn-secondary"
          style={{ 
            padding: '6px 12px', 
            fontSize: '11px', 
            borderRadius: '6px',
            backgroundColor: 'var(--bg-glass)',
            backdropFilter: 'blur(8px)'
          }}
        >
          Reset Layout
        </button>
        <button 
          onClick={() => cyRef.current && cyRef.current.fit()}
          className="btn-secondary"
          style={{ 
            padding: '6px 12px', 
            fontSize: '11px', 
            borderRadius: '6px',
            backgroundColor: 'var(--bg-glass)',
            backdropFilter: 'blur(8px)'
          }}
        >
          Fit View
        </button>
      </div>
    </div>
  );
}
