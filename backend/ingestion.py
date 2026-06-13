import os
import re
import logging
from pypdf import PdfReader
from langchain_text_splitters import RecursiveCharacterTextSplitter

logger = logging.getLogger(__name__)

def clean_text(text: str) -> str:
    """
    Cleans raw text by normalizing whitespaces, resolving common PDF line-break issues,
    and removing excessive carriage returns.
    """
    if not text:
        return ""
    # Remove surrogate characters or bad encodings
    text = text.encode("utf-8", "ignore").decode("utf-8")
    
    # Merge hyphenated words at line breaks (common in PDFs)
    text = re.sub(r"(\w+)-\s*\n\s*(\w+)", r"\1\2", text)
    
    # Replace consecutive newlines (3 or more) with double newlines
    text = re.sub(r"\n{3,}", "\n\n", text)
    
    # Replace multiple spaces with a single space
    text = re.sub(r"[ \t]+", " ", text)
    
    return text.strip()

def extract_text_from_pdf(pdf_path: str) -> str:
    """
    Extracts raw text from a PDF file using pypdf.
    """
    reader = PdfReader(pdf_path)
    full_text = []
    for i, page in enumerate(reader.pages):
        page_text = page.extract_text()
        if page_text:
            full_text.append(page_text)
    return "\n\n".join(full_text)

def chunk_document(file_path: str, chunk_size: int = 1000, chunk_overlap: int = 200) -> list[dict]:
    """
    Reads a file (PDF or TXT), cleans it, and splits it into overlapping chunks.
    Returns a list of dictionaries, each containing the chunk content and metadata.
    """
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"File not found: {file_path}")
        
    filename = os.path.basename(file_path)
    _, ext = os.path.splitext(filename)
    ext = ext.lower()
    
    logger.info(f"Extracting text from: {filename}")
    
    if ext == ".pdf":
        raw_text = extract_text_from_pdf(file_path)
    elif ext in [".txt", ".md", ".json"]:
        with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
            raw_text = f.read()
    else:
        raise ValueError(f"Unsupported file format: {ext}. Only PDF and TXT/MD are supported.")
        
    cleaned_text = clean_text(raw_text)
    
    # Split text using LangChain's RecursiveCharacterTextSplitter
    # This splitter splits on paragraphs, then sentences, then words to preserve context.
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        length_function=len
    )
    
    chunks = splitter.split_text(cleaned_text)
    logger.info(f"Split {filename} into {len(chunks)} chunks.")
    
    processed_chunks = []
    for idx, chunk in enumerate(chunks):
        processed_chunks.append({
            "content": chunk,
            "metadata": {
                "source": filename,
                "chunk_index": idx,
                "total_chunks": len(chunks)
            }
        })
        
    return processed_chunks
