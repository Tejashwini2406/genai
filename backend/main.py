import os
import json
import logging
import shutil
from typing import Optional
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from ingestion import chunk_document
from extraction import ExtractionEngine
from graph_store import LocalGraphStore, Neo4jGraphStore, BaseGraphStore

# Configure logging
logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

app = FastAPI(title="Knowledge Graph Synthesizer API")

# Enable CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Constants & Paths
SETTINGS_FILE = "settings.json"
UPLOAD_DIR = "uploads"
os.makedirs(UPLOAD_DIR, exist_ok=True)

# Global engines
engine: Optional[ExtractionEngine] = None
graph_store: Optional[BaseGraphStore] = None

# Settings schema
class SettingsModel(BaseModel):
    gemini_api_key: Optional[str] = None
    store_mode: str = "local" # "local" or "neo4j"
    neo4j_uri: Optional[str] = "bolt://localhost:7687"
    neo4j_user: Optional[str] = "neo4j"
    neo4j_password: Optional[str] = None

class QueryModel(BaseModel):
    query: str

def load_settings() -> SettingsModel:
    if os.path.exists(SETTINGS_FILE):
        try:
            with open(SETTINGS_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
            return SettingsModel(**data)
        except Exception as e:
            logger.error(f"Error loading settings: {e}")
    
    # Try to load from environment variables as fallback
    return SettingsModel(
        gemini_api_key=os.environ.get("GEMINI_API_KEY", ""),
        store_mode=os.environ.get("STORE_MODE", "local"),
        neo4j_uri=os.environ.get("NEO4J_URI", "bolt://localhost:7687"),
        neo4j_user=os.environ.get("NEO4J_USER", "neo4j"),
        neo4j_password=os.environ.get("NEO4J_PASSWORD", "")
    )

def save_settings(settings: SettingsModel):
    try:
        with open(SETTINGS_FILE, "w", encoding="utf-8") as f:
            json.dump(settings.model_dump(), f, indent=2)
    except Exception as e:
        logger.error(f"Error saving settings: {e}")

def initialize_services():
    global engine, graph_store
    settings = load_settings()
    
    # Initialize extraction engine
    engine = ExtractionEngine(api_key=settings.gemini_api_key)
    
    # Initialize graph store
    if settings.store_mode == "neo4j":
        try:
            graph_store = Neo4jGraphStore(
                uri=settings.neo4j_uri,
                user=settings.neo4j_user,
                password=settings.neo4j_password
            )
            logger.info("Initialized Neo4j Graph Store successfully.")
        except Exception as e:
            logger.error(f"Failed to initialize Neo4j Store ({e}). Falling back to Local Store.")
            graph_store = LocalGraphStore()
            settings.store_mode = "local"
            save_settings(settings)
    else:
        graph_store = LocalGraphStore()
        logger.info("Initialized Local Graph Store.")

# Run initializations
initialize_services()


@app.get("/api/settings")
def get_settings():
    settings = load_settings()
    # Mask API key and Neo4j password for safety
    masked_key = ""
    if settings.gemini_api_key:
        masked_key = settings.gemini_api_key[:4] + "..." + settings.gemini_api_key[-4:] if len(settings.gemini_api_key) > 8 else "Configured"
        
    masked_pw = "********" if settings.neo4j_password else ""
    
    return {
        "store_mode": settings.store_mode,
        "gemini_api_key_configured": bool(settings.gemini_api_key),
        "gemini_api_key_masked": masked_key,
        "neo4j_uri": settings.neo4j_uri,
        "neo4j_user": settings.neo4j_user,
        "neo4j_password_configured": bool(settings.neo4j_password),
        "neo4j_password_masked": masked_pw
    }

@app.post("/api/settings")
def update_settings(settings: SettingsModel):
    global engine, graph_store
    
    current = load_settings()
    
    # Merge keys and passwords if they are omitted (None) or unchanged ("Configured")
    if settings.gemini_api_key is None or settings.gemini_api_key == "Configured":
        settings.gemini_api_key = current.gemini_api_key
        
    if settings.neo4j_password is None or settings.neo4j_password == "Configured":
        settings.neo4j_password = current.neo4j_password
    
    # Save to file
    save_settings(settings)
    
    # Update extraction engine API Key
    if engine:
        engine.update_api_key(settings.gemini_api_key)
    else:
        engine = ExtractionEngine(api_key=settings.gemini_api_key)
        
    # Reconnect graph store
    # If Neo4j, attempt connection
    if settings.store_mode == "neo4j":
        try:
            # If old store was Neo4j, close it
            if isinstance(graph_store, Neo4jGraphStore):
                try:
                    graph_store.close()
                except Exception:
                    pass
            
            graph_store = Neo4jGraphStore(
                uri=settings.neo4j_uri,
                user=settings.neo4j_user,
                password=settings.neo4j_password
            )
            logger.info("Updated to Neo4j Graph Store.")
        except Exception as e:
            logger.error(f"Error connecting to Neo4j: {e}")
            # Fallback
            graph_store = LocalGraphStore()
            settings.store_mode = "local"
            save_settings(settings)
            raise HTTPException(status_code=400, detail=f"Failed to connect to Neo4j: {str(e)}. Reverting to Local Mode.")
    else:
        # If old store was Neo4j, close it
        if isinstance(graph_store, Neo4jGraphStore):
            try:
                graph_store.close()
            except Exception:
                pass
        graph_store = LocalGraphStore()
        logger.info("Updated to Local Graph Store.")
        
    return {"status": "success", "message": "Settings updated successfully"}


@app.post("/api/upload")
async def upload_files(
    files: list[UploadFile] = File(...),
    chunk_size: int = Form(1000),
    chunk_overlap: int = Form(200)
):
    global engine, graph_store
    
    settings = load_settings()
    if not settings.gemini_api_key:
        raise HTTPException(
            status_code=400, 
            detail="Gemini API Key is not configured. Please configure it in Settings first."
        )

    import datetime
    timestamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    batch_dir = os.path.join(UPLOAD_DIR, f"batch_{timestamp}")
    os.makedirs(batch_dir, exist_ok=True)
    
    total_chunks = 0
    extracted_entities_count = 0
    extracted_rels_count = 0
    processed_files = []
    
    try:
        # 1. Save all uploaded files to the new batch folder
        saved_file_paths = []
        for file in files:
            file_path = os.path.join(batch_dir, file.filename)
            with open(file_path, "wb") as buffer:
                shutil.copyfileobj(file.file, buffer)
            saved_file_paths.append(file_path)
            processed_files.append(file.filename)
            
        # 2. Extract and split chunks for all saved files
        all_chunks = []
        for file_path in saved_file_paths:
            chunks = chunk_document(file_path, chunk_size=chunk_size, chunk_overlap=chunk_overlap)
            all_chunks.extend(chunks)
            
        total_chunks = len(all_chunks)
        
        # 3. Process each chunk with pacing
        for i, chunk in enumerate(all_chunks):
            if i > 0:
                # Pace requests to fit Gemini Free tier limit of 15 RPM (4.5 seconds per request)
                import time
                logger.info(f"Pacing requests for Gemini Free tier (15 RPM). Sleeping 4.5s...")
                time.sleep(4.5)
                
            logger.info(f"Extracting knowledge from chunk {i+1}/{total_chunks} (Source: {chunk['metadata']['source']})")
            # Extract triplets
            kg = engine.extract_graph_from_text(chunk["content"])
            
            # Ingest into Graph Store
            for entity in kg.entities:
                graph_store.add_node(entity.name, entity.type, entity.description)
                extracted_entities_count += 1
                
            for rel in kg.relationships:
                graph_store.add_relationship(rel.source, rel.target, rel.type, rel.description)
                extracted_rels_count += 1
                
        return {
            "status": "success",
            "batch_folder": f"batch_{timestamp}",
            "files_processed": processed_files,
            "chunks_processed": total_chunks,
            "entities_extracted": extracted_entities_count,
            "relationships_extracted": extracted_rels_count
        }
        
    except Exception as e:
        logger.error(f"Error processing upload: {e}")
        raise HTTPException(status_code=500, detail=f"Error processing documents: {str(e)}")


@app.post("/api/query")
def query_graph(query_data: QueryModel):
    global engine, graph_store
    
    settings = load_settings()
    if not settings.gemini_api_key:
        raise HTTPException(
            status_code=400, 
            detail="Gemini API Key is not configured. Please configure it in Settings first."
        )
        
    try:
        # 1. Extract keywords/search terms from the question
        keywords = engine.extract_query_keywords(query_data.query)
        
        # 2. Retrieve relevant subgraph
        subgraph = graph_store.retrieve_subgraph(keywords)
        
        # 3. Synthesize the final answer using the subgraph as context
        answer = engine.synthesize_answer(query_data.query, subgraph)
        
        return {
            "answer": answer,
            "subgraph": subgraph,
            "keywords": keywords
        }
    except Exception as e:
        logger.error(f"Error querying graph: {e}")
        raise HTTPException(status_code=500, detail=f"Error querying knowledge graph: {str(e)}")


@app.get("/api/graph")
def get_graph_data():
    global graph_store
    try:
        return graph_store.get_graph()
    except Exception as e:
        logger.error(f"Error fetching graph data: {e}")
        raise HTTPException(status_code=500, detail=f"Error fetching graph data: {str(e)}")


@app.post("/api/clear")
def clear_graph_data():
    global graph_store
    try:
        graph_store.clear()
        return {"status": "success", "message": "Knowledge Graph cleared successfully"}
    except Exception as e:
        logger.error(f"Error clearing graph: {e}")
        raise HTTPException(status_code=500, detail=f"Error clearing graph: {str(e)}")
