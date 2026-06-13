# Knowledge Graph Synthesizer 🌐

A production-level **Knowledge Graph Synthesizer** that ingests multiple research papers or text documents, extracts key entities and relationships using the Gemini API, maps them to a visual interactive graph, and provides graph-supported conversational RAG QA.

The application features a sleek, premium dark-pink themed UI, custom Cytoscape physics spacing, and rate-limit resilience for Gemini's API free tier.

---

## ✨ Key Features

1.  **Multi-PDF Batch Ingestion**: Upload multiple research papers or PDFs simultaneously. The system groups them inside a dedicated timestamped folder (e.g., `uploads/batch_YYYYMMDD_HHMMSS`) and relates their concepts across all documents.
2.  **Structured AI Extraction**: Uses the new `google-genai` SDK and native **Structured Outputs** (Pydantic schemas) to extract clean, standardized entity-relationship triplets.
3.  **Free-Tier API Resilience**:
    *   **Pacing (15 RPM Limit)**: Introduces a 4.5-second pacing delay between chunk extraction calls.
    *   **Exponential Backoff**: Intercepts `429 Too Many Requests` (Resource Exhausted) errors and automatically retries with backoff delays (5s, 10s, 20s, up to 5 attempts).
4.  **Dual-Mode Database Storage**:
    *   **Local Fallback (Zero-Config)**: Utilizes an in-memory/JSON-serialized `networkx` graph to support immediate offline testing.
    *   **Neo4j Mode**: Connects to AuraDB or a local Neo4j instance to store, merge, and retrieve nodes and relationships via Cypher.
5.  **Interactive Cytoscape.js Canvas**:
    *   Dynamic spring physics layout (`cose`) that spaces nodes and prevents overlaps.
    *   Color-coded nodes corresponding to entity type (e.g., Model, Metric, Dataset, Algorithm).
    *   Layout Selector (switch between Force-Directed, concentric, and grid on the fly).
6.  **Graph QA Chat with Path Highlighting**: Conversational interface that retrieves relevant subgraphs for RAG answers. Users can highlight the specific nodes and edges used to synthesize the response.

---

## 🏗️ Architecture Layout

```
├── backend/
│   ├── main.py            # FastAPI REST API endpoints
│   ├── ingestion.py       # PyPDF text extraction and LangChain text chunking
│   ├── extraction.py      # Gemini API Structured extraction & QA synthesis
│   ├── graph_store.py     # Local (NetworkX/JSON) & Neo4j graph adapters
│   ├── settings.json      # Saved server configurations (Git ignored)
│   ├── uploads/           # Timestamped document folders (Git ignored)
│   └── requirements.txt   # Python backend dependencies
│
└── frontend/
    ├── src/
    │   ├── components/
    │   │   └── GraphVisualizer.jsx  # Cytoscape.js visual graph rendering
    │   ├── App.jsx        # App layout and state manager
    │   ├── index.css      # Dark-pink glassmorphic design system
    │   └── main.jsx       # React DOM entry point
    ├── index.html         # HTML root page
    └── vite.config.ts     # Vite compilation config
```

---

## 🚀 Getting Started

### 1. Backend Setup (FastAPI)
Navigate to the `backend` folder, install requirements, and start uvicorn:
```bash
cd backend
pip install -r requirements.txt
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

### 2. Frontend Setup (React + Vite)
Navigate to the `frontend` folder, install dependencies, and start the development server:
```bash
cd frontend
npm install
npx vite --host 127.0.0.1 --port 5173
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173) in your browser.

---

## ⚙️ Configuration

1.  Open the **Settings** panel (top right) in the web app.
2.  Input your **Gemini API Key**.
3.  Choose your database:
    *   **Local Fallback Store** (requires no configuration, starts immediately).
    *   **Neo4j Graph Database**: Provide your URI (e.g., `neo4j://127.0.0.1:7687` or AuraDB link) and credentials.
4.  Click **Save Configuration**.
