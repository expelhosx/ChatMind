import type { ILLMProvider, ChatMessage, LLMConfig, LLMResponse, StreamCallback, StreamChunk } from "./types";

// Extended interface for Perplexity-specific response data
interface PerplexityResponse extends LLMResponse {
  citations?: string[];
}

interface PerplexityConfig extends LLMConfig {
  searchRecencyFilter?: "hour" | "day" | "week" | "month" | "year";
  searchDomainFilter?: string[];
  returnImages?: boolean;
  returnRelatedQuestions?: boolean;
  topK?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
}

export class PerplexityProvider implements ILLMProvider {
  readonly name = "perplexity";
  private apiKey: string;
  private defaultConfig: PerplexityConfig;

  constructor(apiKey?: string) {
    this.apiKey = apiKey || process.env.PERPLEXITY_API_KEY || "";

    // Set default configuration optimized for factual responses
    this.defaultConfig = {
      model: "llama-3.1-sonar-small-128k-online", // Default efficient model
      temperature: 0.2, // Low temperature for factual accuracy
      maxTokens: 2000,
      searchRecencyFilter: "month", // Default to recent information
      returnImages: false, // Simplicity for initial implementation
      returnRelatedQuestions: false, // Simplicity for initial implementation
      topK: 0,
      presencePenalty: 0,
      frequencyPenalty: 1,
    };
  }

  async generateChatResponse(
    messages: ChatMessage[],
    config?: Partial<PerplexityConfig>
  ): Promise<PerplexityResponse> {
    const finalConfig = { ...this.defaultConfig, ...config } as PerplexityConfig;

    try {
      // Validate and fix message alternation (user/assistant pattern)
      const validatedMessages = this.validateMessageSequence(messages);

      const requestBody = {
        model: finalConfig.model,
        messages: validatedMessages,
        temperature: finalConfig.temperature,
        max_tokens: finalConfig.maxTokens,
        search_recency_filter: finalConfig.searchRecencyFilter,
        return_images: finalConfig.returnImages,
        return_related_questions: finalConfig.returnRelatedQuestions,
        top_k: finalConfig.topK,
        stream: false, // Default to non-streaming
        presence_penalty: finalConfig.presencePenalty,
        frequency_penalty: finalConfig.frequencyPenalty,
        ...(finalConfig.searchDomainFilter && { search_domain_filter: finalConfig.searchDomainFilter }),
      };

      const response = await fetch("https://api.perplexity.ai/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Perplexity API Error (${response.status}): ${errorText}`);
      }

      const data = await response.json();

      const content = data.choices?.[0]?.message?.content || 
        "I apologize, but I couldn't generate a response at this time.";

      // Extract citations if available
      const citations = data.citations || [];

      return {
        content,
        citations,
        usage: data.usage ? {
          promptTokens: data.usage.prompt_tokens,
          completionTokens: data.usage.completion_tokens,
          totalTokens: data.usage.total_tokens,
        } : undefined
      };
    } catch (error) {
      console.error("Perplexity API Error:", error);
      throw new Error("Failed to generate AI response. Please check your Perplexity API key and try again.");
    }
  }

  async generateConversationTitle(
    firstMessage: string,
    config?: Partial<PerplexityConfig>
  ): Promise<string> {
    // Use efficient config for title generation
    const titleConfig = { 
      ...this.defaultConfig, 
      temperature: 0.3,
      maxTokens: 20,
      ...config 
    };

    try {
      const messages: ChatMessage[] = [
        {
          role: "system",
          content: "Generate a short, descriptive title (max 6 words) for a conversation that starts with the following message. Respond only with the title, no quotes or additional text."
        },
        {
          role: "user",
          content: firstMessage
        }
      ];

      const response = await this.generateChatResponse(messages, titleConfig);
      return response.content.trim() || "New Conversation";
    } catch (error) {
      console.error("Error generating title:", error);
      return "New Conversation";
    }
  }

  async isAvailable(): Promise<boolean> {
    try {
      // Check if API key is available
      if (!this.apiKey?.trim()) {
        return false;
      }

      // Make a minimal test request to verify API connectivity
      const testResponse = await fetch("https://api.perplexity.ai/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: this.defaultConfig.model,
          messages: [{ role: "user", content: "Test" }],
          max_tokens: 1,
          temperature: 0.1,
        }),
      });

      return testResponse.ok || testResponse.status === 400; // 400 might be validation error but API is accessible
    } catch (error) {
      console.warn("Perplexity provider unavailable:", error);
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
  updateDefaultConfig(config: Partial<PerplexityConfig>): void {
    this.defaultConfig = { ...this.defaultConfig, ...config };
  }

  /**
   * Validate and fix message sequence to ensure proper user/assistant alternation
   * Perplexity API requires messages to alternate between user and assistant
   */
  private validateMessageSequence(messages: ChatMessage[]): ChatMessage[] {
    if (messages.length === 0) {
      return messages;
    }

    const validatedMessages: ChatMessage[] = [];
    let lastRole: string | null = null;

    for (const message of messages) {
      // Keep system messages as they are
      if (message.role === "system") {
        validatedMessages.push(message);
        continue;
      }

      // Skip consecutive messages with the same role (except system)
      if (message.role === lastRole) {
        console.warn(`Skipping consecutive ${message.role} message to maintain alternation pattern`);
        continue;
      }

      validatedMessages.push(message);
      lastRole = message.role;
    }

    // Ensure the sequence ends with a user message as required by Perplexity
    const lastMessage = validatedMessages[validatedMessages.length - 1];
    if (lastMessage && lastMessage.role !== "user" && lastMessage.role !== "system") {
      console.warn("Perplexity API requires the last message to be from user, but got assistant message");
      // Don't automatically fix this as it might indicate a logic error in the calling code
    }

    return validatedMessages;
  }

  /**
   * Helper method to add search domain filtering to a request
   */
  setSearchDomains(domains: string[]): void {
    this.defaultConfig.searchDomainFilter = domains;
  }

  /**
   * Helper method to set search recency filter
   */
  setSearchRecency(recency: "hour" | "day" | "week" | "month" | "year"): void {
    this.defaultConfig.searchRecencyFilter = recency;
  }

  /**
   * Get available models for Perplexity
   */
  getAvailableModels(): string[] {
    return [
      "llama-3.1-sonar-small-128k-online",
      "llama-3.1-sonar-large-128k-online", 
      "llama-3.1-sonar-huge-128k-online"
    ];
  }

  /**
   * Generate streaming chat response with real-time token delivery
   */
  async generateStreamingChatResponse(
    messages: ChatMessage[],
    onChunk: StreamCallback,
    config?: Partial<PerplexityConfig>
  ): Promise<void> {
    const finalConfig = { ...this.defaultConfig, ...config } as PerplexityConfig;

    try {
      // Validate and fix message alternation (user/assistant pattern)
      const validatedMessages = this.validateMessageSequence(messages);

      const requestBody = {
        model: finalConfig.model,
        messages: validatedMessages,
        temperature: finalConfig.temperature,
        max_tokens: finalConfig.maxTokens,
        search_recency_filter: finalConfig.searchRecencyFilter,
        return_images: finalConfig.returnImages,
        return_related_questions: finalConfig.returnRelatedQuestions,
        top_k: finalConfig.topK,
        stream: true, // Enable streaming
        presence_penalty: finalConfig.presencePenalty,
        frequency_penalty: finalConfig.frequencyPenalty,
        ...(finalConfig.searchDomainFilter && { search_domain_filter: finalConfig.searchDomainFilter }),
      };

      const response = await fetch("https://api.perplexity.ai/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Perplexity API Error (${response.status}): ${errorText}`);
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
                const delta = parsed.choices?.[0]?.delta?.content;
                
                if (delta) {
                  accumulatedContent += delta;
                  
                  const streamChunk: StreamChunk = {
                    content: accumulatedContent,
                    isComplete: false
                  };
                  
                  onChunk(streamChunk);
                }

                // Check for completion
                if (parsed.choices?.[0]?.finish_reason) {
                  const finalChunk: StreamChunk = {
                    content: accumulatedContent,
                    isComplete: true,
                    usage: parsed.usage ? {
                      promptTokens: parsed.usage.prompt_tokens,
                      completionTokens: parsed.usage.completion_tokens,
                      totalTokens: parsed.usage.total_tokens,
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
      console.error("Perplexity Streaming Error:", error);
      throw new Error("Failed to generate streaming response. Please check your Perplexity API key and try again.");
    }
  }

  /**
   * Check if provider supports streaming
   */
  supportsStreaming(): boolean {
    return true;
  }
}