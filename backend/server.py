from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from typing import List, Dict, Optional
import os
import uuid
import json
import asyncio
from datetime import datetime
import logging
from io import BytesIO
import tempfile
import requests
from urllib.parse import urlparse
import re
from dotenv import load_dotenv

# Document processing imports
import PyPDF2
import docx
from bs4 import BeautifulSoup
import markdown

# Gemini imports
import google.generativeai as genai
import numpy as np
from sklearn.metrics.pairwise import cosine_similarity
import nltk
from nltk.tokenize import sent_tokenize, word_tokenize
from nltk.corpus import stopwords

# MongoDB imports
from pymongo import MongoClient
from bson import ObjectId
import motor.motor_asyncio

# Download required NLTK data
try:
    nltk.data.find('tokenizers/punkt')
except LookupError:
    nltk.download('punkt')

try:
    nltk.data.find('corpora/stopwords')
except LookupError:
    nltk.download('stopwords')

# Set up logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# FastAPI app
app = FastAPI(title="RAG Chatbot API avec Gemini", version="1.0.0")

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# MongoDB setup
MONGO_URL = os.environ.get('MONGO_URL', 'mongodb://localhost:27017')
client = motor.motor_asyncio.AsyncIOMotorClient(MONGO_URL)
db = client.rag_chatbot

# Gemini setup
load_dotenv() 
GEMINI_API_KEY = os.environ.get('GEMINI_API_KEY')
if not GEMINI_API_KEY:
    raise ValueError("Gemini API key not found in environment variables")

genai.configure(api_key=GEMINI_API_KEY)

# Pydantic models
class ChatMessage(BaseModel):
    message: str
    conversation_id: Optional[str] = None

class DocumentChunk(BaseModel):
    content: str
    source: str
    metadata: Dict = {}

class ConversationResponse(BaseModel):
    response: str
    sources: List[Dict]
    conversation_id: str

# In-memory vector store (fallback for Qdrant)
from qdrant_client import QdrantClient
from qdrant_client.http.models import PointStruct, Filter, FieldCondition, MatchValue

class QdrantVectorStore:
    def __init__(self, collection_name="rag_collection", host="localhost", port=6333):
        self.collection_name = collection_name
        self.client = QdrantClient(host=host, port=port)

        # Supprimer la collection existante et la recréer avec la bonne dimension
        try:
            self.client.delete_collection(collection_name=collection_name)
            logger.info(f"Collection {collection_name} supprimée")
        except Exception as e:
            logger.info(f"Collection {collection_name} n'existait pas: {e}")
        
        # Créer la collection avec la dimension Gemini
        self.client.recreate_collection(
            collection_name=collection_name,
            vectors_config={"size": 768, "distance": "Cosine"}  # taille embedding Gemini 768
        )
        logger.info(f"Collection {collection_name} créée avec dimension 768")
    
    def add_chunks(self, chunks: List[DocumentChunk]):
        points = []
        for i, chunk in enumerate(chunks):
            embedding = get_embedding(chunk.content)
            if embedding is None:
                continue
            point = PointStruct(
                id=uuid.uuid4().int >> 64,  # id unique entier
                vector=embedding,
                payload={
                    "content": chunk.content,
                    "source": chunk.source,
                    "metadata": chunk.metadata
                }
            )
            points.append(point)
        if points:
            self.client.upsert(collection_name=self.collection_name, points=points)

    def search(self, query: str, k: int = 5) -> List[Dict]:
        query_embedding = get_embedding(query)
        if query_embedding is None:
            return []

        hits = self.client.search(
            collection_name=self.collection_name,
            query_vector=query_embedding,
            limit=k,
            with_payload=True
        )
        results = []
        for hit in hits:
            results.append({
                "content": hit.payload.get("content"),
                "score": hit.score,
                "source": hit.payload.get("source"),
                "metadata": hit.payload.get("metadata")
            })
        return results

vector_store = QdrantVectorStore(collection_name="rag_collection_gemini")

# Helper functions
def get_embedding(text: str) -> Optional[List[float]]:
    """Générer des embeddings avec Gemini"""
    try:
        # Utiliser le modèle d'embedding de Gemini
        response = genai.embed_content(
            model="models/embedding-001",
            content=text,
            task_type="retrieval_document"
        )
        
        embedding = response['embedding']
        if embedding is None or len(embedding) == 0:
            raise ValueError("Embedding vide reçu")
        
        logger.info(f"Embedding généré avec dimension: {len(embedding)}")
        return embedding
        
    except Exception as e:
        logger.error(f"Error getting embedding: {e}")
        return None

def chunk_text(text: str, chunk_size: int = 1000, overlap: int = 200) -> List[str]:
    """Split text into overlapping chunks"""
    sentences = sent_tokenize(text)
    chunks = []
    current_chunk = ""
    
    for sentence in sentences:
        if len(current_chunk) + len(sentence) > chunk_size:
            if current_chunk:
                chunks.append(current_chunk.strip())
                # Keep overlap
                words = word_tokenize(current_chunk)
                overlap_words = words[-overlap//10:] if len(words) > overlap//10 else words
                current_chunk = " ".join(overlap_words) + " " + sentence
            else:
                current_chunk = sentence
        else:
            current_chunk += " " + sentence
    
    if current_chunk:
        chunks.append(current_chunk.strip())
    
    return chunks

def extract_text_from_pdf(file_bytes: bytes) -> str:
    """Extract text from PDF"""
    try:
        pdf_reader = PyPDF2.PdfReader(BytesIO(file_bytes))
        text = ""
        for page in pdf_reader.pages:
            text += page.extract_text() + "\n"
        return text
    except Exception as e:
        logger.error(f"Error extracting PDF text: {e}")
        return ""

def extract_text_from_docx(file_bytes: bytes) -> str:
    """Extract text from DOCX"""
    try:
        doc = docx.Document(BytesIO(file_bytes))
        text = ""
        for paragraph in doc.paragraphs:
            text += paragraph.text + "\n"
        return text
    except Exception as e:
        logger.error(f"Error extracting DOCX text: {e}")
        return ""

def extract_text_from_url(url: str) -> str:
    """Extract text from URL"""
    try:
        response = requests.get(url, timeout=10)
        response.raise_for_status()
        
        soup = BeautifulSoup(response.content, 'html.parser')
        
        # Remove script and style elements
        for script in soup(["script", "style"]):
            script.decompose()
        
        text = soup.get_text()
        
        # Clean up text
        lines = (line.strip() for line in text.splitlines())
        chunks = (phrase.strip() for line in lines for phrase in line.split("  "))
        text = '\n'.join(chunk for chunk in chunks if chunk)
        
        return text
    except Exception as e:
        logger.error(f"Error extracting URL text: {e}")
        return ""

def generate_rag_response(query: str, context_docs: List[Dict]) -> str:
    """Generate RAG response using Gemini"""
    # Prepare context
    context = ""
    for i, doc in enumerate(context_docs, 1):
        context += f"Document {i} (Source: {doc['source']}):\n{doc['content']}\n\n"
    
    # RAG prompt
    prompt = f"""Tu es un assistant intelligent spécialisé dans la recherche d'information fiable.

Ta mission est de répondre à la question suivante uniquement à partir des documents suivants, extraits d'une base de connaissances externe (livres, PDFs, articles, notes, pages web, etc.).

### Question :
{query}

### Documents disponibles (résultats de recherche) :
{context}

### Instructions :
1. Ta réponse doit être claire, bien structurée et directement liée aux documents.
2. Si plusieurs documents sont contradictoires, mentionne-le et donne une synthèse raisonnée.
3. Si l'information n'existe pas dans les documents fournis, indique-le avec : "Aucune information disponible dans les sources fournies".
4. Ne fais **aucune supposition** ou invention. Appuie chaque affirmation sur les sources disponibles.
5. Mentionne les documents utilisés pour justifier tes réponses.

### Format attendu :
- ✅ Réponse structurée en paragraphes
- 📚 Références explicites aux documents (ex : Document 1, Document 2)
- 🚫 Zéro hallucination, zéro contenu inventé"""

    try:
        # Utiliser le modèle correct pour Gemini
        model = genai.GenerativeModel('gemini-1.5-flash')
        response = model.generate_content(
            prompt,
            generation_config=genai.types.GenerationConfig(
                temperature=0.1,
                max_output_tokens=1000,
            )
        )
        
        return response.text
        
    except Exception as e:
        logger.error(f"Error generating RAG response: {e}")
        return "Erreur lors de la génération de la réponse. Veuillez réessayer."

# API Routes
@app.get("/api/health")
async def health_check():
    return {"status": "healthy", "service": "RAG Chatbot API avec Gemini"}

@app.get("/api/models")
async def list_available_models():
    """List available Gemini models"""
    try:
        models = []
        for model in genai.list_models():
            models.append({
                "name": model.name,
                "supported_methods": model.supported_generation_methods
            })
        return {"models": models}
    except Exception as e:
        logger.error(f"Error listing models: {e}")
        return {"error": str(e)}

@app.post("/api/upload-document")
async def upload_document(file: UploadFile = File(...)):
    """Upload and process document"""
    try:
        # Read file content
        file_content = await file.read()
        
        # Extract text based on file type
        if file.filename.lower().endswith('.pdf'):
            text = extract_text_from_pdf(file_content)
        elif file.filename.lower().endswith('.docx'):
            text = extract_text_from_docx(file_content)
        elif file.filename.lower().endswith(('.txt', '.md')):
            text = file_content.decode('utf-8')
        else:
            raise HTTPException(status_code=400, detail="Format de fichier non supporté")
        
        if not text.strip():
            raise HTTPException(status_code=400, detail="Aucun texte extrait du fichier")
        
        # Chunk the text
        chunks = chunk_text(text)
        
        # Create document chunks
        document_chunks = []
        for i, chunk in enumerate(chunks):
            doc_chunk = DocumentChunk(
                content=chunk,
                source=file.filename,
                metadata={"chunk_index": i, "total_chunks": len(chunks)}
            )
            document_chunks.append(doc_chunk)
        
        # Add to vector store
        vector_store.add_chunks(document_chunks)
        
        # Save document metadata to MongoDB
        doc_metadata = {
            "document_id": str(uuid.uuid4()),
            "filename": file.filename,
            "upload_date": datetime.now(),
            "chunks_count": len(chunks),
            "file_size": len(file_content),
            "content_preview": text[:500]
        }
        
        await db.documents.insert_one(doc_metadata)
        
        return {
            "message": "Document traité avec succès",
            "filename": file.filename,
            "chunks_created": len(chunks),
            "document_id": doc_metadata["document_id"]
        }
        
    except Exception as e:
        logger.error(f"Error processing document: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/add-url")
async def add_url(url: str = Form(...)):
    """Add URL as document source"""
    try:
        # Validate URL
        parsed_url = urlparse(url)
        if not parsed_url.scheme or not parsed_url.netloc:
            raise HTTPException(status_code=400, detail="URL invalide")
        
        # Extract text from URL
        text = extract_text_from_url(url)
        
        if not text.strip():
            raise HTTPException(status_code=400, detail="Aucun texte extrait de l'URL")
        
        # Chunk the text
        chunks = chunk_text(text)
        
        # Create document chunks
        document_chunks = []
        for i, chunk in enumerate(chunks):
            doc_chunk = DocumentChunk(
                content=chunk,
                source=url,
                metadata={"chunk_index": i, "total_chunks": len(chunks)}
            )
            document_chunks.append(doc_chunk)
        
        # Add to vector store
        vector_store.add_chunks(document_chunks)
        
        # Save document metadata to MongoDB
        doc_metadata = {
            "document_id": str(uuid.uuid4()),
            "url": url,
            "upload_date": datetime.now(),
            "chunks_count": len(chunks),
            "content_preview": text[:500]
        }
        
        await db.documents.insert_one(doc_metadata)
        
        return {
            "message": "URL ajoutée avec succès",
            "url": url,
            "chunks_created": len(chunks),
            "document_id": doc_metadata["document_id"]
        }
        
    except Exception as e:
        logger.error(f"Error processing URL: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/chat")
async def chat_with_documents(request: ChatMessage):
    try:
        # Recherche dans le vector store
        relevant_docs = vector_store.search(request.message, k=5)
        
        if not relevant_docs:
            # Pas de contexte => Appel direct au modèle Gemini pour réponse libre
            model = genai.GenerativeModel('gemini-1.5-flash')
            response = model.generate_content(
                f"Tu es un assistant utile et poli. Réponds à cette question : {request.message}",
                generation_config=genai.types.GenerationConfig(
                    temperature=0.7,
                    max_output_tokens=150,
                )
            )
            answer = response.text
            
            return ConversationResponse(
                response=answer,
                sources=[],
                conversation_id=request.conversation_id or str(uuid.uuid4())
            )
        
        # Sinon, génération avec contexte
        rag_response = generate_rag_response(request.message, relevant_docs)
        
        sources = []
        for doc in relevant_docs:
            sources.append({
                "source": doc["source"],
                "content_preview": doc["content"][:200] + "..." if len(doc["content"]) > 200 else doc["content"],
                "score": doc["score"]
            })
        
        conversation_id = request.conversation_id or str(uuid.uuid4())
        
        # Sauvegarde en base
        conversation_entry = {
            "conversation_id": conversation_id,
            "timestamp": datetime.now(),
            "user_message": request.message,
            "ai_response": rag_response,
            "sources": sources
        }
        await db.conversations.insert_one(conversation_entry)
        
        return ConversationResponse(
            response=rag_response,
            sources=sources,
            conversation_id=conversation_id
        )
        
    except Exception as e:
        logger.error(f"Error in chat: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/conversations/{conversation_id}")
async def get_conversation_history(conversation_id: str):
    """Get conversation history"""
    try:
        conversations = await db.conversations.find(
            {"conversation_id": conversation_id}
        ).sort("timestamp", 1).to_list(length=100)
        
        # Convert ObjectId to string for JSON serialization
        for conv in conversations:
            conv["_id"] = str(conv["_id"])
        
        return {"conversations": conversations}
        
    except Exception as e:
        logger.error(f"Error getting conversation history: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/documents")
async def get_documents():
    """Get all uploaded documents"""
    try:
        documents = await db.documents.find().sort("upload_date", -1).to_list(length=100)
        
        # Convert ObjectId to string for JSON serialization
        for doc in documents:
            doc["_id"] = str(doc["_id"])
        
        return {"documents": documents}
        
    except Exception as e:
        logger.error(f"Error getting documents: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/reset-vector-store")
async def reset_vector_store():
    """Reset the vector store collection"""
    try:
        # Supprimer et recréer la collection
        vector_store.client.delete_collection(collection_name=vector_store.collection_name)
        vector_store.client.recreate_collection(
            collection_name=vector_store.collection_name,
            vectors_config={"size": 768, "distance": "Cosine"}
        )
        
        return {"message": "Vector store réinitialisé avec succès"}
        
    except Exception as e:
        logger.error(f"Error resetting vector store: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.delete("/api/documents/{document_id}")
async def delete_document(document_id: str):
    """Delete a document"""
    try:
        result = await db.documents.delete_one({"document_id": document_id})
        
        if result.deleted_count == 0:
            raise HTTPException(status_code=404, detail="Document non trouvé")
        
        return {"message": "Document supprimé avec succès"}
        
    except Exception as e:
        logger.error(f"Error deleting document: {e}")
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001)