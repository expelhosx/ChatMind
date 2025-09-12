import type { ILLMProvider, ChatMessage, LLMConfig, LLMResponse, StreamCallback, StreamChunk } from "./types";

interface OllamaModel {
  name: string;
  model: string;
  size: number;
  digest: string;
  details: {
    parent_model?: string;
    format: string;
    family?: string;
    families?: string[];
    parameter_size?: string;
    quantization_level?: string;
  };
  modified_at: string;
}

interface OllamaResponse {
  message: {
    role: string;
    content: string;
  };
  done: boolean;
  total_duration?: number;
  load_duration?: number;
  prompt_eval_count?: number;
  prompt_eval_duration?: number;
  eval_count?: number;
  eval_duration?: number;
}

export class OllamaProvider implements ILLMProvider {
  readonly name = "ollama";
  private baseUrl: string;
  private defaultConfig: LLMConfig;
  private availableModels: string[] = [];

  constructor(baseUrl?: string) {
    this.baseUrl = baseUrl || process.env.OLLAMA_BASE_URL || "http://localhost:11434";
    
    // Default to popular Llama model, will be updated after scanning available models
    this.defaultConfig = {
      model: "llama3.1:8b", // Common Ollama model format
      temperature: 0.7,
      maxTokens: 2000,
    };
  }

  async generateChatResponse(
    messages: ChatMessage[],
    config?: Partial<LLMConfig>
  ): Promise<LLMResponse> {
    const finalConfig = { ...this.defaultConfig, ...config };

    try {
      // Ensure we have an available model
      await this.refreshAvailableModels();
      
      const modelToUse = this.selectBestModel(finalConfig.model);
      if (!modelToUse) {
        throw new Error("No suitable Ollama models found. Please install a model using 'ollama pull llama3.1'");
      }

      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: modelToUse,
          messages: messages.map(msg => ({
            role: msg.role,
            content: msg.content
          })),
          stream: false, // For now, use non-streaming mode for simplicity
          options: {
            temperature: finalConfig.temperature,
            num_predict: finalConfig.maxTokens,
            top_p: 0.9,
          },
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`Ollama API Error (${response.status}):`, errorText);
        
        if (response.status === 404) {
          throw new Error(`Model "${modelToUse}" not found. Try: ollama pull ${modelToUse}`);
        }
        
        throw new Error(`Ollama API error: ${response.status}`);
      }

      const data: OllamaResponse = await response.json();
      
      const content = data.message?.content?.trim() || 
                     "I apologize, but I couldn't generate a response at this time.";

      return {
        content,
        usage: data.prompt_eval_count && data.eval_count ? {
          promptTokens: data.prompt_eval_count,
          completionTokens: data.eval_count,
          totalTokens: (data.prompt_eval_count || 0) + (data.eval_count || 0),
        } : undefined
      };
    } catch (error: any) {
      console.error("Ollama API Error:", error);
      
      if (error.message.includes("not found") || error.message.includes("install")) {
        throw error;
      }
      
      if (error.code === 'ECONNREFUSED' || error.code === 'ENOTFOUND') {
        throw new Error("Ollama is not running. Please start Ollama: 'ollama serve'");
      }
      
      throw new Error("Failed to generate response from local Ollama. Please check your Ollama installation.");
    }
  }

  async generateConversationTitle(
    firstMessage: string,
    config?: Partial<LLMConfig>
  ): Promise<string> {
    const finalConfig = { 
      ...this.defaultConfig, 
      temperature: 0.3,
      maxTokens: 20,
      ...config 
    };

    try {
      const modelToUse = this.selectBestModel(finalConfig.model);
      if (!modelToUse) {
        return "New Conversation";
      }

      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: modelToUse,
          messages: [
            {
              role: "system",
              content: "Generate a short, descriptive title (max 6 words) for a conversation that starts with the following message. Respond only with the title, no quotes or additional text."
            },
            {
              role: "user",
              content: firstMessage
            }
          ],
          stream: false,
          options: {
            temperature: finalConfig.temperature,
            num_predict: finalConfig.maxTokens,
          },
        }),
      });

      if (response.ok) {
        const data: OllamaResponse = await response.json();
        const title = data.message?.content?.trim();
        return title || "New Conversation";
      }
    } catch (error) {
      console.error("Error generating title:", error);
    }

    return "New Conversation";
  }

  async isAvailable(): Promise<boolean> {
    try {
      // Check if Ollama service is running
      const response = await fetch(`${this.baseUrl}/api/version`, {
        method: "GET",
        signal: AbortSignal.timeout(3000) // 3 second timeout
      });

      if (!response.ok) {
        return false;
      }

      // Check if any models are available
      await this.refreshAvailableModels();
      return this.availableModels.length > 0;
    } catch (error) {
      console.warn("Ollama provider unavailable:", error);
      return false;
    }
  }

  getDefaultConfig(): LLMConfig {
    return { ...this.defaultConfig };
  }

  /**
   * Update the default configuration for this provider
   */
  updateDefaultConfig(config: Partial<LLMConfig>): void {
    this.defaultConfig = { ...this.defaultConfig, ...config };
  }

  /**
   * Get list of available models from Ollama
   */
  async getAvailableModels(): Promise<string[]> {
    await this.refreshAvailableModels();
    return [...this.availableModels];
  }

  /**
   * Refresh the list of available models from Ollama
   */
  private async refreshAvailableModels(): Promise<void> {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`, {
        method: "GET",
        signal: AbortSignal.timeout(5000)
      });

      if (!response.ok) {
        console.warn(`Failed to fetch Ollama models: ${response.status}`);
        return;
      }

      const data = await response.json();
      
      if (data.models && Array.isArray(data.models)) {
        this.availableModels = data.models.map((model: OllamaModel) => model.name);
        
        // Update default model to the best available one
        const bestModel = this.selectBestModel();
        if (bestModel && bestModel !== this.defaultConfig.model) {
          this.defaultConfig = { ...this.defaultConfig, model: bestModel };
        }
        
        console.log(`Ollama models available: ${this.availableModels.join(", ")}`);
      }
    } catch (error) {
      console.warn("Failed to refresh Ollama models:", error);
    }
  }

  /**
   * Select the best available model based on preferences
   */
  private selectBestModel(preferredModel?: string): string | null {
    if (this.availableModels.length === 0) {
      return null;
    }

    // If preferred model is available, use it
    if (preferredModel && this.availableModels.includes(preferredModel)) {
      return preferredModel;
    }

    // Define model preferences in order of priority
    const modelPriorities = [
      // Llama 3.1/3.2 models (most capable)
      "llama3.1:70b", "llama3.1:8b", "llama3.1", "llama3.2:90b", "llama3.2:3b", "llama3.2",
      // Llama 3 models
      "llama3:70b", "llama3:8b", "llama3",
      // Mistral models (good balance)
      "mistral:7b", "mistral", "mixtral:8x7b", "mixtral",
      // Code models
      "codellama:13b", "codellama:7b", "codellama",
      // Smaller models
      "phi3:14b", "phi3", "gemma2:27b", "gemma2:9b", "gemma2",
      // Fallback models
      "llama2:13b", "llama2:7b", "llama2"
    ];

    // Try to find the highest priority available model
    for (const priority of modelPriorities) {
      const available = this.availableModels.find(model => 
        model.startsWith(priority) || model === priority
      );
      if (available) {
        return available;
      }
    }

    // If no priority models found, return the first available model
    return this.availableModels[0];
  }

  /**
   * Get model information including capabilities
   */
  getModelInfo(modelName?: string): { 
    name: string;
    displayName: string;
    description: string;
    capabilities: string[];
  } | null {
    const model = modelName || this.defaultConfig.model;
    
    if (!this.availableModels.includes(model)) {
      return null;
    }

    let displayName = model;
    let description = "Local AI model";
    const capabilities: string[] = [];

    // Determine capabilities based on model name
    if (model.includes("llama3")) {
      displayName = model.includes("70b") ? "Llama 3 70B" : 
                   model.includes("8b") ? "Llama 3 8B" : "Llama 3";
      description = "Meta's powerful language model";
      capabilities.push("conversation", "reasoning", "multilingual");
      
      if (model.includes("70b")) {
        capabilities.push("complex-reasoning");
      }
    } else if (model.includes("mistral")) {
      displayName = model.includes("mixtral") ? "Mixtral 8x7B" : "Mistral 7B";
      description = "Efficient instruction-following model";
      capabilities.push("conversation", "reasoning", "fast");
    } else if (model.includes("codellama")) {
      displayName = "Code Llama";
      description = "Specialized for code generation";
      capabilities.push("code", "programming", "debugging");
    } else if (model.includes("phi3")) {
      displayName = "Phi-3";
      description = "Microsoft's efficient model";
      capabilities.push("conversation", "reasoning", "lightweight");
    }

    return {
      name: model,
      displayName,
      description,
      capabilities
    };
  }

  /**
   * Install a model via Ollama
   */
  async installModel(modelName: string): Promise<boolean> {
    try {
      console.log(`Attempting to install Ollama model: ${modelName}`);
      
      const response = await fetch(`${this.baseUrl}/api/pull`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: modelName,
          stream: false
        }),
      });

      const success = response.ok;
      if (success) {
        // Refresh available models after successful install
        await this.refreshAvailableModels();
        console.log(`Successfully installed Ollama model: ${modelName}`);
      } else {
        console.error(`Failed to install Ollama model: ${modelName}`);
      }

      return success;
    } catch (error) {
      console.error(`Error installing Ollama model ${modelName}:`, error);
      return false;
    }
  }

  /**
   * Generate streaming chat response with real-time token delivery
   */
  async generateStreamingChatResponse(
    messages: ChatMessage[],
    onChunk: StreamCallback,
    config?: Partial<LLMConfig>
  ): Promise<void> {
    const finalConfig = { ...this.defaultConfig, ...config };

    try {
      await this.refreshAvailableModels();
      const modelToUse = this.selectBestModel(finalConfig.model);
      if (!modelToUse) {
        throw new Error("No suitable Ollama models found. Please install a model using 'ollama pull llama3.1'");
      }

      const requestBody = {
        model: modelToUse,
        messages: messages.map(msg => ({
          role: msg.role,
          content: msg.content
        })),
        stream: true,
        options: {
          temperature: finalConfig.temperature,
          num_predict: finalConfig.maxTokens,
          top_p: 0.9,
        }
      };

      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Ollama API Error (${response.status}): ${errorText}`);
      }

      // Handle streaming response
      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error("No readable stream available");
      }

      const decoder = new TextDecoder();
      let accumulatedContent = "";
      let buffer = "";

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || ''; // Keep the last incomplete line

          for (const line of lines) {
            if (line.trim()) {
              try {
                const parsed = JSON.parse(line);
                
                if (parsed.message?.content) {
                  accumulatedContent += parsed.message.content;
                  
                  const streamChunk: StreamChunk = {
                    content: accumulatedContent,
                    isComplete: false
                  };
                  
                  onChunk(streamChunk);
                }

                // Check for completion
                if (parsed.done) {
                  const finalChunk: StreamChunk = {
                    content: accumulatedContent,
                    isComplete: true,
                    usage: parsed.prompt_eval_count && parsed.eval_count ? {
                      promptTokens: parsed.prompt_eval_count,
                      completionTokens: parsed.eval_count,
                      totalTokens: (parsed.prompt_eval_count || 0) + (parsed.eval_count || 0),
                    } : undefined
                  };
                  
                  onChunk(finalChunk);
                  return;
                }
              } catch (e) {
                // Ignore JSON parse errors for individual chunks
                continue;
              }
            }
          }
        }
      } finally {
        reader.releaseLock();
      }
      
      // Send final chunk if we haven't already
      if (accumulatedContent) {
        const finalChunk: StreamChunk = {
          content: accumulatedContent,
          isComplete: true
        };
        onChunk(finalChunk);
      }
    } catch (error) {
      console.error("Ollama Streaming Error:", error);
      throw new Error("Failed to generate streaming response. Please check if Ollama is running.");
    }
  }

  /**
   * Check if provider supports streaming
   */
  supportsStreaming(): boolean {
    return true;
  }
}