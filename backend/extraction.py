import os
import json
import logging
from pydantic import BaseModel, Field
from google import genai
from google.genai import types

logger = logging.getLogger(__name__)

# Pydantic schemas for Structured Outputs
class Entity(BaseModel):
    name: str = Field(description="The canonical name of the entity, singularized and capitalized (e.g., 'Attention Mechanism', not 'attention mechanisms')")
    type: str = Field(description="The category/label of the entity. Options: Model, Algorithm, Metric, Dataset, Concept, Technology, Organization, Person")
    description: str = Field(description="A brief description of what this entity is in the context of the text")

class Relationship(BaseModel):
    source: str = Field(description="The exact name of the source entity (must match one of the entities in the entities list)")
    target: str = Field(description="The exact name of the target entity (must match one of the entities in the entities list)")
    type: str = Field(description="The type of the relationship in UPPER_SNAKE_CASE (e.g., USES, IMPROVES_UPON, IS_A_SUBSET_OF, ANALYZES, EVALUATES, IMPLEMENTS, PART_OF)")
    description: str = Field(description="A brief explanation of how these two entities are connected in the text")

class KnowledgeGraph(BaseModel):
    entities: list[Entity] = Field(default_factory=list)
    relationships: list[Relationship] = Field(default_factory=list)

class QueryKeywords(BaseModel):
    keywords: list[str] = Field(description="List of key entities, models, metrics, or concepts mentioned in the query to look up in the graph")


class ExtractionEngine:
    def __init__(self, api_key: str = None):
        # Fallback to env var GEMINI_API_KEY
        self.api_key = api_key or os.environ.get("GEMINI_API_KEY")
        self.client = None
        if self.api_key:
            try:
                self.client = genai.Client(api_key=self.api_key)
            except Exception as e:
                logger.error(f"Error initializing GenAI Client: {e}")

    def update_api_key(self, api_key: str):
        if api_key:
            self.api_key = api_key
            self.client = genai.Client(api_key=api_key)

    def _execute_with_rate_limit(self, api_func, *args, **kwargs):
        import time
        max_retries = 5
        base_delay = 5.0  # seconds

        for attempt in range(max_retries):
            try:
                return api_func(*args, **kwargs)
            except Exception as e:
                err_msg = str(e)
                # Check for rate limiting errors (429, ResourceExhausted, Quota, etc.)
                is_rate_limit = any(term in err_msg.lower() or term in type(e).__name__.lower()
                                    for term in ["429", "resourceexhausted", "ratelimit", "quota", "limit"])

                if is_rate_limit and attempt < max_retries - 1:
                    sleep_time = base_delay * (2 ** attempt)
                    logger.warning(f"Gemini API rate limit (429) hit. Retrying in {sleep_time}s (attempt {attempt + 1}/{max_retries}). Error: {err_msg}")
                    time.sleep(sleep_time)
                else:
                    raise e

    def extract_graph_from_text(self, text: str) -> KnowledgeGraph:
        """
        Calls Gemini to extract entities and relationships from the provided text chunk.
        """
        if not self.client:
            raise ValueError("Gemini API key is not configured. Please set it in Settings.")
            
        prompt = f"""
        Analyze the following text and extract all key entities and their relationships to construct a knowledge graph.
        
        Focus on technical entities such as:
        - Models (e.g., Transformer, ResNet, GPT-4)
        - Algorithms (e.g., Backpropagation, Adam, Gradient Descent)
        - Metrics (e.g., BLEU, Accuracy, F1-Score, Loss)
        - Datasets (e.g., ImageNet, SQuAD)
        - Core Concepts/Components (e.g., Attention Mechanism, Positional Encoding, Latent Space)
        - Technologies or Frameworks (e.g., PyTorch, TensorFlow)
        
        Identify how these entities connect (e.g., USES, IMPROVES_UPON, IS_A_SUBSET_OF, EVALUATES, IMPLEMENTS).
        
        Ensure that:
        1. Node names are clean, canonical, and resolved (e.g., use "Transformer" rather than "transformers" or "Transformer models").
        2. Every relationship's source and target match an entity name in the entities list exactly.
        
        Text to analyze:
        ---
        {text}
        ---
        """
        
        try:
            # We use gemini-2.5-flash as the default model for structured data extraction
            response = self._execute_with_rate_limit(
                self.client.models.generate_content,
                model='gemini-2.5-flash',
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=KnowledgeGraph,
                    temperature=0.1,
                ),
            )
            
            # Response text will be JSON conforming to KnowledgeGraph schema
            data = json.loads(response.text)
            return KnowledgeGraph(**data)
            
        except Exception as e:
            logger.error(f"Error during graph extraction: {e}")
            # Try to return empty graph instead of crashing
            return KnowledgeGraph(entities=[], relationships=[])

    def extract_query_keywords(self, query: str) -> list[str]:
        """
        Extracts key entities or keywords from a user query to search the graph.
        """
        if not self.client:
            # Fallback if client is not initialized: return simple word list
            return [w.strip("?,.!") for w in query.split() if len(w) > 4]

        prompt = f"""
        Extract the key entities, models, concepts, or algorithms mentioned in the following user question that we should search for in a knowledge graph.
        
        Question: {query}
        """
        
        try:
            response = self._execute_with_rate_limit(
                self.client.models.generate_content,
                model='gemini-2.5-flash',
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=QueryKeywords,
                    temperature=0.1,
                )
            )
            data = json.loads(response.text)
            keywords = data.get("keywords", [])
            logger.info(f"Extracted keywords from query: {keywords}")
            return keywords
        except Exception as e:
            logger.error(f"Error extracting keywords: {e}")
            return [w.strip("?,.!") for w in query.split() if len(w) > 4]

    def synthesize_answer(self, query: str, subgraph: dict) -> str:
        """
        Synthesizes an answer using the retrieved subgraph context.
        """
        if not self.client:
            return "Gemini API key is not configured. Cannot synthesize answer."

        # Format nodes and edges for the prompt
        nodes_text = "\n".join([
            f"- {node['id']} (Type: {node['type']}): {node['description']}"
            for node in subgraph.get("nodes", [])
        ])
        
        edges_text = "\n".join([
            f"- {edge['source']} --[{edge['type']}]--> {edge['target']}: {edge['description']}"
            for edge in subgraph.get("edges", [])
        ])

        if not nodes_text:
            nodes_text = "No relevant nodes found in the knowledge graph."
        if not edges_text:
            edges_text = "No relevant relationships found in the knowledge graph."

        prompt = f"""
        You are a Knowledge Graph Synthesizer QA Bot.
        Below is a user's question and a relevant subgraph retrieved from the Knowledge Graph.
        
        Use the subgraph context to write a clear, accurate, and comprehensive answer to the user's question.
        If the subgraph does not contain enough information, state that, but use any relevant connections shown.
        Make sure to reference the entities and relationships in the graph explicitly, explaining the connections.
        
        User Question: {query}
        
        Retrieved Subgraph Context:
        ---
        Nodes:
        {nodes_text}
        
        Relationships:
        {edges_text}
        ---
        
        Synthesize a detailed response in markdown. Bold key entities when you mention them:
        """
        
        try:
            response = self._execute_with_rate_limit(
                self.client.models.generate_content,
                model='gemini-2.5-flash',
                contents=prompt,
                config=types.GenerateContentConfig(
                    temperature=0.3,
                )
            )
            return response.text
        except Exception as e:
            logger.error(f"Error during QA synthesis: {e}")
            return f"Error synthesizing answer: {str(e)}"
