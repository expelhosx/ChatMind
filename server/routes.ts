import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { insertConversationSchema, insertMessageSchema } from "@shared/schema";
import { generateChatResponse, generateConversationTitle, providerRegistry, initializeProviders } from "./llm-providers";
import { OpenAIProvider } from "./llm-providers/openai-provider";
import { AnthropicProvider } from "./llm-providers/anthropic-provider";
import { GeminiProvider } from "./llm-providers/gemini-provider";
import { XAIProvider } from "./llm-providers/xai-provider";
import { PerplexityProvider } from "./llm-providers/perplexity-provider";
import { HuggingFaceProvider } from "./llm-providers/huggingface-provider";
import { OllamaProvider } from "./llm-providers/ollama-provider";

export async function registerRoutes(app: Express): Promise<Server> {
  // Initialize LLM providers
  const openaiProvider = new OpenAIProvider();
  providerRegistry.register(openaiProvider);
  
  // Register Anthropic provider if API key is available
  if (process.env.ANTHROPIC_API_KEY) {
    const anthropicProvider = new AnthropicProvider();
    providerRegistry.register(anthropicProvider);
  }
  
  // Register Gemini provider if API key is available
  if (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) {
    const geminiProvider = new GeminiProvider();
    providerRegistry.register(geminiProvider);
  }
  
  // Register xAI provider if API key is available
  if (process.env.XAI_API_KEY) {
    const xaiProvider = new XAIProvider();
    providerRegistry.register(xaiProvider);
  }
  
  // Register Perplexity provider if API key is available
  if (process.env.PERPLEXITY_API_KEY) {
    const perplexityProvider = new PerplexityProvider();
    providerRegistry.register(perplexityProvider);
  }
  
  // Register HuggingFace provider if API key is available
  if (process.env.HUGGINGFACE_API_KEY) {
    const huggingfaceProvider = new HuggingFaceProvider();
    providerRegistry.register(huggingfaceProvider);
  }
  
  // Register Ollama provider (always register, but will only be available if service is running)
  const ollamaProvider = new OllamaProvider();
  providerRegistry.register(ollamaProvider);
  
  await initializeProviders();
  
  // Get all conversations
  app.get("/api/conversations", async (req, res) => {
    try {
      const conversations = await storage.getConversations();
      res.json(conversations);
    } catch (error) {
      console.error("Error fetching conversations:", error);
      res.status(500).json({ error: "Failed to fetch conversations" });
    }
  });

  // Create new conversation
  app.post("/api/conversations", async (req, res) => {
    try {
      const validatedData = insertConversationSchema.parse(req.body);
      const conversation = await storage.createConversation(validatedData);
      res.json(conversation);
    } catch (error) {
      console.error("Error creating conversation:", error);
      res.status(400).json({ error: "Invalid conversation data" });
    }
  });

  // Get messages for a conversation
  app.get("/api/conversations/:id/messages", async (req, res) => {
    try {
      const { id } = req.params;
      const messages = await storage.getMessagesByConversation(id);
      res.json(messages);
    } catch (error) {
      console.error("Error fetching messages:", error);
      res.status(500).json({ error: "Failed to fetch messages" });
    }
  });

  // STREAMING: Send message and get AI response with Server-Sent Events  
  app.post("/api/conversations/:id/messages/stream", async (req, res) => {
    try {
      const { id } = req.params;
      const { content, provider } = req.body;

      if (!content || typeof content !== "string") {
        return res.status(400).json({ error: "Message content is required" });
      }

      // Verify conversation exists
      const conversation = await storage.getConversation(id);
      if (!conversation) {
        return res.status(404).json({ error: "Conversation not found" });
      }

      // Set up Server-Sent Events
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Cache-Control',
        'X-Accel-Buffering': 'no', // Disable Nginx buffering
      });

      // Keep connection alive
      const keepAlive = setInterval(() => {
        res.write('data: {"type":"heartbeat"}\n\n');
      }, 30000); // 30 seconds

      // Save user message first
      const userMessage = await storage.createMessage({
        conversationId: id,
        content,
        role: "user"
      });

      // Send user message confirmation
      res.write(`data: ${JSON.stringify({
        type: 'user_message',
        message: userMessage
      })}\n\n`);

      // Get conversation history for context
      const existingMessages = await storage.getMessagesByConversation(id);
      const messageHistory = existingMessages.map(msg => ({
        role: msg.role as "user" | "assistant",
        content: msg.content
      }));

      // Determine which provider to use
      const selectedProvider = provider 
        ? providerRegistry.get(provider)
        : providerRegistry.getDefault();
        
      if (!selectedProvider) {
        res.write(`data: ${JSON.stringify({
          type: 'error',
          error: `Provider "${provider}" not found`
        })}\n\n`);
        res.end();
        clearInterval(keepAlive);
        return;
      }

      // Check if provider supports streaming
      if (!selectedProvider.supportsStreaming()) {
        // Fallback to regular response
        try {
          const response = await selectedProvider.generateChatResponse(messageHistory);
          
          // Save AI response
          const assistantMessage = await storage.createMessage({
            conversationId: id,
            content: response.content,
            role: "assistant"
          });

          res.write(`data: ${JSON.stringify({
            type: 'assistant_message_complete',
            message: assistantMessage,
            content: response.content,
            usage: response.usage
          })}\n\n`);
        } catch (error) {
          res.write(`data: ${JSON.stringify({
            type: 'error',
            error: 'Failed to generate response'
          })}\n\n`);
        }
        
        res.end();
        clearInterval(keepAlive);
        return;
      }

      let fullResponseContent = "";
      let assistantMessageId: string | null = null;

      try {
        // Start streaming response
        await selectedProvider.generateStreamingChatResponse(
          messageHistory,
          async (chunk) => {
            try {
              fullResponseContent = chunk.content;
              
              if (chunk.isComplete) {
                // Save the complete AI message to storage
                const assistantMessage = await storage.createMessage({
                  conversationId: id,
                  content: chunk.content,
                  role: "assistant"
                });

                assistantMessageId = assistantMessage.id;

                // Send completion event
                res.write(`data: ${JSON.stringify({
                  type: 'assistant_message_complete',
                  message: assistantMessage,
                  content: chunk.content,
                  usage: chunk.usage
                })}\n\n`);

                // Update conversation title if this is the first message
                if (existingMessages.length === 1) {
                  try {
                    const title = await generateConversationTitle(content, undefined, provider);
                    await storage.updateConversation(id, { title });
                    
                    res.write(`data: ${JSON.stringify({
                      type: 'conversation_title_updated',
                      title
                    })}\n\n`);
                  } catch (error) {
                    console.error("Error generating title:", error);
                  }
                }
              } else {
                // Send streaming chunk
                res.write(`data: ${JSON.stringify({
                  type: 'assistant_message_chunk',
                  content: chunk.content,
                  conversationId: id
                })}\n\n`);
              }
            } catch (error) {
              console.error("Error in streaming callback:", error);
              res.write(`data: ${JSON.stringify({
                type: 'error',
                error: 'Streaming error occurred'
              })}\n\n`);
            }
          }
        );

      } catch (error) {
        console.error("Streaming error:", error);
        res.write(`data: ${JSON.stringify({
          type: 'error',
          error: 'Failed to generate streaming response'
        })}\n\n`);
      }

      // Clean up and end the stream
      clearInterval(keepAlive);
      res.end();

    } catch (error) {
      console.error("Error in streaming endpoint:", error);
      res.status(500).json({ error: "Failed to process streaming message" });
    }
  });

  // Send message and get AI response (NON-STREAMING for compatibility)
  app.post("/api/conversations/:id/messages", async (req, res) => {
    try {
      const { id } = req.params;
      const { content, provider } = req.body;

      if (!content || typeof content !== "string") {
        return res.status(400).json({ error: "Message content is required" });
      }

      // Verify conversation exists
      const conversation = await storage.getConversation(id);
      if (!conversation) {
        return res.status(404).json({ error: "Conversation not found" });
      }

      // Save user message
      const userMessage = await storage.createMessage({
        conversationId: id,
        content,
        role: "user"
      });

      // Get conversation history for context
      const existingMessages = await storage.getMessagesByConversation(id);
      const messageHistory = existingMessages.map(msg => ({
        role: msg.role as "user" | "assistant",
        content: msg.content
      }));

      // Generate AI response with optional provider
      const response = await generateChatResponse(messageHistory, undefined, provider);
      const aiResponse = response.content;

      // Save AI message
      const assistantMessage = await storage.createMessage({
        conversationId: id,
        content: aiResponse,
        role: "assistant"
      });

      // Update conversation title if this is the first message
      if (existingMessages.length === 1) { // Only user message exists
        try {
          const title = await generateConversationTitle(content, undefined, provider);
          await storage.updateConversation(id, { title });
        } catch (error) {
          console.error("Error generating title:", error);
          // Continue without updating title
        }
      }

      res.json({
        userMessage,
        assistantMessage
      });

    } catch (error) {
      console.error("Error processing message:", error);
      res.status(500).json({ error: "Failed to process message" });
    }
  });

  // Delete conversation
  app.delete("/api/conversations/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const deleted = await storage.deleteConversation(id);
      
      if (!deleted) {
        return res.status(404).json({ error: "Conversation not found" });
      }
      
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting conversation:", error);
      res.status(500).json({ error: "Failed to delete conversation" });
    }
  });

  // Clear all conversations
  app.delete("/api/conversations", async (req, res) => {
    try {
      const conversations = await storage.getConversations();
      
      for (const conversation of conversations) {
        await storage.deleteConversation(conversation.id);
      }
      
      res.json({ success: true });
    } catch (error) {
      console.error("Error clearing conversations:", error);
      res.status(500).json({ error: "Failed to clear conversations" });
    }
  });

  // Get available LLM providers
  app.get("/api/providers", async (req, res) => {
    try {
      const providers = [];
      const availableProviders = providerRegistry.listAvailable();
      const readyProviders = await providerRegistry.listReady();
      const defaultProvider = providerRegistry.getDefault().name;

      for (const name of availableProviders) {
        const provider = providerRegistry.get(name);
        if (!provider) continue;

        const config = provider.getDefaultConfig();
        const isReady = readyProviders.includes(name);

        let description = "";
        let displayName = "";
        
        switch (name) {
          case "openai":
            displayName = "GPT-4";
            description = "Conversação versátil";
            break;
          case "anthropic":
            displayName = "Claude-3.5";
            description = "Reasoning avançado";
            break;
          case "gemini":
            displayName = "Gemini-1.5";
            description = "Multimodal Google AI";
            break;
          case "xai":
            displayName = "Grok-2";
            description = "Tempo real (131K)";
            break;
          case "perplexity":
            displayName = "Sonar";
            description = "Pesquisa factual";
            break;
          case "huggingface":
            displayName = "Llama-3.1";
            description = "Open source poderoso";
            break;
          case "ollama":
            displayName = "Local AI";
            description = "Execução local privada";
            break;
          default:
            displayName = name.charAt(0).toUpperCase() + name.slice(1);
            description = "AI Assistant";
        }

        providers.push({
          name,
          displayName,
          description,
          model: config.model,
          isReady,
          isDefault: name === defaultProvider
        });
      }

      res.json({
        providers,
        defaultProvider
      });
    } catch (error) {
      console.error("Error fetching providers:", error);
      res.status(500).json({ error: "Failed to fetch providers" });
    }
  });

  const httpServer = createServer(app);
  return httpServer;
}
