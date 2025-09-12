import OpenAI from "openai";
import type { ILLMProvider, ChatMessage, LLMConfig, LLMResponse, StreamCallback, StreamChunk } from "./types";

export class XAIProvider implements ILLMProvider {
  readonly name = "xai";
  private client: OpenAI;
  private defaultConfig: LLMConfig;

  constructor(apiKey?: string) {
    // Initialize OpenAI client with xAI base URL
    this.client = new OpenAI({
      apiKey: apiKey || process.env.XAI_API_KEY || "",
      baseURL: "https://api.x.ai/v1"
    });

    // Set default configuration using Grok-2 latest model
    this.defaultConfig = {
      model: "grok-2-1212", // Latest Grok model with 131K context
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
      const response = await this.client.chat.completions.create({
        model: finalConfig.model,
        messages: messages.map(msg => ({
          role: msg.role,
          content: msg.content
        })),
        temperature: finalConfig.temperature,
        max_tokens: finalConfig.maxTokens,
      });

      const content = response.choices[0].message.content || 
        "I apologize, but I couldn't generate a response at this time.";

      return {
        content,
        usage: response.usage ? {
          promptTokens: response.usage.prompt_tokens,
          completionTokens: response.usage.completion_tokens,
          totalTokens: response.usage.total_tokens,
        } : undefined
      };
    } catch (error) {
      console.error("xAI API Error:", error);
      throw new Error("Failed to generate AI response. Please check your xAI API key and try again.");
    }
  }

  async generateConversationTitle(
    firstMessage: string,
    config?: Partial<LLMConfig>
  ): Promise<string> {
    const finalConfig = { ...this.defaultConfig, ...config };

    try {
      const response = await this.client.chat.completions.create({
        model: finalConfig.model,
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
        temperature: 0.3,
        max_tokens: 20,
      });

      return response.choices[0].message.content?.trim() || "New Conversation";
    } catch (error) {
      console.error("Error generating title:", error);
      return "New Conversation";
    }
  }

  async isAvailable(): Promise<boolean> {
    try {
      // Try a simple API call to check if the service is available
      const apiKey = process.env.XAI_API_KEY;
      if (!apiKey) {
        return false;
      }

      // Make a minimal test request to verify API connectivity
      await this.client.models.list();
      return true;
    } catch (error) {
      console.warn("xAI provider unavailable:", error);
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
    this.client = new OpenAI({ 
      apiKey,
      baseURL: "https://api.x.ai/v1"
    });
  }

  /**
   * Update the default configuration for this provider
   */
  updateDefaultConfig(config: Partial<LLMConfig>): void {
    this.defaultConfig = { ...this.defaultConfig, ...config };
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
      const stream = await this.client.chat.completions.create({
        model: finalConfig.model,
        messages: messages.map(msg => ({
          role: msg.role,
          content: msg.content
        })),
        temperature: finalConfig.temperature,
        max_tokens: finalConfig.maxTokens,
        stream: true,
      });

      let accumulatedContent = "";
      
      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta;
        
        if (delta?.content) {
          accumulatedContent += delta.content;
          
          const streamChunk: StreamChunk = {
            content: accumulatedContent,
            isComplete: false
          };
          
          onChunk(streamChunk);
        }
        
        // Check if stream is complete
        if (chunk.choices[0]?.finish_reason) {
          const finalChunk: StreamChunk = {
            content: accumulatedContent,
            isComplete: true,
            usage: chunk.usage ? {
              promptTokens: chunk.usage.prompt_tokens,
              completionTokens: chunk.usage.completion_tokens,
              totalTokens: chunk.usage.total_tokens,
            } : undefined
          };
          
          onChunk(finalChunk);
          break;
        }
      }
    } catch (error) {
      console.error("xAI Streaming Error:", error);
      throw new Error("Failed to generate streaming response. Please check your xAI API key and try again.");
    }
  }

  /**
   * Check if provider supports streaming
   */
  supportsStreaming(): boolean {
    return true;
  }
}