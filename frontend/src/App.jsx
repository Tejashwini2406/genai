import React, { useState, useEffect } from 'react';
import { 
  Upload, MessageSquare, Database, Settings, RefreshCw, 
  Trash2, HelpCircle, Network, Sliders, ChevronRight, X, Eye, EyeOff, Loader2,
  Sun, Moon
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import GraphVisualizer from './components/GraphVisualizer';

const API_BASE = 'http://localhost:8000';

function App() {
  // Graph data
  const [graphData, setGraphData] = useState({ nodes: [], edges: [] });
  const [loadingGraph, setLoadingGraph] = useState(false);
  
  // Highlight states (from QA responses)
  const [highlightedNodes, setHighlightedNodes] = useState([]);
  const [highlightedEdges, setHighlightedEdges] = useState([]);
  
  // Ingestion state
  const [files, setFiles] = useState([]);
  const [chunkSize, setChunkSize] = useState(1000);
  const [chunkOverlap, setChunkOverlap] = useState(200);
  const [uploadStatus, setUploadStatus] = useState(''); // 'idle', 'uploading', 'extracting', 'done', 'error'
  const [uploadMessage, setUploadMessage] = useState('');
  
  // Theme state: default to 'dark' or load from localStorage
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('theme') || 'dark';
  });

  // Apply theme class to document root
  useEffect(() => {
    if (theme === 'light') {
      document.documentElement.classList.add('light');
    } else {
      document.documentElement.classList.remove('light');
    }
    localStorage.setItem('theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prev => prev === 'light' ? 'dark' : 'light');
  };
  
  // Chat QA state
  const [query, setQuery] = useState('');
  const [chatHistory, setChatHistory] = useState([]);
  const [querying, setQuerying] = useState(false);
  
  // Settings modal state
  const [showSettings, setShowSettings] = useState(false);
  const [settings, setSettings] = useState({
    store_mode: 'local',
    gemini_api_key: '',
    neo4j_uri: 'bolt://localhost:7687',
    neo4j_user: 'neo4j',
    neo4j_password: ''
  });
  const [showApiKey, setShowApiKey] = useState(false);
  const [settingsStatus, setSettingsStatus] = useState({ type: '', message: '' });
  
  // Selected node details
  const [selectedNode, setSelectedNode] = useState(null);
  
  // Fetch graph data from backend
  const fetchGraphData = async () => {
    setLoadingGraph(true);
    try {
      const res = await fetch(`${API_BASE}/api/graph`);
      if (res.ok) {
        const data = await res.json();
        setGraphData(data);
      }
    } catch (e) {
      console.error("Error fetching graph:", e);
    } finally {
      setLoadingGraph(false);
    }
  };

  // Fetch settings from backend
  const fetchSettings = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/settings`);
      if (res.ok) {
        const data = await res.json();
        setSettings({
          store_mode: data.store_mode,
          gemini_api_key: data.gemini_api_key_configured ? 'Configured' : '',
          neo4j_uri: data.neo4j_uri,
          neo4j_user: data.neo4j_user,
          neo4j_password: data.neo4j_password_configured ? 'Configured' : ''
        });
      }
    } catch (e) {
      console.error("Error fetching settings:", e);
    }
  };

  useEffect(() => {
    // Initial fetch
    fetchGraphData();
    fetchSettings();
  }, []);

  // Handle file drop/change
  const handleFileChange = (e) => {
    if (e.target.files) {
      setFiles(Array.from(e.target.files));
    }
  };

  // Handle document upload & extraction
  const handleUpload = async (e) => {
    e.preventDefault();
    if (files.length === 0) return;

    setUploadStatus('uploading');
    setUploadMessage('Uploading files to parser...');

    const formData = new FormData();
    files.forEach(file => {
      formData.append('files', file);
    });
    formData.append('chunk_size', chunkSize);
    formData.append('chunk_overlap', chunkOverlap);

    try {
      setUploadStatus('extracting');
      setUploadMessage('Gemini is extracting entities & relationships across all chunks. This may take a moment...');
      
      const res = await fetch(`${API_BASE}/api/upload`, {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();

      if (res.ok) {
        setUploadStatus('done');
        setUploadMessage(`Successfully processed batch folder: ${data.batch_folder}! Extracted ${data.entities_extracted} entities and ${data.relationships_extracted} relationships across ${data.files_processed.length} papers!`);
        setFiles([]);
        // Refresh graph
        fetchGraphData();
      } else {
        setUploadStatus('error');
        setUploadMessage(data.detail || 'Upload and extraction failed.');
      }
    } catch (err) {
      setUploadStatus('error');
      setUploadMessage('Network error or server unavailable.');
      console.error(err);
    }
  };

  // Handle settings update
  const handleSettingsSubmit = async (e) => {
    e.preventDefault();
    setSettingsStatus({ type: 'loading', message: 'Saving settings and verifying connection...' });

    // Build payload. If key/password hasn't changed (still "Configured"), don't send it or handle it cleanly.
    // However, since we mock it in UI, let's be careful.
    const payload = { ...settings };
    if (payload.gemini_api_key === 'Configured') delete payload.gemini_api_key;
    if (payload.neo4j_password === 'Configured') delete payload.neo4j_password;

    try {
      const res = await fetch(`${API_BASE}/api/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (res.ok) {
        setSettingsStatus({ type: 'success', message: 'Settings saved successfully!' });
        fetchGraphData(); // reload graph in case DB mode switched
        setTimeout(() => {
          setSettingsStatus({ type: '', message: '' });
          setShowSettings(false);
        }, 1500);
      } else {
        setSettingsStatus({ type: 'error', message: data.detail || 'Failed to update settings.' });
      }
    } catch (err) {
      setSettingsStatus({ type: 'error', message: 'Error communicating with backend.' });
    }
  };

  // Handle chat query
  const handleQuery = async (e) => {
    e.preventDefault();
    if (!query.trim()) return;

    const userQuery = query;
    setQuery('');
    setQuerying(true);

    // Add user message to chat history immediately
    const userMsg = { role: 'user', content: userQuery };
    setChatHistory(prev => [...prev, userMsg]);

    try {
      const res = await fetch(`${API_BASE}/api/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: userQuery }),
      });

      const data = await res.json();

      if (res.ok) {
        const assistantMsg = { 
          role: 'assistant', 
          content: data.answer,
          subgraph: data.subgraph 
        };
        setChatHistory(prev => [...prev, assistantMsg]);
        
        // Highlight nodes and edges from retrieved subgraph
        if (data.subgraph && data.subgraph.nodes) {
          setHighlightedNodes(data.subgraph.nodes.map(n => n.id));
          setHighlightedEdges(data.subgraph.edges);
        }
      } else {
        setChatHistory(prev => [...prev, { 
          role: 'assistant', 
          content: `⚠️ Error: ${data.detail || 'Failed to retrieve response.'}` 
        }]);
      }
    } catch (err) {
      setChatHistory(prev => [...prev, { 
        role: 'assistant', 
        content: '⚠️ Failed to connect to server.' 
      }]);
    } finally {
      setQuerying(false);
    }
  };

  // Clear knowledge graph
  const handleClearGraph = async () => {
    if (!window.confirm("Are you sure you want to clear the entire knowledge graph database?")) return;
    try {
      const res = await fetch(`${API_BASE}/api/clear`, { method: 'POST' });
      if (res.ok) {
        setGraphData({ nodes: [], edges: [] });
        setHighlightedNodes([]);
        setHighlightedEdges([]);
        setChatHistory([]);
        setSelectedNode(null);
        alert("Database cleared.");
      }
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className="fade-in" style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', overflow: 'hidden' }}>
      
      {/* HEADER */}
      <header className="glass" style={{ 
        display: 'flex', 
        justifyContent: 'space-between', 
        alignItems: 'center', 
        padding: '12px 24px', 
        margin: '12px 12px 0 12px',
        borderBottom: '1px solid var(--border-subtle)' 
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ 
            width: '32px', 
            height: '32px', 
            borderRadius: '8px', 
            background: 'linear-gradient(135deg, var(--color-pink-500), var(--color-pink-600))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 0 10px rgba(255,42,133,0.4)'
          }}>
            <Network size={18} color="#fff" />
          </div>
          <div>
            <h1 style={{ fontSize: '18px', fontWeight: '700', letterSpacing: '-0.5px' }}>
              KnowledgeGraph <span style={{ color: 'var(--color-pink-500)' }}>Synthesizer</span>
            </h1>
            <p style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Structured Document RAG via Entity-Relationship Models</p>
          </div>
        </div>

        {/* Dashboard stats & buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div className="font-mono" style={{ display: 'flex', gap: '12px', fontSize: '11px', color: 'var(--text-secondary)', backgroundColor: 'rgba(255,255,255,0.03)', padding: '6px 12px', borderRadius: '6px', border: '1px solid var(--border-subtle)' }}>
            <div>Nodes: <span style={{ color: 'var(--color-pink-500)', fontWeight: '600' }}>{graphData.nodes.length}</span></div>
            <div style={{ borderLeft: '1px solid var(--border-subtle)' }}></div>
            <div>Relationships: <span style={{ color: 'var(--color-pink-500)', fontWeight: '600' }}>{graphData.edges.length}</span></div>
            <div style={{ borderLeft: '1px solid var(--border-subtle)' }}></div>
            <div>Mode: <span style={{ textTransform: 'uppercase', color: settings.store_mode === 'neo4j' ? '#00e676' : '#00b0ff', fontWeight: '600' }}>{settings.store_mode}</span></div>
          </div>
          
          <button onClick={fetchGraphData} className="btn-secondary" style={{ padding: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }} title="Refresh graph data">
            <RefreshCw size={14} className={loadingGraph ? 'animate-spin' : ''} />
          </button>

          <button 
            onClick={toggleTheme} 
            className="btn-secondary" 
            style={{ padding: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }} 
            title={theme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
          >
            {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
          </button>
          
          <button onClick={() => setShowSettings(true)} className="btn-primary" style={{ padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
            <Settings size={14} />
            Settings
          </button>
        </div>
      </header>

      {/* MAIN LAYOUT */}
      <main style={{ display: 'flex', flex: 1, padding: '12px', gap: '12px', overflow: 'hidden' }}>
        
        {/* LEFT PANEL: INGESTION */}
        <section className="glass" style={{ width: '320px', display: 'flex', flexDirection: 'column', gap: '16px', padding: '16px', overflowY: 'auto' }}>
          <div>
            <h2 style={{ fontSize: '14px', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', color: 'var(--color-pink-500)' }}>
              <Upload size={16} />
              Ingestion Engine
            </h2>
            
            <form onSubmit={handleUpload} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ 
                border: '2px dashed var(--border-subtle)', 
                borderRadius: '8px', 
                padding: '20px 10px',
                textAlign: 'center',
                cursor: 'pointer',
                backgroundColor: 'rgba(255,255,255,0.01)',
                transition: 'all 0.2s ease',
                position: 'relative'
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files) {
                  setFiles(Array.from(e.dataTransfer.files));
                }
              }}
              >
                <input 
                  type="file" 
                  multiple
                  accept=".pdf,.txt,.md" 
                  onChange={handleFileChange} 
                  id="doc-upload" 
                  style={{ display: 'none' }} 
                />
                <label htmlFor="doc-upload" style={{ cursor: 'pointer', display: 'block' }}>
                  <Upload size={24} style={{ color: 'var(--text-muted)', marginBottom: '8px' }} />
                  <p style={{ fontSize: '12px', fontWeight: '500' }}>
                    {files.length > 0 
                      ? `${files.length} file(s) selected` 
                      : "Drag & drop multiple PDFs / papers"}
                  </p>
                  <p style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '4px' }}>Supports multiple PDF, TXT, MD</p>
                </label>
              </div>

              {/* Chunk Settings */}
              <div style={{ display: 'flex', gap: '10px' }}>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Chunk Size</label>
                  <input 
                    type="number" 
                    value={chunkSize} 
                    onChange={(e) => setChunkSize(Number(e.target.value))}
                    style={{ width: '100%', fontSize: '12px', padding: '6px' }}
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Overlap</label>
                  <input 
                    type="number" 
                    value={chunkOverlap} 
                    onChange={(e) => setChunkOverlap(Number(e.target.value))}
                    style={{ width: '100%', fontSize: '12px', padding: '6px' }}
                  />
                </div>
              </div>

              <button 
                type="submit" 
                className="btn-primary" 
                disabled={files.length === 0 || uploadStatus === 'uploading' || uploadStatus === 'extracting'}
                style={{ padding: '10px', width: '100%', fontSize: '12px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px' }}
              >
                {(uploadStatus === 'uploading' || uploadStatus === 'extracting') && <Loader2 size={14} className="animate-spin" />}
                Ingest & Extract
              </button>
            </form>

            {/* Ingestion progress feedback */}
            {uploadStatus !== 'idle' && uploadStatus && (
              <div style={{ 
                marginTop: '12px', 
                padding: '10px', 
                borderRadius: '6px', 
                fontSize: '11px',
                border: '1px solid',
                borderColor: uploadStatus === 'done' ? 'rgba(0,230,118,0.2)' : uploadStatus === 'error' ? 'rgba(255,23,68,0.2)' : 'var(--border-subtle)',
                backgroundColor: uploadStatus === 'done' ? 'rgba(0,230,118,0.03)' : uploadStatus === 'error' ? 'rgba(255,23,68,0.03)' : 'rgba(255,255,255,0.02)'
              }}>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', color: uploadStatus === 'done' ? 'var(--color-success)' : uploadStatus === 'error' ? 'var(--color-error)' : 'var(--text-primary)' }}>
                  {(uploadStatus === 'uploading' || uploadStatus === 'extracting') && <Loader2 size={12} className="animate-spin" />}
                  <span style={{ fontWeight: '600', textTransform: 'capitalize' }}>{uploadStatus === 'extracting' ? 'extracting' : uploadStatus}...</span>
                </div>
                <p style={{ color: 'var(--text-secondary)', marginTop: '4px', lineHeight: '1.4' }}>{uploadMessage}</p>
              </div>
            )}
          </div>

          {/* SELECTED NODE DETAILS */}
          <div style={{ flex: 1, borderTop: '1px solid var(--border-subtle)', paddingTop: '16px', display: 'flex', flexDirection: 'column' }}>
            <h2 style={{ fontSize: '14px', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', color: 'var(--color-pink-500)' }}>
              <Database size={16} />
              Entity Details
            </h2>
            
            {selectedNode ? (
              <div className="fade-in" style={{ backgroundColor: 'rgba(255,255,255,0.02)', padding: '12px', borderRadius: '8px', border: '1px solid var(--border-subtle)', flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <h3 style={{ fontSize: '15px', fontWeight: '700' }}>{selectedNode.label}</h3>
                  <button 
                    onClick={() => setSelectedNode(null)} 
                    style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                  >
                    <X size={14} />
                  </button>
                </div>
                
                <span style={{ 
                  alignSelf: 'flex-start',
                  fontSize: '9px', 
                  fontWeight: '700', 
                  letterSpacing: '0.5px',
                  textTransform: 'uppercase',
                  padding: '3px 6px',
                  borderRadius: '4px',
                  backgroundColor: 'rgba(255,42,133,0.15)',
                  color: 'var(--color-pink-500)',
                  border: '1px solid rgba(255,42,133,0.3)'
                }}>
                  {selectedNode.type}
                </span>

                <p style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: '1.5', marginTop: '4px', overflowY: 'auto', flex: 1 }}>
                  {selectedNode.description || "No description provided."}
                </p>
              </div>
            ) : (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px dashed var(--border-subtle)', borderRadius: '8px', padding: '20px' }}>
                <p style={{ fontSize: '11px', color: 'var(--text-muted)', textAlign: 'center' }}>
                  Click a node in the graph visualizer to view details and properties here.
                </p>
              </div>
            )}
          </div>
          
          <button 
            onClick={handleClearGraph} 
            className="btn-secondary" 
            style={{ 
              marginTop: 'auto', 
              padding: '8px', 
              borderColor: 'rgba(255,23,68,0.2)', 
              color: 'var(--color-error)',
              fontSize: '11px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px'
            }}
          >
            <Trash2 size={12} />
            Clear Graph Data
          </button>
        </section>

        {/* CENTER PANEL: VISUAL GRAPH */}
        <section className="glass" style={{ flex: 1, display: 'flex', flexDirection: 'column', position: 'relative', overflow: 'hidden' }}>
          {graphData.nodes.length > 0 ? (
            <div style={{ width: '100%', height: '100%', outline: 'none' }}>
              <GraphVisualizer 
                nodes={graphData.nodes} 
                edges={graphData.edges}
                highlightedNodes={highlightedNodes}
                highlightedEdges={highlightedEdges}
                onNodeSelect={(node) => setSelectedNode(node)}
                theme={theme}
              />
              
              {highlightedNodes.length > 0 && (
                <div style={{ 
                  position: 'absolute', 
                  top: '15px', 
                  left: '15px', 
                  zIndex: 10,
                  backgroundColor: 'rgba(255, 42, 133, 0.1)',
                  backdropFilter: 'blur(8px)',
                  border: '1px solid var(--color-pink-500)',
                  borderRadius: '6px',
                  padding: '6px 12px',
                  fontSize: '11px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--color-pink-500)' }} />
                  <span>Showing retrieved QA subgraph</span>
                  <button 
                    onClick={() => {
                      setHighlightedNodes([]);
                      setHighlightedEdges([]);
                    }}
                    style={{ background: 'none', border: 'none', color: 'var(--color-pink-500)', cursor: 'pointer', fontWeight: '700', fontSize: '10px' }}
                  >
                    Clear Filter
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px' }}>
              <div style={{ 
                width: '64px', 
                height: '64px', 
                borderRadius: '16px', 
                border: '2px dashed var(--border-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--text-muted)',
                marginBottom: '16px'
              }}>
                <Network size={28} />
              </div>
              <h3 style={{ fontSize: '16px', fontWeight: '600', marginBottom: '8px' }}>Empty Knowledge Graph</h3>
              <p style={{ fontSize: '12px', color: 'var(--text-muted)', textAlign: 'center', maxWidth: '300px', lineHeight: '1.5' }}>
                Upload scientific publications or technical articles in the ingestion panel on the left to start building your knowledge map.
              </p>
            </div>
          )}
        </section>

        {/* RIGHT PANEL: CHAT / RAG QA */}
        <section className="glass" style={{ width: '380px', display: 'flex', flexDirection: 'column', padding: '16px', overflow: 'hidden' }}>
          <h2 style={{ fontSize: '14px', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', color: 'var(--color-pink-500)' }}>
            <MessageSquare size={16} />
            Graph QA & Synthesis
          </h2>

          {/* Chat Messages */}
          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '12px', paddingRight: '4px' }}>
            {chatHistory.length === 0 ? (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', border: '1px dashed var(--border-subtle)', borderRadius: '8px', padding: '20px' }}>
                <HelpCircle size={32} style={{ color: 'var(--text-muted)', marginBottom: '8px' }} />
                <p style={{ fontSize: '11px', color: 'var(--text-muted)', textAlign: 'center', lineHeight: '1.4' }}>
                  Ask questions about the uploaded content. The LLM will use graph path traversal to synthesize context-grounded responses.
                </p>
              </div>
            ) : (
              chatHistory.map((msg, index) => (
                <div 
                  key={index}
                  className="fade-in"
                  style={{ 
                    alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                    maxWidth: '85%',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    fontSize: '12px',
                    backgroundColor: msg.role === 'user' ? 'var(--color-pink-600)' : 'var(--bg-surface-elevated)',
                    color: '#fff',
                    border: '1px solid',
                    borderColor: msg.role === 'user' ? 'var(--color-pink-500)' : 'var(--border-subtle)',
                    boxShadow: msg.role === 'user' ? '0 2px 10px rgba(255,42,133,0.15)' : 'none'
                  }}
                >
                  {msg.role === 'user' ? (
                    <p style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div className="markdown-content" style={{ lineHeight: '1.5', color: 'var(--text-primary)' }}>
                        <ReactMarkdown>{msg.content}</ReactMarkdown>
                      </div>
                      
                      {msg.subgraph && msg.subgraph.nodes && msg.subgraph.nodes.length > 0 && (
                        <button 
                          onClick={() => {
                            setHighlightedNodes(msg.subgraph.nodes.map(n => n.id));
                            setHighlightedEdges(msg.subgraph.edges);
                          }}
                          className="btn-secondary"
                          style={{ 
                            alignSelf: 'flex-start',
                            fontSize: '9px',
                            padding: '3px 6px',
                            marginTop: '4px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            backgroundColor: 'rgba(255,42,133,0.05)',
                            borderColor: 'rgba(255,42,133,0.2)'
                          }}
                        >
                          <Network size={10} />
                          Highlight Subgraph Path
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
            
            {querying && (
              <div style={{ alignSelf: 'flex-start', padding: '10px 14px', borderRadius: '8px', backgroundColor: 'var(--bg-surface-elevated)', border: '1px solid var(--border-subtle)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
                <Loader2 size={12} className="animate-spin" />
                <span>Searching graph & synthesizing answer...</span>
              </div>
            )}
          </div>

          {/* Chat Form */}
          <form onSubmit={handleQuery} style={{ display: 'flex', gap: '8px' }}>
            <input 
              type="text" 
              placeholder="Ask about model connections, metrics, etc." 
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              disabled={querying || graphData.nodes.length === 0}
              style={{ flex: 1, fontSize: '12px' }}
            />
            <button 
              type="submit" 
              className="btn-primary" 
              disabled={querying || !query.trim() || graphData.nodes.length === 0}
              style={{ padding: '8px 12px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <ChevronRight size={16} />
            </button>
          </form>
        </section>

      </main>

      {/* SETTINGS MODAL */}
      {showSettings && (
        <div style={{ 
          position: 'fixed', 
          top: 0, 
          left: 0, 
          right: 0, 
          bottom: 0, 
          backgroundColor: 'rgba(0,0,0,0.85)', 
          backdropFilter: 'blur(8px)',
          display: 'flex', 
          alignItems: 'center', 
          justifyContent: 'center', 
          zIndex: 100 
        }}>
          <div className="glass glass-glow fade-in" style={{ width: '450px', padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '12px' }}>
              <h2 style={{ fontSize: '16px', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Settings size={18} style={{ color: 'var(--color-pink-500)' }} />
                Configuration Settings
              </h2>
              <button 
                onClick={() => {
                  setShowSettings(false);
                  setSettingsStatus({ type: '', message: '' });
                }} 
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSettingsSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Gemini Section */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={{ fontSize: '11px', fontWeight: '600', color: 'var(--text-secondary)' }}>Gemini API Key</label>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input 
                    type={showApiKey ? "text" : "password"} 
                    placeholder="Enter GEMINI_API_KEY"
                    value={settings.gemini_api_key}
                    onChange={(e) => setSettings(prev => ({ ...prev, gemini_api_key: e.target.value }))}
                    style={{ width: '100%', paddingRight: '36px', fontSize: '12px' }}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey(!showApiKey)}
                    style={{ position: 'absolute', right: '10px', background: 'none', border: 'none', color: 'var(--text-muted)' }}
                  >
                    {showApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
                <p style={{ fontSize: '9px', color: 'var(--text-muted)' }}>The API key is required to perform triplet extraction and synthesis.</p>
              </div>

              {/* Database Section */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', borderTop: '1px solid var(--border-subtle)', paddingTop: '16px' }}>
                <label style={{ fontSize: '11px', fontWeight: '600', color: 'var(--text-secondary)' }}>Database Engine Mode</label>
                <select 
                  value={settings.store_mode} 
                  onChange={(e) => setSettings(prev => ({ ...prev, store_mode: e.target.value }))}
                  style={{ width: '100%', fontSize: '12px' }}
                >
                  <option value="local">Local Fallback Store (In-Memory / JSON File)</option>
                  <option value="neo4j">Neo4j Graph Database (AuraDB or Local Server)</option>
                </select>
              </div>

              {settings.store_mode === 'neo4j' && (
                <div className="fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '10px', backgroundColor: 'rgba(255,255,255,0.01)', padding: '12px', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
                  <div>
                    <label style={{ fontSize: '10px', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>Neo4j URI</label>
                    <input 
                      type="text" 
                      value={settings.neo4j_uri} 
                      onChange={(e) => setSettings(prev => ({ ...prev, neo4j_uri: e.target.value }))}
                      placeholder="bolt://localhost:7687"
                      style={{ width: '100%', fontSize: '12px', padding: '6px' }}
                      required={settings.store_mode === 'neo4j'}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: '10px' }}>
                    <div style={{ flex: 1 }}>
                      <label style={{ fontSize: '10px', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>Username</label>
                      <input 
                        type="text" 
                        value={settings.neo4j_user} 
                        onChange={(e) => setSettings(prev => ({ ...prev, neo4j_user: e.target.value }))}
                        placeholder="neo4j"
                        style={{ width: '100%', fontSize: '12px', padding: '6px' }}
                        required={settings.store_mode === 'neo4j'}
                      />
                    </div>
                    <div style={{ flex: 1 }}>
                      <label style={{ fontSize: '10px', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>Password</label>
                      <input 
                        type="password" 
                        value={settings.neo4j_password} 
                        onChange={(e) => setSettings(prev => ({ ...prev, neo4j_password: e.target.value }))}
                        placeholder="Password"
                        style={{ width: '100%', fontSize: '12px', padding: '6px' }}
                        required={settings.store_mode === 'neo4j'}
                      />
                    </div>
                  </div>
                </div>
              )}

              {settingsStatus.message && (
                <div style={{ 
                  fontSize: '11px', 
                  padding: '10px', 
                  borderRadius: '6px',
                  backgroundColor: settingsStatus.type === 'success' ? 'rgba(0,230,118,0.08)' : settingsStatus.type === 'error' ? 'rgba(255,23,68,0.08)' : 'rgba(255,255,255,0.04)',
                  border: '1px solid',
                  borderColor: settingsStatus.type === 'success' ? 'var(--color-success)' : settingsStatus.type === 'error' ? 'var(--color-error)' : 'var(--border-subtle)',
                  color: settingsStatus.type === 'success' ? 'var(--color-success)' : settingsStatus.type === 'error' ? 'var(--color-error)' : 'var(--text-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}>
                  {settingsStatus.type === 'loading' && <Loader2 size={12} className="animate-spin" />}
                  <span>{settingsStatus.message}</span>
                </div>
              )}

              <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
                <button 
                  type="button" 
                  onClick={() => {
                    setShowSettings(false);
                    setSettingsStatus({ type: '', message: '' });
                  }} 
                  className="btn-secondary" 
                  style={{ flex: 1, padding: '10px', fontSize: '12px' }}
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="btn-primary" 
                  style={{ flex: 1, padding: '10px', fontSize: '12px' }}
                  disabled={settingsStatus.type === 'loading'}
                >
                  Save Configuration
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
