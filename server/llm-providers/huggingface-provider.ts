import type { ILLMProvider, ChatMessage, LLMConfig, LLMResponse, StreamCallback, StreamChunk } from "./types";

export class HuggingFaceProvider implements ILLMProvider {
  readonly name = "huggingface";
  private apiKey: string;
  private baseUrl: string;
  private defaultConfig: LLMConfig;

  constructor(apiKey?: string) {
    this.apiKey = apiKey || process.env.HUGGINGFACE_API_KEY || "";
    this.baseUrl = "https://api-inference.huggingface.co/models";

    // Default to Meta Llama 3.1 8B Instruct - popular open source model
    this.defaultConfig = {
      model: "meta-llama/Meta-Llama-3.1-8B-Instruct",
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
      // Convert messages to appropriate format for the model
      const formattedPrompt = this.formatMessagesForModel(messages, finalConfig.model);
      
      const response = await fetch(`${this.baseUrl}/${finalConfig.model}`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          inputs: formattedPrompt,
          parameters: {
            temperature: finalConfig.temperature,
            max_new_tokens: finalConfig.maxTokens,
            return_full_text: false,
            do_sample: true,
            top_p: 0.9,
          },
          options: {
            wait_for_model: true,
          },
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`HuggingFace API Error (${response.status}):`, errorText);
        
        if (response.status === 503) {
          throw new Error("Model is currently loading. Please try again in a few moments.");
        }
        if (response.status === 429) {
          throw new Error("Rate limit exceeded. Please try again later.");
        }
        throw new Error(`HuggingFace API error: ${response.status}`);
      }

      const data = await response.json();
      
      // Handle different response formats
      let content: string;
      if (Array.isArray(data) && data.length > 0) {
        content = data[0].generated_text?.trim() || 
                 "I apologize, but I couldn't generate a response at this time.";
      } else if (data.generated_text) {
        content = data.generated_text.trim();
      } else {
        content = "I apologize, but I couldn't generate a response at this time.";
      }

      return {
        content,
        // HuggingFace Inference API doesn't provide detailed usage stats
        usage: undefined
      };
    } catch (error: any) {
      console.error("HuggingFace API Error:", error);
      
      if (error.message.includes("Rate limit") || error.message.includes("loading")) {
        throw error;
      }
      
      throw new Error("Failed to generate AI response. Please check your HuggingFace API key and try again.");
    }
  }

  async generateConversationTitle(
    firstMessage: string,
    config?: Partial<LLMConfig>
  ): Promise<string> {
    // Use a faster model for title generation if available, otherwise use default
    const titleConfig = { 
      ...this.defaultConfig, 
      model: process.env.HUGGINGFACE_TITLE_MODEL || this.defaultConfig.model,
      temperature: 0.3,
      maxTokens: 20,
      ...config 
    };

    try {
      const titlePrompt = `<|begin_of_text|><|start_header_id|>user<|end_header_id|>

Generate a short, descriptive title (max 6 words) for a conversation that starts with the following message. Respond only with the title, no quotes or additional text.

${firstMessage}<|eot_id|><|start_header_id|>assistant<|end_header_id|>

`;

      const response = await fetch(`${this.baseUrl}/${titleConfig.model}`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          inputs: titlePrompt,
          parameters: {
            temperature: titleConfig.temperature,
            max_new_tokens: titleConfig.maxTokens,
            return_full_text: false,
            do_sample: false, // More deterministic for titles
          },
          options: {
            wait_for_model: true,
          },
        }),
      });

      if (response.ok) {
        const data = await response.json();
        const title = Array.isArray(data) && data.length > 0 
          ? data[0].generated_text?.trim() 
          : data.generated_text?.trim();
        
        return title || "New Conversation";
      }
    } catch (error) {
      console.error("Error generating title:", error);
    }

    return "New Conversation";
  }

  async isAvailable(): Promise<boolean> {
    try {
      // Check if API key is available
      if (!this.apiKey?.trim()) {
        return false;
      }

      // Try a simple API call to check availability
      const response = await fetch(`${this.baseUrl}/${this.defaultConfig.model}`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          inputs: "Test",
          parameters: { max_new_tokens: 1 },
          options: { wait_for_model: false }
        }),
      });

      // Accept both success and 503 (model loading) as available
      return response.ok || response.status === 503;
    } catch (error) {
      console.warn("HuggingFace provider availability check failed:", error);
      return false;
    }
  }

  getDefaultConfig(): LLMConfig {
    return { ...this.defaultConfig };
  }

  /**
   * Update the API key for this provider
   */
  updateApiKey(apiKey: string): void {
    this.apiKey = apiKey;
  }

  /**
   * Update the default configuration for this provider
   */
  updateDefaultConfig(config: Partial<LLMConfig>): void {
    this.defaultConfig = { ...this.defaultConfig, ...config };
  }

  /**
   * Get available model options from environment or use defaults
   */
  getAvailableModels(): string[] {
    const envModels = process.env.HUGGINGFACE_MODELS?.split(",").map(m => m.trim());
    
    return envModels || [
      "meta-llama/Meta-Llama-3.1-8B-Instruct", // Default - Fast and capable
      "meta-llama/Meta-Llama-3.2-90B-Text-Preview", // Large context, slower
      "mistralai/Mistral-7B-Instruct-v0.3", // Fast Mistral model
      "mistralai/Mixtral-8x7B-Instruct-v0.1", // More capable MoE model
      "Qwen/Qwen2.5-72B-Instruct", // Strong reasoning
      "microsoft/DialoGPT-large", // Dialog optimized
      "huggingface/CodeBERTa-small-v1", // Code-focused
    ];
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
      // Convert messages to appropriate format for the model
      const formattedPrompt = this.formatMessagesForModel(messages, finalConfig.model);
      
      const response = await fetch(`${this.baseUrl}/${finalConfig.model}`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          inputs: formattedPrompt,
          parameters: {
            temperature: finalConfig.temperature,
            max_new_tokens: finalConfig.maxTokens,
            return_full_text: false,
            do_sample: true,
            top_p: 0.9,
          },
          options: {
            wait_for_model: true,
          },
          stream: true, // Enable streaming
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`HuggingFace API Error (${response.status}):`, errorText);
        
        if (response.status === 503) {
          throw new Error("Model is currently loading. Please try again in a few moments.");
        }
        if (response.status === 429) {
          throw new Error("Rate limit exceeded. Please try again later.");
        }
        throw new Error(`HuggingFace API error: ${response.status}`);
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
            if (line.startsWith('data: ')) {
              const data = line.slice(6).trim();
              if (data === '[DONE]') {
                const finalChunk: StreamChunk = {
                  content: accumulatedContent,
                  isComplete: true
                };
                onChunk(finalChunk);
                return;
              }

              try {
                const parsed = JSON.parse(data);
                let newContent = "";
                
                // Handle different response formats from HuggingFace
                if (parsed.generated_text) {
                  newContent = parsed.generated_text;
                } else if (parsed.token?.text) {
                  newContent = parsed.token.text;
                } else if (typeof parsed === 'string') {
                  newContent = parsed;
                }
                
                if (newContent && newContent !== accumulatedContent) {
                  accumulatedContent = newContent;
                  
                  const streamChunk: StreamChunk = {
                    content: accumulatedContent,
                    isComplete: false
                  };
                  
                  onChunk(streamChunk);
                }
              } catch (e) {
                // Try parsing the line directly as generated text
                if (line.trim() && !line.includes('data:')) {
                  accumulatedContent += line;
                  
                  const streamChunk: StreamChunk = {
                    content: accumulatedContent,
                    isComplete: false
                  };
                  
                  onChunk(streamChunk);
                }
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
    } catch (error: any) {
      console.error("HuggingFace Streaming Error:", error);
      
      if (error.message.includes("Rate limit") || error.message.includes("loading")) {
        throw error;
      }
      
      throw new Error("Failed to generate streaming response. Please check your HuggingFace API key and try again.");
    }
  }

  /**
   * Check if provider supports streaming
   */
  supportsStreaming(): boolean {
    return true;
  }

  /**
   * Format messages according to the model's expected chat template
   */
  private formatMessagesForModel(messages: ChatMessage[], model: string): string {
    // Llama 3.1/3.2 chat template
    if (model.includes("Meta-Llama-3")) {
      let formatted = "<|begin_of_text|>";
      
      for (const message of messages) {
        if (message.role === "system") {
          formatted += `<|start_header_id|>system<|end_header_id|>\n\n${message.content}<|eot_id|>`;
        } else if (message.role === "user") {
          formatted += `<|start_header_id|>user<|end_header_id|>\n\n${message.content}<|eot_id|>`;
        } else if (message.role === "assistant") {
          formatted += `<|start_header_id|>assistant<|end_header_id|>\n\n${message.content}<|eot_id|>`;
        }
      }
      
      formatted += "<|start_header_id|>assistant<|end_header_id|>\n\n";
      return formatted;
    }
    
    // Mistral chat template
    if (model.includes("mistral") || model.includes("Mistral") || model.includes("Mixtral")) {
      let formatted = "";
      let hasSystem = false;
      
      for (const message of messages) {
        if (message.role === "system" && !hasSystem) {
          formatted += `<s>[INST] ${message.content}\n\n`;
          hasSystem = true;
        } else if (message.role === "user") {
          if (hasSystem) {
            formatted += `${message.content} [/INST]`;
          } else {
            formatted += `<s>[INST] ${message.content} [/INST]`;
          }
        } else if (message.role === "assistant") {
          formatted += ` ${message.content}</s>`;
        }
      }
      
      if (!formatted.endsWith("[/INST]") && !formatted.endsWith("</s>")) {
        formatted += " [/INST]";
      }
      
      return formatted;
    }
    
    // Qwen template  
    if (model.includes("Qwen")) {
      let formatted = "";
      
      for (const message of messages) {
        if (message.role === "system") {
          formatted += `<|im_start|>system\n${message.content}<|im_end|>\n`;
        } else if (message.role === "user") {
          formatted += `<|im_start|>user\n${message.content}<|im_end|>\n`;
        } else if (message.role === "assistant") {
          formatted += `<|im_start|>assistant\n${message.content}<|im_end|>\n`;
        }
      }
      
      formatted += "<|im_start|>assistant\n";
      return formatted;
    }
    
    // Generic fallback - simple concatenation with labels
    let formatted = "";
    for (const message of messages) {
      if (message.role === "system") {
        formatted += `System: ${message.content}\n\n`;
      } else if (message.role === "user") {
        formatted += `Human: ${message.content}\n\n`;
      } else if (message.role === "assistant") {
        formatted += `Assistant: ${message.content}\n\n`;
      }
    }
    formatted += "Assistant: ";
    
    return formatted;
  }
}