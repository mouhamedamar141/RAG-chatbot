import React, { useState, useEffect, useRef } from 'react';
import './App.css';

const BACKEND_URL = 'http://localhost:8001';

function App() {
  const [messages, setMessages] = useState([]);
  const [inputMessage, setInputMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [conversationId, setConversationId] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [urlInput, setUrlInput] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(false);
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  useEffect(() => {
    fetchDocuments();
  }, []);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = textareaRef.current.scrollHeight + 'px';
    }
  }, [inputMessage]);

  const fetchDocuments = async () => {
    try {
      const response = await fetch(`${BACKEND_URL}/api/documents`);
      const data = await response.json();
      setDocuments(data.documents || []);
    } catch (error) {
      console.error('Error fetching documents:', error);
    }
  };

  const handleSendMessage = async () => {
    if (!inputMessage.trim()) return;

    const userMessage = {
      type: 'user',
      content: inputMessage,
      timestamp: new Date().toISOString()
    };

    setMessages(prev => [...prev, userMessage]);
    setInputMessage('');
    setIsLoading(true);

    try {
      const response = await fetch(`${BACKEND_URL}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: inputMessage,
          conversation_id: conversationId
        })
      });

      const data = await response.json();

      if (response.ok) {
        const aiMessage = {
          type: 'ai',
          content: data.response,
          sources: data.sources || [],
          timestamp: new Date().toISOString()
        };

        setMessages(prev => [...prev, aiMessage]);
        setConversationId(data.conversation_id);
      } else {
        throw new Error(data.detail || 'Erreur lors de l\'envoi du message');
      }
    } catch (error) {
      console.error('Error sending message:', error);
      const errorMessage = {
        type: 'error',
        content: 'Erreur lors de l\'envoi du message. Veuillez réessayer.',
        timestamp: new Date().toISOString()
      };
      setMessages(prev => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileUpload = async () => {
    if (!selectedFile) return;

    setIsUploading(true);
    const formData = new FormData();
    formData.append('file', selectedFile);

    try {
      const response = await fetch(`${BACKEND_URL}/api/upload-document`, {
        method: 'POST',
        body: formData
      });

      const data = await response.json();

      if (response.ok) {
        alert(`Document "${data.filename}" traité avec succès! ${data.chunks_created} chunks créés.`);
        setSelectedFile(null);
        fileInputRef.current.value = '';
        setShowUploadModal(false);
        fetchDocuments();
      } else {
        throw new Error(data.detail || 'Erreur lors du téléchargement');
      }
    } catch (error) {
      console.error('Error uploading file:', error);
      alert('Erreur lors du téléchargement du fichier');
    } finally {
      setIsUploading(false);
    }
  };

  const handleUrlSubmit = async () => {
    if (!urlInput.trim()) return;

    setIsUploading(true);
    const formData = new FormData();
    formData.append('url', urlInput);

    try {
      const response = await fetch(`${BACKEND_URL}/api/add-url`, {
        method: 'POST',
        body: formData
      });

      const data = await response.json();

      if (response.ok) {
        alert(`URL "${data.url}" ajoutée avec succès! ${data.chunks_created} chunks créés.`);
        setUrlInput('');
        setShowUploadModal(false);
        fetchDocuments();
      } else {
        throw new Error(data.detail || 'Erreur lors de l\'ajout de l\'URL');
      }
    } catch (error) {
      console.error('Error adding URL:', error);
      alert('Erreur lors de l\'ajout de l\'URL');
    } finally {
      setIsUploading(false);
    }
  };

  const newConversation = () => {
    setMessages([]);
    setConversationId(null);
    setSidebarOpen(false);
  };

  const handleKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleDateString('fr-FR', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const getFileIcon = (filename) => {
    const extension = filename.split('.').pop().toLowerCase();
    switch (extension) {
      case 'pdf': return '📄';
      case 'docx': return '📝';
      case 'txt': return '📄';
      case 'md': return '📋';
      default: return '📄';
    }
  };

  return (
    <div className={`h-screen flex ${isDarkMode ? 'dark' : ''}`}>
      {/* Sidebar */}
      <div className={`fixed inset-y-0 left-0 z-50 w-64 bg-gray-900 transform transition-transform duration-300 ease-in-out ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0 md:static md:inset-0`}>
        <div className="flex flex-col h-full">
          {/* Header */}
          <div className="flex items-center justify-between p-4 border-b border-gray-700">
            <h1 className="text-white font-semibold text-lg">RAG Chat</h1>
            <button
              onClick={() => setSidebarOpen(false)}
              className="md:hidden text-gray-400 hover:text-white"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* New Chat Button */}
          <div className="p-4">
            <button
              onClick={newConversation}
              className="w-full bg-gray-800 hover:bg-gray-700 text-white rounded-lg py-2 px-4 transition-colors flex items-center justify-center space-x-2"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              <span>Nouvelle conversation</span>
            </button>
          </div>

          {/* Documents Section */}
          <div className="flex-1 overflow-y-auto p-4">
            <div className="mb-4">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-gray-300 font-medium">Documents</h2>
                <button
                  onClick={() => setShowUploadModal(true)}
                  className="text-gray-400 hover:text-white"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                  </svg>
                </button>
              </div>
              <div className="space-y-2">
                {documents.slice(0, 10).map((doc, index) => (
                  <div key={index} className="text-sm text-gray-400 hover:text-gray-300 cursor-pointer p-2 rounded hover:bg-gray-800 transition-colors">
                    <div className="flex items-center space-x-2">
                      <span>{getFileIcon(doc.filename || doc.url)}</span>
                      <span className="truncate">{doc.filename || new URL(doc.url).hostname}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Theme Toggle */}
          <div className="p-4 border-t border-gray-700">
            <button
              onClick={() => setIsDarkMode(!isDarkMode)}
              className="w-full text-gray-400 hover:text-white text-sm flex items-center space-x-2"
            >
              <span>{isDarkMode ? '☀️' : '🌙'}</span>
              <span>{isDarkMode ? 'Mode clair' : 'Mode sombre'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col bg-white dark:bg-gray-800 min-h-screen">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
          <button
            onClick={() => setSidebarOpen(true)}
            className="md:hidden text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">
            RAG Chatbot Intelligent
          </h1>
          <div className="w-6 h-6"></div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto">
          {messages.length === 0 ? (
            <div className="h-full flex items-center justify-center">
              <div className="text-center max-w-md">
                <div className="text-6xl mb-4">🤖</div>
                <h2 className="text-2xl font-semibold text-gray-900 dark:text-white mb-4">
                  Comment puis-je vous aider aujourd'hui ?
                </h2>
                <p className="text-gray-600 dark:text-gray-400 mb-6">
                  Posez-moi des questions sur vos documents téléchargés ou commencez une nouvelle conversation.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-4 border border-gray-200 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer transition-colors">
                    <div className="font-medium text-gray-900 dark:text-white">📚 Analyser un document</div>
                    <div className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                      Téléchargez un fichier et posez des questions dessus
                    </div>
                  </div>
                  <div className="p-4 border border-gray-200 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer transition-colors">
                    <div className="font-medium text-gray-900 dark:text-white">🔍 Rechercher des informations</div>
                    <div className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                      Trouvez des réponses dans vos documents
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="max-w-4xl mx-auto p-4">
              {messages.map((message, index) => (
                <div key={index} className="mb-8">
                  <div className={`flex ${message.type === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`flex max-w-4xl ${message.type === 'user' ? 'flex-row-reverse' : 'flex-row'}`}>
                     {/* Avatar */}
                      <div className={`flex-shrink-0 ${message.type === 'user' ? 'ml-3' : 'mr-3'}`}>
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center text-white font-semibold ${
                          message.type === 'user' 
                            ? 'bg-gradient-to-br from-blue-500 to-purple-600' 
                            : message.type === 'error' 
                            ? 'bg-red-500' 
                            : 'bg-gradient-to-br from-green-500 to-teal-600'
                        }`}>
                          {message.type === 'user' ? (
                            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                              <path d="M12 2C13.1 2 14 2.9 14 4C14 5.1 13.1 6 12 6C10.9 6 10 5.1 10 4C10 2.9 10.9 2 12 2ZM21 9V7L15 7.5V9M15 4L9 5V7H21L15 4ZM7 7V9L1 9V7L7 7ZM21 10V11H7V10H21ZM15 12V13H9V12H15Z"/>
                            </svg>
                          ) : message.type === 'error' ? '!' : (
                            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                              <path d="M12,2A2,2 0 0,1 14,4C14,4.74 13.6,5.39 13,5.73V7A1,1 0 0,1 12,8H11V10A1,1 0 0,1 10,11H9A1,1 0 0,1 8,10V9A1,1 0 0,1 9,8H10V7.73C9.4,7.39 9,6.74 9,6A2,2 0 0,1 12,2M7,10A1,1 0 0,1 8,11V13A1,1 0 0,1 7,14H6A1,1 0 0,1 5,13V12A1,1 0 0,1 6,11H7M17,10A1,1 0 0,1 18,11V13A1,1 0 0,1 17,14H16A1,1 0 0,1 15,13V12A1,1 0 0,1 16,11H17M12,14A1,1 0 0,1 13,15V22H11V15A1,1 0 0,1 12,14Z"/>
                            </svg>
                          )}
                        </div>
                      </div>

                      {/* Message Content */}
                      <div className="flex-1 min-w-0">
                        <div className={`prose max-w-none ${message.type === 'user' ? 'text-right' : 'text-left'}`}>
                          <div className={`inline-block p-4 rounded-lg ${
                            message.type === 'user'
                              ? 'bg-blue-500 text-white'
                              : message.type === 'error'
                              ? 'bg-red-50 dark:bg-red-900 text-red-800 dark:text-red-200'
                              : 'bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white'
                          }`}>
                            <div className="whitespace-pre-wrap text-sm leading-relaxed">
                              {message.content}
                            </div>
                          </div>
                        </div>

                        {/* Sources */}
                        {message.sources && message.sources.length > 0 && (
                          <div className="mt-4 p-4 bg-gray-50 dark:bg-gray-700 rounded-lg">
                            <div className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                              📚 Sources utilisées:
                            </div>
                            <div className="space-y-2">
                              {message.sources.map((source, sourceIndex) => (
                                <div key={sourceIndex} className="p-3 bg-white dark:bg-gray-600 rounded border border-gray-200 dark:border-gray-500">
                                  <div className="font-medium text-sm text-gray-900 dark:text-white mb-1">
                                    {source.source}
                                  </div>
                                  <div className="text-xs text-gray-600 dark:text-gray-400 line-clamp-2">
                                    {source.content_preview}
                                  </div>
                                  <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                                    Pertinence: {(source.score * 100).toFixed(1)}%
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
              
              {isLoading && (
                <div className="mb-8">
                  <div className="flex justify-start">
                    <div className="flex flex-row">
                      <div className="flex-shrink-0 mr-3">
                        <div className="w-8 h-8 rounded-full flex items-center justify-center text-white font-semibold bg-green-500">
                          AI
                        </div>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="inline-block p-4 rounded-lg bg-gray-50 dark:bg-gray-700">
                          <div className="flex items-center space-x-2">
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-green-500"></div>
                            <span className="text-sm text-gray-600 dark:text-gray-400">
                              Réflexion en cours...
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
              
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Input Area */}
        <div className="border-t border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
          <div className="max-w-4xl mx-auto">
            <div className="relative">
              <textarea
                ref={textareaRef}
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                onKeyPress={handleKeyPress}
                placeholder="Tapez votre message ici..."
                className="w-full resize-none border border-gray-300 dark:border-gray-600 rounded-xl px-4 py-3 pr-12 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400"
                rows="1"
                style={{ minHeight: '44px', maxHeight: '120px' }}
                disabled={isLoading}
              />
              <button
                onClick={handleSendMessage}
                disabled={isLoading || !inputMessage.trim()}
                className="absolute right-2 top-1/2 transform -translate-y-1/2 bg-blue-500 hover:bg-blue-600 disabled:bg-gray-400 text-white rounded-lg p-2 transition-colors"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                </svg>
              </button>
            </div>
            <div className="text-xs text-gray-500 dark:text-gray-400 mt-2 text-center">
              Appuyez sur Entrée pour envoyer, Shift+Entrée pour une nouvelle ligne
            </div>
          </div>
        </div>
      </div>

      {/* Upload Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-gray-800 rounded-lg max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                Ajouter un document
              </h3>
              <button
                onClick={() => setShowUploadModal(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="space-y-4">
              {/* File Upload */}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Télécharger un fichier
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.txt,.md"
                  onChange={(e) => setSelectedFile(e.target.files[0])}
                  className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
                <button
                  onClick={handleFileUpload}
                  disabled={!selectedFile || isUploading}
                  className="w-full mt-2 bg-blue-500 hover:bg-blue-600 disabled:bg-gray-400 text-white py-2 rounded-lg transition-colors"
                >
                  {isUploading ? 'Traitement...' : 'Télécharger'}
                </button>
              </div>

              <div className="border-t border-gray-200 dark:border-gray-600 pt-4">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Ou ajouter une URL
                </label>
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://example.com"
                  className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
                <button
                  onClick={handleUrlSubmit}
                  disabled={!urlInput.trim() || isUploading}
                  className="w-full mt-2 bg-green-500 hover:bg-green-600 disabled:bg-gray-400 text-white py-2 rounded-lg transition-colors"
                >
                  {isUploading ? 'Traitement...' : 'Ajouter URL'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;