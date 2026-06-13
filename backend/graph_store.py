import os
import json
import logging
from abc import ABC, abstractmethod
import networkx as nx

logger = logging.getLogger(__name__)

# Simple entity resolution helper
def normalize_entity_name(name: str) -> str:
    """
    Normalizes entity names to assist in deduplication.
    e.g., "Transformers" -> "transformer", "Attention Mechanisms" -> "attention mechanism"
    """
    if not name:
        return ""
    name_clean = name.strip().lower()
    # Basic plural to singular resolution
    if name_clean.endswith("s") and not name_clean.endswith("ss") and not name_clean.endswith("is") and not name_clean.endswith("us"):
        name_clean = name_clean[:-1]
    return name_clean

class BaseGraphStore(ABC):
    @abstractmethod
    def add_node(self, name: str, node_type: str, description: str = "") -> str:
        """Adds a node to the graph and returns the normalized/resolved name."""
        pass

    @abstractmethod
    def add_relationship(self, source: str, target: str, rel_type: str, description: str = ""):
        """Adds a relationship between two nodes."""
        pass

    @abstractmethod
    def get_graph(self) -> dict:
        """Returns the full graph representation (nodes and edges)."""
        pass

    @abstractmethod
    def retrieve_subgraph(self, entities: list[str]) -> dict:
        """Retrieves a relevant subgraph around the given entities."""
        pass

    @abstractmethod
    def clear(self):
        """Clears the graph database."""
        pass

class LocalGraphStore(BaseGraphStore):
    def __init__(self, file_path: str = "graph_store.json"):
        self.file_path = file_path
        self.graph = nx.DiGraph()
        # Map normalized name -> canonical display name
        self.resolution_map = {}
        self.load()

    def load(self):
        if os.path.exists(self.file_path):
            try:
                with open(self.file_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                
                # Load nodes
                for node_id, attrs in data.get("nodes", {}).items():
                    self.graph.add_node(node_id, **attrs)
                    norm = normalize_entity_name(node_id)
                    self.resolution_map[norm] = node_id
                
                # Load edges
                for edge in data.get("edges", []):
                    self.graph.add_edge(
                        edge["source"], 
                        edge["target"], 
                        type=edge["type"], 
                        description=edge.get("description", "")
                    )
                logger.info(f"Loaded local graph with {self.graph.number_of_nodes()} nodes.")
            except Exception as e:
                logger.error(f"Error loading local graph: {e}")
                self.graph = nx.DiGraph()

    def save(self):
        try:
            data = {
                "nodes": {node: self.graph.nodes[node] for node in self.graph.nodes},
                "edges": [
                    {
                        "source": u,
                        "target": v,
                        "type": data["type"],
                        "description": data.get("description", "")
                    }
                    for u, v, data in self.graph.edges(data=True)
                ]
            }
            with open(self.file_path, "w", encoding="utf-8") as f:
                json.dump(data, f, indent=2, ensure_ascii=False)
        except Exception as e:
            logger.error(f"Error saving local graph: {e}")

    def resolve_entity(self, name: str) -> str:
        norm = normalize_entity_name(name)
        if norm in self.resolution_map:
            return self.resolution_map[norm]
        self.resolution_map[norm] = name
        return name

    def add_node(self, name: str, node_type: str, description: str = "") -> str:
        canonical_name = self.resolve_entity(name)
        if canonical_name in self.graph:
            # Merge descriptions and update type if empty
            existing_attrs = self.graph.nodes[canonical_name]
            if description and description not in existing_attrs.get("description", ""):
                combined_desc = existing_attrs.get("description", "")
                if combined_desc:
                    combined_desc += " | " + description
                else:
                    combined_desc = description
                self.graph.nodes[canonical_name]["description"] = combined_desc
            if node_type and not existing_attrs.get("type"):
                self.graph.nodes[canonical_name]["type"] = node_type
        else:
            self.graph.add_node(canonical_name, type=node_type, description=description)
        
        self.save()
        return canonical_name

    def add_relationship(self, source: str, target: str, rel_type: str, description: str = ""):
        canonical_source = self.resolve_entity(source)
        canonical_target = self.resolve_entity(target)
        
        # Ensure nodes exist
        self.add_node(canonical_source, "Concept")
        self.add_node(canonical_target, "Concept")
        
        # Add or update edge
        if self.graph.has_edge(canonical_source, canonical_target):
            existing_data = self.graph[canonical_source][canonical_target]
            # If the description is new, append it
            if description and description not in existing_data.get("description", ""):
                combined_desc = existing_data.get("description", "")
                if combined_desc:
                    combined_desc += " | " + description
                else:
                    combined_desc = description
                self.graph[canonical_source][canonical_target]["description"] = combined_desc
            if rel_type:
                self.graph[canonical_source][canonical_target]["type"] = rel_type
        else:
            self.graph.add_edge(canonical_source, canonical_target, type=rel_type, description=description)
        
        self.save()

    def get_graph(self) -> dict:
        nodes = []
        for n, data in self.graph.nodes(data=True):
            nodes.append({
                "id": n,
                "label": n,
                "type": data.get("type", "Concept"),
                "description": data.get("description", "")
            })
        
        edges = []
        for u, v, data in self.graph.edges(data=True):
            edges.append({
                "source": u,
                "target": v,
                "type": data.get("type", "CONNECTS"),
                "description": data.get("description", "")
            })
        return {"nodes": nodes, "edges": edges}

    def retrieve_subgraph(self, entities: list[str]) -> dict:
        """
        Extracts a subgraph centered around the matched entities (1-hop neighbors).
        """
        matched_nodes = []
        for entity in entities:
            norm_query = normalize_entity_name(entity)
            # Find best match in our resolved names
            for norm_key, canonical in self.resolution_map.items():
                if norm_query in norm_key or norm_key in norm_query:
                    matched_nodes.append(canonical)
        
        matched_nodes = list(set(matched_nodes))
        
        sub_nodes = set(matched_nodes)
        for node in matched_nodes:
            if node in self.graph:
                # Add successors (outgoing) and predecessors (incoming)
                sub_nodes.update(self.graph.successors(node))
                sub_nodes.update(self.graph.predecessors(node))
        
        # If no matches, return the whole graph or first 30 nodes so the LLM has context
        if not sub_nodes:
            sub_nodes = list(self.graph.nodes)[:30]
            
        subgraph = self.graph.subgraph(sub_nodes)
        
        nodes_list = []
        for n, data in subgraph.nodes(data=True):
            nodes_list.append({
                "id": n,
                "label": n,
                "type": data.get("type", "Concept"),
                "description": data.get("description", "")
            })
            
        edges_list = []
        for u, v, data in subgraph.edges(data=True):
            edges_list.append({
                "source": u,
                "target": v,
                "type": data.get("type", "CONNECTS"),
                "description": data.get("description", "")
            })
            
        return {"nodes": nodes_list, "edges": edges_list}

    def clear(self):
        self.graph.clear()
        self.resolution_map.clear()
        if os.path.exists(self.file_path):
            try:
                os.remove(self.file_path)
            except Exception as e:
                logger.error(f"Error removing graph file: {e}")
        self.save()


class Neo4jGraphStore(BaseGraphStore):
    def __init__(self, uri, user, password):
        # We dynamic import to avoid failing if neo4j package is missing
        from neo4j import GraphDatabase
        self.driver = GraphDatabase.driver(uri, auth=(user, password))

    def close(self):
        self.driver.close()

    def add_node(self, name: str, node_type: str, description: str = "") -> str:
        # Standardize labels: keep alphanumeric, uppercase first letter
        label = "".join(c for c in node_type if c.isalnum())
        if not label:
            label = "Concept"
            
        canonical_name = name.strip() # Let Neo4j merge do the resolution
        
        def _create_node(tx):
            # Dynamic label injection is safe here since we strip to alphanumeric above
            query = f"""
            MERGE (n:`{label}` {{name: $name}})
            ON CREATE SET n.description = $description
            ON MATCH SET n.description = CASE 
                WHEN n.description IS NULL THEN $description
                WHEN n.description CONTAINS $description THEN n.description
                ELSE n.description + " | " + $description
            END
            RETURN n.name
            """
            result = tx.run(query, name=canonical_name, description=description)
            record = result.single()
            return record[0] if record else canonical_name

        with self.driver.session() as session:
            return session.execute_write(_create_node)

    def add_relationship(self, source: str, target: str, rel_type: str, description: str = ""):
        # Format relationship type to UPPER_SNAKE_CASE
        formatted_rel = "".join(c if c.isalnum() else "_" for c in rel_type).upper()
        if not formatted_rel:
            formatted_rel = "CONNECTS"
            
        canonical_source = source.strip()
        canonical_target = target.strip()

        def _create_rel(tx):
            # Ensure nodes exist (as generic Concepts if they didn't exist before)
            tx.run("MERGE (a:Concept {name: $source})", source=canonical_source)
            tx.run("MERGE (b:Concept {name: $target})", target=canonical_target)
            
            # Create relationship between matching nodes (regardless of labels)
            # To do this correctly in Neo4j without knowing label, match by name property
            query = f"""
            MATCH (a {{name: $source}}), (b {{name: $target}})
            MERGE (a)-[r:`{formatted_rel}`]->(b)
            ON CREATE SET r.description = $description
            ON MATCH SET r.description = CASE 
                WHEN r.description IS NULL THEN $description
                WHEN r.description CONTAINS $description THEN r.description
                ELSE r.description + " | " + $description
            END
            """
            tx.run(query, source=canonical_source, target=canonical_target, description=description)

        with self.driver.session() as session:
            session.execute_write(_create_rel)

    def get_graph(self) -> dict:
        def _get_all(tx):
            query = """
            MATCH (n)
            OPTIONAL MATCH (n)-[r]->(m)
            RETURN n, r, m LIMIT 300
            """
            result = tx.run(query)
            nodes = {}
            edges = []
            for record in result:
                n = record["n"]
                if n:
                    labels = list(n.labels)
                    n_type = labels[0] if labels else "Concept"
                    nodes[n["name"]] = {
                        "id": n["name"],
                        "label": n["name"],
                        "type": n_type,
                        "description": n.get("description", "")
                    }
                r = record["r"]
                m = record["m"]
                if r and m:
                    # Capture relationship
                    edges.append({
                        "source": n["name"],
                        "target": m["name"],
                        "type": r.type,
                        "description": r.get("description", "")
                    })
            return {"nodes": list(nodes.values()), "edges": edges}

        with self.driver.session() as session:
            return session.execute_read(_get_all)

    def retrieve_subgraph(self, entities: list[str]) -> dict:
        """
        Retrieves 1-hop neighborhood for any matched entities.
        """
        def _get_subgraph(tx):
            # Match nodes containing any of the keywords in their name
            query = """
            MATCH (n)
            WHERE any(ent IN $entities WHERE toLower(n.name) CONTAINS toLower(ent))
            OPTIONAL MATCH (n)-[r]-(m)
            RETURN n, r, m LIMIT 150
            """
            result = tx.run(query, entities=entities)
            nodes = {}
            edges = []
            for record in result:
                n = record["n"]
                if n:
                    labels = list(n.labels)
                    nodes[n["name"]] = {
                        "id": n["name"],
                        "label": n["name"],
                        "type": labels[0] if labels else "Concept",
                        "description": n.get("description", "")
                    }
                r = record["r"]
                m = record["m"]
                if r and m:
                    # Also collect neighboring node properties
                    m_labels = list(m.labels)
                    nodes[m["name"]] = {
                        "id": m["name"],
                        "label": m["name"],
                        "type": m_labels[0] if m_labels else "Concept",
                        "description": m.get("description", "")
                    }
                    
                    # Store directed edges
                    # If the relationship goes from n to m, keep direction
                    edges.append({
                        "source": n["name"] if r.start_node == n else m["name"],
                        "target": m["name"] if r.end_node == m else n["name"],
                        "type": r.type,
                        "description": r.get("description", "")
                    })
            
            # If no matches, return a sample of the graph so the QA engine has something
            if not nodes:
                sample_query = """
                MATCH (n)
                OPTIONAL MATCH (n)-[r]->(m)
                RETURN n, r, m LIMIT 50
                """
                res = tx.run(sample_query)
                for rec in res:
                    n = rec["n"]
                    if n:
                        labels = list(n.labels)
                        nodes[n["name"]] = {
                            "id": n["name"],
                            "label": n["name"],
                            "type": labels[0] if labels else "Concept",
                            "description": n.get("description", "")
                        }
                    r = rec["r"]
                    m = rec["m"]
                    if r and m:
                        m_labels = list(m.labels)
                        nodes[m["name"]] = {
                            "id": m["name"],
                            "label": m["name"],
                            "type": m_labels[0] if m_labels else "Concept",
                            "description": m.get("description", "")
                        }
                        edges.append({
                            "source": n["name"],
                            "target": m["name"],
                            "type": r.type,
                            "description": r.get("description", "")
                        })

            return {"nodes": list(nodes.values()), "edges": edges}

        with self.driver.session() as session:
            return session.execute_read(_get_subgraph)

    def clear(self):
        def _delete_all(tx):
            tx.run("MATCH (n) DETACH DELETE n")

        with self.driver.session() as session:
            session.execute_write(_delete_all)
