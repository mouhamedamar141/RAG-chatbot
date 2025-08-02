from qdrant_client import QdrantClient

# Connexion à ton instance Qdrant (modifie selon ton cas)
client = QdrantClient(host="localhost", port=6333)

# Nom de la collection que tu veux supprimer
collection_name = "rag_documents"

# Suppression
client.delete_collection(collection_name=collection_name)

print(f" Collection '{collection_name}' supprimée avec succès.")
